import crypto from "node:crypto";
import {
  formatNgn,
  MAX_SUB_CARDS,
  type BobChatReply,
  type DashboardSnapshot,
} from "@payfair/shared";
import { draftBobRequest } from "./bobDraft.js";
import { lookupCoinGeckoToken } from "./coingeckoService.js";
import type { PriceTriggerService } from "./priceTriggerService.js";

function formatNowInTimezone(timezone?: string): {
  dateText: string;
  timeText: string;
  tzLabel: string;
} {
  const now = new Date();
  let tz = timezone && timezone.trim() ? timezone.trim() : "UTC";
  try {
    const dateText = new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
      timeZone: tz,
    }).format(now);
    const timeText = new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
      timeZone: tz,
    }).format(now);
    return { dateText, timeText, tzLabel: tz };
  } catch {
    tz = "UTC";
    return {
      dateText: new Intl.DateTimeFormat("en-US", {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      }).format(now),
      timeText: new Intl.DateTimeFormat("en-US", {
        hour: "numeric",
        minute: "2-digit",
        timeZoneName: "short",
        timeZone: "UTC",
      }).format(now),
      tzLabel: "UTC",
    };
  }
}

/**
 * Redacts full card PANs, CVVs, and secret keys before building any LLM context.
 */
export interface BobUserProfile {
  name: string;
  email: string;
  createdAt?: string;
}

function buildRedactedVaultContext(
  snapshot: DashboardSnapshot,
  timezone?: string,
  userProfile?: BobUserProfile
): string {
  const { vault, cards, tasks, proposals, transactions } = snapshot;
  const clock = formatNowInTimezone(timezone);
  const allocated = cards.reduce((s, c) => s + c.allocatedBalanceNgn, 0);
  const reservedBills = tasks.reduce((s, t) => s + t.totalAmountNgn, 0);
  const summary = {
    userProfile: {
      name: userProfile?.name || vault.displayName,
      email: userProfile?.email || null,
      memberSince: userProfile?.createdAt || vault.createdAt,
      timezone: clock.tzLabel,
    },
    serverDate: clock.dateText,
    serverTime: clock.timeText,
    timezone: clock.tzLabel,
    vault: {
      availableMainBalanceNgn: vault.mainBalanceNgn,
      cardAllocationsNgn: allocated,
      reservedBillsNgn: reservedBills,
      simulatedYieldBalanceNgn: vault.yieldBalanceNgn,
      simulatedYieldApy: vault.yieldApy,
      totalSavedNgn: vault.totalSavedNgn,
      autonomyMode: vault.autonomyMode,
      stellarNetwork: snapshot.systemMeta.stellarNetwork,
    },
    cards: cards.map((c) => ({
      label: c.label,
      last4: c.last4,
      status: c.status,
      allowedMerchants: c.allowedMerchants,
      monthlyBudgetNgn: c.monthlyBudgetNgn,
      balanceNgn: c.allocatedBalanceNgn,
      daysInactive: c.activity.daysInactive,
      isFreeTrial: c.isFreeTrial,
      trialDaysRemaining: c.trialDaysRemaining,
    })),
    bills: tasks.map((t) => ({
      title: t.title,
      schedule: t.schedule,
      totalAmountNgn: t.totalAmountNgn,
      status: t.status,
      recipientCount: t.recipients.length,
    })),
    pendingApprovals: proposals
      .filter((p) => p.status === "PENDING_APPROVAL")
      .map((p) => ({
        title: p.title,
        amountNgn: p.amountNgn,
        projectedAnnualYieldNgn: p.projectedAnnualYieldNgn,
      })),
    recentTransactions: transactions.slice(0, 6).map((tx) => ({
      title: tx.title,
      amountNgn: tx.amountNgn,
      status: tx.status,
      createdAt: tx.createdAt,
    })),
  };
  return JSON.stringify(summary);
}

/**
 * Optional OpenAI adapter when OPENAI_API_KEY is configured in the server environment.
 * Always keeps provider credentials and full card PAN/CVV out of model context.
 */
async function tryOpenAiBobReply(
  prompt: string,
  snapshot: DashboardSnapshot,
  timezone?: string,
  userProfile?: BobUserProfile
): Promise<BobChatReply | null> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;

  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
  const requestId = `bob_${crypto.randomBytes(6).toString("hex")}`;
  const contextJson = buildRedactedVaultContext(snapshot, timezone, userProfile);

  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        max_tokens: 420,
        messages: [
          {
            role: "system",
            content:
              "You are Bob, the PayEven payment assistant. Answer concisely and accurately using ONLY the provided redacted vault JSON context and server clock. Never invent paid bills, balances, or card numbers. Describe virtual cards as prepaid debit cards, never credit cards. State clearly that displayed Stellar Yield APY is simulated on Testnet. Never silently convert NGN and Stellar assets.",
          },
          {
            role: "system",
            content: `RequestId: ${requestId}\nVaultContext: ${contextJson}`,
          },
          {
            role: "user",
            content: prompt,
          },
        ],
      }),
    });

    if (!res.ok) {
      console.warn(`[Bob OpenAI] request=${requestId} status=${res.status}`);
      return null;
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content?.trim();
    if (!text) return null;

    const pendingCount = snapshot.proposals.filter(
      (p) => p.status === "PENDING_APPROVAL"
    ).length;

    return {
      text,
      actions: [
        ...(pendingCount > 0
          ? [{ label: `Review ${pendingCount} Approval${pendingCount === 1 ? "" : "s"}`, kind: "alerts" as const }]
          : []),
        { label: "Run AI Scan", kind: "scan" },
      ],
    };
  } catch (err) {
    console.warn(
      `[Bob OpenAI] request=${requestId} fallback:`,
      err instanceof Error ? err.message : "unknown error"
    );
    return null;
  }
}

export function buildBobReply(
  prompt: string,
  snapshot: DashboardSnapshot,
  timezone?: string,
  userProfile?: BobUserProfile
): BobChatReply {
  const draft = draftBobRequest(prompt);
  if (draft) return draft;
  const q = prompt.toLowerCase();
  const { vault, cards, tasks, proposals, transactions } = snapshot;
  const pending = proposals.filter((p) => p.status === "PENDING_APPROVAL");
  const trials = cards.filter((c) => c.isFreeTrial && c.status !== "FROZEN");
  const idleCards = cards.filter(
    (c) => c.status !== "FROZEN" && c.activity.daysInactive >= c.inactivityThresholdDays
  );
  const allocated = cards.reduce((s, c) => s + c.allocatedBalanceNgn, 0);
  const reservedBills = tasks.reduce((s, t) => s + t.totalAmountNgn, 0);
  const totalTreasury = vault.mainBalanceNgn + vault.yieldBalanceNgn + allocated;

  // User profile identity queries (name, email, account details)
  if (
    q.includes("my name") ||
    q.includes("who am i") ||
    q.includes("my email") ||
    q.includes("what email") ||
    q.includes("account details")
  ) {
    const displayName = userProfile?.name || vault.displayName;
    const emailPart = userProfile?.email ? ` (${userProfile.email})` : "";
    return {
      text: `You're signed in as ${displayName}${emailPart}. Your PayEven vault has ${formatNgn(vault.mainBalanceNgn)} available and ${cards.length} prepaid card${cards.length === 1 ? "" : "s"}.`,
      actions: [],
    };
  }

  // Ordinary date / time questions grounded in user timezone + server clock
  if (
    q.includes("today's date") ||
    q.includes("todays date") ||
    q.includes("what date") ||
    q.includes("what day is") ||
    q.includes("what time") ||
    q === "date" ||
    q === "time"
  ) {
    const clock = formatNowInTimezone(timezone);
    return {
      text: `Today is ${clock.dateText}, and the current time is ${clock.timeText} (${clock.tzLabel}).`,
      actions: [],
    };
  }

  if (q.includes("paid") || q.includes("last transaction") || q.includes("recent")) {
    const settled = transactions.filter((t) => t.status === "SETTLED").slice(0, 3);
    if (settled.length === 0) {
      return {
        text: "There are no settled ledger entries recorded yet for this vault.",
        actions: [{ label: "Open Budget & Yield", kind: "yield" }],
      };
    }
    const lines = settled
      .map(
        (t) =>
          `${t.title} (${t.amountNgn > 0 ? formatNgn(t.amountNgn) : "Policy"} on ${new Date(
            t.createdAt
          ).toLocaleDateString("en-US", { month: "short", day: "numeric" })})`
      )
      .join("; ");
    return {
      text: `From your vault records, the latest settled entries are: ${lines}.`,
      actions: [{ label: "Open Ledger & Receipts", kind: "yield" }],
    };
  }

  if (q.includes("shortfall") || q.includes("enough") || q.includes("priority") || q.includes("priorit")) {
    const gap = reservedBills - vault.mainBalanceNgn;
    if (gap > 0) {
      return {
        text: `Your scheduled bills total ${formatNgn(reservedBills)} while available Main Vault balance is ${formatNgn(vault.mainBalanceNgn)} — a shortfall of ${formatNgn(gap)}. Open Budget & Yield to rank your category priorities before approving any allocation move.`,
        actions: [
          { label: "Open Budget Priorities", kind: "yield" },
          { label: "Add ₦100,000 to Vault", kind: "topup" },
        ],
      };
    }
    return {
      text: `Your available Main Vault (${formatNgn(vault.mainBalanceNgn)}) covers all ${formatNgn(reservedBills)} of currently scheduled bills, leaving ${formatNgn(vault.mainBalanceNgn - reservedBills)} unreserved. You can adjust category priorities anytime under Budget & Yield.`,
      actions: [{ label: "Open Budget & Yield", kind: "yield" }],
    };
  }

  if (q.includes("scan") || q.includes("audit") || q.includes("risky")) {
    return {
      text: `I checked all ${cards.length} virtual prepaid cards against their inactivity limits. Right now ${pending.length} alert${pending.length === 1 ? " is" : "s are"} queued for approval and ${idleCards.length} card${idleCards.length === 1 ? " looks" : "s look"} idle. Run a fresh live scan below or jump straight to Approvals.`,
      actions: [
        { label: "Run Live AI Scan", kind: "scan" },
        ...(pending.length > 0
          ? [{ label: `Review ${pending.length} Alert${pending.length === 1 ? "" : "s"}`, kind: "alerts" as const }]
          : []),
      ],
    };
  }

  if (q.includes("trial") || q.includes("expiring")) {
    if (trials.length === 0) {
      return {
        text: "You have no unguarded active free trials right now. Whenever you create a free-trial prepaid card, I watch its countdown and queue a freeze before renewal.",
        actions: [{ label: "Open Cards", kind: "cards" }],
      };
    }
    const list = trials
      .map(
        (c) =>
          `${c.linkedService} (•••• ${c.last4}, ${c.trialDaysRemaining ?? 2}d left, ${formatNgn(c.monthlyBudgetNgn)}/mo)`
      )
      .join("; ");
    return {
      text: `Active free trials on watch: ${list}. Approve the pending guard proposal to pause the card before renewal and sweep held funds to your Stellar Testnet yield vault.`,
      actions: [
        ...(pending.length > 0
          ? [{ label: "Approve & Sweep First Alert", kind: "approve_first" as const }]
          : []),
        { label: "Open Approvals", kind: "alerts" },
      ],
    };
  }

  if (q.includes("yield") || q.includes("stellar") || q.includes("earning") || q.includes("project")) {
    return {
      text: `Your Stellar Testnet Yield Vault holds ${formatNgn(vault.yieldBalanceNgn)} at a simulated ${vault.yieldApy}% APY (est. +${formatNgn(vault.estimatedAnnualYieldNgn)}/yr). Combined with ${formatNgn(vault.totalSavedNgn)} saved from paused waste, sweeps target ${vault.yieldVaultPublicKey.slice(0, 6)}...${vault.yieldVaultPublicKey.slice(-5)}.`,
      actions: [
        { label: "Open Budget & Yield", kind: "yield" },
        { label: "Add ₦100,000 to Vault", kind: "topup" },
      ],
    };
  }

  if (q.includes("add") || q.includes("top up") || q.includes("fund")) {
    return {
      text: `Your Main Vault currently holds ${formatNgn(vault.mainBalanceNgn)}. Click below to credit +₦100,000 to your demo vault.`,
      actions: [{ label: "Add ₦100,000 Now", kind: "topup" }],
    };
  }

  if (q.includes("bill") || q.includes("payout") || q.includes("schedule") || q.includes("turbo")) {
    const modeNote =
      vault.autonomyMode === "TURBO"
        ? "Signed Turbo Mode is active — eligible bills within your limits can run without repeat approval."
        : "Ask-First Mode is active — running a bill queues it under Approvals until you confirm.";
    return {
      text: `You have ${tasks.length} scheduled bill${tasks.length === 1 ? "" : "s"} totaling ${formatNgn(reservedBills)} (${tasks.map((t) => t.title).join(", ") || "none yet"}). ${modeNote}`,
      actions: [{ label: "Open Bills & Payouts", kind: "bills" }],
    };
  }

  if (q.includes("card") || q.includes("budget") || q.includes("slot") || q.includes("frozen")) {
    const activeCount = cards.filter((c) => c.status !== "FROZEN").length;
    const topCard = [...cards].sort((a, b) => b.monthlyBudgetNgn - a.monthlyBudgetNgn)[0];
    return {
      text: `You're using ${cards.length} of ${MAX_SUB_CARDS} prepaid debit card slots (${activeCount} active, ${cards.length - activeCount} frozen) with ${formatNgn(allocated)} allocated. ${topCard ? `Highest monthly cap: ${topCard.label} (${topCard.allowedMerchants.join(", ")}) at ${formatNgn(topCard.monthlyBudgetNgn)}/mo.` : ""}`,
      actions: [{ label: "Open Cards", kind: "cards" }],
    };
  }

  if (q.includes("swap") || q.includes("save") || q.includes("usage") || q.includes("idle")) {
    const withAlts = cards.filter((c) => c.cheaperAlternative);
    const swapNote =
      withAlts.length > 0
        ? withAlts
            .slice(0, 2)
            .map(
              (c) =>
                `${c.linkedService} → ${c.cheaperAlternative!.name} (saves ${formatNgn(c.cheaperAlternative!.annualSavingsNgn)}/yr)`
            )
            .join(" · ")
        : "No cheaper swaps pending right now.";
    return {
      text: `Idle & savings audit: ${pending.length} pending approval${pending.length === 1 ? "" : "s"} and ${idleCards.length} idle card${idleCards.length === 1 ? "" : "s"}. Top alternatives: ${swapNote}.`,
      actions: [
        { label: "Review Approvals", kind: "alerts" },
        { label: "Run Live AI Scan", kind: "scan" },
      ],
    };
  }

  if (/^(hi|hello|hey|yo|sup|good morning|good afternoon|good evening|help|what can you do)[!.?\s]*$/i.test(prompt.trim())) {
    const firstName = vault.displayName.trim().split(" ")[0] || "there";
    return {
      text: [
        `Hey ${firstName}! I'm Bob, your PayEven assistant. Here's what I can do for you:`,
        `• Live crypto prices & market cap (e.g. "What's the price of Bitcoin?" or "Check SOL")`,
        `• Cloud price triggers (e.g. "When Bitcoin hits $45,000, buy $50 of BTC")`,
        `• Prepaid cards & free-trial protection (audit idle plans, draft new cards)`,
        `• Bills, crew payouts & utilities (check coverage or draft recurring bills)`,
        `• Vault & profile checks (balances, scheduled bills, or today's date)`,
      ].join("\n"),
      actions: cards.length === 0
        ? [{ label: "Create a card", kind: "cards" }, { label: "Open Bills", kind: "bills" }]
        : [{ label: "Run AI Scan", kind: "scan" }],
    };
  }

  return {
    text: `Bob here — your vault holds ${formatNgn(totalTreasury)} total (${formatNgn(vault.mainBalanceNgn)} available · ${formatNgn(reservedBills)} scheduled bills · ${formatNgn(allocated)} on ${cards.length} prepaid cards · ${formatNgn(vault.yieldBalanceNgn)} in simulated ${vault.yieldApy}% APY Testnet yield). You have ${pending.length} pending approval${pending.length === 1 ? "" : "s"}. Ask me to check a bill, draft a payment or card, or audit idle spend.`,
    actions: [
      { label: "Run AI Scan", kind: "scan" },
      ...(pending.length > 0 ? [{ label: "Open Approvals", kind: "alerts" as const }] : []),
      { label: "Open Budget & Yield", kind: "yield" },
    ],
  };
}

/**
 * Optional Gemini adapter when GEMINI_API_KEY is configured in the server environment.
 */
async function tryGeminiBobReply(
  prompt: string,
  snapshot: DashboardSnapshot,
  timezone?: string,
  userProfile?: BobUserProfile
): Promise<BobChatReply | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
  const requestId = `bob_gem_${crypto.randomBytes(4).toString("hex")}`;
  const contextJson = buildRedactedVaultContext(snapshot, timezone, userProfile);

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: {
            parts: [
              {
                text: "You are Bob, the PayEven treasury assistant. Be concise, natural, and grounded ONLY in the provided redacted vault JSON. Never invent balances, bills, or paid transactions. Never describe prepaid debit cards as credit cards.",
              },
            ],
          },
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: `Vault context:\n${contextJson}\n\nUser message: ${prompt}`,
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.35,
            maxOutputTokens: 320,
          },
        }),
        signal: AbortSignal.timeout(15_000),
      }
    );

    if (!res.ok) {
      console.warn(`[Bob Gemini] request=${requestId} status=${res.status}`);
      return null;
    }

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!text) return null;

    const pendingCount = snapshot.proposals.filter(
      (p) => p.status === "PENDING_APPROVAL"
    ).length;

    return {
      text,
      actions: [
        ...(pendingCount > 0
          ? [{ label: `Review ${pendingCount} Approval${pendingCount === 1 ? "" : "s"}`, kind: "alerts" as const }]
          : []),
        { label: "Run AI Scan", kind: "scan" },
      ],
    };
  } catch (err) {
    console.warn(
      `[Bob Gemini] request=${requestId} fallback:`,
      err instanceof Error ? err.message : "unknown error"
    );
    return null;
  }
}

function extractCoinGeckoQuery(prompt: string): string | null {
  const trimmed = prompt.trim();
  // Match pasted Solana SPL mint address (32-44 base58 chars)
  const mintMatch = trimmed.match(/\b([1-9A-HJ-NP-Za-km-z]{32,44})\b/);
  if (
    mintMatch &&
    /(price|token|coin|check|lookup|look up|coingecko|liquidity|market|tell me|what is|info|about)/i.test(trimmed)
  ) {
    return mintMatch[1];
  }

  // Match explicit token/coin price or info queries (very forgiving of natural phrasing)
  const patterns = [
    /(?:price|worth|value|market cap|liquidity|volume|stats|info)\s+(?:of|for)?\s*\$?([a-z0-9-]{2,24})/i,
    /(?:how much is|what(?:'s| is)(?: the)?(?: price of)?|check|lookup|look up|coingecko)\s+\$?([a-z0-9-]{2,24})/i,
    /\b\$?(btc|bitcoin|eth|ethereum|sol|solana|xlm|stellar|pol|polygon|ton|sui|bonk|jup|wif|pyth|usdc)\b/i,
  ];

  // If the message mentions a known coin and isn't about vault cards/bills/date
  const knownCoinOnly = trimmed.match(
    /\b\$?(btc|bitcoin|eth|ethereum|sol|solana|xlm|stellar|pol|polygon|ton|sui|bonk|jup|wif|pyth|usdc)\b/i
  );
  if (
    knownCoinOnly &&
    !/(card|bill|subscription|trial|yield|vault|faucet|wallet address)/i.test(trimmed)
  ) {
    return knownCoinOnly[1].replace(/^\$/, "").trim();
  }

  for (const re of patterns.slice(0, 2)) {
    const m = trimmed.match(re);
    if (m?.[1]) {
      const candidate = m[1].replace(/^\$/, "").trim();
      if (!/^(my|the|a|an|this|that|bill|card|vault|balance|date|time|name|email|today|it)$/i.test(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

function formatCompactUsd(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return "N/A";
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  return `$${val.toFixed(2)}`;
}

function normalizeSymbol(raw: string): string {
  const k = raw.trim().toLowerCase();
  const map: Record<string, string> = {
    bitcoin: "BTC",
    btc: "BTC",
    ethereum: "ETH",
    eth: "ETH",
    solana: "SOL",
    sol: "SOL",
    stellar: "XLM",
    xlm: "XLM",
    polygon: "POL",
    pol: "POL",
    ton: "TON",
    sui: "SUI",
    bonk: "BONK",
    jup: "JUP",
    wif: "WIF",
    usdc: "USDC",
  };
  return map[k] || raw.trim().toUpperCase();
}

function parsePriceTriggerPrompt(prompt: string): {
  side: "BUY" | "SELL";
  assetSymbol: string;
  direction: "BELOW" | "ABOVE";
  targetPriceUsd: number;
  amountUsd: number;
} | null {
  // Supports BOTH orders:
  // "When Bitcoin hits $46,000, buy $50 of Bitcoin"
  // "Buy $50 of ETH if it drops to 2000"
  // "Once SOL reaches 80, sell $30"
  const condMatch = prompt.match(
    /(?:when|once|if)\s+(?:it|the price|\$?(?:btc|bitcoin|eth|ethereum|sol|solana|xlm|stellar|pol|polygon|ton|sui|bonk|jup|wif))\s+(hits|reaches|drops to|drops below|falls to|falls below|goes to|goes below|rises to|rises above|goes above|is below|is above|at)\s+\$?([0-9,]+(?:\.[0-9]+)?)/i
  );
  const actMatch = prompt.match(
    /\b(buy|sell)\s+\$?([0-9,]+(?:\.[0-9]+)?)\s*(?:dollars?|usd)?\s*(?:worth\s+of\s+|of\s+)?\$?(btc|bitcoin|eth|ethereum|sol|solana|xlm|stellar|pol|polygon|ton|sui|bonk|jup|wif)?/i
  );
  const anyCoin = prompt.match(
    /\b\$?(btc|bitcoin|eth|ethereum|sol|solana|xlm|stellar|pol|polygon|ton|sui|bonk|jup|wif)\b/i
  );
  if (!condMatch || !actMatch || !anyCoin) return null;

  const assetSymbol = normalizeSymbol(actMatch[3] || anyCoin[1]);
  const verb = condMatch[1].toLowerCase();
  const targetPriceUsd = Number(condMatch[2].replace(/,/g, ""));
  const side = actMatch[1].toUpperCase() as "BUY" | "SELL";
  const amountUsd = Number(actMatch[2].replace(/,/g, ""));
  if (!Number.isFinite(targetPriceUsd) || targetPriceUsd <= 0) return null;
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) return null;

  const direction: "BELOW" | "ABOVE" =
    verb.includes("below") || verb.includes("drops") || verb.includes("falls") || (side === "BUY" && !verb.includes("above") && !verb.includes("rises"))
      ? "BELOW"
      : "ABOVE";

  return { side, assetSymbol, direction, targetPriceUsd, amountUsd };
}

export async function buildBobReplyAsync(
  prompt: string,
  snapshot: DashboardSnapshot,
  timezone?: string,
  userProfile?: BobUserProfile,
  priceTriggers?: PriceTriggerService
): Promise<BobChatReply> {
  // Always run structured draft detection and exact clock queries locally first
  const draft = draftBobRequest(prompt);
  if (draft) return draft;

  // Autonomous CoinGecko Price-Trigger Rules ("When BTC hits $46,000, buy $50 of BTC")
  if (priceTriggers) {
    const triggerReq = parsePriceTriggerPrompt(prompt);
    if (triggerReq) {
      const { rule, livePriceUsd } = await priceTriggers.createRule(
        snapshot.vault.id,
        triggerReq
      );
      const liveText =
        livePriceUsd !== null
          ? `$${livePriceUsd.toLocaleString("en-US", { maximumFractionDigits: 4 })}`
          : "checking";
      return {
        text: [
          `Saved cloud price rule (${rule.id}): ${rule.side} $${rule.amountUsd} of ${rule.assetSymbol} when ${rule.assetSymbol} is ${rule.direction === "BELOW" ? "≤" : "≥"} $${rule.targetPriceUsd.toLocaleString("en-US")}.`,
          `Live mainnet price right now: ${liveText} · Status: ${rule.status === "TRIGGERED" ? "TRIGGERED (condition met now — ready for your approval)" : "ACTIVE (Bob is watching CoinGecko every 60s in the cloud)"}.`,
          `Market data by CoinGecko (https://www.coingecko.com).`,
        ].join("\n"),
        actions: [],
      };
    }

    if (/(my price rules|my triggers|list triggers|check triggers|active rules)/i.test(prompt)) {
      await priceTriggers.evaluateActiveRules(snapshot.vault.id);
      const rules = priceTriggers.listRules(snapshot.vault.id);
      if (rules.length === 0) {
        return {
          text: `You have no active price-trigger rules yet. Try telling me: "When Bitcoin hits $45,000, buy $50 of Bitcoin" or "If Solana hits $80, buy $25 of SOL".`,
          actions: [],
        };
      }
      const lines = rules.slice(0, 6).map(
        (r) =>
          `• [${r.status}] ${r.side} $${r.amountUsd} ${r.assetSymbol} when ${r.direction === "BELOW" ? "≤" : "≥"} $${r.targetPriceUsd.toLocaleString("en-US")}${r.lastCheckedPriceUsd ? ` (last CoinGecko: $${r.lastCheckedPriceUsd.toLocaleString("en-US")})` : ""}`
      );
      return {
        text: `Your Bob cloud price rules (${rules.length}):\n${lines.join("\n")}\nMarket data by CoinGecko (https://www.coingecko.com).`,
        actions: [],
      };
    }
  }

  // Multi-chain yield projection helper ("how much will $10 make in 12 months")
  const yieldProjMatch = prompt.match(/(?:yield|profit|earn|make|grow).*?\$?([0-9,]+(?:\.[0-9]+)?)/i);
  if (yieldProjMatch && /(yield|apy|12 months|1 year|profit|idle)/i.test(prompt)) {
    const principal = Number(yieldProjMatch[1].replace(/,/g, ""));
    if (Number.isFinite(principal) && principal > 0) {
      const apy = snapshot.vault.yieldApy;
      const annualGain = Number(((principal * apy) / 100).toFixed(2));
      const monthlyGain = Number((annualGain / 12).toFixed(2));
      const totalAfter12m = Number((principal + annualGain).toFixed(2));
      return {
        text: `Multi-chain simulated yield (${apy}% APY across Stellar, EVM, Solana, TON & Sui):\n• Starting idle budget: $${principal.toLocaleString("en-US")}\n• Est. monthly return: ~$${monthlyGain}/mo\n• Est. 12-month total: $${totalAfter12m.toLocaleString("en-US")} (+$${annualGain} simulated profit)`,
        actions: [{ label: "Open Budget & Yield", kind: "yield" }],
      };
    }
  }

  // Buy / sell / pay draft assistant (always approval-gated — never executes silently)
  const tradeMatch = prompt.match(/\b(buy|sell|swap)\s+\$?([0-9,.]+)?\s*(?:worth\s+of\s+|of\s+)?\$?(btc|bitcoin|eth|ethereum|sol|solana|xlm|stellar|pol|polygon|ton|sui|bonk|jup|usdc)\b/i);
  if (tradeMatch) {
    const side = tradeMatch[1].toUpperCase();
    const amount = tradeMatch[2] ? `$${tradeMatch[2]}` : "your chosen amount";
    const asset = tradeMatch[3].toUpperCase();
    const intel = await lookupCoinGeckoToken(asset);
    const priceNote =
      intel.priceUsd !== null
        ? `Live mainnet reference: $${intel.priceUsd.toLocaleString("en-US", { maximumFractionDigits: 4 })} (${intel.attribution}).`
        : "Live mainnet reference unavailable.";
    return {
      text: `Drafted ${side} order: ${amount} of ${intel.name} (${intel.symbol}).\n${priceNote}\nReview and confirm the destination network and amount in your Wallet before signing — Bob never executes trades without your approval.`,
      actions: [],
    };
  }

  // Live CoinGecko token intelligence directly inside Bob chat
  const coinQuery = extractCoinGeckoQuery(prompt);
  if (coinQuery) {
    const intel = await lookupCoinGeckoToken(coinQuery);
    const priceStr =
      intel.priceUsd === null
        ? "Unavailable"
        : `$${intel.priceUsd < 0.01 ? intel.priceUsd.toPrecision(4) : intel.priceUsd.toLocaleString("en-US", { maximumFractionDigits: 4 })}`;
    const changeStr =
      intel.change24hPct === null
        ? "N/A"
        : `${intel.change24hPct >= 0 ? "+" : ""}${intel.change24hPct.toFixed(2)}%`;

    return {
      text: `${intel.name} (${intel.symbol}) · ${priceStr}\nMarket cap: ${formatCompactUsd(intel.marketCapUsd)}`,
      actions: [],
    };
  }

  const q = prompt.toLowerCase();
  if (
    q.includes("today's date") ||
    q.includes("todays date") ||
    q.includes("what date") ||
    q.includes("what day is") ||
    q.includes("what time")
  ) {
    return buildBobReply(prompt, snapshot, timezone, userProfile);
  }

  const aiReply =
    (await tryOpenAiBobReply(prompt, snapshot, timezone, userProfile)) ||
    (await tryGeminiBobReply(prompt, snapshot, timezone, userProfile));
  if (aiReply) return aiReply;

  return buildBobReply(prompt, snapshot, timezone, userProfile);
}
