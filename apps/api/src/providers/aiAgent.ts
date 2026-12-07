import {
  formatNgn,
  type CheaperAlternative,
  type TaskRecipient,
  type TaskType,
  type VirtualSubCard,
} from "@payfair/shared";

export interface AgentScanRecommendation {
  cardId: string;
  actionType: "FREEZE_AND_SWEEP" | "SWEEP_TO_YIELD" | "FREEZE_CARD";
  title: string;
  reasoning: string;
  amountNgn: number;
  projectedAnnualYieldNgn: number;
  isFreeTrialAlert?: boolean;
  cheaperAlternative?: CheaperAlternative | null;
}

export function suggestCheaperAlternative(
  linkedService: string,
  monthlyBudgetNgn: number
): CheaperAlternative | null {
  const s = linkedService.toLowerCase();
  if (s.includes("spotify")) {
    return {
      name: "Spotify Student / Audiomack Free",
      monthlyPriceNgn: 900,
      annualSavingsNgn: Math.max(0, (monthlyBudgetNgn - 900) * 12),
      note: "Saves over 60% per month with offline playlists.",
    };
  }
  if (s.includes("adobe") || s.includes("creative")) {
    return {
      name: "Figma Starter + Photopea Web",
      monthlyPriceNgn: 0,
      annualSavingsNgn: monthlyBudgetNgn * 12,
      note: "Zero-cost browser design & photo editing alternative.",
    };
  }
  if (s.includes("instagram")) {
    return {
      name: "Organic Reels + Meta Business Suite Free",
      monthlyPriceNgn: 0,
      annualSavingsNgn: monthlyBudgetNgn * 12,
      note: "Schedule posts and track reach without paid boost drain.",
    };
  }
  if (s.includes("twitter") || s.includes("x")) {
    return {
      name: "X Basic Tier",
      monthlyPriceNgn: 4200,
      annualSavingsNgn: Math.max(0, (monthlyBudgetNgn - 4200) * 12),
      note: "Keeps editing and longer posts at one-third the cost.",
    };
  }
  if (s.includes("netflix") || s.includes("prime")) {
    return {
      name: "Mobile-Only Plan",
      monthlyPriceNgn: 2200,
      annualSavingsNgn: Math.max(0, (monthlyBudgetNgn - 2200) * 12),
      note: "Cuts streaming spend by more than half.",
    };
  }
  if (monthlyBudgetNgn >= 4000) {
    const cheaper = Math.round(monthlyBudgetNgn * 0.4);
    return {
      name: `${linkedService} Lite / Free Tier`,
      monthlyPriceNgn: cheaper,
      annualSavingsNgn: (monthlyBudgetNgn - cheaper) * 12,
      note: "Switch to a lower tier or free alternative until usage returns.",
    };
  }
  return null;
}

export interface ParsedBatchResult {
  recipients: TaskRecipient[];
  warnings: string[];
  summary: string;
  providerUsed: string;
}

export class AIAgentProvider {
  public readonly name: string;
  private readonly geminiKey: string | undefined;

  constructor() {
    this.geminiKey = process.env.GEMINI_API_KEY;
    this.name = this.geminiKey
      ? "gemini-2.0-flash (with deterministic fallback)"
      : "payfair-deterministic-agent-v1 (Gemini-ready)";
  }

  /**
   * Evaluates connected app activity + idle sub-card balances and generates
   * concrete freeze & yield-sweep recommendations.
   */
  public async analyzeCardsForWasteAndIdleYield(
    cards: VirtualSubCard[],
    yieldApy: number
  ): Promise<AgentScanRecommendation[]> {
    const recommendations: AgentScanRecommendation[] = [];

    for (const card of cards) {
      if (card.status === "FROZEN") continue;

      const isFreeTrialEnding =
        card.isFreeTrial &&
        card.trialDaysRemaining !== null &&
        card.trialDaysRemaining <= 2;

      const isInactive =
        card.activity.connected &&
        card.activity.daysInactive >= card.inactivityThresholdDays;

      const isSubscription = card.category === "SUBSCRIPTION";
      const sweepAmount = Math.max(0, card.allocatedBalanceNgn);
      const projectedAnnualYieldNgn = Math.round(
        (sweepAmount * yieldApy) / 100
      );
      const cheaperAlt = suggestCheaperAlternative(
        card.linkedService,
        card.monthlyBudgetNgn
      );

      if (isFreeTrialEnding) {
        const trialLabel = `${card.trialDaysTotal ?? 7}-day free trial`;
        const altSuffix = cheaperAlt
          ? ` Cheaper alternative: ${cheaperAlt.name} (saves ${formatNgn(cheaperAlt.annualSavingsNgn)}/yr).`
          : "";
        recommendations.push({
          cardId: card.id,
          actionType: sweepAmount > 0 ? "FREEZE_AND_SWEEP" : "FREEZE_CARD",
          title: `Cancel ${card.label} ${trialLabel} before ${formatNgn(card.monthlyBudgetNgn)} debits`,
          reasoning: `Free-trial alert: ${card.linkedService} ${trialLabel} ends in ${card.trialDaysRemaining === 0 ? "hours" : `${card.trialDaysRemaining} day(s)`} and will auto-charge ${formatNgn(card.monthlyBudgetNgn)} on ${card.nextBillingDate}. Cancel now to block the debit.${altSuffix}`,
          amountNgn: sweepAmount > 0 ? sweepAmount : card.monthlyBudgetNgn,
          projectedAnnualYieldNgn,
          isFreeTrialAlert: true,
          cheaperAlternative: cheaperAlt,
        });
      } else if (isSubscription && isInactive) {
        const shouldSweep = card.autoSweepEnabled && sweepAmount > 0;
        const altSuffix = cheaperAlt
          ? ` Cheaper alternative: ${cheaperAlt.name} (${formatNgn(cheaperAlt.monthlyPriceNgn)}/mo, saves ${formatNgn(cheaperAlt.annualSavingsNgn)}/yr).`
          : "";
        const baseReason = `${card.linkedService} has had zero activity for ${card.activity.daysInactive} days (limit ${card.inactivityThresholdDays}d) while ${formatNgn(card.monthlyBudgetNgn)}/mo renews on ${card.nextBillingDate}. Freezing card •••• ${card.last4} stops waste${
          shouldSweep
            ? ` and sweeps ${formatNgn(sweepAmount)} to Stellar Yield (+${formatNgn(projectedAnnualYieldNgn)}/yr).`
            : "."
        }${altSuffix}`;

        const enhancedReason = await this.tryEnhanceReasoningWithGemini(
          card,
          baseReason
        );

        recommendations.push({
          cardId: card.id,
          actionType: shouldSweep ? "FREEZE_AND_SWEEP" : "FREEZE_CARD",
          title: shouldSweep
            ? `Cancel ${card.label} & sweep ${formatNgn(sweepAmount)} to Yield`
            : `Cancel inactive ${card.label} plan`,
          reasoning: enhancedReason,
          amountNgn: shouldSweep ? sweepAmount : card.monthlyBudgetNgn,
          projectedAnnualYieldNgn,
          isFreeTrialAlert: false,
          cheaperAlternative: cheaperAlt,
        });
      } else if (
        !isSubscription &&
        card.autoSweepEnabled &&
        card.activity.daysInactive >= card.inactivityThresholdDays &&
        sweepAmount >= 5000
      ) {
        recommendations.push({
          cardId: card.id,
          actionType: "SWEEP_TO_YIELD",
          title: `Sweep idle ${card.label} budget (${formatNgn(sweepAmount)}) to Yield`,
          reasoning: `${formatNgn(sweepAmount)} has sat untouched on ${card.label} (•••• ${card.last4}) for ${card.activity.daysInactive} days. Moving it to the Stellar Yield Vault earns an estimated ${formatNgn(projectedAnnualYieldNgn)}/yr while keeping the card slot ready.`,
          amountNgn: sweepAmount,
          projectedAnnualYieldNgn,
        });
      }
    }

    return recommendations;
  }

  /**
   * Parses messy pasted candidate/payroll lists (e.g., JAMB batch lists with names,
   * phone numbers, bank accounts, optional amounts) into clean validated recipients.
   */
  public async parseRawBatchList(
    rawText: string,
    taskType: TaskType,
    defaultAmountNgn: number
  ): Promise<ParsedBatchResult> {
    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith("#"));

    const recipients: TaskRecipient[] = [];
    const warnings: string[] = [];
    const seenIdentifiers = new Set<string>();

    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      // Support comma, pipe, dash, or tab delimited lines
      const parts = line
        .split(/[,|\t]+/)
        .map((p) => p.trim())
        .filter(Boolean);

      if (parts.length === 0) continue;

      const name = parts[0].replace(/^\d+[.)]\s*/, "").trim();
      const phoneOrAcctMatch = line.match(/(?:\+?234|0)[789]\d{9}|\b\d{10}\b/);
      const stellarMatch = line.match(/\bG[A-Z2-7]{55}\b/);
      const amountMatch = line.match(/(?:₦|NGN\s*)?(\d{4,8})(?:\s*(?:ngn|naira))?/i);

      const identifier =
        parts[1] ||
        phoneOrAcctMatch?.[0] ||
        `ID-${String(idx + 1).padStart(3, "0")}`;

      let amountNgn = defaultAmountNgn;
      if (parts[2]) {
        const cleaned = Number(parts[2].replace(/[^\d.]/g, ""));
        if (Number.isFinite(cleaned) && cleaned >= 500) {
          amountNgn = cleaned;
        }
      } else if (amountMatch && amountMatch[1] !== identifier) {
        const parsed = Number(amountMatch[1]);
        if (Number.isFinite(parsed) && parsed >= 500 && parsed < 50_000_000) {
          amountNgn = parsed;
        }
      }

      const normalizedId = identifier.toLowerCase();
      if (seenIdentifiers.has(normalizedId)) {
        warnings.push(
          `Line ${idx + 1}: Skipped duplicate identifier "${identifier}" for ${name}.`
        );
        continue;
      }
      seenIdentifiers.add(normalizedId);

      recipients.push({
        name: name || `Recipient ${idx + 1}`,
        identifier,
        stellarAddress: stellarMatch?.[0],
        amountNgn,
        note:
          parts[3] ||
          (taskType === "BATCH_REGISTRATION"
            ? "JAMB UTME e-PIN + Registration"
            : taskType === "PEOPLE_PAYOUT"
              ? "Scheduled payout"
              : "Utility bill"),
      });
    }

    const total = recipients.reduce((acc, r) => acc + r.amountNgn, 0);
    return {
      recipients,
      warnings,
      summary: `AI parsed ${recipients.length} valid recipient${recipients.length === 1 ? "" : "s"} totaling ${formatNgn(total)}${
        warnings.length > 0 ? ` (${warnings.length} duplicate/format warning)` : " with zero errors"
      }.`,
      providerUsed: this.name,
    };
  }

  private async tryEnhanceReasoningWithGemini(
    card: VirtualSubCard,
    fallbackReason: string
  ): Promise<string> {
    if (!this.geminiKey) return fallbackReason;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4500);
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(this.geminiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    text: `You are PayFair, a concise Nigerian fintech AI treasury guard. Rewrite this alert in 2 crisp, human sentences (max 38 words, no markdown, no emojis): "${fallbackReason}" (Card: ${card.label}, Service: ${card.linkedService}).`,
                  },
                ],
              },
            ],
          }),
        }
      );
      clearTimeout(timeout);
      if (!res.ok) return fallbackReason;
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      return text && text.length > 12 ? text : fallbackReason;
    } catch {
      return fallbackReason;
    }
  }
}
