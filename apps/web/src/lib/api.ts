import type { StellarAllowanceRequest, StellarAllowanceState, StellarPreparedAllowance, StellarAllowanceConfirmation, StellarAllowanceRecordsResponse } from "@payfair/shared";
import type {
  AuthSessionResponse,
  AuthUser,
  AutopilotAuthorisation,
  AutopilotState,
  BobChatReply,
  CardCategory,
  DashboardSnapshot,
  EmergencyModePreview,
  MultiWalletPortfolio,
  PayoutAttemptRecord,
  PayoutDraft,
  ProjectAllocationEntry,
  ProjectAllocationKind,
  ProjectCollaborator,
  ProjectInvoiceRecord,
  ProjectRecord,
  TaskRecipient,
  TaskSchedule,
  TaskType,
  WalletChainId,
  WalletReserveSnapshot,
  WeeklyReportSettings,
} from "@payfair/shared";

function resolveApiBase(): string {
  if (process.env.NEXT_PUBLIC_API_URL) {
    const localDevelopment = process.env.NODE_ENV === "development" &&
      typeof window !== "undefined" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
    return localDevelopment ? "/api/dev-backend" : process.env.NEXT_PUBLIC_API_URL.replace(/\/$/, "");
  }
  if (typeof window !== "undefined" && window.location.hostname) {
    return `${window.location.protocol}//${window.location.hostname}:4000`;
  }
  return "http://localhost:4000";
}

const WAKE_TIMEOUT_MS = 75_000;
const HEALTH_FRESH_MS = 2 * 60_000;
let healthyUntil = 0;
let checkedLanding = false;
function acceptLandingWarmup(base: string) {
  if (checkedLanding) return;
  checkedLanding = true;
  try {
    const stamp = Number(sessionStorage.getItem("payeven:ready:" + base));
    if (stamp > 0 && stamp <= Date.now()) healthyUntil = stamp + HEALTH_FRESH_MS;
  } catch { /* Storage is optional. */ }
}

function markReady(base: string) {
  const now = Date.now();
  healthyUntil = now + HEALTH_FRESH_MS;
  // Carry the short-lived readiness hint across the Google redirect, never credentials.
  try { sessionStorage.setItem("payeven:ready:" + base, String(now)); } catch {}
}

function pauseForNetwork(ms: number) {
  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      window.removeEventListener("online", finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    window.addEventListener("online", finish, { once: true });
  });
}
let pendingHealth: Promise<void> | undefined;

async function awaitHostedApi(base: string): Promise<void> {
  if (typeof window === "undefined" || !new URL(process.env.NEXT_PUBLIC_API_URL || base, window.location.href).hostname.endsWith(".onrender.com")) return;
  acceptLandingWarmup(base);
  if (Date.now() < healthyUntil) return;
  pendingHealth ??= (async () => {
    const deadline = Date.now() + WAKE_TIMEOUT_MS;
    let backoff = 750;
    while (Date.now() < deadline) {
      try {
        const health = await fetch(`${base}/api/health`, {
          cache: "no-store",
          signal: AbortSignal.timeout(Math.min(12_000, Math.max(1, deadline - Date.now()))),
        });
        if (health.ok && (await health.json())?.ok === true) {
          markReady(base);
          return;
        }
      } catch {
        // Render can respond with a startup page before the API is ready.
      }
      const pause = Math.min(backoff, deadline - Date.now());
      if (pause > 0) await pauseForNetwork(pause);
      backoff = Math.min(backoff * 2, 5000);
    }
    throw new Error("PayEven’s server is taking longer than expected to start. Please try again shortly.");
  })().finally(() => { pendingHealth = undefined; });
  await pendingHealth;
}

// A new password/Google session must always go through the PIN gate.
let pendingPin: { token: string; user: AuthUser } | undefined;
const TOKEN_KEY = "payeven_session_token";

export function getSavedAuthToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function pendingPinMode() {
  if (!pendingPin || pendingPin.token !== getSavedAuthToken()) return null;
  return pendingPin.user.hasPin ? "unlock" as const : "setup" as const;
}

export function saveAuthToken(token: string | null): void {
  pendingPin = undefined;
  if (typeof window === "undefined") return;
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    if (token) throw new Error("Allow site storage in this browser to sign in to PayEven.");
  }
}

export class ApiRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export function prepareHostedApi(): void {
  void awaitHostedApi(resolveApiBase()).catch(() => {});
}

function rememberSession(session: AuthSessionResponse) {
  if (!session?.token || !session.user?.vaultId) {
    throw new ApiRequestError("Sign-in did not complete. Please try again.", 502);
  }
  saveAuthToken(session.token);
  pendingPin = { token: session.token, user: session.user };
  try { window.localStorage.setItem("payeven_vault_id", session.user.vaultId); } catch { /* Optional hint */ }
  return session;
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getSavedAuthToken();
  const base = resolveApiBase();
  init?.signal?.throwIfAborted();
  const read = !init?.method || init.method === "GET";
  const auth = path.startsWith("/api/auth/");
  const logout = path === "/api/auth/logout";
  const request = (signal = init?.signal) => fetch(base + path, {
    ...init,
    signal: signal ?? AbortSignal.timeout(logout ? 5000 : auth ? 30000 : read ? 20000 : 90000),
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...init?.headers,
    },
    cache: "no-store",
  });
  // Healthy servers answer directly. Only retry safe reads after a host wake-up.
  const hosted = typeof window !== "undefined" && new URL(process.env.NEXT_PUBLIC_API_URL || base, window.location.href).hostname.endsWith(".onrender.com");
  let res: Response;
  if (hosted && read) {
    // A cold host can leave the initial session read hanging.
    const sessionRead = path.split("?")[0] === "/api/auth/me";
    const first = await request(sessionRead && !init?.signal ? AbortSignal.timeout(12000) : init?.signal)
      .catch(() => undefined);
    if (!first || [502,503,504].includes(first.status) || first.headers.get("content-type")?.includes("text/html")) {
      init?.signal?.throwIfAborted();
      checkedLanding = true;
      healthyUntil = 0;
      await awaitHostedApi(base);
      init?.signal?.throwIfAborted();
      if (token !== getSavedAuthToken()) throw new ApiRequestError("Session changed. Please reload.", 409);
      res = await request(sessionRead && !init?.signal ? AbortSignal.timeout(15000) : init?.signal);
    } else res = first;
  } else {
    // Reconnect before submitting credentials. Never replay a POST.
    if (hosted && auth && !logout && !path.startsWith("/api/auth/pin/")) await awaitHostedApi(base);
    else if (hosted && pendingHealth && !logout) await pendingHealth;
    if (token !== getSavedAuthToken()) throw new ApiRequestError("Session changed. Please reload.", 409);
    init?.signal?.throwIfAborted();
    try {
      res = await request();
    } catch (error) {
      if (init?.signal?.aborted) throw error;
      healthyUntil = 0;
      throw new ApiRequestError(auth || read
        ? "Could not reach PayEven. Check your connection and try again."
        : "Confirmation unavailable. Check your activity before trying again.", 503);
    }
  }
  if (hosted && ([502, 503, 504].includes(res.status) || res.headers.get("content-type")?.includes("text/html"))) {
    healthyUntil = 0;
    throw new ApiRequestError("PayEven is starting. Please try again shortly.", 503);
  }
  if (hosted && res.ok) markReady(base);
  const data = await res.json().catch(() => null);
  if (!logout && token !== getSavedAuthToken()) throw new ApiRequestError("Session changed. Please reload.", 409);
  if (res.ok && data === null && res.status !== 204) {
    throw new ApiRequestError(read || auth ? "Incomplete response. Please try again." :
      "Confirmation unavailable. Check your activity before trying again.", 502);
  }
  if (!res.ok) {
    if (res.status === 401 && token && (path.startsWith("/api/auth/me") ||
        path.startsWith("/api/auth/pin/") || path.startsWith("/api/vault"))) {
      saveAuthToken(null);
      window.dispatchEvent(new Event("payeven-session-expired"));
    }
    if (res.status === 423 && typeof window !== 'undefined') window.dispatchEvent(new Event('payeven-pin-lock'));
    const message =
      typeof data?.error === "string"
        ? data.error
        : `Request failed (${res.status})`;
    throw new ApiRequestError(message, res.status);
  }
  return data as T;
}

export type NairaRate = { rate:number; date:string; source:string; cached:boolean };
// Share only concurrent reads for the same signed-in session. Never persist balances.
const walletReads = new Map<string, Promise<MultiWalletPortfolio>>();
export type BobPayment = {amount:string;destination:string;tx_hash:string;status:"confirmed"|"pending"|"failed";created_at:string};
export type BobAccount = {address:string|null;revision?:string;turbo:boolean;inactive?:boolean;balance?:string;reserve?:string;assets?:WalletReserveSnapshot["assets"];spendable?:string;history:BobPayment[]};
export type BobControl = {op:"create"|"fund"|"stop"} | {op:"enable";revision:string;pin:string};

import { previousPayout, projectCommand } from "./projectChat";

export type ProjectJob = {
  id:string; projectId:string; name:string; due:string; state:string; reason?:string; hash?:string;
  total:string; asset:string; rows:{role:string;amount:string;address:string}[];
};
export const payfairApi = {
  async projectJobs(id:string) {
    // Older local APIs serve balances but have no scheduled payout routes.
    const health = await apiFetch<{projectPayouts?:boolean}>("/api/health",{cache:"no-store"});
    if (health?.projectPayouts !== true) {
      throw new ApiRequestError("Automatic project payouts are unavailable on this API.", 404);
    }
    return apiFetch<ProjectJob[]>("/api/vault/"+encodeURIComponent(id)+"/bob-test-wallet/projects",{cache:"no-store"});
  },
  async projectPay(id:string,revision:string,text:string,requestId:string) {
    // A hot-reloaded web client can be ahead of the running API. Never probe with a payment.
    const token=getSavedAuthToken();
    const unsupported="This server does not support automatic project payouts yet. Update or restart the PayEven API. No instruction was submitted.";
    try {
      const jobs=await payfairApi.projectJobs(id);
      if (!Array.isArray(jobs)) throw new ApiRequestError(unsupported,404);
      const blocked=previousPayout(text,jobs);
      if(blocked) throw new ApiRequestError(blocked,409);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status===404) throw new ApiRequestError(unsupported,404);
      throw err;
    }
    if (getSavedAuthToken()!==token) throw new ApiRequestError("Session changed. No instruction was submitted.",409);
    return apiFetch<ProjectJob>("/api/vault/"+encodeURIComponent(id)+"/bob-test-wallet",{method:"POST",body:JSON.stringify({op:"projectPay",revision,text:projectCommand(text),requestId})});
  },
  cancelProjectPay(id:string,job:string) {
    return apiFetch<{ok:true}>("/api/vault/"+encodeURIComponent(id)+"/bob-test-wallet",{method:"POST",body:JSON.stringify({op:"cancelProjectPay",job})});
  },
  bobAccount(id:string) {
    return apiFetch<BobAccount>("/api/vault/"+encodeURIComponent(id)+"/bob-test-wallet",{cache:"no-store"});
  },
  bobControl(id:string,command:BobControl) {
    return apiFetch<{ok:true}>("/api/vault/"+encodeURIComponent(id)+"/bob-test-wallet",{method:"POST",body:JSON.stringify(command)});
  },
  bobPreview(id:string,revision:string,text:string) {
    return apiFetch<{address:string;asset?:"XLM"|"USDC";destination:string;destinations?:string[];recipients?:Array<{destination:string;amount:string}>;amount:string;perRecipientAmount?:string;totalAmount?:string;maxFee:string}>("/api/vault/"+encodeURIComponent(id)+"/bob-test-wallet",{method:"POST",body:JSON.stringify({op:"preview",revision,text})});
  },
  bobConfirm(id:string,revision:string,requestId:string,text:string,maxFee:string,pin:string) {
    return apiFetch<BobPayment>("/api/vault/"+encodeURIComponent(id)+"/bob-test-wallet",{method:"POST",body:JSON.stringify({op:"confirm",revision,requestId,text,maxFee,pin})});
  },
  bobExchange(id:string,revision:string,command:{op:"turboSwap";text:string}|{op:"trustUSDC";pin:string}|{op:"swap";minimum:string;amount:string;from:"XLM"|"USDC"}|{op:"reviewSwap";pin:string;minimum:string;amount:string;from:"XLM"|"USDC"}) {
    return apiFetch<BobPayment>("/api/vault/"+encodeURIComponent(id)+"/bob-test-wallet",{method:"POST",body:JSON.stringify({...command,revision,requestId:crypto.randomUUID()})});
  },
  bobTransfer(id:string,revision:string,requestId:string,text:string) {
    return apiFetch<BobPayment>("/api/vault/"+encodeURIComponent(id)+"/bob-test-wallet",{method:"POST",body:JSON.stringify({op:"send",revision,requestId,text})});
  },
  stellarAllowanceConfig(vaultId: string) {
    return apiFetch<{ configured: boolean; network: string; asset: string }>(`/api/vault/${vaultId}/stellar-allowances/config`);
  },
  stellarAllowanceRecords(vaultId: string) {
    return apiFetch<StellarAllowanceRecordsResponse>(`/api/vault/${vaultId}/stellar-allowances/records`);
  },
  stellarAllowanceState(vaultId: string, contract: string) {
    return apiFetch<StellarAllowanceState>(`/api/vault/${vaultId}/stellar-allowances/state/${encodeURIComponent(contract)}`);
  },
  prepareStellarAllowance(vaultId: string, request: StellarAllowanceRequest) {
    return apiFetch<StellarPreparedAllowance>(`/api/vault/${vaultId}/stellar-allowances/prepare`, {
      method: "POST", body: JSON.stringify(request),
    });
  },
  submitStellarAllowance(vaultId: string, id: string, signedXdr: string) {
    return apiFetch<StellarAllowanceConfirmation>(`/api/vault/${vaultId}/stellar-allowances/submit`, {
      method: "POST", body: JSON.stringify({ id, signedXdr }),
    });
  },
  stellarAllowanceConfirmation(vaultId: string, hash: string, expiresAt: number) {
    return apiFetch<StellarAllowanceConfirmation>(`/api/vault/${vaultId}/stellar-allowances/confirmation/${encodeURIComponent(hash)}?expiresAt=${expiresAt}`);
  },

  nairaRate() { return apiFetch<NairaRate>("/api/market/usd-ngn", { signal: AbortSignal.timeout(8000) }); },
  get baseUrl() { return resolveApiBase(); },

  verifyUtility(serviceId: string, billersCode: string, signal?: AbortSignal) {
    return apiFetch<{ customerName?: string; currentPlan?: string; source?: string }>("/api/utilities/verify", {
      method: "POST", body: JSON.stringify({ serviceId, billersCode }), signal,
    });
  },

  threads<T>(vaultId:string, init?:RequestInit) {
    return apiFetch<T[]>("/api/vault/"+encodeURIComponent(vaultId)+"/threads",init);
  },

  chatWithBob(
    vaultId: string,
    message: string,
    signal?: AbortSignal,
    timezone?: string,
    selection?: string,
    temporaryChat?: boolean
  ) {
    const resolvedTz =
      timezone ||
      (typeof Intl !== "undefined"
        ? Intl.DateTimeFormat().resolvedOptions().timeZone
        : "UTC");
    let threadId: string | undefined;
    if (!temporaryChat) {
      try { threadId = sessionStorage.getItem("bob-current-" + vaultId) || undefined; } catch { /* Private browsing */ }
    }
    return apiFetch<BobChatReply>(`/api/vault/${encodeURIComponent(vaultId)}/chat`, {
      method: "POST",
      body: JSON.stringify({
        message,
        timezone: resolvedTz,
        selection,
        ...(temporaryChat ? { temporaryChat: true } : { threadId }),
      }),
      signal,
    });
  },

  approveBobWallet(vaultId: string, token: string) {
    return apiFetch<{ snapshot: DashboardSnapshot }>("/api/vault/" + encodeURIComponent(vaultId) + "/chat/approve", {
      method: "POST", body: JSON.stringify({ token }),
    });
  },

  requestEmailCode(email: string, purpose: "signup" | "reset") {
    return apiFetch<{ required: boolean }>("/api/auth/email-code", {
      method: "POST", body: JSON.stringify({ email, purpose }),
    });
  },

  resetPassword(email: string, code: string, password: string) {
    return apiFetch<{ ok: boolean }>("/api/auth/reset-password", {
      method: "POST", body: JSON.stringify({ email, code, password }),
    });
  },

  async authSignup(payload: { name: string; username?: string; email: string; password: string; code?: string }) {
    const res = await apiFetch<AuthSessionResponse>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return rememberSession(res);
  },

  async authLogin(payload: { email: string; password: string }) {
    const res = await apiFetch<AuthSessionResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return rememberSession(res);
  },

  async dashboard(): Promise<{user: AuthUser; pinAccess: "setup" | "unlock" | "ready"; snapshot?: DashboardSnapshot}> {
    const fresh = pendingPin;
    pendingPin = undefined;
    if (fresh && fresh.token === getSavedAuthToken()) {
      return {user: fresh.user, pinAccess: fresh.user.hasPin ? "unlock" : "setup"};
    }
    return apiFetch("/api/auth/me?dashboard=1");
  },

  authMe(active = false) {
    return apiFetch<{ user: AuthUser; pinAccess: "setup" | "unlock" | "ready" }>(`/api/auth/me${active ? "?active=1" : ""}`);
  },

  requestPinCode() { return apiFetch<{ok:true}>("/api/auth/pin/request-reset",{method:"POST",body:"{}"}); },
  resetPin(code:string,pin:string) { return apiFetch<{ok:true}>("/api/auth/pin/reset",{method:"POST",body:JSON.stringify({code,pin})}); },
  async submitPin(operation: "setup" | "unlock", pin: string) {
    const result = await apiFetch<{ user: AuthUser; snapshot?: DashboardSnapshot }>(`/api/auth/pin/${operation}?dashboard=1`, {
      method: "POST", body: JSON.stringify({ pin }),
    });
    pendingPin = undefined;
    return result;
  },

  async exchangeGoogle(code: string, verifier: string) {
    const session = await apiFetch<AuthSessionResponse>("/api/auth/google", {
      method: "POST", body: JSON.stringify({ code, verifier }),
    });
    return rememberSession(session);
  },

  linkGoogle(code: string, verifier: string, password: string) {
    return apiFetch<{ ok: boolean }>("/api/auth/google/link", {
      method: "POST", body: JSON.stringify({ code, verifier, password }),
    });
  },

  setPinTimeout(timeoutMinutes: number) {
    return apiFetch<{ user: AuthUser }>("/api/auth/pin/settings", {
      method: "POST", body: JSON.stringify({ timeoutMinutes }),
    });
  },

  createTestnetWallet(vaultId: string) {
    return apiFetch<DashboardSnapshot>(`/api/vault/${vaultId}/wallet`, { method: "POST" });
  },

  requestTestnetFunds(vaultId: string) {
    return apiFetch<{ status: "funded" | "already-funded" | "pending"; balance: string | null }>(
      `/api/vault/${vaultId}/wallet/faucet`, { method: "POST" }
    );
  },

  getTestnetWalletBalance(vaultId: string, signal?: AbortSignal) {
    return apiFetch<{ balance: string | null }>(`/api/vault/${vaultId}/wallet/balance`, { signal });
  },

  getTestnetWalletRecovery(vaultId: string, pin: string, signal: AbortSignal) {
    return apiFetch<{ publicKey: string; secretKey: string; network: "TESTNET" }>(
      `/api/vault/${vaultId}/wallet/recovery`, { method: "POST", body: JSON.stringify({ pin }), signal }
    );
  },

  async authLogout() {
    const revoke = apiFetch<{ ok: boolean }>("/api/auth/logout", { method: "POST", keepalive: true });
    saveAuthToken(null);
    try { window.localStorage.removeItem("payeven_vault_id"); } catch { /* Storage restricted */ }
    await revoke.catch(() => undefined);
  },

  getVault(vaultId?: string) {
    const query = vaultId ? `?vaultId=${encodeURIComponent(vaultId)}` : "";
    return apiFetch<DashboardSnapshot>(`/api/vault${query}`);
  },

  createDemoVault(displayName?: string, freighterPublicKey?: string) {
    return apiFetch<DashboardSnapshot>("/api/vault/demo", {
      method: "POST",
      body: JSON.stringify({ displayName, freighterPublicKey }),
    });
  },

  connectFreighter(vaultId: string, publicKey: string) {
    return apiFetch<DashboardSnapshot>(
      `/api/vault/${vaultId}/connect-freighter`,
      {
        method: "POST",
        body: JSON.stringify({ publicKey }),
      }
    );
  },

  fundVault(vaultId: string, amountNgn: number) {
    return apiFetch<DashboardSnapshot>(`/api/vault/${vaultId}/fund`, {
      method: "POST",
      body: JSON.stringify({ amountNgn }),
    });
  },

  createCard(
    vaultId: string,
    payload: {
      label: string;
      category: CardCategory;
      linkedService: string;
      allowedMerchants?: string[];
      tag: string;
      monthlyBudgetNgn: number;
      initialAllocationNgn: number;
      inactivityThresholdDays: number;
      autoSweepEnabled: boolean;
      isFreeTrial?: boolean;
      trialDaysTotal?: number | null;
      trialDaysRemaining?: number | null;
    }
  ) {
    return apiFetch<DashboardSnapshot>(`/api/vault/${vaultId}/cards`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateCardMerchants(
    vaultId: string,
    cardId: string,
    allowedMerchants: string[]
  ) {
    return apiFetch<DashboardSnapshot>(
      `/api/vault/${vaultId}/cards/${cardId}/merchants`,
      {
        method: "PATCH",
        body: JSON.stringify({ allowedMerchants }),
      }
    );
  },

  updateActivity(vaultId: string, cardId: string, daysInactive: number) {
    return apiFetch<DashboardSnapshot>(
      `/api/vault/${vaultId}/cards/${cardId}/activity`,
      {
        method: "PATCH",
        body: JSON.stringify({ daysInactive }),
      }
    );
  },

  freezeCard(
    vaultId: string,
    cardId: string,
    sweepToYield = true,
    cancellationMemo?: string
  ) {
    return apiFetch<{
      snapshot: DashboardSnapshot;
      stellarTxHash: string | null;
    }>(`/api/vault/${vaultId}/cards/${cardId}/freeze`, {
      method: "POST",
      body: JSON.stringify({ sweepToYield, cancellationMemo }),
    });
  },

  unfreezeCard(vaultId: string, cardId: string) {
    return apiFetch<DashboardSnapshot>(
      `/api/vault/${vaultId}/cards/${cardId}/unfreeze`,
      { method: "POST" }
    );
  },

  deleteCard(vaultId: string, cardId: string) {
    return apiFetch<DashboardSnapshot>(
      `/api/vault/${vaultId}/cards/${cardId}`,
      { method: "DELETE" }
    );
  },

  simulateCharge(
    vaultId: string,
    cardId: string,
    merchant: string,
    amountNgn: number
  ) {
    return apiFetch<{
      approved: boolean;
      reason: string;
      snapshot: DashboardSnapshot;
    }>(`/api/vault/${vaultId}/cards/${cardId}/simulate-charge`, {
      method: "POST",
      body: JSON.stringify({ merchant, amountNgn }),
    });
  },

  runAgentScan(vaultId: string) {
    return apiFetch<{
      newProposalsCount: number;
      autoExecutedCount: number;
      snapshot: DashboardSnapshot;
    }>(`/api/vault/${vaultId}/agent/scan`, { method: "POST" });
  },

  approveProposal(
    vaultId: string,
    proposalId: string,
    cancellationMemo?: string
  ) {
    return apiFetch<DashboardSnapshot>(
      `/api/vault/${vaultId}/agent/proposals/${proposalId}/approve`,
      {
        method: "POST",
        body: JSON.stringify({ cancellationMemo }),
      }
    );
  },

  rejectProposal(vaultId: string, proposalId: string) {
    return apiFetch<DashboardSnapshot>(
      `/api/vault/${vaultId}/agent/proposals/${proposalId}/reject`,
      { method: "POST" }
    );
  },

  parseBatchList(
    vaultId: string,
    rawText: string,
    taskType: TaskType,
    defaultAmountNgn: number
  ) {
    return apiFetch<{
      recipients: TaskRecipient[];
      warnings: string[];
      summary: string;
      providerUsed: string;
    }>(`/api/vault/${vaultId}/tasks/parse-batch`, {
      method: "POST",
      body: JSON.stringify({ rawText, taskType, defaultAmountNgn }),
    });
  },

  createTask(
    vaultId: string,
    payload: {
      title: string;
      tag: string;
      taskType: TaskType;
      linkedCardId?: string | null;
      schedule: TaskSchedule;
      recipients: TaskRecipient[];
    }
  ) {
    return apiFetch<DashboardSnapshot>(`/api/vault/${vaultId}/tasks`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  runTask(vaultId: string, taskId: string) {
    return apiFetch<{
      mode: "EXECUTED" | "QUEUED_FOR_APPROVAL";
      stellarTxHash: string | null;
      receiptUrl: string | null;
      snapshot: DashboardSnapshot;
    }>(`/api/vault/${vaultId}/tasks/${taskId}/run`, { method: "POST" });
  },

  deleteTask(vaultId: string, taskId: string) {
    return apiFetch<DashboardSnapshot>(
      `/api/vault/${vaultId}/tasks/${taskId}`,
      { method: "DELETE" }
    );
  },

  signTurboAgreement(
    vaultId: string,
    payload: {
      signerName: string;
      maxPerTxNgn: number;
      maxMonthlyNgn: number;
      allowedTags: string[];
      acceptedRiskDisclosure: true;
    }
  ) {
    return apiFetch<DashboardSnapshot>(`/api/vault/${vaultId}/turbo/sign`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  triggerKillSwitch(vaultId: string) {
    return apiFetch<DashboardSnapshot>(
      `/api/vault/${vaultId}/turbo/kill-switch`,
      { method: "POST" }
    );
  },

  getMultiWallet(vaultId: string) {
    const key = JSON.stringify([vaultId, getSavedAuthToken()]);
    const current = walletReads.get(key);
    if (current) return current;
    const request = apiFetch<MultiWalletPortfolio>("/api/vault/" + vaultId + "/wallets")
      .finally(() => walletReads.delete(key));
    walletReads.set(key, request);
    return request;
  },

  createMultiWallet(vaultId: string) {
    return apiFetch<MultiWalletPortfolio>(`/api/vault/${vaultId}/wallets/create`, {
      method: "POST",
    });
  },

  syncMultiWallet(vaultId: string) {
    return apiFetch<{ portfolio: MultiWalletPortfolio; syncedChains: WalletChainId[] }>(
      `/api/vault/${vaultId}/wallets/sync`,
      { method: "POST" }
    );
  },

  requestChainFaucet(vaultId: string, chainId: WalletChainId) {
    return apiFetch<{
      portfolio: MultiWalletPortfolio;
      note: string;
      mode?: "ON_CHAIN" | "PENDING" | "SANDBOX_FALLBACK";
      txHash?: string | null;
    }>(
      `/api/vault/${vaultId}/wallets/${chainId}/faucet`,
      { method: "POST" }
    );
  },

  sendChainTransfer(
    vaultId: string,
    chainId: WalletChainId,
    payload: { destination: string; amountUsd: number; memo?: string }
  ) {
    return apiFetch<{ portfolio: MultiWalletPortfolio; txRef: string; mode?: "ON_CHAIN" }>(
      `/api/vault/${vaultId}/wallets/${chainId}/send`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  },

  lookupCoinGeckoToken(query: string) {
    return apiFetch<{
      query: string;
      id: string;
      symbol: string;
      name: string;
      network: string;
      priceUsd: number | null;
      change24hPct: number | null;
      marketCapUsd: number | null;
      volume24hUsd: number | null;
      summary: string;
      source: "coingecko_pro" | "coingecko_public" | "coinmarketcap_public" | "fallback";
      attribution: string;
      attributionUrl: string;
      fetchedAt: string;
    }>(`/api/market/coingecko/lookup?q=${encodeURIComponent(query)}`);
  },

  persistAutopilotAllocations(
    vaultId: string,
    payload: { reserveNgn?: number; allocations: Array<{ taskId: string; amountNgn: number }> }
  ) {
    return apiFetch<{ autopilot: AutopilotState; snapshot: DashboardSnapshot }>(
      `/api/vault/${encodeURIComponent(vaultId)}/autopilot/allocations`,
      { method: "POST", body: JSON.stringify(payload) }
    );
  },

  authoriseAutopilotTask(
    vaultId: string,
    taskId: string,
    payload: { maxAmountNgn: number; expiresAt: string }
  ) {
    return apiFetch<{ authorisation: AutopilotAuthorisation; snapshot: DashboardSnapshot }>(
      `/api/vault/${encodeURIComponent(vaultId)}/autopilot/authorisations/${encodeURIComponent(taskId)}`,
      { method: "POST", body: JSON.stringify(payload) }
    );
  },

  revokeAutopilotTask(vaultId: string, taskId: string) {
    return apiFetch<{ snapshot: DashboardSnapshot }>(
      `/api/vault/${encodeURIComponent(vaultId)}/autopilot/authorisations/${encodeURIComponent(taskId)}`,
      { method: "DELETE" }
    );
  },

  runDueAutopilotBills(vaultId: string) {
    return apiFetch<{
      outcomes: Array<{ taskId: string; title: string; status: string; amountNgn: number; cycleKey: string | null }>;
      snapshot: DashboardSnapshot;
    }>(`/api/vault/${encodeURIComponent(vaultId)}/autopilot/run-due`, { method: "POST" });
  },

  previewEmergencyMode(vaultId: string) {
    return apiFetch<EmergencyModePreview>(
      `/api/vault/${encodeURIComponent(vaultId)}/emergency/preview`
    );
  },

  pauseEmergencyBills(vaultId: string, taskIds: string[]) {
    return apiFetch<{
      pausedIds: string[];
      releasedNgn: number;
      disclaimer: string;
      snapshot: DashboardSnapshot;
    }>(`/api/vault/${encodeURIComponent(vaultId)}/emergency/pause`, {
      method: "POST",
      body: JSON.stringify({ taskIds, confirm: true }),
    });
  },

  resumeEmergencyBills(vaultId: string, taskIds: string[]) {
    return apiFetch<{
      resumedIds: string[];
      nextCycles: Record<string, string | null>;
      snapshot: DashboardSnapshot;
    }>(`/api/vault/${encodeURIComponent(vaultId)}/emergency/resume`, {
      method: "POST",
      body: JSON.stringify({ taskIds }),
    });
  },

  updateWeeklyReportSettings(
    vaultId: string,
    payload: { enabled: boolean; timezone?: string; dayOfWeek?: number; hourLocal?: number }
  ) {
    return apiFetch<{ settings: WeeklyReportSettings; snapshot: DashboardSnapshot }>(
      `/api/vault/${encodeURIComponent(vaultId)}/weekly-report/settings`,
      { method: "PATCH", body: JSON.stringify(payload) }
    );
  },

  getWeeklyPrivateReport(vaultId: string, week?: string) {
    const query = week ? `?week=${encodeURIComponent(week)}` : "";
    return apiFetch<{ weekKey: string; text: string; sentAt: string | null }>(
      `/api/vault/${encodeURIComponent(vaultId)}/weekly-report${query}`
    );
  },

  updateProjectPayoutDraft(
    vaultId: string,
    draftId: string,
    payload: {
      expectedVersion: number;
      recipients: Array<{ collaboratorId?: string | null; name: string; stellarAddress: string; amountXlm: string }>;
    }
  ) {
    return apiFetch<{ draft: PayoutDraft }>(
      `/api/vault/${encodeURIComponent(vaultId)}/payout-drafts/${encodeURIComponent(draftId)}`,
      { method: "PATCH", body: JSON.stringify(payload) }
    );
  },

  getProjectPayoutDraft(vaultId: string, draftId: string) {
    return apiFetch<{ draft: PayoutDraft }>(
      `/api/vault/${encodeURIComponent(vaultId)}/payout-drafts/${encodeURIComponent(draftId)}`
    );
  },

  approveProjectPayoutDraft(vaultId: string, draftId: string, expectedVersion: number) {
    return apiFetch<{ draft: PayoutDraft }>(
      `/api/vault/${encodeURIComponent(vaultId)}/payout-drafts/${encodeURIComponent(draftId)}/approve`,
      { method: "POST", body: JSON.stringify({ expectedVersion }) }
    );
  },

  cancelProjectPayoutDraft(vaultId: string, draftId: string) {
    return apiFetch<{ draft: PayoutDraft }>(
      `/api/vault/${encodeURIComponent(vaultId)}/payout-drafts/${encodeURIComponent(draftId)}/cancel`,
      { method: "POST" }
    );
  },

  listProjects(vaultId: string) {
    return apiFetch<{ projects: ProjectRecord[] }>(`/api/vault/${encodeURIComponent(vaultId)}/projects`);
  },

  createProject(vaultId: string, payload: { name: string; clientName?: string | null; notes?: string | null }) {
    return apiFetch<{ project: ProjectRecord }>(`/api/vault/${encodeURIComponent(vaultId)}/projects`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  listProjectCollaborators(vaultId: string, projectId: string) {
    return apiFetch<{ collaborators: ProjectCollaborator[] }>(
      `/api/vault/${encodeURIComponent(vaultId)}/projects/${encodeURIComponent(projectId)}/collaborators`
    );
  },

  addProjectCollaborator(
    vaultId: string,
    projectId: string,
    payload: { name: string; role?: string | null; stellarAddress: string }
  ) {
    return apiFetch<{ collaborator: ProjectCollaborator }>(
      `/api/vault/${encodeURIComponent(vaultId)}/projects/${encodeURIComponent(projectId)}/collaborators`,
      { method: "POST", body: JSON.stringify(payload) }
    );
  },

  confirmProjectCollaborator(
    vaultId: string,
    projectId: string,
    collaboratorId: string,
    stellarAddress: string
  ) {
    return apiFetch<{ collaborator: ProjectCollaborator }>(
      `/api/vault/${encodeURIComponent(vaultId)}/projects/${encodeURIComponent(projectId)}/collaborators/${encodeURIComponent(collaboratorId)}/confirm`,
      { method: "POST", body: JSON.stringify({ stellarAddress }) }
    );
  },

  updateProjectCollaboratorAddress(
    vaultId: string,
    projectId: string,
    collaboratorId: string,
    stellarAddress: string
  ) {
    return apiFetch<{ collaborator: ProjectCollaborator; invalidatedDraftIds: string[] }>(
      `/api/vault/${encodeURIComponent(vaultId)}/projects/${encodeURIComponent(projectId)}/collaborators/${encodeURIComponent(collaboratorId)}`,
      { method: "PATCH", body: JSON.stringify({ stellarAddress }) }
    );
  },

  recordProjectAllocation(
    vaultId: string,
    projectId: string,
    payload: { kind: ProjectAllocationKind; amountXlm: string; note?: string; idempotencyKey?: string }
  ) {
    return apiFetch<{ project: ProjectRecord; allocation: ProjectAllocationEntry; deduplicated: boolean }>(
      `/api/vault/${encodeURIComponent(vaultId)}/projects/${encodeURIComponent(projectId)}/allocations`,
      { method: "POST", body: JSON.stringify(payload) }
    );
  },

  listProjectAllocations(vaultId: string, projectId: string) {
    return apiFetch<{ allocations: ProjectAllocationEntry[] }>(
      `/api/vault/${encodeURIComponent(vaultId)}/projects/${encodeURIComponent(projectId)}/allocations`
    );
  },

  listProjectPayoutDrafts(vaultId: string, projectId?: string) {
    const q = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
    return apiFetch<{ drafts: PayoutDraft[] }>(`/api/vault/${encodeURIComponent(vaultId)}/payout-drafts${q}`);
  },

  createProjectPayoutDraft(
    vaultId: string,
    payload: {
      projectId: string;
      recipients: Array<{ collaboratorId?: string | null; name: string; stellarAddress: string; amountXlm: string }>;
    }
  ) {
    return apiFetch<{ draft: PayoutDraft }>(`/api/vault/${encodeURIComponent(vaultId)}/payout-drafts`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  getStellarAccountSnapshot(vaultId: string, publicKey: string) {
    return apiFetch<{ snapshot: WalletReserveSnapshot | null }>(
      `/api/vault/${encodeURIComponent(vaultId)}/stellar-account-snapshot?publicKey=${encodeURIComponent(publicKey)}`
    );
  },

  preparePayoutTransaction(
    vaultId: string,
    draftId: string,
    payload: { expectedVersion: number; sourceAccount: string }
  ) {
    return apiFetch<{ attempt: PayoutAttemptRecord; networkPassphrase: string }>(
      `/api/vault/${encodeURIComponent(vaultId)}/payout-drafts/${encodeURIComponent(draftId)}/prepare-tx`,
      { method: "POST", body: JSON.stringify(payload) }
    );
  },

  submitPayoutAttempt(vaultId: string, attemptId: string, signedXdr: string) {
    return apiFetch<{ attempt: PayoutAttemptRecord }>(
      `/api/vault/${encodeURIComponent(vaultId)}/payout-attempts/${encodeURIComponent(attemptId)}/submit`,
      { method: "POST", body: JSON.stringify({ signedXdr }) }
    );
  },

  reconcilePayoutAttempt(vaultId: string, attemptId: string) {
    return apiFetch<{ attempt: PayoutAttemptRecord }>(
      `/api/vault/${encodeURIComponent(vaultId)}/payout-attempts/${encodeURIComponent(attemptId)}/reconcile`,
      { method: "POST" }
    );
  },

  rejectPayoutAttempt(vaultId: string, attemptId: string, reason?: string) {
    return apiFetch<{ attempt: PayoutAttemptRecord }>(
      `/api/vault/${encodeURIComponent(vaultId)}/payout-attempts/${encodeURIComponent(attemptId)}/reject`,
      { method: "POST", body: JSON.stringify({ reason }) }
    );
  },

  listPayoutAttempts(vaultId: string, projectId?: string) {
    const q = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
    return apiFetch<{ attempts: PayoutAttemptRecord[] }>(`/api/vault/${encodeURIComponent(vaultId)}/payout-attempts${q}`);
  },

  createProjectInvoice(
    vaultId: string,
    projectId: string,
    payload: { destinationAddress: string; amountXlm: string; clientLabel?: string | null; description?: string | null }
  ) {
    return apiFetch<{ invoice: ProjectInvoiceRecord }>(
      `/api/vault/${encodeURIComponent(vaultId)}/projects/${encodeURIComponent(projectId)}/invoices`,
      { method: "POST", body: JSON.stringify(payload) }
    );
  },

  listProjectInvoices(vaultId: string, projectId?: string) {
    const q = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
    return apiFetch<{ invoices: ProjectInvoiceRecord[] }>(`/api/vault/${encodeURIComponent(vaultId)}/invoices${q}`);
  },

  reconcileProjectInvoice(vaultId: string, invoiceId: string) {
    return apiFetch<{
      invoice: ProjectInvoiceRecord;
      matched: boolean;
      deduplicated: boolean;
      notification: string | null;
      ignoredReasons: string[];
    }>(`/api/vault/${encodeURIComponent(vaultId)}/invoices/${encodeURIComponent(invoiceId)}/reconcile`, {
      method: "POST",
    });
  },
};
