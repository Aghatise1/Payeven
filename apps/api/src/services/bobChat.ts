import { formatNgn, MAX_SUB_CARDS, type BobChatReply, type DashboardSnapshot } from "@payfair/shared";
import { draftBobRequest } from "./bobDraft.js";

export function buildBobReply(
  prompt: string,
  snapshot: DashboardSnapshot
): BobChatReply {
  const draft = draftBobRequest(prompt);
  if (draft) return draft;
  const q = prompt.toLowerCase();
  const { vault, cards, tasks, proposals } = snapshot;
  const pending = proposals.filter((p) => p.status === "PENDING_APPROVAL");
  const trials = cards.filter((c) => c.isFreeTrial && c.status !== "FROZEN");
  const idleCards = cards.filter(
    (c) => c.status !== "FROZEN" && c.activity.daysInactive >= c.inactivityThresholdDays
  );
  const allocated = cards.reduce((s, c) => s + c.allocatedBalanceNgn, 0);
  const totalTreasury = vault.mainBalanceNgn + vault.yieldBalanceNgn + allocated;

  if (q.includes("scan") || q.includes("audit") || q.includes("risky")) {
    return {
      text: `I checked all ${cards.length} virtual cards against their inactivity limits. Right now ${pending.length} alert${pending.length === 1 ? " is" : "s are"} queued for approval and ${idleCards.length} card${idleCards.length === 1 ? " looks" : "s look"} idle. Run a fresh live scan below or jump straight to Approvals.`,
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
        text: `You have no unguarded active free trials right now. Whenever you create a free-trial card, I automatically watch its countdown and queue a freeze before renewal.`,
        actions: [{ label: "Open Card Deck", kind: "cards" }],
      };
    }
    const list = trials
      .map(
        (c) =>
          `${c.linkedService} (•••• ${c.last4}, ${c.trialDaysRemaining ?? 2}d left, ${formatNgn(c.monthlyBudgetNgn)}/mo)`
      )
      .join("; ");
    return {
      text: `Active free trials on watch: ${list}. Approve the pending guard proposal to freeze before billing and sweep the held funds into Stellar Yield.`,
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
      text: `Your Stellar Yield Vault holds ${formatNgn(vault.yieldBalanceNgn)} with a simulated ${vault.yieldApy}% APY (est. +${formatNgn(vault.estimatedAnnualYieldNgn)}/yr) on ${snapshot.systemMeta.stellarNetwork}. Combined with ${formatNgn(vault.totalSavedNgn)} already saved from canceled waste, your vault address ${vault.yieldVaultPublicKey.slice(0, 6)}...${vault.yieldVaultPublicKey.slice(-5)} is the Testnet destination for sweeps.`,
      actions: [
        { label: "Open Yield & Budgets", kind: "yield" },
        { label: "Add ₦100,000 to Vault", kind: "topup" },
      ],
    };
  }

  if (q.includes("add") || q.includes("top up") || q.includes("fund")) {
    return {
      text: `Your Main Vault currently holds ${formatNgn(vault.mainBalanceNgn)}. Click below to credit +₦100,000 immediately to your demo vault.`,
      actions: [{ label: "Add ₦100,000 Now", kind: "topup" }],
    };
  }

  if (q.includes("bill") || q.includes("payout") || q.includes("schedule") || q.includes("turbo")) {
    const billsSum = tasks.reduce((s, t) => s + t.totalAmountNgn, 0);
    const modeNote =
      vault.autonomyMode === "TURBO"
        ? "Signed Turbo Mode is active — eligible bills can run without a separate approval."
        : "Ask-First Mode is active — running a bill queues it under Approvals until you confirm.";
    return {
      text: `You have ${tasks.length} bill batch${tasks.length === 1 ? "" : "es"} totaling ${formatNgn(billsSum)} (${tasks.map((t) => t.title).join(", ") || "none yet"}). ${modeNote}`,
      actions: [{ label: "Open Bills Studio", kind: "bills" }],
    };
  }

  if (q.includes("card") || q.includes("budget") || q.includes("slot") || q.includes("frozen")) {
    const activeCount = cards.filter((c) => c.status !== "FROZEN").length;
    const topCard = [...cards].sort((a, b) => b.monthlyBudgetNgn - a.monthlyBudgetNgn)[0];
    return {
      text: `You're using ${cards.length} of ${MAX_SUB_CARDS} card slots (${activeCount} active, ${cards.length - activeCount} frozen) with ${formatNgn(allocated)} allocated. ${topCard ? `Highest monthly cap: ${topCard.linkedService} at ${formatNgn(topCard.monthlyBudgetNgn)}/mo.` : ""}`,
      actions: [{ label: "Open Virtual Cards", kind: "cards" }],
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
      text: `Idle & savings scan: ${pending.length} pending alert${pending.length === 1 ? "" : "s"} and ${idleCards.length} idle service${idleCards.length === 1 ? "" : "s"}. Top cheaper swaps: ${swapNote}.`,
      actions: [
        { label: "Review Approvals", kind: "alerts" },
        { label: "Run Live AI Scan", kind: "scan" },
      ],
    };
  }

  // Default smart treasury brief tailored to active agent
  const agentName = "Bob";
  return {
    text: `${agentName} here — your treasury stands at ${formatNgn(totalTreasury)} (${formatNgn(vault.mainBalanceNgn)} Main Vault · ${formatNgn(vault.yieldBalanceNgn)} Stellar Yield at ${vault.yieldApy}% APY · ${formatNgn(allocated)} on ${cards.length} cards). You have ${pending.length} pending approval${pending.length === 1 ? "" : "s"} and ${tasks.length} scheduled bill${tasks.length === 1 ? "" : "s"}. What should I execute for you?`,
    actions: [
      { label: "Run AI Scan", kind: "scan" },
      ...(pending.length > 0 ? [{ label: "Open Approvals", kind: "alerts" as const }] : []),
      { label: "Open Yield", kind: "yield" },
    ],
  };
}
