"use client";
import {OverviewDashboard} from "./OverviewDashboard";
import {WalletPortfolio} from "./WalletPortfolio";
import {bobTools} from "./BobTools";
import {clearConnections} from "@/lib/connectedWallets";
import "./phase5.css";

import { useStartupDelay } from "@/lib/useStartupDelay";

import { SolPaymentProvider } from "./SolPayment";
import { StellarAllowanceProvider } from "./StellarAllowance";

import dynamic from "next/dynamic";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ArrowClockwise,
  ArrowSquareOut,
  Bell,
  CaretLeft,
  CaretRight,
  ChartLineUp,
  ChatCircleDots,
  Check,
  Coins,
  Copy,
  CreditCard,
  Gear,
  Lightning,
  List,
  MagnifyingGlass,
  Moon,
  Plus,
  Printer,
  Prohibit,
  Receipt,
  Robot,
  SignOut,
  Sun,
  Wallet,
  X,
} from "@phosphor-icons/react";
import {
  formatNgn,
  MAX_SUB_CARDS,
  stellarExplorerTxUrl,
  type AgentProposal,
  type AgentTask,
  type AuthUser,
  type BobBillsAction,
  type DashboardSnapshot,
  type LedgerTransaction,
  type VirtualSubCard,
} from "@payfair/shared";
import { ApiRequestError, getSavedAuthToken, payfairApi } from "@/lib/api";
import { connectFreighterExtension } from "@/lib/freighter";
import type { CardStylePreference } from "./CardFlowerDeck";
import { ConfirmModal } from "./ConfirmModal";
import { PinGate } from "./PinGate";
import { PayEvenMark } from "./Navbar";
import { OgletFace, type OgletAgentId } from "./OgletAgentCrew";
import { OgletMiniBuddy } from "./OgletMiniBuddy";
import { SearchModal, type SearchItem } from "./SiteUtilities";
import { useTheme } from "./ThemeProvider";

const renderTabLoading = () => <p className="py-8 text-sm text-[var(--pe-muted)]" role="status">Loading…</p>;
const CreateCardModal = dynamic(() => import("./CreateCardModal").then(m => m.CreateCardModal), { loading: renderTabLoading });
const ReceiptModal = dynamic(() => import("./ReceiptModal").then(m => m.ReceiptModal), { loading: renderTabLoading });
const CancellationMemoModal = dynamic(() => import("./CancellationMemoModal").then(m => m.CancellationMemoModal), { loading: renderTabLoading });
const TurboAgreementModal = dynamic(() => import("./TurboAgreementModal").then(m => m.TurboAgreementModal), { loading: renderTabLoading });
const WelcomeTutorialModal = dynamic(() => import("./WelcomeTutorialModal").then(m => m.WelcomeTutorialModal), { loading: renderTabLoading });
const CardFlowerDeck = dynamic(() => import("./CardFlowerDeck").then(m => m.CardFlowerDeck), { loading: renderTabLoading });
const AgentsStudio = dynamic(() => import("./AgentsStudio").then(module => module.AgentsStudio), { loading: renderTabLoading });
const AiChatWorkspace = dynamic(() => import("./AiChatWorkspace").then(module => module.AiChatWorkspace), { loading: renderTabLoading });
const AlertsInbox = dynamic(() => import("./AlertsInbox").then(module => module.AlertsInbox), { loading: renderTabLoading });
const BudgetPrioritiesPanel = dynamic(() => import("./BudgetPrioritiesPanel").then(module => module.BudgetPrioritiesPanel), { loading: renderTabLoading });
const ProfileSettingsPanel = dynamic(() => import("./ProfileSettingsPanel").then(module => module.ProfileSettingsPanel), { loading: renderTabLoading });
const TaskStudio = dynamic(() => import("./TaskStudio").then(module => module.TaskStudio), { loading: renderTabLoading });
const ProjectsWorkspace = dynamic(() => import("./ProjectsWorkspace").then(module => module.ProjectsWorkspace), { loading: renderTabLoading });
const StellarActivityPanel = dynamic(() => import("./StellarActivityPanel").then(module => module.StellarActivityPanel), { loading: renderTabLoading });

const workspaceTabs = ["chat", "projects", "wallet", "activity", "settings", "dashboard", "alerts", "agents", "cards", "bills", "yield"] as const;
type TabId = (typeof workspaceTabs)[number];

function isWorkspaceTab(value: string | null): value is TabId {
  return workspaceTabs.some(tab => tab === value);
}

type TxFilter = "all" | "yield" | "bills" | "blocked";

export function DashboardClient({ initial }: {
  initial?: { user: AuthUser; snapshot: DashboardSnapshot };
}) {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const { theme, toggleTheme } = useTheme();
  const [authUser, setAuthUser] = useState<AuthUser | null>(initial?.user ?? null);
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(initial?.snapshot ?? null);
  const [pinGate, setPinGate] = useState<"setup" | "unlock" | null>(null);
  const [loading, setLoading] = useState(!initial);
  const slowStart = useStartupDelay(loading);
  const [vaultError, setVaultError] = useState("");
  const [busy, setBusy] = useState(false);
  const tabAlias = useSearchParams().get("tab");
  const requestedTab = tabAlias === "bobs" ? "agents" : tabAlias === "home" ? "chat" : tabAlias;
  const activeTab = isWorkspaceTab(requestedTab) ? requestedTab : "dashboard";
  // Start the requested chunk while authentication or the outgoing transition runs.
  useEffect(() => {
    const loaders = {
      cards: () => import("./CardFlowerDeck"),
      chat: () => import("./AiChatWorkspace"),
      projects: () => import("./ProjectsWorkspace"),
      activity: () => import("./StellarActivityPanel"),
      wallet: () => import("./WalletPortfolio"),
      alerts: () => import("./AlertsInbox"),
      agents: () => import("./AgentsStudio"),
      bills: () => import("./TaskStudio"),
      settings: () => import("./ProfileSettingsPanel"),
      yield: () => import("./BudgetPrioritiesPanel"),
    };
    if (activeTab !== "dashboard" && getSavedAuthToken()) void loaders[activeTab]().catch(() => {});
  }, [activeTab]);
  const setActiveTab = useCallback((tab: TabId) => {
    const url = new URL(window.location.href);
    if (tab === activeTab) return;
    if (tab === "dashboard") url.searchParams.delete("tab");
    else url.searchParams.set("tab", tab);
    window.history.pushState(null, "", url);
  }, [activeTab]);
  const [bobBillsAction, setBobBillsAction] = useState<BobBillsAction | null>(null);
  useEffect(() => { if (activeTab !== "bills") setBobBillsAction(null); }, [activeTab]);
  const [focusedAgent, setFocusedAgent] = useState<OgletAgentId>("cookie");
  const [focusedBobId, setFocusedBobId] = useState<string>("bob_primary");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toolRequest,setToolRequest]=useState<{prompt:string}>();
  const [searchOpen, setSearchOpen] = useState(false);
  const [createCardOpen, setCreateCardOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    const syncOnline = () => setIsOffline(typeof navigator !== "undefined" && !navigator.onLine);
    syncOnline();
    window.addEventListener("offline", syncOnline);
    window.addEventListener("online", syncOnline);
    return () => {
      window.removeEventListener("offline", syncOnline);
      window.removeEventListener("online", syncOnline);
    };
  }, []);
  const [turboModalOpen, setTurboModalOpen] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [txFilter, setTxFilter] = useState<TxFilter>("all");
  const [receiptTx, setReceiptTx] = useState<LedgerTransaction | null>(null);
  const [memoTarget, setMemoTarget] = useState<{
    card: VirtualSubCard;
    mode: "card" | "proposal";
    proposalId?: string;
  } | null>(null);
  const [cardStyles, setCardStyles] = useState<
    Record<string, CardStylePreference>
  >({});

  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const [toast, setToast] = useState<{
    text: string;
    txUrl?: string | null;
    receipt?: LedgerTransaction | null;
  } | null>(null);

  const notify = useCallback(
    (
      text: string,
      txUrl?: string | null,
      receipt?: LedgerTransaction | null
    ) => {
      setToast({ text, txUrl, receipt });
    },
    []
  );

  // Only read job outcomes. Leaving the app must not keep the PIN session active.
  const jobsVault = snapshot?.vault.id;
  useEffect(() => {
    if (!jobsVault) return;
    let closed = false;
    const check = async () => {
      if (closed || document.hidden) return;
      try {
        const jobs = await payfairApi.projectJobs(jobsVault);
        if (closed) return;
        const key = "payeven:last-project-result:" + jobsVault;
        const result = jobs.find(j=>["confirmed","failed","expired","cancelled"].includes(j.state));
        if (!result || localStorage.getItem(key) === result.id + result.state) return;
        localStorage.setItem(key, result.id + result.state);
        notify(result.name + " · " + result.total + " " + result.asset + " · " + result.state,
          result.hash ? "https://stellar.expert/explorer/testnet/tx/" + result.hash : null);
      } catch { /* Projects also shows the durable receipt when the session is ready. */ }
    };
    void check();
    const timer = setInterval(check, 30000);
    window.addEventListener("focus", check);
    return () => { closed = true; clearInterval(timer); window.removeEventListener("focus", check); };
  }, [jobsVault, notify]);

  // Load saved card and sidebar preferences.
  useEffect(() => {
    try {
      const savedStyles = window.localStorage.getItem("payeven_card_styles");
      if (savedStyles) {
        setCardStyles(JSON.parse(savedStyles));
      }
      const savedCollapsed = window.localStorage.getItem("payeven_sidebar_collapsed");
      if (savedCollapsed === "1") {
        setSidebarCollapsed(true);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (!authUser || !snapshot) return;
    const isFreshEmptyVault =
      snapshot.cards.length === 0 &&
      snapshot.tasks.length === 0 &&
      snapshot.vault.mainBalanceNgn === 0 &&
      snapshot.vault.yieldBalanceNgn === 0;
    if (!isFreshEmptyVault) return;
    try {
      const done = window.localStorage.getItem(`payeven_tutorial_done_${authUser.id}`);
      if (!done) setTutorialOpen(true);
    } catch {
      setTutorialOpen(true);
    }
  }, [authUser, snapshot]);

  const updateCardStyle = useCallback(
    (cardId: string, next: Partial<CardStylePreference>) => {
      setCardStyles((prev) => {
        const current = prev[cardId] || {
          colorId: "burnt-orange",
          network: "verve",
        };
        const updated = {
          ...prev,
          [cardId]: { ...current, ...next },
        };
        try {
          window.localStorage.setItem(
            "payeven_card_styles",
            JSON.stringify(updated)
          );
        } catch {
          // Ignore
        }
        return updated;
      });
    },
    []
  );

  const loadVault = useCallback(async () => {
    setLoading(true);
    setVaultError("");
    try {
      if (!getSavedAuthToken()) {
        router.replace("/login");
        return;
      }
      const { user, pinAccess, snapshot: initial } = await payfairApi.dashboard();
      setAuthUser(user);
      if (pinAccess !== "ready") {
        setSnapshot(null);
        setPinGate(pinAccess === "setup" ? "setup" : "unlock");
        return;
      }
      setPinGate(null);
      const data = initial ?? await payfairApi.getVault(user.vaultId);
      setSnapshot(data);
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 401) router.replace("/login");
      else if (error instanceof ApiRequestError && error.status === 423) setPinGate("unlock");
      else setVaultError(error instanceof Error ? error.message : "Could not load your dashboard.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  async function finishPin(user: AuthUser, initial?: DashboardSnapshot) {
    try {
      const data = initial ?? await payfairApi.getVault(user.vaultId);
      setAuthUser(user);
      setSnapshot(data);
      setVaultError("");
      setPinGate(null);
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 401) router.replace("/login");
      else if (error instanceof ApiRequestError && error.status === 423) setPinGate("unlock");
      else {
        setVaultError(error instanceof Error ? error.message : "Could not load your dashboard.");
        setPinGate(null);
      }
    }
  }

  async function handleLogout() {
    clearConnections();
    setSnapshot(null);
    setPinGate(null);
    void payfairApi.authLogout();
    router.replace("/login");
  }

  useEffect(() => {
    if (!initial) void loadVault();
  }, [loadVault, initial]);

  useEffect(() => {
    if (!snapshot || pinGate || !authUser?.pinTimeoutMinutes) return;
    const limit = authUser.pinTimeoutMinutes * 60_000;
    let lastActive = Date.now();
    let stopped = false;
    let active = false;
    let expiry: number;
    function expire() {
      if (stopped) return;
      const remaining = lastActive + limit - Date.now();
      if (remaining > 0) expiry = window.setTimeout(expire, remaining);
      else { stopped = true; setPinGate("unlock"); }
    }
    expire();
    const markActivity = () => {
      if (Date.now() - lastActive >= limit) return expire();
      lastActive = Date.now();
      active = true;
    };
    let checking = false;
    async function check(force = false) {
      if (stopped || checking || document.hidden || (!active && !force)) return;
      if (Date.now() - lastActive >= limit) return expire();
      checking = true;
      const recentActivity = active && document.visibilityState === "visible";
      active = false;
      try {
        const { pinAccess } = await payfairApi.authMe(recentActivity);
        if (!stopped && pinAccess !== "ready") setPinGate(pinAccess);
      } catch {
        // The next API request also checks session validity.
      } finally {
        checking = false;
      }
    }
    const interval = window.setInterval(() => void check(), Math.min(60_000, limit / 2));
    const visibility = () => { if (document.visibilityState === "visible") void check(true); };
    window.addEventListener("pointerdown", markActivity);
    window.addEventListener("keydown", markActivity);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      stopped = true;
      window.clearTimeout(expiry);
      window.clearInterval(interval);
      window.removeEventListener("pointerdown", markActivity);
      window.removeEventListener("keydown", markActivity);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [Boolean(snapshot), pinGate, authUser?.pinTimeoutMinutes]);

  useEffect(() => {
    const lock = () => { setPinGate("unlock"); };
    window.addEventListener("payeven-pin-lock", lock);
    return () => window.removeEventListener("payeven-pin-lock", lock);
  }, []);

  async function withBusy(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusy(false);
    }
  }

  const searchItems = useMemo<SearchItem[]>(() => {
    if (!snapshot || !searchOpen) return [];
    const items: SearchItem[] = bobTools.map(([title,prompt])=>({
      id:"bob-"+title,title,subtitle:prompt,category:"Bob",
      onSelect:()=>{setToolRequest({prompt});setActiveTab("chat")}
    }));
    return items;
  }, [snapshot, searchOpen, setActiveTab]);

  async function handleNewDemoVault() {
    await withBusy(async () => {
      const fresh = await payfairApi.createDemoVault("Adaeze Okonkwo");
      setSnapshot(fresh);
      window.localStorage.setItem("payeven_vault_id", fresh.vault.id);
      notify("Wallet created.");
    });
  }

  async function handleConnectFreighter() {
    if (!snapshot) return;
    await withBusy(async () => {
      const res = await connectFreighterExtension();
      if (!res.connected || !res.publicKey) {
        notify(res.error || "Freighter wallet extension not detected.");
        return;
      }
      const updated = await payfairApi.connectFreighter(
        snapshot.vault.id,
        res.publicKey
      );
      setSnapshot(updated);
      notify(
        `Connected Freighter ${res.publicKey.slice(0, 6)}...${res.publicKey.slice(-4)}.`
      );
    });
  }

  async function handleTopUp() {
    if (!snapshot) return;
    await withBusy(async () => {
      const updated = await payfairApi.fundVault(snapshot.vault.id, 100_000);
      setSnapshot(updated);
      notify("Added ₦100,000 to Main Vault.");
    });
  }

  async function handleAgentScan() {
    if (!snapshot) return;
    await withBusy(async () => {
      const res = await payfairApi.runAgentScan(snapshot.vault.id);
      setSnapshot(res.snapshot);
      if (res.autoExecutedCount > 0) {
        notify(
          `Turbo Mode froze and swept ${res.autoExecutedCount} inactive card(s) to Yield.`
        );
      } else if (res.newProposalsCount > 0) {
        notify(
          `Found ${res.newProposalsCount} new inactive card alert(s) under Alerts.`
        );
      } else {
        notify("Scan complete. All active cards look healthy.");
      }
    });
  }

  async function handleApproveProposal(
    proposalId: string,
    cancellationMemo?: string
  ) {
    if (!snapshot) return;
    await withBusy(async () => {
      const updated = await payfairApi.approveProposal(
        snapshot.vault.id,
        proposalId,
        cancellationMemo
      );
      setSnapshot(updated);
      const resolved = updated.proposals.find((p) => p.id === proposalId);
      if (resolved?.status !== "APPROVED") {
        notify("This request is no longer pending. Check your activity.");
        return;
      }
      const latestTx = resolved.actionType === "RUN_TASK"
        ? updated.transactions.find(tx => tx.metadata?.proposalId === proposalId) ?? null
        : updated.transactions[0] ?? null;
      notify(
        cancellationMemo
          ? "Plan canceled with memo and idle balance swept to Yield."
          : resolved.stellarTxHash
            ? "Approved. Testnet transaction confirmed."
            : latestTx?.status === "SIMULATED"
              ? "Payment simulated. No funds were sent."
              : "Approved. No network confirmation.",
        stellarExplorerTxUrl(resolved?.stellarTxHash ?? null),
        latestTx
      );
    });
  }

  function handleRequestApproveProposal(proposal: AgentProposal) {
    if (!snapshot) return;
    const isCardCancel =
      proposal.actionType === "FREEZE_CARD" ||
      proposal.actionType === "FREEZE_AND_SWEEP";
    const linkedCard = proposal.cardId
      ? snapshot.cards.find((c) => c.id === proposal.cardId)
      : undefined;

    if (isCardCancel && linkedCard) {
      setMemoTarget({
        card: linkedCard,
        mode: "proposal",
        proposalId: proposal.id,
      });
      return;
    }
    void handleApproveProposal(proposal.id);
  }

  async function handleRejectProposal(proposalId: string) {
    if (!snapshot) return;
    await withBusy(async () => {
      const updated = await payfairApi.rejectProposal(
        snapshot.vault.id,
        proposalId
      );
      setSnapshot(updated);
      notify("Alert dismissed.");
    });
  }

  async function handleFreezeAndSweep(
    cardId: string,
    cancellationMemo: string
  ) {
    if (!snapshot) return;
    await withBusy(async () => {
      const res = await payfairApi.freezeCard(
        snapshot.vault.id,
        cardId,
        true,
        cancellationMemo
      );
      setSnapshot(res.snapshot);
      const latestTx = res.snapshot.transactions[0] ?? null;
      notify(
        "Plan canceled with memo and idle balance swept to Yield.",
        stellarExplorerTxUrl(res.stellarTxHash),
        latestTx
      );
    });
  }

  async function handleUnfreeze(cardId: string) {
    if (!snapshot) return;
    await withBusy(async () => {
      const updated = await payfairApi.unfreezeCard(snapshot.vault.id, cardId);
      setSnapshot(updated);
      notify("Card unfrozen.");
    });
  }

  async function handleSimulateCharge(card: VirtualSubCard) {
    if (!snapshot) return;
    await withBusy(async () => {
      const res = await payfairApi.simulateCharge(
        snapshot.vault.id,
        card.id,
        `${card.linkedService} Renewal`,
        card.monthlyBudgetNgn
      );
      setSnapshot(res.snapshot);
      notify(res.reason);
    });
  }

  async function handleSimulateIdleAndScan(card: VirtualSubCard) {
    if (!snapshot) return;
    await withBusy(async () => {
      await payfairApi.updateActivity(snapshot.vault.id, card.id, 25);
      const res = await payfairApi.runAgentScan(snapshot.vault.id);
      setSnapshot(res.snapshot);
      notify(
        `Flagged ${card.linkedService} as 25d idle. Check Alerts to approve freeze & Yield sweep.`
      );
    });
  }

  function requestDeleteCard(card: VirtualSubCard) {
    if (!snapshot) return;
    setConfirmState({
      title: `Delete ${card.label}?`,
      description: `Removes card •••• ${card.last4} and refunds ${formatNgn(card.allocatedBalanceNgn)} back to your Main Vault.`,
      confirmLabel: "Delete card",
      onConfirm: async () => {
        await withBusy(async () => {
          const updated = await payfairApi.deleteCard(
            snapshot.vault.id,
            card.id
          );
          setSnapshot(updated);
          notify(`Deleted "${card.label}" and refunded balance.`);
        });
      },
    });
  }

  function requestDeleteBill(task: AgentTask) {
    if (!snapshot) return;
    setConfirmState({
      title: `Delete "${task.title}"?`,
      description:
        "Removes this scheduled bill and its recipient list from PayEven.",
      confirmLabel: "Delete bill",
      onConfirm: async () => {
        await withBusy(async () => {
          const updated = await payfairApi.deleteTask(
            snapshot.vault.id,
            task.id
          );
          setSnapshot(updated);
          notify(`Deleted "${task.title}".`);
        });
      },
    });
  }

  function requestKillSwitch() {
    if (!snapshot) return;
    setConfirmState({
      title: "Activate Kill Switch?",
      description:
        "Immediately disables Turbo Mode and revokes the signed agreement.",
      confirmLabel: "Revoke Turbo Mode",
      onConfirm: async () => {
        await withBusy(async () => {
          const updated = await payfairApi.triggerKillSwitch(snapshot.vault.id);
          setSnapshot(updated);
          notify("Kill Switch activated. Turbo Mode revoked on Stellar.");
        });
      },
    });
  }

  function requestResetDemo() {
    setConfirmState({
      title: "Reset demo vault?",
      description:
        "Creates a wallet with starter cards and bills.",
      confirmLabel: "Reset vault",
      onConfirm: handleNewDemoVault,
    });
  }

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("payeven_sidebar_collapsed", next ? "1" : "0");
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  if (pinGate) {
    return <PinGate mode={pinGate} onDone={finishPin} onSignOut={handleLogout} />;
  }

  if (vaultError) {
    return (
      <main id="main-content" className="mx-auto max-w-md space-y-4 px-6 py-20">
        <h1 className="text-xl font-semibold">Could not load PayEven</h1>
        <p role="alert" className="text-sm text-[var(--pe-muted)]">{vaultError}</p>
        <button type="button" onClick={() => void loadVault()}
          className="rounded-xl bg-[var(--pe-invert-bg)] px-4 py-2 text-sm font-semibold text-[var(--pe-invert-ink)]">
          Try again
        </button>
      </main>
    );
  }

  if (loading || !snapshot) {
    return (
      <div className="flex min-h-screen bg-[var(--pe-bg)]">
        <span role="status" className="sr-only">Loading your dashboard…</span>
        <div className="hidden w-60 shrink-0 border-r border-[var(--pe-border)] bg-[var(--pe-rail)] lg:block" />
        <div className="flex-1 p-6 sm:p-8">
          {slowStart ? <p role="status" className="text-sm text-[var(--pe-muted)]">Connecting to PayEven… This can take up to a minute.</p> : <div className="h-7 w-44 rounded-lg bg-[var(--pe-border)]" />}
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-28 rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card)]"
              />
            ))}
          </div>
          <div className="mt-6 h-64 rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card)]" />
        </div>
      </div>
    );
  }

  const { vault, cards, tasks, proposals, transactions, systemMeta } = snapshot;
  const pendingAlerts = proposals.filter(
    (p) => p.status === "PENDING_APPROVAL"
  ).length;
  const isTurbo = vault.autonomyMode === "TURBO";

  const filteredTransactions = transactions.filter((tx) => {
    if (txFilter === "yield") {
      return tx.kind === "YIELD_SWEEP" || tx.kind === "VAULT_FUND";
    }
    if (txFilter === "bills") {
      return tx.kind === "TASK_BATCH_PAYOUT" || tx.kind === "CARD_CHARGE" || tx.kind === "BOB_WALLET_SIMULATION";
    }
    if (txFilter === "blocked") {
      return tx.status === "BLOCKED" || tx.kind === "CARD_CHARGE_BLOCKED";
    }
    return true;
  });

  const navItems: Array<{
    id: TabId;
    label: string;
    group: "workspace" | "ops";
    icon: typeof CreditCard;
    badge?: number;
  }> = [
    { id: "dashboard", label: "Dashboard", group: "workspace", icon: ChartLineUp },
    { id: "chat", label: "Ask Bob", group: "workspace", icon: ChatCircleDots },
    { id: "alerts", label: "Approvals", group: "workspace", icon: Bell },
    { id: "projects", label: "Projects", group: "workspace", icon: Receipt },
    { id: "wallet", label: "Wallet", group: "ops", icon: Wallet },
    { id: "bills", label: "Bills & Airtime", group: "ops", icon: Receipt },
    { id: "cards", label: "Cards", group: "ops", icon: CreditCard },
    { id: "yield", label: "Budget & Yield", group: "ops", icon: Coins },
    { id: "agents", label: "Bobs", group: "ops", icon: Robot },
    { id: "activity", label: "Activity", group: "ops", icon: ChartLineUp },
    { id: "settings", label: "Settings", group: "ops", icon: Gear },
  ];

  const pageTitles: Record<TabId, string> = {
    chat: "Ask Bob",
    projects: "Projects",
    wallet: "Wallet",
    activity: "Activity",
    settings: "Settings",
    dashboard: "Dashboard",
    alerts: "Approval Queue",
    agents: "Your Bobs",
    cards: "Virtual Cards",
    bills: "Bills & Airtime",
    yield: "Budget & Yield",
  };

  function dismissTutorial() {
    setTutorialOpen(false);
    if (authUser) {
      try {
        window.localStorage.setItem(`payeven_tutorial_done_${authUser.id}`, "1");
      } catch {
        // Ignore storage errors
      }
    }
  }

  function openAgentChat(agent: OgletAgentId, bobId?: string) {
    setFocusedAgent(agent);
    if (bobId) {
      setFocusedBobId(bobId);
    }
    setActiveTab("chat");
  }

  return (
    <SolPaymentProvider key={vault.id} vaultId={vault.id}>
    <StellarAllowanceProvider key={vault.id} vaultId={vault.id}>
    <div className={`pe-glass-canvas flex flex-col text-[var(--pe-ink)] lg:flex-row ${activeTab === "chat" ? "min-h-dvh md:h-dvh md:overflow-clip" : "min-h-screen"}`}>
      {/* Collapsible Apple Liquid Glass Left Sidebar */}
      <motion.aside
        initial={false}
        animate={{ width: sidebarCollapsed ? 76 : 240 }}
        transition={
          reduceMotion
            ? { duration: 0 }
            : { duration: 0.22, ease: [0.23, 1, 0.32, 1] }
        }
        className="pe-glass-chrome hidden shrink-0 flex-col overflow-x-hidden overflow-y-auto overscroll-contain border-r border-[var(--pe-border)] lg:sticky lg:top-0 lg:flex lg:h-dvh"
      >
        <div className={`flex min-h-48 flex-1 flex-col ${sidebarCollapsed ? "p-3" : "p-4"}`}>
          <div
            className={`flex items-center ${
              sidebarCollapsed ? "flex-col gap-3" : "justify-between gap-2 px-1"
            }`}
          >
            <a
              href="/"
              title="PayEven Home"
              className="inline-flex items-center gap-2.5 text-[var(--pe-ink)] transition-opacity duration-150 hover:opacity-80"
            >
              <PayEvenMark />
              {!sidebarCollapsed && (
                <span className="whitespace-nowrap text-[15px] font-semibold tracking-tight">
                  PayEven
                </span>
              )}
            </a>

            <button
              type="button"
              onClick={toggleSidebar}
              aria-label={
                sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"
              }
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="pe-press flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
            >
              {sidebarCollapsed ? (
                <CaretRight size={13} weight="bold" />
              ) : (
                <CaretLeft size={13} weight="bold" />
              )}
            </button>
          </div>

          <nav
            aria-label="Vault navigation"
            className="mt-3 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto py-1 [scrollbar-width:thin] [&>*]:shrink-0"
          >
            {!sidebarCollapsed && (
              <p className="px-3 pb-1 text-[10px] font-semibold tracking-wider text-[var(--pe-muted)] uppercase">
                Workspace
              </p>
            )}
            {navItems
              .filter((item) => item.group === "workspace")
              .map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={item.label}
                    title={sidebarCollapsed ? item.label : undefined}
                    onClick={() => setActiveTab(item.id)}
                    className={`pe-press relative flex min-h-11 cursor-pointer items-center rounded-xl text-[13px] font-medium transition-colors ${
                      sidebarCollapsed
                        ? "justify-center p-2.5"
                        : "justify-between px-3 py-2.5"
                    } ${
                      active
                        ? "pe-focal-white font-semibold"
                        : "text-[var(--pe-muted)] hover:bg-[var(--pe-subtle)] hover:text-[var(--pe-ink)]"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 overflow-hidden">
                      <Icon
                        size={16}
                        weight={active ? "fill" : "regular"}
                        className={`shrink-0 ${
                          active ? "text-[var(--pe-focal-white-ink)]" : ""
                        }`}
                      />
                      {!sidebarCollapsed && (
                        <span className="truncate">{item.label}</span>
                      )}
                    </span>
                    {item.badge !== undefined && !sidebarCollapsed && (
                      <span
                        className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                          active
                            ? "bg-[#141418] text-white"
                            : "bg-[var(--pe-accent)] text-[var(--pe-accent-ink)]"
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                    {item.badge !== undefined && sidebarCollapsed && (
                      <span
                        className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[var(--pe-accent)]"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}

            {!sidebarCollapsed && (
              <p className="mt-4 px-3 pb-1 text-[10px] font-semibold tracking-wider text-[var(--pe-muted)] uppercase">
                Operations
              </p>
            )}
            {navItems
              .filter((item) => item.group === "ops")
              .map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={item.label}
                    title={sidebarCollapsed ? item.label : undefined}
                    onClick={() => setActiveTab(item.id)}
                    className={`pe-press relative flex min-h-11 cursor-pointer items-center rounded-xl text-[13px] font-medium transition-colors ${
                      sidebarCollapsed
                        ? "justify-center p-2.5"
                        : "justify-between px-3 py-2.5"
                    } ${
                      active
                        ? "pe-focal-white font-semibold"
                        : "text-[var(--pe-muted)] hover:bg-[var(--pe-subtle)] hover:text-[var(--pe-ink)]"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 overflow-hidden">
                      <Icon
                        size={16}
                        weight={active ? "fill" : "regular"}
                        className={`shrink-0 ${
                          active ? "text-[var(--pe-focal-white-ink)]" : ""
                        }`}
                      />
                      {!sidebarCollapsed && (
                        <span className="truncate">{item.label}</span>
                      )}
                    </span>
                  </button>
                );
              })}
          </nav>
        </div>

        <div
          className={`shrink-0 border-t border-[var(--pe-border)] text-xs ${
            sidebarCollapsed ? "flex flex-col items-center gap-3 p-3" : "p-4"
          }`}
        >
          {sidebarCollapsed ? (
            <>
              <OgletFace agent="pebble" size={30} />
              <button
                type="button"
                onClick={handleLogout}
                title="Sign out"
                aria-label="Sign out"
                className="pe-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg border border-[var(--pe-border-strong)] text-[var(--pe-muted)] hover:text-[var(--pe-accent)]"
              >
                <SignOut size={15} />
              </button>
            </>
          ) : (
            <>
              <div className="mb-2 flex justify-start">
                <OgletMiniBuddy className="text-[var(--pe-ink)]" />
              </div>
              <p className="truncate font-semibold">
                {authUser?.name || vault.displayName}
              </p>
              {authUser?.email && (
                <p className="mt-0.5 truncate text-[11px] text-[var(--pe-muted)]">
                  {authUser.email}
                </p>
              )}
              <div className="mt-3 flex items-center justify-between border-t border-[var(--pe-border)] pt-3">
                <a
                  href="/"
                  className="text-[11px] text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
                >
                  Home
                </a>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-[var(--pe-muted)] hover:text-[var(--pe-accent)]"
                >
                  <SignOut size={13} />
                  <span>Sign out</span>
                </button>
              </div>
            </>
          )}
        </div>
      </motion.aside>

      {/* Main Column */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Apple Liquid Glass Sticky Top Command Bar */}
        <header className="pe-glass-chrome sticky top-0 z-30 border-b border-[var(--pe-border)]">
          <div className="flex h-14 items-center justify-between gap-2 px-3 sm:gap-3 sm:px-7">
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
                aria-expanded={mobileMenuOpen}
                className="pe-press flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[var(--pe-border-strong)] lg:hidden"
              >
                {mobileMenuOpen ? <X size={18} /> : <List size={18} />}
              </button>

              <a href="/" className="hidden shrink-0 items-center gap-2 sm:inline-flex lg:hidden">
                <PayEvenMark />
              </a>

              <div className="flex min-w-0 items-center gap-1.5 text-xs">
                <span className="hidden text-[var(--pe-muted)] sm:inline">
                  Workspace
                </span>
                <span className="hidden text-[var(--pe-muted)]/60 sm:inline">
                  ›
                </span>
                <h1 className="pe-mobile-title text-sm font-semibold tracking-tight text-[var(--pe-ink)]">
                  {pageTitles[activeTab]}
                </h1>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Search PayEven"
                className="pe-press inline-flex min-h-11 min-w-11 justify-center cursor-pointer items-center gap-2 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-2.5 text-xs text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
              >
                <MagnifyingGlass size={14} />
                <span className="hidden sm:inline">Search</span>
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={
                  theme === "dark"
                    ? "Toggle theme (dark mode active)"
                    : "Toggle theme (light mode active)"
                }
                title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                className="pe-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] hover:border-[var(--pe-accent)]/50"
              >
                {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
              </button>

              {activeTab !== "chat" && activeTab !== "cards" && (
                <button type="button" aria-label="Ask Bob" onClick={() => setActiveTab("chat")}
                  className="pe-press inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--pe-border-strong)] px-3 text-xs font-semibold hover:bg-[var(--pe-subtle)]">
                  <ChatCircleDots size={15} aria-hidden="true" /><span className="hidden sm:inline">Ask Bob</span>
                </button>
              )}

              {activeTab === "cards" && (
                <button
                  type="button"
                  aria-label="New Card" disabled={busy || cards.length >= MAX_SUB_CARDS}
                  onClick={() => setCreateCardOpen(true)}
                  className="pe-press inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl bg-[var(--pe-accent)] px-3.5 text-xs font-semibold text-[var(--pe-accent-ink)] hover:opacity-90 disabled:opacity-40"
                >
                  <Plus size={14} weight="bold" />
                  <span className="hidden sm:inline">New Card</span>
                </button>
              )}
            </div>
          </div>

        </header>

        {/* True Left Slide-In Side Panel Drawer for Tablet & Mobile (< 1024px) */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <>
              <motion.div
                key="side-drawer-scrim"
                initial={reduceMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={reduceMotion ? undefined : { opacity: 0 }}
                transition={{ duration: 0.18 }}
                onClick={() => setMobileMenuOpen(false)}
                aria-hidden="true"
                className="fixed inset-0 z-40 bg-black/60 backdrop-blur-[2px] lg:hidden"
              />
              <motion.aside
                key="side-drawer-panel"
                role="dialog"
                aria-modal="true"
                aria-label="Navigation side panel"
                initial={reduceMotion ? false : { x: "-100%" }}
                animate={{ x: 0 }}
                exit={reduceMotion ? undefined : { x: "-100%" }}
                transition={
                  reduceMotion
                    ? { duration: 0 }
                    : { type: "spring", duration: 0.3, bounce: 0 }
                }
                className="pe-glass-chrome fixed inset-y-0 left-0 z-50 flex w-[276px] max-w-[82vw] flex-col justify-between overflow-y-auto overscroll-contain [&>*]:shrink-0 border-r border-[var(--pe-border-strong)] p-4 shadow-2xl lg:hidden"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 px-1">
                    <a
                      href="/"
                      onClick={() => setMobileMenuOpen(false)}
                      className="inline-flex items-center gap-2.5 text-[var(--pe-ink)]"
                    >
                      <PayEvenMark />
                      <span className="text-[15px] font-semibold tracking-tight">
                        PayEven
                      </span>
                    </a>

                    <button
                      type="button"
                      onClick={() => setMobileMenuOpen(false)}
                      aria-label="Close side panel"
                      className="pe-press flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] text-[var(--pe-ink)]"
                    >
                      <X size={15} weight="bold" />
                    </button>
                  </div>

                  <nav
                    aria-label="Mobile side navigation"
                    className="mt-6 flex flex-col gap-1"
                  >
                    <p className="px-3 pb-1 text-[10px] font-semibold tracking-wider text-[var(--pe-muted)] uppercase">
                      Workspace
                    </p>
                    {navItems
                      .filter((item) => item.group === "workspace")
                      .map((item) => {
                        const Icon = item.icon;
                        const active = activeTab === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setActiveTab(item.id);
                              setMobileMenuOpen(false);
                            }}
                            className={`pe-press flex cursor-pointer items-center justify-between rounded-xl px-3 py-2.5 text-[13px] font-medium ${
                              active
                                ? "pe-focal-white font-semibold"
                                : "text-[var(--pe-muted)] hover:bg-[var(--pe-subtle)] hover:text-[var(--pe-ink)]"
                            }`}
                          >
                            <span className="flex items-center gap-2.5">
                              <Icon
                                size={16}
                                weight={active ? "fill" : "regular"}
                                className={active ? "text-[#202024]" : ""}
                              />
                              <span>{item.label}</span>
                            </span>
                            {item.badge !== undefined && (
                              <span
                                className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                                  active
                                    ? "bg-[#141418] text-white"
                                    : "bg-[var(--pe-accent)] text-[var(--pe-accent-ink)]"
                                }`}
                              >
                                {item.badge}
                              </span>
                            )}
                          </button>
                        );
                      })}

                    <p className="mt-4 px-3 pb-1 text-[10px] font-semibold tracking-wider text-[var(--pe-muted)] uppercase">
                      Operations
                    </p>
                    {navItems
                      .filter((item) => item.group === "ops")
                      .map((item) => {
                        const Icon = item.icon;
                        const active = activeTab === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setActiveTab(item.id);
                              setMobileMenuOpen(false);
                            }}
                            className={`pe-press flex cursor-pointer items-center justify-between rounded-xl px-3 py-2.5 text-[13px] font-medium ${
                              active
                                ? "pe-focal-white font-semibold"
                                : "text-[var(--pe-muted)] hover:bg-[var(--pe-subtle)] hover:text-[var(--pe-ink)]"
                            }`}
                          >
                            <span className="flex items-center gap-2.5">
                              <Icon
                                size={16}
                                weight={active ? "fill" : "regular"}
                                className={active ? "text-[#202024]" : ""}
                              />
                              <span>{item.label}</span>
                            </span>
                          </button>
                        );
                      })}
                  </nav>
                </div>

                <div className="mt-6 border-t border-[var(--pe-border)] pt-4 text-xs">
                  <div className="mb-2 flex justify-start">
                    <OgletMiniBuddy className="text-[var(--pe-ink)]" />
                  </div>
                  <p className="truncate font-semibold text-[var(--pe-ink)]">
                    {authUser?.name || vault.displayName}
                  </p>
                  {authUser?.email && (
                    <p className="mt-0.5 truncate text-[11px] text-[var(--pe-muted)]">
                      {authUser.email}
                    </p>
                  )}
                  <div className="mt-3 flex items-center justify-between border-t border-[var(--pe-border)] pt-3">
                    <a
                      href="/"
                      onClick={() => setMobileMenuOpen(false)}
                      className="text-[11px] text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
                    >
                      Home
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        void handleLogout();
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-[var(--pe-ink)] hover:opacity-80"
                    >
                      <SignOut size={13} />
                      <span>Sign out</span>
                    </button>
                  </div>
                </div>
              </motion.aside>
            </>
          )}
        </AnimatePresence>

        {/* Action Toast */}
        {toast && (
          <div
            role="status"
            className="pe-toast flex flex-wrap items-center justify-between gap-3 border-b border-[var(--pe-border)] bg-[var(--pe-invert-bg)] px-4 py-2.5 text-xs text-[var(--pe-invert-ink)] sm:px-8"
          >
            <span>{toast.text}</span>
            <div className="flex flex-wrap items-center gap-4">
              {toast.receipt && (
                <button
                  type="button"
                  onClick={() => setReceiptTx(toast.receipt ?? null)}
                  className="inline-flex cursor-pointer items-center gap-1 font-semibold text-[var(--pe-accent)] underline"
                >
                  <Receipt size={13} />
                  <span>View receipt</span>
                </button>
              )}
              {toast.txUrl && (
                <a
                  href={toast.txUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono font-semibold text-[var(--pe-accent)] underline"
                >
                  <span>Stellar proof</span>
                  <ArrowSquareOut size={13} />
                </a>
              )}
              <button
                type="button"
                onClick={() => setToast(null)}
                className="cursor-pointer font-medium opacity-80 hover:opacity-100"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {isOffline && (
          <div
            role="status"
            aria-live="polite"
            className="border-b border-amber-500/30 bg-amber-500/12 px-4 py-2.5 text-center text-xs font-medium text-amber-900 dark:text-amber-200"
          >
            You&apos;re offline. Reconnect and check your activity before retrying a payment.
          </div>
        )}

        {/* Active View Content (overflow-x-clip + opacity-only fade so mobile native scroll & fixed bottom composer never trap or lag) */}
        <main id="main-content" className={activeTab === "chat" ? "pe-chat-main flex min-h-0 min-w-0 flex-1 flex-col" : "min-w-0 flex-1 overflow-x-clip p-4 pb-24 sm:p-8 sm:pb-24"}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeTab}
              className={activeTab === "chat" ? "flex min-h-0 flex-1 flex-col" : undefined}
              initial={reduceMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={reduceMotion ? undefined : { opacity: 0 }}
              transition={{ duration: 0.14, ease: [0.23, 1, 0.32, 1] }}
            >
          {(activeTab === "wallet" || activeTab === "dashboard") && (
            <WalletPortfolio key={activeTab+vault.id+vault.stellarPublicKey}
              renderOverview={activeTab==="dashboard" ? (wallet, panel) => (
                <OverviewDashboard
                  snapshot={snapshot}
                  wallet={wallet}
                  walletPanel={panel}
                  busy={busy}
                  onOpenNewCard={() => setCreateCardOpen(true)}
                  onRunScan={handleAgentScan}
                  onApproveProposal={handleRequestApproveProposal}
                  onRejectProposal={handleRejectProposal}
                  onChatWithAgent={openAgentChat}
                  onNavigateTab={setActiveTab}
                  onSimulateIdleAndScan={handleSimulateIdleAndScan}
                />
              ) : undefined}
              chat={()=>setActiveTab("chat")}
              id={vault.id} external={vault.stellarPublicKey} managed={vault.walletMode==="DEMO_FRIENDBOT"}
              connect={handleConnectFreighter} projects={()=>setActiveTab("projects")} busy={busy}
              create={() => withBusy(async () => setSnapshot(await payfairApi.createTestnetWallet(vault.id)))} />
          )}

          {activeTab === "chat" && (
            <AiChatWorkspace
              toolRequest={toolRequest} onToolLoaded={()=>setToolRequest(undefined)}
              key={snapshot.vault.id}
              snapshot={snapshot}
              busy={busy}
              activeBobId={focusedBobId}
              onWalletApproved={setSnapshot}
              onScan={handleAgentScan}
              onTopUp={handleTopUp}
              onApproveProposal={handleRequestApproveProposal}
              onOpenBills={(action) => {
                setBobBillsAction(action);
                setActiveTab("bills");
              }}
              onNavigateTab={(t) => setActiveTab(t)}
            />
          )}

          {activeTab === "projects" && (
            <ProjectsWorkspace
              snapshot={snapshot}
              onNotify={(text, txUrl) => notify(text, txUrl)}
            />
          )}

          {activeTab === "activity" && (
            <StellarActivityPanel snapshot={snapshot} />
          )}

          {activeTab === "agents" && (
            <AgentsStudio
              snapshot={snapshot}
              busy={busy}
              initialAgent={focusedAgent}
              onChatWithAgent={openAgentChat}
              onOpenTurboModal={() => setTurboModalOpen(true)}
              onRequestKillSwitch={requestKillSwitch}
              onRunScan={handleAgentScan}
            />
          )}

          {activeTab === "cards" && (
            <CardFlowerDeck
              cards={cards}
              transactions={transactions}
              ownerName={vault.displayName}
              busy={busy}
              cardStyles={cardStyles}
              onUpdateCardStyle={updateCardStyle}
              onUpdateMerchants={async (cardId, allowedMerchants) => {
                await withBusy(async () => {
                  const updated = await payfairApi.updateCardMerchants(
                    vault.id,
                    cardId,
                    allowedMerchants
                  );
                  setSnapshot(updated);
                  notify("Updated approved merchants for card.");
                });
              }}
              onRequestCancelWithMemo={(card) =>
                setMemoTarget({ card, mode: "card" })
              }
              onUnfreeze={handleUnfreeze}
              onOpenNewCard={() => setCreateCardOpen(true)}
              onSimulateCharge={handleSimulateCharge}
              onRequestDelete={requestDeleteCard}
            />
          )}

          {activeTab === "alerts" && (
            <AlertsInbox
              proposals={proposals}
              cards={cards}
              autonomyMode={vault.autonomyMode}
              busy={busy}
              onScan={handleAgentScan}
              onApprove={handleRequestApproveProposal}
              onReject={handleRejectProposal}
            />
          )}

          {activeTab === "bills" && (
            <TaskStudio
              bobAction={bobBillsAction}
              vaultId={vault.id}
              autonomyMode={vault.autonomyMode}
              tasks={tasks}
              busy={busy}
              onRunBill={async (taskId) => {
                await withBusy(async () => {
                  const res = await payfairApi.runTask(vault.id, taskId);
                  setSnapshot(res.snapshot);
                  if (res.mode === "QUEUED_FOR_APPROVAL") {
                    setActiveTab("alerts");
                    notify("Review the amount in Approvals.");
                  } else {
                    notify(
                      res.stellarTxHash ? "Testnet transaction confirmed." : "Payment simulated. No funds were sent.",
                      stellarExplorerTxUrl(res.stellarTxHash),
                      res.snapshot.transactions.find(tx => tx.metadata?.taskId === taskId) ?? null
                    );
                  }
                });
              }}
              onRequestDeleteBill={requestDeleteBill}
              onCreateBill={async (payload) => {
                setBusy(true);
                try {
                  const updated = await payfairApi.createTask(vault.id, payload);
                  setSnapshot(updated);
                  notify(`Saved "${payload.title}".`);
                } finally {
                  setBusy(false);
                }
              }}
            />
          )}

          {activeTab === "yield" && (
            <div className="space-y-6">
              <BudgetPrioritiesPanel
                vault={vault}
                cards={cards}
                tasks={tasks}
                stellarNetwork={systemMeta.stellarNetwork}
                autopilot={snapshot.autopilot}
                weeklyReport={snapshot.weeklyReport}
                onSnapshotUpdated={setSnapshot}
                onNotify={(msg) => notify(msg)}
              />

              <div>
              <div className="min-w-0">
                <div className="pe-glass-panel overflow-hidden rounded-[20px]">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--pe-border)] px-5 py-4">
                    <h2 className="text-sm font-semibold">
                      History &amp; receipts
                    </h2>

                    <div
                      role="group"
                      aria-label="Filter transactions"
                      className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-1 text-[11px]"
                    >
                      {(
                        [
                          { id: "all", label: `All (${transactions.length})` },
                          { id: "yield", label: "Yield & Cancels" },
                          { id: "bills", label: "Bills" },
                          { id: "blocked", label: "Blocked" },
                        ] as Array<{ id: TxFilter; label: string }>
                      ).map((f) => {
                        const active = txFilter === f.id;
                        return (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setTxFilter(f.id)}
                            className={`relative min-h-10 cursor-pointer rounded-lg px-3 py-1.5 font-medium transition-colors ${
                              active
                                ? "text-[var(--pe-invert-ink)]"
                                : "text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
                            }`}
                          >
                            {active && (
                              <motion.span
                                layoutId="yieldFilterPill"
                                transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
                                className="absolute inset-0 rounded-lg bg-[var(--pe-invert-bg)]"
                              />
                            )}
                            <span className="relative z-10">{f.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {filteredTransactions.length === 0 ? (
                    <div className="px-5 py-10 text-center text-xs text-[var(--pe-muted)]">
                      <p className="font-medium text-[var(--pe-ink)]">
                        {transactions.length === 0
                          ? "No transaction history yet"
                          : "No transactions match this filter"}
                      </p>
                      <p className="mx-auto mt-1 max-w-sm leading-relaxed">
                        {transactions.length === 0
                          ? "Add simulated test funds, schedule a bill, or ask Bob to preview a purchase to see receipts here."
                          : "Switch back to All to inspect every recorded event."}
                      </p>
                      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                        {transactions.length === 0 ? (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleTopUp()}
                              className="pe-press inline-flex min-h-11 cursor-pointer items-center rounded-xl bg-[var(--pe-accent)] px-4 text-xs font-semibold text-[var(--pe-accent-ink)] disabled:opacity-50"
                            >
                              Add test funds
                            </button>
                            <button
                              type="button"
                              onClick={() => setActiveTab("chat")}
                              className="pe-press inline-flex min-h-11 cursor-pointer items-center rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-4 text-xs font-medium text-[var(--pe-ink)]"
                            >
                              Ask Bob
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setTxFilter("all")}
                            className="pe-press inline-flex min-h-11 cursor-pointer items-center rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-4 text-xs font-medium text-[var(--pe-ink)]"
                          >
                            Show all activity
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="pe-activities w-full min-w-[560px] border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-[var(--pe-border)] bg-[var(--pe-subtle)]/70 text-[var(--pe-muted)]">
                            <th className="px-5 py-3 font-medium">Event</th>
                            <th className="px-4 py-3 font-medium">Proof</th>
                            <th className="px-4 py-3 text-right font-medium">Amount</th>
                            <th className="px-5 py-3 text-right font-medium">Receipt</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--pe-border)]">
                          {filteredTransactions.map((tx) => {
                            const memoText =
                              typeof tx.metadata?.cancellationMemo === "string"
                                ? tx.metadata.cancellationMemo
                                : null;
                            return (
                              <tr
                                key={tx.id}
                                className="transition-colors hover:bg-[var(--pe-subtle)]/50"
                              >
                                <td className="px-5 py-3.5">
                                  <p className="font-medium text-[var(--pe-ink)]">
                                    {tx.title}
                                  </p>
                                  {memoText && (
                                    <p className="mt-0.5 line-clamp-1 text-[11px] text-[var(--pe-accent)]">
                                      Memo: &ldquo;{memoText}&rdquo;
                                    </p>
                                  )}
                                  <p className="mt-0.5 font-mono text-[11px] text-[var(--pe-muted)]">
                                    {new Date(tx.createdAt).toLocaleString()} ·{" "}
                                    {tx.status.toLowerCase()}
                                  </p>
                                </td>
                                <td className="px-4 py-3.5">
                                  {tx.stellarExplorerUrl ? (
                                    <a
                                      href={tx.stellarExplorerUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--pe-accent)] hover:underline"
                                    >
                                      <span>
                                        {tx.stellarTxHash?.slice(0, 8)}...
                                        {tx.stellarTxHash?.slice(-4)}
                                      </span>
                                      <ArrowSquareOut size={11} />
                                    </a>
                                  ) : (
                                    <span className="font-mono text-[11px] text-[var(--pe-muted)]">
                                      Local ledger
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-3.5 text-right font-mono font-semibold tabular-nums">
                                  {tx.amountNgn > 0
                                    ? formatNgn(tx.amountNgn)
                                    : "Policy"}
                                </td>
                                <td className="px-5 py-3.5 text-right">
                                  <button
                                    type="button"
                                    onClick={() => setReceiptTx(tx)}
                                    className="pe-press inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--pe-border-strong)] px-2.5 py-1.5 text-[11px] font-medium hover:bg-[var(--pe-subtle)]"
                                  >
                                    <Receipt size={13} />
                                    <span>Receipt</span>
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
              </div>
            </div>
          )}



          {activeTab === "settings" && (
            <ProfileSettingsPanel
              onSignOut={handleLogout}
              authUser={authUser}
              vault={vault}
              stellarNetwork={systemMeta.stellarNetwork}
              theme={theme}
              busy={busy}
              onToggleTheme={toggleTheme}
              onConnectFreighter={handleConnectFreighter}
              onCreateFreshWallet={async () => {
                setSnapshot(await payfairApi.createTestnetWallet(vault.id));
              }}
              onPinTimeoutChange={async (minutes) => {
                const { user } = await payfairApi.setPinTimeout(minutes);
                setAuthUser(user);
              }}
              onOpenTurboModal={() => setTurboModalOpen(true)}
              onRequestKillSwitch={requestKillSwitch}
              onRequestResetDemo={requestResetDemo}
              onNotify={(msg) => notify(msg)}
            />
          )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Modals */}
      <SearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        extraItems={searchItems}
      />

      {createCardOpen && <CreateCardModal
        open={createCardOpen}
        currentCardCount={cards.length}
        busy={busy}
        onClose={() => setCreateCardOpen(false)}
        onSubmit={async ({ colorId, network, ...apiPayload }) => {
          const prevIds = new Set(cards.map((c) => c.id));
          const updated = await payfairApi.createCard(vault.id, apiPayload);
          const created = updated.cards.find((c) => !prevIds.has(c.id));
          if (created) {
            updateCardStyle(created.id, { colorId, network });
          }
          setSnapshot(updated);
          notify(
            `Issued "${apiPayload.label}" (${network.toUpperCase()}) in your Spiral Deck.`
          );
        }}
      />}

      {memoTarget && <CancellationMemoModal
        open={memoTarget !== null}
        card={memoTarget?.card ?? null}
        actionLabel={
          memoTarget?.card.isFreeTrial
            ? "Cancel free trial & sweep"
            : "Cancel plan & sweep to Yield"
        }
        busy={busy}
        onClose={() => setMemoTarget(null)}
        onConfirm={async (memo) => {
          if (!memoTarget) return;
          if (memoTarget.mode === "proposal" && memoTarget.proposalId) {
            await handleApproveProposal(memoTarget.proposalId, memo);
          } else {
            await handleFreezeAndSweep(memoTarget.card.id, memo);
          }
        }}
      />}

      {receiptTx && <ReceiptModal
        open={receiptTx !== null}
        transaction={receiptTx}
        vault={vault}
        onClose={() => setReceiptTx(null)}
      />}

      {turboModalOpen && <TurboAgreementModal
        open={turboModalOpen}
        defaultSignerName={vault.displayName}
        busy={busy}
        onClose={() => setTurboModalOpen(false)}
        onSign={async (payload) => {
          const updated = await payfairApi.signTurboAgreement(
            vault.id,
            payload
          );
          setSnapshot(updated);
          notify(
            "Turbo Mode enabled and anchored on Testnet.",
            stellarExplorerTxUrl(
              updated.vault.turboPolicy?.stellarTxHash ?? null
            )
          );
        }}
      />}

      <ConfirmModal
        open={confirmState !== null}
        title={confirmState?.title || ""}
        description={confirmState?.description || ""}
        confirmLabel={confirmState?.confirmLabel || "Confirm"}
        busy={busy}
        onCancel={() => setConfirmState(null)}
        onConfirm={async () => {
          if (!confirmState) return;
          const action = confirmState.onConfirm;
          setConfirmState(null);
          await action();
        }}
      />

      {tutorialOpen && <WelcomeTutorialModal
        open={tutorialOpen}
        userName={authUser?.name || vault.displayName}
        onDismiss={dismissTutorial}
        onJumpTo={(target) => {
          setActiveTab(target);
        }}
      />}
    </div>
    </StellarAllowanceProvider>
    </SolPaymentProvider>
  );
}
