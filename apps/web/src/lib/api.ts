import type {
  AuthSessionResponse,
  AuthUser,
  BobChatReply,
  CardCategory,
  DashboardSnapshot,
  TaskRecipient,
  TaskSchedule,
  TaskType,
} from "@payfair/shared";

function resolveApiBase(): string {
  if (process.env.NEXT_PUBLIC_API_URL) {
    return process.env.NEXT_PUBLIC_API_URL.replace(/\/$/, "");
  }
  if (typeof window !== "undefined" && window.location.hostname) {
    return `${window.location.protocol}//${window.location.hostname}:4000`;
  }
  return "http://localhost:4000";
}

const API_BASE = "http://localhost:4000";

const TOKEN_KEY = "payeven_session_token";

export function getSavedAuthToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function saveAuthToken(token: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Ignore storage errors
  }
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getSavedAuthToken();
  const base = resolveApiBase();
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      typeof data?.error === "string"
        ? data.error
        : `Request failed (${res.status})`;
    throw new Error(message);
  }
  return data as T;
}

export const payfairApi = {
  baseUrl: API_BASE,

  chatWithBob(vaultId: string, message: string, signal?: AbortSignal) {
    return apiFetch<BobChatReply>(`/api/vault/${encodeURIComponent(vaultId)}/chat`, {
      method: "POST",
      body: JSON.stringify({ message }),
      signal,
    });
  },

  async authSignup(payload: { name: string; email: string; password: string }) {
    const res = await apiFetch<AuthSessionResponse>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    saveAuthToken(res.token);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("payeven_vault_id", res.user.vaultId);
    }
    return res;
  },

  async authLogin(payload: { email: string; password: string }) {
    const res = await apiFetch<AuthSessionResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    saveAuthToken(res.token);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("payeven_vault_id", res.user.vaultId);
    }
    return res;
  },

  authMe() {
    return apiFetch<{ user: AuthUser }>("/api/auth/me");
  },

  async authLogout() {
    try {
      await apiFetch<{ ok: boolean }>("/api/auth/logout", { method: "POST" });
    } finally {
      saveAuthToken(null);
      if (typeof window !== "undefined") {
        window.localStorage.removeItem("payeven_vault_id");
      }
    }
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
};
