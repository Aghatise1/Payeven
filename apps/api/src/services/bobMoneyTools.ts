import { z } from "zod";
import type { AgentTask, BobChatReply, VirtualSubCard } from "@payfair/shared";
import { estimate, scheduled } from "./bobBillCheck.js";

const formatter = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN" });
const money = (kobo: number) => formatter.format(kobo / 100).replace(/\.00$/, "");
const key = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s_-]+/g, " ")
    .trim();
const naira = /^(?:₦|ngn\s*)\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)$/i;

function kobo(raw: string) {
  const match = raw.trim().match(naira);
  if (!match) return null;
  const value = Math.round(Number(match[1].replaceAll(",", "")) * 100);
  return Number.isSafeInteger(value) && value <= 1e14 ? value : null;
}

const basis =
  "Counts four weekly payments and one per monthly or one-off bill. Excludes manual bills, card renewals and unlisted expenses.";
const help =
  "Try “Autopilot: Rent > Wi-Fi; keep ₦5,000” using your bill names. To save that order, start with “Enable Autopilot:”. Say “Show Autopilot” or “Disable Autopilot” any time.";
const reply = (text: string): BobChatReply => ({ text, actions: [{ kind: "bills", label: "Review bills" }] });
const config = z.object({
  ids: z.array(z.string().min(1)).min(1).max(20),
  buffer: z.number().int().nonnegative().safe(),
});
export type Priorities = z.infer<typeof config>;

export function readPriorities(raw?: string | null): Priorities | null {
  if (!raw) return null;
  try {
    const result = config.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function subscriptionDNA(cards: VirtualSubCard[]): BobChatReply {
  const active = cards.filter((c) => c.status !== "FROZEN");
  const groups = new Map<string, VirtualSubCard[]>();
  const families = [
    ["Music", ["spotify", "apple music", "youtube music", "tidal", "deezer"]],
    ["Video", ["netflix", "prime video", "disney+", "apple tv+", "showmax", "hulu"]],
    ["Cloud storage", ["icloud", "google one", "dropbox", "onedrive"]],
  ] as const;
  const lines: string[] = [];
  for (const card of active) {
    const name = key(card.linkedService);
    if (name && !["other", "general", "unknown", "none", "n/a"].includes(name)) {
      const matches = groups.get(name) ?? [];
      matches.push(card);
      groups.set(name, matches);
    }
    if (card.activity.connected && card.activity.daysInactive >= card.inactivityThresholdDays) {
      lines.push(card.label + " · inactive for " + card.activity.daysInactive + " days");
    }
    if (card.isFreeTrial && card.trialDaysRemaining !== null && card.trialDaysRemaining <= 3) {
      lines.push(
        card.label +
          " · trial " +
          (card.trialDaysRemaining <= 0 ? "due now" : "ends in " + card.trialDaysRemaining + " day(s)"),
      );
    }
  }
  for (const matches of groups.values()) {
    if (matches.length > 1)
      lines.unshift(
        "Check " +
          matches[0].linkedService +
          " on " +
          matches.map((c) => c.label + " (…" + c.last4 + ")").join(", ") +
          ".",
      );
  }
  for (const [family, names] of families) {
    const services = names.flatMap((n) => groups.get(n)?.[0]?.linkedService ?? []);
    if (services.length > 1) lines.push(family + " overlap: " + services.join(" and ") + ".");
  }
  const summary = active.length
    ? lines.length
      ? lines.map((l) => "• " + l).join("\n")
      : "No recognised overlaps, monitored inactivity or imminent trial endings found."
    : "No active linked cards to compare yet.";
  return {
    text:
      "Subscription DNA\n" +
      summary +
      "\nUses primary linked services only. Overlap doesn’t prove duplicate charges. Nothing was cancelled.",
    actions: [{ kind: "cards", label: "Review cards" }],
  };
}

export function allocate(tasks: AgentTask[], cash: number, plan: Priorities) {
  const active = tasks.filter(scheduled);
  const ordered = plan.ids.flatMap((id) => active.filter((t) => t.id === id));
  const missing = plan.ids.length - ordered.length;
  ordered.push(
    ...active.filter((t) => !plan.ids.includes(t.id)).sort((a, b) => a.title.localeCompare(b.title)),
  );
  const buffer = Math.min(cash, plan.buffer);
  let remaining = cash - buffer;
  let short = plan.buffer - buffer;
  const rows = ordered.map((t) => {
    const need = estimate(t);
    const assigned = Math.min(remaining, need);
    remaining -= assigned;
    short += need - assigned;
    return { id: t.id, need, assigned };
  });
  return { buffer, remaining, short, missing, rows };
}

function describe(tasks: AgentTask[], cash: number, plan: Priorities) {
  const split = allocate(tasks, cash, plan);
  const lines = split.rows.slice(0, 12).map((row) => {
    const title = tasks.find((t) => t.id === row.id)!.title;
    return (
      "• " + title + " · " + money(row.assigned) + (row.assigned < row.need ? " of " + money(row.need) : "")
    );
  });
  return [
    split.missing ? "A priority bill is unavailable. Review your order." : "",
    plan.buffer ? "Buffer first: " + money(split.buffer) + " of " + money(plan.buffer) + "." : "",
    ...lines,
    split.rows.length > 12 ? "+" + (split.rows.length - 12) + " more included." : "",
    split.short ? "Shortfall: " + money(split.short) + "." : "Unassigned: " + money(split.remaining) + ".",
    "Other active bills follow your priorities alphabetically. " + basis,
    "Planning only. No funds locked or payments sent.",
  ]
    .filter(Boolean)
    .join("\n");
}

type Decision = { answer: BobChatReply; save?: Priorities | null };
export function autopilot(
  q: string,
  tasks: AgentTask[],
  balance: number,
  saved: Priorities | null,
): Decision {
  const cash = Math.round(balance * 100);
  const input = q.trim().replace(/[.!]$/, "");
  if (/^(?:disable|stop|turn off) (?:financial )?autopilot$/i.test(input))
    return {
      answer: reply("Autopilot is off. The saved order is cleared. Bills and balances are unchanged."),
      save: null,
    };
  if (/^(?:show (?:my )?|check (?:my )?)?(?:financial )?autopilot\??$/i.test(input))
    return {
      answer: reply(
        saved
          ? "Autopilot is on · " +
              money(cash) +
              " available\n" +
              describe(tasks, cash, saved) +
              "\nSay “Disable Autopilot” to stop."
          : "Autopilot is off. " + help,
      ),
    };
  const match = input.match(/^(?:(enable|preview) )?(?:financial )?autopilot:\s*(.+)$/i);
  if (!match) return { answer: reply(help) };
  const [names, option, ...extra] = match[2].split(";");
  const buffer = option === undefined ? 0 : kobo(option.trim().match(/^keep\s+(.+)$/i)?.[1] ?? "");
  const labels = names.split(">").map(key);
  if (
    buffer === null ||
    extra.length ||
    labels.length > 20 ||
    labels.some((n) => !n) ||
    new Set(labels).size !== labels.length
  )
    return { answer: reply("Use up to 20 distinct bills and one optional naira buffer. " + help) };
  const ids: string[] = [];
  for (const label of labels) {
    const exact = tasks.filter((t) => scheduled(t) && key(t.title) === label);
    if (exact.length !== 1)
      return {
        answer: reply(
          "I need one active scheduled bill named “" +
            label.slice(0, 80) +
            "”. Check the title in Bills. No settings changed.",
        ),
      };
    ids.push(exact[0].id);
  }
  const plan = { ids, buffer };
  const enable = match[1]?.toLowerCase() === "enable";
  const intro = enable
    ? "Autopilot enabled. I’ll recalculate on each demo top-up. Ask “Show Autopilot” to see the latest plan."
    : "Autopilot preview. To save, start the same message with “Enable Autopilot:”.";
  return { answer: reply(intro + "\n" + describe(tasks, cash, plan)), ...(enable ? { save: plan } : {}) };
}

export function emergency(
  q: string,
  tasks: AgentTask[],
  balance: number,
  saved: Priorities | null,
): BobChatReply {
  const match = q.match(
    /^(?:start |show |run |activate )?(?:emergency mode|emergency budget|survival budget)(?: (?:with|for|on) (.+?))?[.!?]?$/i,
  );
  const cash = match?.[1] ? kobo(match[1]) : Math.round(balance * 100);
  if (!match || cash === null)
    return reply(
      "Try “Emergency mode” for your available balance or “Emergency mode with ₦20,000” for a scenario.",
    );
  const active = tasks.filter(scheduled);
  const protectedBills = active.filter(
    (t) =>
      saved?.ids.includes(t.id) ||
      /\b(?:rent|mortgage|utilities|electricity|gas|food|groceries|wi[ -]?fi|internet|water|medicine|medical|school|transport|insurance)\b/i.test(
        t.title + " " + t.tag,
      ),
  );
  const review = active.filter((t) => !protectedBills.includes(t));
  const total = (rows: AgentTask[]) => rows.reduce((n, t) => n + estimate(t), 0);
  const left = cash - total(protectedBills);
  const names = (rows: AgentTask[]) =>
    rows
      .slice(0, 6)
      .map((t) => t.title)
      .join(", ") + (rows.length > 6 ? " and " + (rows.length - 6) + " more" : "");
  return reply(
    [
      "Emergency estimate · " + money(cash) + (match[1] ? " hypothetical" : " available"),
      protectedBills.length
        ? "Essentials and saved priorities: " +
          names(protectedBills) +
          " · " +
          money(total(protectedBills)) +
          "."
        : "No essentials recognised. Check your bills manually.",
      left < 0
        ? "Still short by " + money(-left) + " even before other bills."
        : money(left) + " left after those bills.",
      review.length
        ? "Review separately: " +
          names(review) +
          " · " +
          money(total(review)) +
          ". Check due dates and penalties before delaying anything."
        : "",
      "Based on bill names, tags and your priority list. " + basis,
      "One-time estimate. No buffer applied. Nothing was paused or transferred.",
    ]
      .filter(Boolean)
      .join("\n"),
  );
}
