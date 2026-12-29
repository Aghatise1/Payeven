import { parseAddressPayments, projectCashFlow } from "./bobStellarRequests.js";
import { calculateSplit, parseSplit, startReservePlan, reviseShares } from "./bobSplit.js";
import type { BobChatReply, PayoutDraft, ProjectRecord } from "@payfair/shared";
import {
  ProjectFinanceService,
  type PendingProjectRequest,
} from "./projectFinanceService.js";
import {
  DEFAULT_BASE_FEE_STROOPS,
  assertSupportedSettlementAsset,
  calculatePercentageStroops,
  formatStroopsToXlm,
  parseStroopsString,
  parseXlmToStroops,
  validateStellarRecipientAddress,
} from "./stellarFinanceEngine.js";

const ASSET_TOKEN = "(xlm|stellar|eth|btc|usdc|usdt|sol|bnb|matic|ton|sui|ngn|naira)";
const AMOUNT_TOKEN = "(-?\\d+(?:,\\d{3})*(?:\\.\\d+)?)";
const PENDING_REQUEST_TTL_MS = 10 * 60 * 1000; // 10 minutes

type ProjectResolution =
  | { status: "resolved"; project: ProjectRecord }
  | { status: "none" }
  | { status: "ambiguous"; projects: ProjectRecord[] };

interface ParsedRecipientRequest {
  name: string;
  amountRaw: string;
  assetRaw: string;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripExecutionGuard(raw: string): string {
  return raw
    .replace(
      /(?:[.!?,;\s]+)\b(?:do\s+not\s+send|don't\s+send|dont\s+send|without\s+sending|no\s+sending|review\s+only|do\s+not\s+execute|don't\s+execute|do\s+not\s+broadcast|don't\s+broadcast)\b.*$/i,
      ""
    )
    .replace(/[.!?]+$/, "")
    .trim();
}

function stripProjectQualifier(raw: string, projectName: string): string {
  const escaped = escapeRegExp(projectName);
  return raw
    .replace(new RegExp(`^(?:for|in|on|under|from)\\s+(?:the\\s+)?(?:project\\s+)?["“]?${escaped}["”]?\\s*[,:-]?\\s*`, "i"), "")
    .replace(new RegExp(`\\s+(?:from|for|in|on|under)\\s+(?:the\\s+)?(?:project\\s+)?["“]?${escaped}["”]?\\s*$`, "i"), "")
    .replace(new RegExp(`^["“]?${escaped}["”]?\\s*:\\s*`, "i"), "")
    .trim();
}

function splitRecipientNames(raw: string): string[] {
  return stripExecutionGuard(raw)
    .split(/\s*(?:,|\band\b|&)\s*/i)
    .map((s) => s.trim().replace(/^(?:to|for)\s+/i, "").replace(/[.!?]+$/, "").trim())
    .filter(Boolean);
}

function formatAmbiguousProjectPrompt(projects: ProjectRecord[]): string {
  const names = projects.map((p) => p.name).join(", ");
  return `Which project do you mean? You have multiple projects: ${names}. Reply with the project name so I use the right budget and collaborator addresses.`;
}

function summarizeDraft(draft: PayoutDraft, prefix = "Prepared payout draft"): string {
  const lines = [
    `${prefix} for ${draft.projectName} (v${draft.version} · ${draft.status === "CANCELLED" ? "Cancelled" : "Not sent"}):`,
    ...draft.recipients.map(
      (r) =>
        `• ${r.name} (${r.stellarAddress.slice(0, 6)}…${r.stellarAddress.slice(-4)}): ${r.amountXlm} XLM${r.verified ? "" : " [unverified]"}`
    ),
    `Total: ${draft.totalXlm} XLM · Estimated network fee: ${draft.estimatedFeeXlm} XLM · ${
      draft.walletBalanceVerified ? "Spendable" : "Project allocation estimate"
    }: ${draft.spendableXlm} XLM.`,
  ];
  if (!draft.walletBalanceVerified) {
    lines.push("Live Stellar Testnet wallet balance is unavailable; approval is blocked until wallet availability is verified.");
  }
  if (draft.unverifiedRecipients.length > 0) {
    lines.push(`Confirmation required before approval: ${draft.unverifiedRecipients.join(", ")} (unverified Stellar address).`);
  }
  if (parseStroopsString(draft.shortfallStroops) > 0n) {
    lines.push(`Shortfall: ${draft.shortfallXlm} XLM (including network fee).`);
  } else {
    lines.push(`Remaining after draft: ${draft.remainingAfterXlm} XLM (after estimated fee).`);
  }
  lines.push("No payment has been sent or broadcast.");
  return lines.join("\n");
}

async function resolveTargetProject(
  projects: ProjectFinanceService,
  vaultId: string,
  threadId: string | undefined,
  message: string,
  temporaryChat: boolean
): Promise<ProjectResolution> {
  const all = await projects.listProjects(vaultId);
  if (all.length === 0) return { status: "none" };

  const lower = message.toLowerCase();
  const namedMatches = all
    .filter((p) => {
      const name = p.name.trim().toLowerCase();
      if (!name) return false;
      const re = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(name)}(?:$|[^a-z0-9])`, "i");
      return re.test(lower);
    })
    .sort((a, b) => b.name.length - a.name.length);

  if (namedMatches.length === 1) {
    return { status: "resolved", project: namedMatches[0] };
  }
  if (namedMatches.length > 1) {
    if (namedMatches[0].name.length > namedMatches[1].name.length) {
      return { status: "resolved", project: namedMatches[0] };
    }
    return { status: "ambiguous", projects: namedMatches };
  }

  // Only inherit active project context when NOT in Temporary Chat.
  if (!temporaryChat && threadId) {
    const ctx = await projects.getThreadContext(vaultId, threadId);
    if (ctx.activeProjectId) {
      const active = all.find((p) => p.id === ctx.activeProjectId);
      if (active) return { status: "resolved", project: active };
    }
  }

  if (all.length === 1) {
    return { status: "resolved", project: all[0] };
  }

  return { status: "ambiguous", projects: all };
}

function matchPendingProjectReply(
  rawReply: string,
  candidates: ProjectRecord[]
):
  | { status: "matched"; project: ProjectRecord }
  | { status: "ambiguous"; projects: ProjectRecord[] }
  | { status: "unrelated" } {
  const cleaned = rawReply
    .trim()
    .replace(/^(?:use|pick|choose|select|for|in|on|from|the|project)\s+/i, "")
    .replace(/\s+(?:project|one|please)[.!?]*$/i, "")
    .replace(/[.!?]+$/, "")
    .trim();

  if (!cleaned || cleaned.length < 2) return { status: "unrelated" };
  const lower = cleaned.toLowerCase();

  // 1. Exact full project name match
  const exact = candidates.filter((p) => p.name.trim().toLowerCase() === lower);
  if (exact.length === 1) return { status: "matched", project: exact[0] };

  // 2. Full project name contained inside the reply (e.g., "Use Wedding Shoot please")
  const containsFull = candidates
    .filter((p) => {
      const name = p.name.trim().toLowerCase();
      return new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(name)}(?:$|[^a-z0-9])`, "i").test(lower);
    })
    .sort((a, b) => b.name.length - a.name.length);
  if (containsFull.length === 1) return { status: "matched", project: containsFull[0] };
  if (containsFull.length > 1) {
    if (containsFull[0].name.length > containsFull[1].name.length) {
      return { status: "matched", project: containsFull[0] };
    }
    return { status: "ambiguous", projects: containsFull };
  }

  // 3. Short reply matches a distinct word/prefix inside candidate project names
  //    (e.g., "Wedding" -> "Wedding Shoot", or ambiguous if both "Wedding Shoot" & "Wedding Reception")
  if (!/[?]/.test(rawReply) && cleaned.split(/\s+/).length <= 4) {
    const partial = candidates.filter((p) =>
      new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(lower)}(?:$|[^a-z0-9])`, "i").test(p.name.toLowerCase())
    );
    if (partial.length === 1) return { status: "matched", project: partial[0] };
    if (partial.length > 1) return { status: "ambiguous", projects: partial };
  }

  return { status: "unrelated" };
}

function isNegatedPaymentOrDraft(message: string): boolean {
  const firstSentence = message.split(/[.!?]+/)[0]?.trim() ?? message;
  if (
    /^(?:please\s+)?(?:do\s+not|don't|dont|never|stop|avoid|cancel\s+any\s+idea\s+to|no\s+need\s+to)\s+(?:draft|prepare|create|set\s+up|make|pay|send|transfer|schedule|approve|execute|queue)\b/i.test(
      firstSentence
    )
  ) {
    return true;
  }
  if (
    /^(?:i\s+)?(?:do\s+not|don't|dont)\s+want\s+(?:you\s+)?to\s+(?:draft|prepare|create|pay|send|transfer|schedule|approve)\b/i.test(
      firstSentence
    )
  ) {
    return true;
  }
  return false;
}

function isHypotheticalPaymentQuestion(message: string): boolean {
  return /^(?:what\s+would\s+happen\s+if|what\s+if|suppose\s+i\s+(?:paid|pay|sent|send|drafted|draft)|if\s+i\s+(?:paid|pay|sent|send|drafted|draft)|would\s+i\s+have\s+enough\s+if)\b/i.test(
    message
  );
}

function isMonthlyBillOrNairaPrompt(message: string): boolean {
  if (/[₦$]/.test(message)) return true;
  if (/\b(?:ngn|naira)\b/i.test(message)) return true;
  if (/\b(?:monthly|weekly|recurring|subscription|spotify|netflix|dstv|airtime|electricity)\b/i.test(message)) {
    return true;
  }
  return false;
}

function parseNaturalPaymentInstructions(
  rawMessage: string,
  projectName?: string
): ParsedRecipientRequest[] | null {
  if (isMonthlyBillOrNairaPrompt(rawMessage)) return null;

  let cleaned = stripExecutionGuard(rawMessage);
  if (projectName) {
    cleaned = stripProjectQualifier(cleaned, projectName);
  }
  cleaned = cleaned.replace(/^please\s+/i, "").trim();

  const eachPatternA = cleaned.match(
    new RegExp(
      `^(?:draft|prepare|create|set\\s+up|pay|send|queue|schedule)\\s+${AMOUNT_TOKEN}\\s*${ASSET_TOKEN}\\s+each\\s+(?:for|to)\\s+(.+)$`,
      "i"
    )
  );
  if (eachPatternA) {
    const [, amountRaw, assetRaw, rawNames] = eachPatternA;
    const names = splitRecipientNames(rawNames);
    if (names.length > 0) {
      return names.map((name) => ({ name, amountRaw, assetRaw }));
    }
  }

  const eachPatternB = cleaned.match(
    new RegExp(
      `^(?:draft|prepare|create|set\\s+up|pay|send)\\s+(.+?)\\s+${AMOUNT_TOKEN}\\s*${ASSET_TOKEN}\\s+each$`,
      "i"
    )
  );
  if (eachPatternB) {
    const [, rawNames, amountRaw, assetRaw] = eachPatternB;
    const names = splitRecipientNames(rawNames);
    if (names.length > 0) {
      return names.map((name) => ({ name, amountRaw, assetRaw }));
    }
  }

  const withoutLeadVerb = cleaned
    .replace(/^(?:draft|prepare|create|set\s+up|make|split|allocate)\s+(?:a\s+)?(?:payout|payment|payments|transfer|transfers)?\s*(?:of\s+)?/i, "")
    .trim();

  const clauses = withoutLeadVerb
    .split(/\s*(?:,|;|\band\b|&)\s*/i)
    .map((c) => c.trim())
    .filter(Boolean);

  if (clauses.length === 0) return null;

  const parsed: ParsedRecipientRequest[] = [];
  const amtForNameRe = new RegExp(
    `^(?:(?:draft|prepare|pay|send|give)\\s+)?${AMOUNT_TOKEN}\\s*${ASSET_TOKEN}\\s+(?:for|to)\\s+([a-z][a-z\\s'-]{0,50})$`,
    "i"
  );
  const nameGetsAmtRe = new RegExp(
    `^([a-z][a-z\\s'-]{0,50}?)\\s+(?:gets|receives|is\\s+owed|should\\s+get|for|:|=)\\s*${AMOUNT_TOKEN}\\s*${ASSET_TOKEN}$`,
    "i"
  );
  const verbNameAmtRe = new RegExp(
    `^(?:draft|prepare|pay|send|give)\\s+([a-z][a-z\\s'-]{0,50}?)\\s+${AMOUNT_TOKEN}\\s*${ASSET_TOKEN}$`,
    "i"
  );

  for (const clause of clauses) {
    let m = clause.match(amtForNameRe);
    if (m) {
      parsed.push({ amountRaw: m[1].trim(), assetRaw: m[2].trim(), name: m[3].trim() });
      continue;
    }
    m = clause.match(nameGetsAmtRe);
    if (m) {
      parsed.push({ name: m[1].trim(), amountRaw: m[2].trim(), assetRaw: m[3].trim() });
      continue;
    }
    m = clause.match(verbNameAmtRe);
    if (m) {
      parsed.push({ name: m[1].trim(), amountRaw: m[2].trim(), assetRaw: m[3].trim() });
      continue;
    }
    if (/^(?:pay|send|draft|prepare|give)\b/i.test(cleaned)) {
      const bare = clause.match(new RegExp(`^([a-z][a-z\\s'-]{0,50}?)\\s+${AMOUNT_TOKEN}\\s*${ASSET_TOKEN}$`, "i"));
      if (bare) {
        parsed.push({ name: bare[1].trim(), amountRaw: bare[2].trim(), assetRaw: bare[3].trim() });
        continue;
      }
    }
    return null;
  }

  return parsed.length > 0 ? parsed : null;
}

async function executePayoutDraftForProject(params: {
  projects: ProjectFinanceService;
  vaultId: string;
  project: ProjectRecord;
  threadId?: string;
  temporaryChat: boolean;
  parsedRequests: ParsedRecipientRequest[];
}): Promise<BobChatReply> {
  const { projects, vaultId, project, threadId, temporaryChat, parsedRequests } = params;
  const names = parsedRequests.map((r) => r.name);
  const { resolved, unknown, ambiguous } = await projects.resolveCollaboratorsByNames(vaultId, project.id, names);
  if (unknown.length > 0) {
    return {
      text: `I couldn't find collaborator${unknown.length === 1 ? "" : "s"} in "${project.name}" for: ${unknown.join(", ")}. Add their Stellar address first.`,
      actions: [],
    };
  }
  if (ambiguous.length > 0) {
    return {
      text: `Multiple collaborators in "${project.name}" match: ${ambiguous.join(", ")}. Use their full name so I pick the right address.`,
      actions: [],
    };
  }
  try {
    const draft = await projects.createPayoutDraft(vaultId, {
      projectId: project.id,
      threadId: threadId ?? null,
      asset: "XLM",
      recipients: resolved.map((c, idx) => ({
        collaboratorId: c.id,
        name: c.name,
        stellarAddress: c.stellarAddress,
        amountXlm: parsedRequests[idx].amountRaw,
      })),
    });
    if (threadId) {
      await projects.setThreadContext(
        vaultId,
        threadId,
        { activeProjectId: project.id, activeDraftId: draft.id, pendingRequest: null },
        temporaryChat
      );
    }
    return {
      text: summarizeDraft(draft),
      actions: [{ kind: "review_project_draft", label: "Review payout draft", draftId: draft.id, draft }],
    };
  } catch (err) {
    return { text: err instanceof Error ? err.message : "Could not create payout draft.", actions: [] };
  }
}

async function executeSavingsDraftForProject(params: {
  projects: ProjectFinanceService;
  vaultId: string;
  project: ProjectRecord;
  percentRaw: string;
}): Promise<BobChatReply> {
  const { projects, vaultId, project, percentRaw } = params;
  const baseStroops = parseStroopsString(project.allocatedStroops);
  if (baseStroops <= 0n) {
    return {
      text: `"${project.name}" has 0 XLM allocated right now, so there is nothing to calculate a savings draft from.`,
      actions: [],
    };
  }
  const suggestedStroops = calculatePercentageStroops(baseStroops, percentRaw);
  const suggestedXlm = formatStroopsToXlm(suggestedStroops);
  await projects.recordAllocation(vaultId, project.id, {
    kind: "SAVINGS_DRAFT",
    amountXlm: suggestedXlm,
    note: `Suggested ${percentRaw}% savings allocation (unexecuted draft)`,
  });
  return {
    text: `Suggested savings draft for ${project.name}: ${suggestedXlm} XLM (${percentRaw}% of ${project.allocatedXlm} XLM). No transfer or reserve has been executed — approve this savings allocation separately if you want to earmark it.`,
    actions: [],
  };
}

async function executeHypotheticalForProject(params: {
  projects: ProjectFinanceService;
  vaultId: string;
  project: ProjectRecord;
  amountStroops: bigint;
}): Promise<BobChatReply> {
  const { projects, vaultId, project, amountStroops } = params;
  const { projectAvailableStroops } = await projects.getProjectAvailableAfterReservations(vaultId, project.id);
  const wallet = await projects.getTrustedWalletSpendable(vaultId);
  const effectiveSpendable =
    wallet.verified && wallet.spendableStroops !== null
      ? projectAvailableStroops < wallet.spendableStroops
        ? projectAvailableStroops
        : wallet.spendableStroops
      : projectAvailableStroops;
  const totalNeeded = amountStroops + DEFAULT_BASE_FEE_STROOPS;
  const impactLine =
    effectiveSpendable >= totalNeeded
      ? `you would have ${formatStroopsToXlm(effectiveSpendable - totalNeeded)} XLM remaining (from ${formatStroopsToXlm(effectiveSpendable)} XLM ${wallet.verified ? "spendable" : "project allocation estimate"}).`
      : `you would be short by ${formatStroopsToXlm(totalNeeded - effectiveSpendable)} XLM (available: ${formatStroopsToXlm(effectiveSpendable)} XLM).`;
  return {
    text: `Read-only estimate for ${project.name}: paying ${formatStroopsToXlm(amountStroops)} XLM plus ${formatStroopsToXlm(DEFAULT_BASE_FEE_STROOPS)} XLM estimated fee means ${impactLine} No draft or payment was created.`,
    actions: [],
  };
}

function buildPendingRequest(
  base: Omit<PendingProjectRequest, "createdAt" | "expiresAt">,
  nowMs = Date.now()
): PendingProjectRequest {
  return {
    ...base,
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + PENDING_REQUEST_TTL_MS).toISOString(),
  };
}

async function addressReview(projects: ProjectFinanceService, vaultId: string, threadId: string,
  projectId: string, payments: import("./bobStellarRequests.js").AddressPayment[]): Promise<BobChatReply> {
  try {
    if (projectId === "direct_" + vaultId && payments.length === 1) {
      const payment = payments[0];
      const stroops = parseXlmToStroops(payment.amountXlm).toString();
      const match = await projects.findDirectApproval(vaultId, payment.stellarAddress, stroops);
      const prior = match && await projects.getPayoutDraft(vaultId, match);
      if (prior && prior.status === "APPROVED_FOR_SIGNING" && prior.recipients.length === 1 &&
          prior.recipients[0].stellarAddress === payment.stellarAddress && prior.totalStroops === stroops) {
        if (prior.threadId === threadId) {
          await projects.setThreadContext(vaultId, threadId, {activeProjectId:projectId, activeDraftId:prior.id, pendingRequest:null});
        }
        return {
          text: "You already approved this transfer. Here’s the original review. No new draft created.",
          actions: [{kind:"review_project_draft", label:"View original transfer", draftId:prior.id, draft:prior}],
        };
      }
    }
    const draft = await projects.createAddressDraft(vaultId, projectId, threadId, payments);
    await projects.setThreadContext(vaultId, threadId, {activeProjectId: projectId, activeDraftId: draft.id, pendingRequest: null});
    return {
      text: projectId === "direct_" + vaultId
        ? "Direct transfer · Stellar Testnet\n" + draft.totalXlm + " XLM to " + draft.recipients[0].stellarAddress +
          "\nEstimated fee: " + draft.estimatedFeeXlm + " XLM. " +
          (!draft.walletBalanceVerified ? "Wallet balance unavailable. " : "") +
          "Nothing sent. Check the address below before approval. To reopen this review, ask “Show my draft”."
        : summarizeDraft(draft) + (draft.unverifiedRecipients.length ? "\nCheck the full addresses in Projects before confirming each destination." : ""),
      actions: [{kind:"review_project_draft", label:"Review payout draft", draftId:draft.id, draft}],
    };
  } catch (error) {
    return {text: error instanceof Error ? error.message : "Check Projects before retrying. Nothing sent.", actions: []};
  }
}

export async function handleBobProjectIntent(params: {
  projects: ProjectFinanceService;
  vaultId: string;
  threadId?: string;
  temporaryChat?: boolean;
  message: string;
  nowMs?: number;
  readWallet?: () => Promise<import("@payfair/shared").WalletReserveSnapshot | null>;
}): Promise<BobChatReply | null> {
  const { projects, vaultId, temporaryChat = false } = params;
  const nowMs = params.nowMs ?? Date.now();
  // Never read or write persisted thread context when Temporary Chat is enabled.
  const threadId = temporaryChat ? undefined : params.threadId;
  const message = params.message.trim().replace(/[‘’]/g, "'");

  const reply = (text: string): BobChatReply => ({ text, actions: [] });
  // Address-bearing requests stay local, including malformed batches.
  if (/\bS[A-Z2-7]{55}\b/i.test(message)) {
    if (threadId) await projects.setThreadContext(vaultId, threadId, {pendingRequest:null});
    return reply("I cannot store private keys. Use only public Stellar addresses starting with G.");
  }
  const bare = message.match(/^(?:to\s+)?(G[A-Z0-9]{20,})[.!]?$/i);
  const dollars = message.match(/^(?:send|pay|transfer)\s+\$\s*\d+(?:\.\d+)?(?:\s+to\s+(G[A-Z0-9]{20,}|(?:that|this) (?:wallet|address)))?[.!]?$/i);
  const pasted = bare?.[1] ?? (dollars?.[1]?.startsWith("G") ? dollars[1] : undefined);
  const dollarHelp = "A dollar amount needs a conversion rate. This Testnet transfer supports XLM only. Enter the exact XLM amount. Nothing sent.";
  if (pasted) {
    if (threadId) await projects.setThreadContext(vaultId, threadId, {pendingRequest:null});
    try { validateStellarRecipientAddress(pasted); }
    catch { return reply("That address is invalid. Paste a full Stellar public address starting with G."); }
    if (!threadId) return reply("Use a saved chat to prepare a transfer. Nothing sent.");
    await projects.setThreadContext(vaultId, threadId, {pendingRequest:buildPendingRequest({
      kind:"direct_address", destination:pasted, candidateProjectIds:[], originalMessage:message,
    },nowMs)});
    return reply("Recipient " + pasted.slice(0,7) + "…" + pasted.slice(-6) + " selected for 10 minutes in this chat. " +
      (dollars ? dollarHelp : "How much XLM? You can say “Send 20 XLM”."));
  }
  const follow = message.match(/^(?:(?:send|pay|transfer|draft)\s+)?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,7})?)\s*XLM(?:\s+to\s+(?:(?:this|that|the) (?:wallet|address|recipient)(?: there)?|it|them))?[.!]?$/i);
  if (threadId && !/\bG[A-Z0-9]{20,}/i.test(message)) {
    const pending = (await projects.getThreadContext(vaultId,threadId)).pendingRequest;
    if (pending?.kind === "direct_address") {
      const valid = pending.destination && Date.parse(pending.expiresAt) > nowMs;
      if (valid && dollars) return reply(dollarHelp);
      await projects.setThreadContext(vaultId,threadId,{pendingRequest:null});
      if (/^(?:stop|no|cancel|discard|never mind|forget it)[.!]?$/i.test(message)) return reply("Recipient cleared. Nothing sent.");
      if (valid && follow) {
        try {
          const batch = parseAddressPayments("Send " + follow[1] + " XLM to " + pending.destination);
          return addressReview(projects,vaultId,threadId,await projects.directTransferGroup(vaultId),batch.payments);
        } catch { return reply("Check the amount and paste the recipient again. Nothing sent."); }
      }
      if (valid && /^(?:send|pay|transfer|draft|yes|ok|confirm|approve)\b/i.test(message)) return reply("Recipient cleared. Paste the address again with an exact XLM amount. Nothing sent.");
    }
  }
  if (dollars) return reply(dollarHelp);
  if (follow) return reply("Paste the recipient’s public Stellar address first. Nothing sent.");
  if (/\bG[A-Z0-9]{20,}/i.test(message)) {
    if (threadId) await projects.setThreadContext(vaultId, threadId, {pendingRequest: null});
    if (isNegatedPaymentOrDraft(message) || isHypotheticalPaymentQuestion(message)) {
      return reply("No draft created or funds sent.");
    }
    const request = message.replace(/[\s,.!;]+(?:review only|do not send|don't send|without sending)[.!]*$/i, "").replace(/[.!]+$/, "");
    const suffix = request.match(/\s+(?:in|for|from)\s+(?:project\s+)?(.{1,80})$/i);
    try {
      const batch = parseAddressPayments(suffix ? request.slice(0, suffix.index) : request);
      if (!threadId) return reply(batch.summary + " Use a saved conversation to prepare a review. Nothing sent.");
      if (!suffix && batch.payments.length === 1) {
        return addressReview(projects,vaultId,threadId,await projects.directTransferGroup(vaultId),batch.payments);
      }
      const choices = (await projects.listProjects(vaultId)).filter(p => p.id !== "direct_" + vaultId);
      if (!choices.length) return reply(batch.summary + " Create a project in Projects, then repeat this message. Nothing sent.");
      const selected = choices.find(p => p.name.toLowerCase() === suffix?.[1].trim().toLowerCase());
      if (selected) return addressReview(projects, vaultId, threadId, selected.id, batch.payments);
      await projects.setThreadContext(vaultId, threadId, {pendingRequest: buildPendingRequest({
        kind: "address_draft", addressPayments: batch.payments, originalMessage: message,
        candidateProjectIds: choices.map(p => p.id),
      }, nowMs)});
      return reply(batch.summary + " Which project should I use? Reply with its exact name (" +
        choices.slice(0, 5).map(p => p.name).join(", ") + ") or cancel. New addresses require confirmation. Nothing sent.");
    } catch (error) {
      return reply((error instanceof Error ? error.message : "Check each address and XLM amount.") + " Nothing sent.");
    }
  }
  try {
    const split = startReservePlan(message);
    if (split) {
      const {reserve,pool} = calculateSplit(split);
      if (threadId) await projects.setThreadContext(vaultId, threadId, {
        pendingRequest: buildPendingRequest({kind:"split_preview",split,originalMessage:message,candidateProjectIds:[]},nowMs),
        activeDraftId:null,
      });
      return reply("Planned reserve: "+formatStroopsToXlm(reserve)+" XLM ("+split.reserve+"%). "+
        formatStroopsToXlm(pool)+" XLM remains before fees. No funds moved. "+
        (threadId ? "Who should share the remainder?" : "Use a saved chat to continue."));
    }
  } catch (error) {
    if (threadId) await projects.setThreadContext(vaultId,threadId,{pendingRequest:null});
    return reply(error instanceof Error ? error.message : "Check the amount and reserve.");
  }
  const cashFlow = projectCashFlow(message);
  if (cashFlow) return reply(cashFlow);
  const freshSplit = /\b(?:split|divide|share|distribute|allocate)\b/i.test(message) && message.includes("%") && /\bxlm\b/i.test(message);
  if (freshSplit) {
    if (isNegatedPaymentOrDraft(message)) return reply("No payments or drafts created.");
    try {
      const split = parseSplit(message);
      const preview = calculateSplit(split);
      if (threadId) {
        const pendingRequest = buildPendingRequest({
          kind: "split_preview", split, originalMessage: message, candidateProjectIds: [],
        }, nowMs);
        await projects.setThreadContext(vaultId, threadId, { pendingRequest, activeDraftId: null });
      }
      return reply(preview.text + (threadId ? "" : "\nUse a saved chat to revise this split."));
    } catch (err) {
      if (threadId) await projects.setThreadContext(vaultId, threadId, { pendingRequest: null });
      return reply(err instanceof Error ? err.message : "Please check the split.");
    }
  }
  const thanks = /^(?:(?:ok(?:ay)?|alright|got it|sounds good)[,!\s]+)?(?:thanks|thank you|thx)(?:[,\s]+(?:bob|a lot|so much))?[.!]*$/i.test(message);
  const acknowledged = /^(?:ok(?:ay)?|alright|got it|sounds good)(?:[,\s]+bob)?[.!]*$/i.test(message);
  const declined = /^(?:no(?:[,\s]+(?:thanks|thank you))?|nope|not now)[.!]*$/i.test(message);
  const accepted = /^(?:yes|yeah|yep|sure)(?:,? please)?[.!]*$/i.test(message);
  const reserveEdit = message.match(/^(?:actually[,\s]+)?(?:reserve|set aside|keep|save|hold back)\s+(\d+(?:\.\d+)?)\s*%(?:\s+instead)?(?:\s+(?:for|before|of)\b[^%]*)?[.!?]*$/i);
  const recap = /^(?:how much (?:will|does|would) (?:everyone|each person|each of them|they|each) (?:receive|get)|show (?:me )?(?:the |my )?(?:updated |revised )?split)(?: now)?[?.!]*$/i.test(message);
  const coverage = /^(?:do i have enough(?: in my wallet)?(?: to cover (?:this|it|the split))?|can (?:i|my wallet) cover (?:this|it|the split))[?.!]*$/i.test(message);
  const prepare = message.replace(/^prepare their (?:payments|payouts)[.!]?$/i,"Prepare payments for review").replace(/,?\s+(?:but\s+)?(?:don't|do not|dont) send(?: anything)?[.!]*$/i, "").match(/^(?:prepare|draft) (?:the |these )?(?:payments|payouts|split) for (?:my )?review(?: (?:in|for) (.+?))?[\s,.!]*$/i);

  // 0a. Resume, cancel, expire, or clear pending project-disambiguation request in this thread
  if (threadId && !temporaryChat) {
    const ctx = await projects.getThreadContext(vaultId, threadId);
    if (ctx.pendingRequest) {
      const pending = ctx.pendingRequest;
      if (pending.kind === "address_draft" && pending.addressPayments) {
        await projects.setThreadContext(vaultId, threadId, {pendingRequest: null});
        if (/^(cancel|stop|no|discard|never mind)[.!]*$/i.test(message)) return reply("Cancelled. Nothing sent.");
        if (nowMs >= Date.parse(pending.expiresAt)) return reply("The address list expired. Please repeat the payout request.");
        const project = (await projects.listProjects(vaultId)).find(p =>
          pending.candidateProjectIds.includes(p.id) && p.name.toLowerCase() === message.toLowerCase());
        if (project) return addressReview(projects, vaultId, threadId, project.id, pending.addressPayments);
        return reply("I couldn’t match that project. Repeat the amounts and addresses with the project name. Nothing sent.");
      }
      if (pending.kind === "split_preview" && pending.split) {
        const plan = pending.split;
        // Close the offer independently of the calculation. A courtesy reply must
        // neither discard the split nor extend its original expiry.
        const setOffer = async (shareOffer: "asked" | "closed") => {
          if (pending.shareOffer === shareOffer) return;
          pending.shareOffer = shareOffer;
          await projects.setThreadContext(vaultId, threadId, { pendingRequest: pending });
        };
        if (nowMs >= Date.parse(pending.expiresAt)) {
          await projects.setThreadContext(vaultId, threadId, { pendingRequest: null });
          if (thanks) return reply("You’re welcome.");
          if (acknowledged || reserveEdit || recap || coverage || prepare) return reply("That split expired. Please repeat the amount and shares.");
        } else if (/^(?:cancel everything|cancel (?:the |this )?(?:preview|split))[.!]?$/i.test(message)) {
          await projects.setThreadContext(vaultId,threadId,{pendingRequest:null});
          return reply("Cancelled this split preview. Nothing sent. Existing payments and other drafts are unchanged.");
        } else if (/^how much (?:will|would) I have left[?.!]?$/i.test(message)) {
          const {reserve,pool}=calculateSplit(plan);
          return reply(plan.shares.length
            ? "After the "+formatStroopsToXlm(pool)+" XLM crew payout, "+formatStroopsToXlm(reserve)+" XLM would remain as your reserve before fees. Nothing sent."
            : formatStroopsToXlm(pool)+" XLM available to split, with "+formatStroopsToXlm(reserve)+" XLM reserved in the preview.");
        } else if (/^(?:(?:split|divide|share) .+ equally[.!]?|(?:actually[,\s]+)?(?:give|allocate) .+%[.!]?)$/i.test(message)) {
          try {
            const split = reviseShares(plan,message);
            if (!split) return reply("Please specify the crew names and their shares.");
            const preview = calculateSplit(split);
            await projects.setThreadContext(vaultId,threadId,{
              pendingRequest:buildPendingRequest({...pending,split,shareOffer:undefined},nowMs),
            });
            return reply(preview.text);
          } catch (error) {
            return reply(error instanceof Error ? error.message : "Please check the shares.");
          }
        } else if (!plan.shares.length && (prepare || recap || coverage || accepted || acknowledged)) {
          return reply("Who should share the remainder? Give the names and shares first. Nothing sent.");
        } else if (thanks || declined) {
          await setOffer("closed");
          return reply(thanks ? "You’re welcome." : "Okay. I’ll leave the preview unchanged.");
        } else if (acknowledged) {
          if (pending.shareOffer) return reply("Got it.");
          await setOffer("asked");
          return reply("Got it. The split is still a preview. Would you like to see each person’s share?");
        } else if (reserveEdit || recap || coverage || prepare || accepted) {
          if (accepted && pending.shareOffer !== "asked") return reply("Got it.");
          if (pending.shareOffer === "asked" || recap) await setOffer("closed");
          if (reserveEdit) {
            const reserve = reserveEdit[1];
            if (!/^\d{1,2}(?:\.\d{1,2})?$/.test(reserve)) {
              return reply("Choose a reserve below 100% with at most two decimal places.");
            }
            if (Number(plan.reserve) === Number(reserve)) {
              return reply("The planned reserve is already " + Number(reserve) + "%. The shares are unchanged.");
            }
            plan.reserve = reserve;
            await projects.setThreadContext(vaultId, threadId, {
              pendingRequest: buildPendingRequest({ ...pending, split: plan }, nowMs),
            });
          }
          const preview = calculateSplit(plan);
          if (reserveEdit) {
            const crew = formatStroopsToXlm(preview.pool);
            if (Number(plan.reserve) === 0) {
              return reply("I removed the reserve from the preview. The crew now shares " + crew + " XLM before fees.");
            }
            return reply("A " + plan.reserve + "% reserve would set aside " + formatStroopsToXlm(preview.reserve) +
              " XLM, leaving " + crew + " XLM for the crew before fees.");
          }
          if (!reserveEdit && !prepare && !coverage && !/^show/i.test(message)) {
            return reply(preview.rows.map(r => r.name + ": " + formatStroopsToXlm(r.amount) + " XLM").join("\n"));
          }
          if (coverage) {
            const wallet = await params.readWallet?.().catch(() => null);
            if (!wallet) return reply("I couldn't verify spendable XLM. Check your Stellar Testnet connection. No funds moved.");
            const fee = BigInt(wallet.baseFeeStroops ?? DEFAULT_BASE_FEE_STROOPS) * BigInt(preview.rows.length);
            const left = BigInt(wallet.spendableStroops) - preview.pool - fee;
            return reply((left >= 0n ? "Yes. " : "No. ") + wallet.spendableXlm + " XLM spendable. Crew payout: " +
              formatStroopsToXlm(preview.pool) + " XLM plus an estimated " + formatStroopsToXlm(fee) +
              " XLM fee. " + (left < 0n ? "Short by " : "Remaining: ") + formatStroopsToXlm(left < 0n ? -left : left) +
              " XLM. " + (left >= 0n && left < BigInt(plan.total) - preview.pool ? "This would eat into your planned reserve. " : "") +
              "Project budget and addresses still need review.");
          }
          if (prepare) {
            const all = await projects.listProjects(vaultId);
            const project = all.find(p => p.name.toLowerCase() === prepare[1]?.trim().toLowerCase());
            if (!project) {
              return reply(all.length
                ? "Which project should I use? For example, say “Prepare payments for review in " + all[0].name + "”."
                : "Create a project and add the crew’s Stellar addresses in Projects before drafting. Nothing has been sent.");
            }
            if (preview.rows.some(r => !r.amount)) return reply("Each recipient needs at least one stroop. Increase the amount or lower the reserve.");
            return executePayoutDraftForProject({ projects, vaultId, project, threadId, temporaryChat,
              parsedRequests: preview.rows.map(r => ({name: r.name, amountRaw: formatStroopsToXlm(r.amount), assetRaw: "XLM"})),
            });
          }
          return reply(preview.text);
        }
      }
      const allProjects = await projects.listProjects(vaultId);
      const candidates = allProjects.filter((p) => pending.candidateProjectIds.includes(p.id));
      const candidatePool = candidates.length > 0 ? candidates : allProjects;

      // Cancellation reply
      if (/^(?:please\s+)?(?:cancel|never\s*mind|forget\s+it|stop|abort|no|no\s+thanks|discard)[.!?]*$/i.test(message)) {
        await projects.setThreadContext(vaultId, threadId, { pendingRequest: null }, false);
        return {
          text: "Cancelled the pending request. No draft or payment was created.",
          actions: [],
        };
      }

      // Expired pending request
      const expired = Number.isNaN(Date.parse(pending.expiresAt)) || nowMs > Date.parse(pending.expiresAt);
      if (expired) {
        await projects.setThreadContext(vaultId, threadId, { pendingRequest: null }, false);
        const match = matchPendingProjectReply(message, candidatePool);
        if (match.status === "matched" || match.status === "ambiguous") {
          return {
            text: "That pending request expired. Please repeat your instruction along with the project name so I can prepare a fresh review.",
            actions: [],
          };
        }
        // Unrelated fresh prompt after expiry: fall through cleanly.
      } else {
        const match = matchPendingProjectReply(message, candidatePool);
        if (match.status === "ambiguous") {
          return {
            text: `That matches more than one project: ${match.projects.map((p) => p.name).join(", ")}. Please reply with the full project name, or say "Cancel".`,
            actions: [],
          };
        }
        if (match.status === "matched") {
          const project = match.project;
          await projects.setThreadContext(
            vaultId,
            threadId,
            { activeProjectId: project.id, pendingRequest: null },
            false
          );
          if (pending.kind === "payout_draft" && pending.recipients && pending.recipients.length > 0) {
            return executePayoutDraftForProject({
              projects,
              vaultId,
              project,
              threadId,
              temporaryChat: false,
              parsedRequests: pending.recipients,
            });
          }
          if (pending.kind === "savings_draft" && pending.percentRaw) {
            return executeSavingsDraftForProject({
              projects,
              vaultId,
              project,
              percentRaw: pending.percentRaw,
            });
          }
          if (pending.kind === "hypothetical_impact" && pending.amountRaw) {
            return executeHypotheticalForProject({
              projects,
              vaultId,
              project,
              amountStroops: parseXlmToStroops(pending.amountRaw),
            });
          }
          if (pending.kind === "remaining_query") {
            const { projectAvailableStroops } = await projects.getProjectAvailableAfterReservations(vaultId, project.id);
            return {
              text: `"${project.name}" currently has ${formatStroopsToXlm(projectAvailableStroops)} XLM available in internal project allocations.`,
              actions: [],
            };
          }
        }
        // Unrelated reply: safely clear pending request and let normal routing handle the new message.
        await projects.setThreadContext(vaultId, threadId, { pendingRequest: null }, false);
      }
    }
  }

  if (recap || reserveEdit) {
    return reply("Please repeat the XLM amount and everyone's percentages in this saved chat.");
  }

  if (thanks) return reply("You’re welcome.");
  if (acknowledged) return reply("Got it.");

  // 0b. Negation safety guard (MUST run before any drafting or mutation!)
  if (isNegatedPaymentOrDraft(message)) {
    return {
      text: "Understood — I have not created any payment draft or made any financial changes.",
      actions: [],
    };
  }

  // 0c. Hypothetical "what would happen if..." guard (read-only estimate, zero draft/mutation)
  if (isHypotheticalPaymentQuestion(message)) {
    const amtMatch = message.match(new RegExp(`${AMOUNT_TOKEN}\\s*${ASSET_TOKEN}`, "i"));
    if (amtMatch && !/^(?:ngn|naira)$/i.test(amtMatch[2])) {
      try {
        assertSupportedSettlementAsset(amtMatch[2]);
      } catch (err) {
        return { text: err instanceof Error ? err.message : "Unsupported asset.", actions: [] };
      }
      let amountStroops: bigint;
      try {
        amountStroops = parseXlmToStroops(amtMatch[1]);
      } catch (err) {
        return { text: err instanceof Error ? err.message : "Invalid XLM amount.", actions: [] };
      }
      const resolution = await resolveTargetProject(projects, vaultId, threadId, message, temporaryChat);
      if (resolution.status === "ambiguous") {
        if (threadId && !temporaryChat) {
          await projects.setThreadContext(
            vaultId,
            threadId,
            {
              pendingRequest: buildPendingRequest(
                {
                  kind: "hypothetical_impact",
                  amountRaw: amtMatch[1],
                  assetRaw: amtMatch[2],
                  originalMessage: message,
                  candidateProjectIds: resolution.projects.map((p) => p.id),
                },
                nowMs
              ),
            },
            false
          );
        }
        return { text: formatAmbiguousProjectPrompt(resolution.projects), actions: [] };
      }
      if (resolution.status === "none") {
        return {
          text: `Read-only estimate: paying ${formatStroopsToXlm(amountStroops)} XLM would cost an estimated ${formatStroopsToXlm(DEFAULT_BASE_FEE_STROOPS)} XLM network fee (${formatStroopsToXlm(amountStroops + DEFAULT_BASE_FEE_STROOPS)} XLM total). No draft or payment was created.`,
          actions: [],
        };
      }
      return executeHypotheticalForProject({
        projects,
        vaultId,
        project: resolution.project,
        amountStroops,
      });
    }
    return {
      text: "That sounds like a hypothetical question, so I have not created a draft or moved any funds. Tell me the project and XLM amount if you'd like a read-only balance estimate.",
      actions: [],
    };
  }

  // 1. Confirm pending sensitive preference
  if (threadId && !temporaryChat && /^(?:yes|confirm|yes,? save it|save it|go ahead)[.!?]*$/i.test(message)) {
    const ctx = await projects.getThreadContext(vaultId, threadId);
    if (ctx.pendingPreference) {
      const saved = await projects.savePreference(vaultId, {
        key: ctx.pendingPreference.key,
        value: ctx.pendingPreference.value,
        sensitive: true,
        confirmed: true,
        projectId: ctx.pendingPreference.projectId,
        temporaryChat: false,
      });
      await projects.setThreadContext(vaultId, threadId, { pendingPreference: null }, false);
      return {
        text: `Saved preference "${saved?.key}: ${saved?.value}". Remembered preferences never authorise payments automatically.`,
        actions: [],
      };
    }
  }

  // 2. Scoped preference memory ("Remember ...")
  const rememberMatch = message.match(/^(?:please\s+)?remember\s+(?:that\s+)?(.+?)[.!?]*$/i);
  if (rememberMatch) {
    const body = rememberMatch[1].trim();
    if (/\b(?:S[A-Z2-7]{55}|0x[0-9a-fA-F]{64}|private key|secret key|seed phrase|mnemonic|recovery phrase|pin\b|password)\b/i.test(body)) {
      return {
        text: "I cannot store private keys, secrets, PINs, or recovery phrases in memory.",
        actions: [],
      };
    }
    if (temporaryChat) {
      return {
        text: "Temporary Chat is active, so I won't save personalisation preferences from this conversation.",
        actions: [],
      };
    }
    if (/\b(?:weekly spending limit|monthly savings goal)\b/i.test(message)) {
      return null;
    }
    const isSensitiveFinancial = /\b(?:rate|pay|payout|salary|limit|cap|xlm|ngn|usd|₦|\$|address|wallet|always send|auto)\b/i.test(body);
    const resolution = await resolveTargetProject(projects, vaultId, threadId, message, temporaryChat);
    const activeProjectId = resolution.status === "resolved" ? resolution.project.id : null;
    const kv = body.match(/^([^:=]{2,60}?)\s*(?:is|:|=)\s*(.+)$/i);
    const key = kv ? kv[1].trim() : "note";
    const value = kv ? kv[2].trim() : body;

    if (isSensitiveFinancial) {
      if (threadId) {
        await projects.setThreadContext(
          vaultId,
          threadId,
          { pendingPreference: { key, value, projectId: activeProjectId } },
          false
        );
      }
      return {
        text: `That looks like a financial preference ("${key}: ${value}"). Should I save it? Reply "Yes, save it" to confirm. Remembered preferences never authorise payments.`,
        actions: [],
      };
    }

    await projects.savePreference(vaultId, {
      key,
      value,
      sensitive: false,
      confirmed: true,
      projectId: activeProjectId,
      temporaryChat: false,
    });
    return {
      text: `Got it — I've saved that preference ("${key}: ${value}").`,
      actions: [],
    };
  }

  // 3. Create project ("Create a project called Wedding Shoot.")
  const createProj = message.match(
    /^(?:please\s+)?(?:create|start|add|open|set up)\s+(?:a\s+)?(?:new\s+)?project\s+(?:called|named)?\s*["“]?([^"”\n.!?]{2,80})["”]?[.!?]*$/i
  );
  if (createProj) {
    const projectName = createProj[1].trim();
    const project = await projects.createProject(vaultId, { name: projectName });
    if (threadId) {
      await projects.setThreadContext(vaultId, threadId, { activeProjectId: project.id, pendingRequest: null }, temporaryChat);
    }
    return {
      text: `Created project "${project.name}" (${project.availableXlm} XLM available). ${project.accountingDisclosure}`,
      actions: [],
    };
  }

  // 3b. Explicit project switch ("Switch to Brand Film", "Use project Wedding Shoot")
  const switchProj = message.match(
    /^(?:please\s+)?(?:switch\s+to|select|use)\s+(?:the\s+)?project\s+["“]?([^"”\n.!?]{2,80})["”]?[.!?]*$/i
  );
  if (switchProj) {
    const targetName = switchProj[1].trim();
    const project = await projects.findProjectByName(vaultId, targetName);
    if (!project) {
      return { text: `I couldn't find a project named "${targetName}".`, actions: [] };
    }
    if (threadId && !temporaryChat) {
      await projects.setThreadContext(vaultId, threadId, { activeProjectId: project.id, activeDraftId: null, pendingRequest: null }, false);
    }
    return {
      text: `Switched this conversation to "${project.name}" (${project.availableXlm} XLM available).`,
      actions: [],
    };
  }

  // 4. Savings suggestion (approval-only draft, never executes a transfer)
  const savingsSuggest = message.match(
    /\b(?:suggest|draft|propose|set aside|allocate)\b.*\b(\d+(?:\.\d{1,2})?)\s*%.*\bsavings\b/i
  );
  if (savingsSuggest) {
    const resolution = await resolveTargetProject(projects, vaultId, threadId, message, temporaryChat);
    if (resolution.status === "ambiguous") {
      if (threadId && !temporaryChat) {
        await projects.setThreadContext(
          vaultId,
          threadId,
          {
            pendingRequest: buildPendingRequest(
              {
                kind: "savings_draft",
                percentRaw: savingsSuggest[1],
                originalMessage: message,
                candidateProjectIds: resolution.projects.map((p) => p.id),
              },
              nowMs
            ),
          },
          false
        );
      }
      return { text: formatAmbiguousProjectPrompt(resolution.projects), actions: [] };
    }
    if (resolution.status === "none") {
      return { text: "Create or select a project first so I can calculate a savings allocation draft.", actions: [] };
    }
    return executeSavingsDraftForProject({
      projects,
      vaultId,
      project: resolution.project,
      percentRaw: savingsSuggest[1],
    });
  }

  // 5. Strict conversation-scoped active payout draft resolution
  // NEVER fall back to another conversation's draft!
  let activeDraft: PayoutDraft | null = null;
  if (!temporaryChat && threadId) {
    const ctx = await projects.getThreadContext(vaultId, threadId);
    if (ctx.activeDraftId) {
      const candidate = await projects.getPayoutDraft(vaultId, ctx.activeDraftId);
      if (candidate && candidate.status !== "CANCELLED") {
        activeDraft = candidate;
      }
    }
  }

  // Cancel active draft ("Cancel that payment.", "Discard draft")
  if (/^(?:please\s+)?(?:cancel|discard|delete|abort|drop)\s+(?:that|the|this)?\s*(?:payment|payout|draft)[.!?]*$/i.test(message)) {
    if (!activeDraft) {
      return {
        text: "There is no active payout draft in this conversation. Open the conversation where the draft was created, or start a new draft here.",
        actions: [],
      };
    }
    const cancelled = await projects.cancelPayoutDraft(vaultId, activeDraft.id);
    if (threadId) {
      await projects.setThreadContext(vaultId, threadId, { activeDraftId: null }, temporaryChat);
    }
    return {
      text: `Cancelled payout draft for ${cancelled.projectName} (v${cancelled.version}). No funds were moved.`,
      actions: [],
    };
  }

  // Change individual recipient amount:
  // "Actually change Chris to 75.", "Actually make Daniel's payment 55.", "Update Sarah's payout to 30 XLM"
  const changeRecipient = message.match(
    new RegExp(
      `^(?:actually,?\\s+|please\\s+)?(?:change|update|set|make|adjust)\\s+([a-z][a-z\\s'-]{0,40}?)(?:'s\\s+(?:payment|payout|amount|share))?\\s+(?:(?:to|at|=)\\s+)?${AMOUNT_TOKEN}(?:\\s*${ASSET_TOKEN})?[.!?]*$`,
      "i"
    )
  );
  if (changeRecipient) {
    if (!activeDraft) {
      return {
        text: "There is no active payout draft in this conversation to edit. Open the original conversation or create a new draft here.",
        actions: [],
      };
    }
    const targetName = changeRecipient[1].trim();
    const rawAmount = changeRecipient[2].trim();
    const rawAsset = changeRecipient[3]?.trim();
    if (rawAsset) {
      try {
        assertSupportedSettlementAsset(rawAsset);
      } catch (err) {
        return { text: err instanceof Error ? err.message : "Unsupported asset.", actions: [] };
      }
    }
    try {
      parseXlmToStroops(rawAmount);
    } catch (err) {
      return { text: err instanceof Error ? err.message : "Invalid XLM amount.", actions: [] };
    }
    const idx = activeDraft.recipients.findIndex((r) => r.name.toLowerCase() === targetName.toLowerCase());
    if (idx === -1) {
      return { text: `I couldn't find "${targetName}" in the current ${activeDraft.projectName} draft.`, actions: [] };
    }
    const nextRecipients = activeDraft.recipients.map((r, i) => ({
      collaboratorId: r.collaboratorId,
      name: r.name,
      stellarAddress: r.stellarAddress,
      amountXlm: i === idx ? rawAmount : r.amountXlm,
    }));
    const updated = await projects.updatePayoutDraft(vaultId, activeDraft.id, {
      expectedVersion: activeDraft.version,
      recipients: nextRecipients,
    });
    return {
      text: summarizeDraft(updated, `Updated ${activeDraft.recipients[idx].name} to ${rawAmount} XLM`),
      actions: [{ kind: "review_project_draft", label: "Review updated draft", draftId: updated.id, draft: updated }],
    };
  }

  // Remove recipient ("Remove Sarah.", "Drop Alex from the draft")
  const removeRecipient = message.match(
    /^(?:actually,?\s+|please\s+)?(?:remove|drop|delete|take\s+off)\s+([a-z][a-z\s'-]{0,40}?)(?:\s+(?:from|off)\s+(?:the\s+)?draft)?[.!?]*$/i
  );
  if (removeRecipient) {
    if (!activeDraft) {
      return {
        text: "There is no active payout draft in this conversation to update. Open the original conversation or create a new draft here.",
        actions: [],
      };
    }
    const targetName = removeRecipient[1].trim();
    const remaining = activeDraft.recipients.filter((r) => r.name.toLowerCase() !== targetName.toLowerCase());
    if (remaining.length === activeDraft.recipients.length) {
      return { text: `I couldn't find "${targetName}" in the current ${activeDraft.projectName} draft.`, actions: [] };
    }
    if (remaining.length === 0) {
      await projects.cancelPayoutDraft(vaultId, activeDraft.id);
      if (threadId) await projects.setThreadContext(vaultId, threadId, { activeDraftId: null }, temporaryChat);
      return { text: `Removed ${targetName}. No recipients remain, so the draft has been cancelled.`, actions: [] };
    }
    const updated = await projects.updatePayoutDraft(vaultId, activeDraft.id, {
      expectedVersion: activeDraft.version,
      recipients: remaining.map((r) => ({
        collaboratorId: r.collaboratorId,
        name: r.name,
        stellarAddress: r.stellarAddress,
        amountXlm: r.amountXlm,
      })),
    });
    return {
      text: summarizeDraft(updated, `Removed ${targetName}`),
      actions: [{ kind: "review_project_draft", label: "Review updated draft", draftId: updated.id, draft: updated }],
    };
  }

  // Total & remaining queries on active draft (or project if no active draft in this thread)
  if (/^(?:show|open|review|reopen)(?: me)?(?: my| the)?(?: current| latest)?(?: payout| payment| transfer)? draft[.!?]*$/i.test(message) || /\b(?:how much is that altogether|what(?:'s| is) the total|total altogether|how much altogether)\b/i.test(message)) {
    if (!activeDraft) {
      return {
        text: "There is no active payout draft in this conversation. Start a payout draft here or open the conversation containing your draft.",
        actions: [],
      };
    }
    return {
      text: `The current ${activeDraft.projectName} draft totals ${activeDraft.totalXlm} XLM across ${activeDraft.recipients.length} recipient${activeDraft.recipients.length === 1 ? "" : "s"}, plus an estimated ${activeDraft.estimatedFeeXlm} XLM network fee (${activeDraft.totalWithFeeXlm} XLM total). No payment has been sent.`,
      actions: [{ kind: "review_project_draft", label: "Review payout draft", draftId: activeDraft.id, draft: activeDraft }],
    };
  }

  if (/\b(?:how much will i have left|what will i have left|how much (?:is )?left|what(?:'s| is) left|remaining balance)\b/i.test(message)) {
    if (activeDraft) {
      if (parseStroopsString(activeDraft.shortfallStroops) > 0n) {
        return {
          text: `With ${activeDraft.spendableXlm} XLM ${activeDraft.walletBalanceVerified ? "spendable" : "project allocation estimate"} and ${activeDraft.totalWithFeeXlm} XLM needed (${activeDraft.totalXlm} XLM + ${activeDraft.estimatedFeeXlm} XLM fee), you are short by ${activeDraft.shortfallXlm} XLM.`,
          actions: [{ kind: "review_project_draft", label: "Review payout draft", draftId: activeDraft.id, draft: activeDraft }],
        };
      }
      return {
        text: `After paying ${activeDraft.totalXlm} XLM plus ${activeDraft.estimatedFeeXlm} XLM estimated fee from ${activeDraft.spendableXlm} XLM ${activeDraft.walletBalanceVerified ? "spendable" : "project allocation estimate"}, you will have ${activeDraft.remainingAfterXlm} XLM remaining.`,
        actions: [{ kind: "review_project_draft", label: "Review payout draft", draftId: activeDraft.id, draft: activeDraft }],
      };
    }
    const resolution = await resolveTargetProject(projects, vaultId, threadId, message, temporaryChat);
    if (resolution.status === "ambiguous") {
      if (threadId && !temporaryChat) {
        await projects.setThreadContext(
          vaultId,
          threadId,
          {
            pendingRequest: buildPendingRequest(
              {
                kind: "remaining_query",
                originalMessage: message,
                candidateProjectIds: resolution.projects.map((p) => p.id),
              },
              nowMs
            ),
          },
          false
        );
      }
      return { text: formatAmbiguousProjectPrompt(resolution.projects), actions: [] };
    }
    if (resolution.status === "resolved") {
      const { project } = resolution;
      const { projectAvailableStroops } = await projects.getProjectAvailableAfterReservations(vaultId, project.id);
      return {
        text: `"${project.name}" currently has ${formatStroopsToXlm(projectAvailableStroops)} XLM available in internal project allocations.`,
        actions: [],
      };
    }
  }

  // 6. Natural payment instructions (single, equal, unequal — ALWAYS review-only!)
  const preResolution = await resolveTargetProject(projects, vaultId, threadId, message, temporaryChat);
  const parsedRequests = parseNaturalPaymentInstructions(
    message,
    preResolution.status === "resolved" ? preResolution.project.name : undefined
  );

  if (parsedRequests && parsedRequests.length > 0) {
    for (const item of parsedRequests) {
      if (/^(?:ngn|naira)$/i.test(item.assetRaw)) return null;
      try {
        assertSupportedSettlementAsset(item.assetRaw);
        parseXlmToStroops(item.amountRaw);
      } catch (err) {
        return { text: err instanceof Error ? err.message : "Unsupported asset or invalid amount.", actions: [] };
      }
    }

    if (preResolution.status === "ambiguous") {
      if (threadId && !temporaryChat) {
        await projects.setThreadContext(
          vaultId,
          threadId,
          {
            pendingRequest: buildPendingRequest(
              {
                kind: "payout_draft",
                recipients: parsedRequests,
                originalMessage: message,
                candidateProjectIds: preResolution.projects.map((p) => p.id),
              },
              nowMs
            ),
          },
          false
        );
      }
      return { text: formatAmbiguousProjectPrompt(preResolution.projects), actions: [] };
    }
    if (preResolution.status === "none") {
      return { text: "Create a project and add collaborators with Stellar addresses first so I can draft this payout.", actions: [] };
    }

    return executePayoutDraftForProject({
      projects,
      vaultId,
      project: preResolution.project,
      threadId,
      temporaryChat,
      parsedRequests,
    });
  }

  return null;
}
