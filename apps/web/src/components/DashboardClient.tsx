"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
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
  type DashboardSnapshot,
  type LedgerTransaction,
  type VirtualSubCard,
} from "@payfair/shared";
import { payfairApi } from "@/lib/api";
import { connectFreighterExtension } from "@/lib/freighter";
import { AgentsStudio } from "./AgentsStudio";
import { AiChatWorkspace } from "./AiChatWorkspace";
import { AiGlowPillButton } from "./AiGlowPillButton";
import { AlertsInbox } from "./AlertsInbox";
import { CancellationMemoModal } from "./CancellationMemoModal";
import {
  CardFlowerDeck,
  type CardStylePreference,
} from "./CardFlowerDeck";
import { ConfirmModal } from "./ConfirmModal";
import { CreateCardModal } from "./CreateCardModal";
import { PayEvenMark } from "./Navbar";
import { OgletFace, type OgletAgentId } from "./OgletAgentCrew";
import { OgletMiniBuddy } from "./OgletMiniBuddy";
import { OverviewDashboard } from "./OverviewDashboard";
import { ReceiptModal } from "./ReceiptModal";
import { SearchModal, type SearchItem } from "./SiteUtilities";
import { TaskStudio } from "./TaskStudio";
import { useTheme } from "./ThemeProvider";
import { TurboAgreementModal } from "./TurboAgreementModal";

type TabId =
  | "dashboard"
  | "alerts"
  | "chat"
  | "agents"
  | "cards"
  | "bills"
  | "yield"
  | "settings";
type TxFilter = "all" | "yield" | "bills" | "blocked";

export function DashboardClient() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const { theme, toggleTheme } = useTheme();
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>("dashboard");
  const [focusedAgent, setFocusedAgent] = useState<OgletAgentId>("cookie");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [createCardOpen, setCreateCardOpen] = useState(false);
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

  // Load saved card color & network preferences + optional ?tab= route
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
      const tab = new URLSearchParams(window.location.search).get("tab");
      if (
        tab === "dashboard" ||
        tab === "alerts" ||
        tab === "chat" ||
        tab === "agents" ||
        tab === "cards" ||
        tab === "bills" ||
        tab === "yield" ||
        tab === "settings"
      ) {
        setActiveTab(tab);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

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
    try {
      const { user } = await payfairApi.authMe();
      setAuthUser(user);
      const data = await payfairApi.getVault(user.vaultId);
      setSnapshot(data);
    } catch {
      router.replace("/login");
    } finally {
      setLoading(false);
    }
  }, [router]);

  async function handleLogout() {
    await payfairApi.authLogout();
    router.replace("/login");
  }

  useEffect(() => {
    loadVault();
  }, [loadVault]);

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
    if (!snapshot) return [];
    const items: SearchItem[] = [];
    for (const c of snapshot.cards) {
      items.push({
        id: `card-${c.id}`,
        title: c.label,
        subtitle: `${c.linkedService} · ${formatNgn(c.allocatedBalanceNgn)} · ${c.status.toLowerCase()}`,
        category: "Card",
        onSelect: () => setActiveTab("cards"),
      });
    }
    for (const t of snapshot.tasks) {
      items.push({
        id: `bill-${t.id}`,
        title: t.title,
        subtitle: `${formatNgn(t.totalAmountNgn)} · ${t.recipients.length} recipient(s)`,
        category: "Bill",
        onSelect: () => setActiveTab("bills"),
      });
    }
    return items;
  }, [snapshot]);

  async function handleNewDemoVault() {
    await withBusy(async () => {
      const fresh = await payfairApi.createDemoVault("Adaeze Okonkwo");
      setSnapshot(fresh);
      window.localStorage.setItem("payeven_vault_id", fresh.vault.id);
      notify("Created a fresh Stellar Testnet demo vault.");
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
      const latestTx = updated.transactions[0] ?? null;
      notify(
        cancellationMemo
          ? "Plan canceled with memo and idle balance swept to Yield."
          : "Approved. Action settled on Stellar Testnet.",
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
        "Immediately disables Turbo Mode and revokes the signed agreement on Stellar Testnet.",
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
        "Provisions a fresh Stellar Testnet vault funded via Friendbot with starter cards and bills.",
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

  if (loading || !snapshot) {
    return (
      <div className="flex min-h-screen bg-[var(--pe-bg)]">
        <div className="hidden w-60 shrink-0 border-r border-[var(--pe-border)] bg-[var(--pe-rail)] lg:block" />
        <div className="flex-1 p-6 sm:p-8">
          <div className="h-7 w-44 rounded-lg bg-[var(--pe-border)]" />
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
      return tx.kind === "TASK_BATCH_PAYOUT" || tx.kind === "CARD_CHARGE";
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
    { id: "dashboard", label: "Review Desk", group: "workspace", icon: ChartLineUp },
    {
      id: "alerts",
      label: "Approvals",
      group: "workspace",
      icon: Bell,
      badge: pendingAlerts > 0 ? pendingAlerts : undefined,
    },
    { id: "chat", label: "AI Chat", group: "workspace", icon: ChatCircleDots },
    { id: "agents", label: "Bobs", group: "ops", icon: Robot },
    { id: "cards", label: "Cards", group: "ops", icon: CreditCard },
    { id: "bills", label: "Bills", group: "ops", icon: Receipt },
    { id: "yield", label: "Yield & Budgets", group: "ops", icon: Coins },
    { id: "settings", label: "Settings", group: "ops", icon: Gear },
  ];

  const pageTitles: Record<TabId, string> = {
    dashboard: "Review Desk",
    alerts: "Approval Queue",
    chat: "AI Chat",
    agents: "Your Bobs",
    cards: "Virtual Cards",
    bills: "Bills & Payouts",
    yield: "Yield & Budgets",
    settings: "Settings",
  };

  function openAgentChat(agent: OgletAgentId) {
    setFocusedAgent(agent);
    setActiveTab("chat");
  }

  return (
    <div className="pe-glass-canvas flex min-h-screen flex-col text-[var(--pe-ink)] lg:flex-row">
      {/* Collapsible Apple Liquid Glass Left Sidebar */}
      <motion.aside
        initial={false}
        animate={{ width: sidebarCollapsed ? 76 : 240 }}
        transition={
          reduceMotion
            ? { duration: 0 }
            : { duration: 0.22, ease: [0.23, 1, 0.32, 1] }
        }
        className="pe-glass-chrome hidden shrink-0 flex-col justify-between overflow-hidden border-r border-[var(--pe-border)] lg:sticky lg:top-0 lg:flex lg:h-screen"
      >
        <div className={sidebarCollapsed ? "p-3" : "p-4"}>
          <div
            className={`flex items-center ${
              sidebarCollapsed ? "flex-col gap-3" : "justify-between gap-2 px-1"
            }`}
          >
            <Link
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
            </Link>

            <button
              type="button"
              onClick={toggleSidebar}
              aria-label={
                sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"
              }
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="pe-press flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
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
            className="mt-6 flex flex-col gap-1"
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
                    title={sidebarCollapsed ? item.label : undefined}
                    onClick={() => setActiveTab(item.id)}
                    className={`pe-press relative flex cursor-pointer items-center rounded-xl text-[13px] font-medium transition-colors ${
                      sidebarCollapsed
                        ? "justify-center p-2.5"
                        : "justify-between px-3 py-2"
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
                      <span className="rounded-md bg-[var(--pe-accent)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--pe-accent-ink)] tabular-nums">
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
                    title={sidebarCollapsed ? item.label : undefined}
                    onClick={() => setActiveTab(item.id)}
                    className={`pe-press relative flex cursor-pointer items-center rounded-xl text-[13px] font-medium transition-colors ${
                      sidebarCollapsed
                        ? "justify-center p-2.5"
                        : "justify-between px-3 py-2"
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
          className={`border-t border-[var(--pe-border)] text-xs ${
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
                className="pe-press flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[var(--pe-border-strong)] text-[var(--pe-muted)] hover:text-[var(--pe-accent)]"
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
                <Link
                  href="/"
                  className="text-[11px] text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
                >
                  Home
                </Link>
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
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Apple Liquid Glass Sticky Top Command Bar */}
        <header className="pe-glass-chrome sticky top-0 z-30 border-b border-[var(--pe-border)]">
          <div className="flex h-14 items-center justify-between gap-2 px-3 sm:gap-3 sm:px-7">
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
                aria-expanded={mobileMenuOpen}
                className="pe-press flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[var(--pe-border-strong)] lg:hidden"
              >
                {mobileMenuOpen ? <X size={17} /> : <List size={17} />}
              </button>

              <Link href="/" className="hidden shrink-0 items-center gap-2 sm:inline-flex lg:hidden">
                <PayEvenMark />
              </Link>

              <div className="flex min-w-0 items-center gap-1.5 text-xs">
                <span className="hidden text-[var(--pe-muted)] sm:inline">
                  Workspace
                </span>
                <span className="hidden text-[var(--pe-muted)]/60 sm:inline">
                  ›
                </span>
                <h1 className="truncate text-sm font-semibold tracking-tight text-[var(--pe-ink)]">
                  {pageTitles[activeTab]}
                </h1>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Search vault"
                className="pe-press inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-2.5 text-xs text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
              >
                <MagnifyingGlass size={14} />
                <span className="hidden sm:inline">Search</span>
              </button>

              {/* Agentix-style Live Oglet Status Dots */}
              <button
                type="button"
                onClick={() => setActiveTab("agents")}
                title="Your Bobs"
                aria-label="Your Bobs"
                className="hidden h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] px-2.5 hover:border-[var(--pe-border-strong)] md:inline-flex"
              >
                <span className="h-2 w-2 rounded-full bg-[#A6A2FF]" />
                <span className="h-2 w-2 rounded-full bg-[#F0B90B]" />
                <span className="h-2 w-2 rounded-full bg-[#4C7DFF]" />
                <span className="h-2 w-2 rounded-full bg-[#F2542D]" />
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={
                  theme === "dark"
                    ? "Switch to light mode"
                    : "Switch to dark mode"
                }
                className="pe-press flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] hover:border-[var(--pe-accent)]/50"
              >
                {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
              </button>

              {activeTab !== "chat" && activeTab !== "cards" && (
                <AiGlowPillButton
                  label="Ask AI"
                  disabled={false}
                  onClick={() => setActiveTab("chat")}
                />
              )}

              {activeTab === "cards" && (
                <button
                  type="button"
                  disabled={busy || cards.length >= MAX_SUB_CARDS}
                  onClick={() => setCreateCardOpen(true)}
                  className="pe-press inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl bg-[var(--pe-accent)] px-3.5 text-xs font-semibold text-[var(--pe-accent-ink)] hover:opacity-90 disabled:opacity-40"
                >
                  <Plus size={14} weight="bold" />
                  <span>New Card</span>
                </button>
              )}
            </div>
          </div>

          {mobileMenuOpen && (
            <nav
              aria-label="Mobile navigation"
              className="border-t border-[var(--pe-border)] bg-[var(--pe-bg)] px-4 py-3 lg:hidden"
            >
              <div className="flex flex-col gap-1">
                {navItems.map((item) => {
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
                      className={`flex cursor-pointer items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium ${
                        active
                          ? "bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]"
                          : "text-[var(--pe-ink)] hover:bg-[var(--pe-subtle)]"
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon
                          size={16}
                          className={active ? "text-[var(--pe-accent)]" : ""}
                        />
                        <span>{item.label}</span>
                      </span>
                      {item.badge !== undefined && (
                        <span className="rounded-full bg-[var(--pe-accent)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--pe-accent-ink)]">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
                  <div className="mt-2 border-t border-[var(--pe-border)] pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        void handleLogout();
                      }}
                      className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-[var(--pe-accent)] hover:bg-[var(--pe-subtle)]"
                    >
                      <SignOut size={16} />
                      <span>Sign out</span>
                    </button>
                  </div>
                </div>
            </nav>
          )}
        </header>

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

        {/* Active View Content */}
        <main id="main-content" className="min-w-0 flex-1 overflow-x-hidden p-4 pb-20 sm:p-8 sm:pb-24">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeTab}
              initial={reduceMotion ? false : { opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduceMotion ? undefined : { opacity: 0, y: -3 }}
              transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
            >
          {activeTab === "dashboard" && (
            <OverviewDashboard
              snapshot={snapshot}
              busy={busy}
              onTopUp={handleTopUp}
              onOpenNewCard={() => setCreateCardOpen(true)}
              onRunScan={handleAgentScan}
              onApproveProposal={handleRequestApproveProposal}
              onRejectProposal={handleRejectProposal}
              onChatWithAgent={openAgentChat}
              onNavigateTab={(t) => setActiveTab(t)}
              onSimulateIdleAndScan={handleSimulateIdleAndScan}
            />
          )}

          {activeTab === "chat" && (
            <AiChatWorkspace
              snapshot={snapshot}
              busy={busy}
              onScan={handleAgentScan}
              onTopUp={handleTopUp}
              onApproveProposal={handleRequestApproveProposal}
              onNavigateTab={(t) => setActiveTab(t)}
            />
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
              ownerName={vault.displayName}
              busy={busy}
              cardStyles={cardStyles}
              onUpdateCardStyle={updateCardStyle}
              onRequestCancelWithMemo={(card) =>
                setMemoTarget({ card, mode: "card" })
              }
              onUnfreeze={handleUnfreeze}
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
                    notify("Queued under Alerts for confirmation.");
                  } else {
                    notify(
                      "Paid atomically on Stellar Testnet.",
                      stellarExplorerTxUrl(res.stellarTxHash),
                      res.snapshot.transactions[0] ?? null
                    );
                  }
                });
              }}
              onRequestDeleteBill={requestDeleteBill}
              onCreateBill={async (payload) => {
                await withBusy(async () => {
                  const updated = await payfairApi.createTask(
                    vault.id,
                    payload
                  );
                  setSnapshot(updated);
                  notify(`Saved "${payload.title}".`);
                });
              }}
            />
          )}

          {activeTab === "yield" && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-4">
                <div className="pe-focal-emerald rounded-[20px] p-6">
                  <p className="text-xs font-semibold opacity-80">
                    Stellar Yield Balance
                  </p>
                  <p className="mt-1 font-mono text-3xl font-bold tabular-nums">
                    {formatNgn(vault.yieldBalanceNgn)}
                  </p>
                  <p className="mt-2 font-mono text-xs font-semibold opacity-85 tabular-nums">
                    +{formatNgn(vault.estimatedAnnualYieldNgn)}/yr at{" "}
                    {vault.yieldApy}% APY
                  </p>
                </div>

                <div className="pe-glass-panel rounded-[20px] p-5">
                  <dl className="divide-y divide-[var(--pe-border)] text-xs">
                    <div className="flex justify-between gap-2 py-2.5 first:pt-0">
                      <dt className="text-[var(--pe-muted)]">Network</dt>
                      <dd className="font-mono text-[var(--pe-ink)]">{systemMeta.stellarNetwork}</dd>
                    </div>
                    <div className="flex justify-between gap-2 py-2.5">
                      <dt className="text-[var(--pe-muted)]">Vault address</dt>
                      <dd className="font-mono text-[var(--pe-ink)]">
                        {vault.yieldVaultPublicKey.slice(0, 6)}...
                        {vault.yieldVaultPublicKey.slice(-5)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2 py-2.5 last:pb-0">
                      <dt className="text-[var(--pe-muted)]">Contract</dt>
                      <dd className="font-mono text-[var(--pe-ink)]">payfair-vault</dd>
                    </div>
                  </dl>
                </div>
              </div>

              <div className="min-w-0 lg:col-span-8">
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
                            className={`relative cursor-pointer rounded-lg px-2.5 py-1 font-medium transition-colors ${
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
                      No transactions match this filter yet.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[560px] border-collapse text-left text-xs">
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
          )}

          {activeTab === "settings" && (
            <div className="mx-auto max-w-3xl divide-y divide-[var(--pe-border)]">
              <section className="pb-7">
                <h2 className="text-base font-semibold">Stellar wallet</h2>
                <p className="mt-1 text-xs text-[var(--pe-muted)]">
                  Yield sweeps, batch bills, and Turbo policies settle on
                  Stellar Testnet.
                </p>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] p-4 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium">{vault.displayName}</p>
                    <p className="mt-1 break-all font-mono text-[11px] text-[var(--pe-muted)]">
                      {vault.stellarPublicKey}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(vault.stellarPublicKey);
                        setCopiedAddr(true);
                        window.setTimeout(() => setCopiedAddr(false), 1400);
                      }}
                      className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--pe-border-strong)] px-3 py-1.5 font-medium hover:bg-[var(--pe-subtle)]"
                    >
                      {copiedAddr ? <Check size={13} /> : <Copy size={13} />}
                      <span>{copiedAddr ? "Copied" : "Copy"}</span>
                    </button>

                    <a
                      href={`https://stellar.expert/explorer/testnet/account/${vault.stellarPublicKey}`}
                      target="_blank"
                      rel="noreferrer"
                      className="pe-press inline-flex items-center gap-1.5 rounded-lg border border-[var(--pe-border-strong)] px-3 py-1.5 font-medium hover:bg-[var(--pe-subtle)]"
                    >
                      <span>Explorer</span>
                      <ArrowSquareOut size={13} />
                    </a>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleConnectFreighter}
                      className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--pe-accent)] px-3 py-1.5 font-semibold text-[var(--pe-accent-ink)] hover:opacity-90 disabled:opacity-50"
                    >
                      <Wallet size={13} />
                      <span>Connect Freighter</span>
                    </button>
                  </div>
                </div>
              </section>

              <section className="py-7">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h2 className="text-base font-semibold">
                      Automation &amp; safety
                    </h2>
                    <p className="mt-1 max-w-[52ch] text-xs leading-relaxed text-[var(--pe-muted)]">
                      {isTurbo
                        ? `Turbo Mode is active (signed by ${vault.turboPolicy?.signerName}, cap ${formatNgn(vault.turboPolicy?.maxPerTxNgn ?? 0)} per tx).`
                        : "Ask-First is active. PayEven queues actions under Alerts until you approve."}
                    </p>
                  </div>

                  {isTurbo ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={requestKillSwitch}
                      className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--pe-invert-bg)] px-4 py-2 text-xs font-semibold text-[var(--pe-invert-ink)] hover:opacity-90 disabled:opacity-50"
                    >
                      <Prohibit size={14} weight="bold" />
                      <span>Kill Switch</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setTurboModalOpen(true)}
                      className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--pe-accent)] px-4 py-2 text-xs font-semibold text-[var(--pe-accent-ink)] hover:opacity-90 disabled:opacity-50"
                    >
                      <Lightning size={14} weight="bold" />
                      <span>Sign Turbo Mode</span>
                    </button>
                  )}
                </div>

                {vault.turboPolicy && (
                  <div className="mt-4 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-4 text-xs">
                    <p className="break-all font-mono text-[11px] text-[var(--pe-muted)]">
                      Policy hash: {vault.turboPolicy.agreementHash}
                    </p>
                    {vault.turboPolicy.stellarTxHash && (
                      <a
                        href={
                          stellarExplorerTxUrl(
                            vault.turboPolicy.stellarTxHash
                          ) || "#"
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="mt-2 inline-flex items-center gap-1 font-mono text-xs text-[var(--pe-accent)] hover:underline"
                      >
                        <span>View agreement on Stellar Expert</span>
                        <ArrowSquareOut size={12} />
                      </a>
                    )}
                  </div>
                )}
              </section>

              <section className="py-7">
                <h2 className="text-base font-semibold">Plan</h2>
                <p className="mt-1 text-xs text-[var(--pe-muted)]">
                  Standard Plan (Highest tier for Beta) - up to{" "}
                  {MAX_SUB_CARDS} customizable virtual cards across Verve,
                  Mastercard, Visa, and Amex.
                </p>
              </section>

              <section className="pt-7">
                <h2 className="text-base font-semibold">Preferences</h2>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={toggleTheme}
                    className="pe-press inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--pe-border-strong)] px-3.5 py-2 text-xs font-medium hover:bg-[var(--pe-subtle)]"
                  >
                    {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
                    <span>
                      Switch to {theme === "dark" ? "Light" : "Dark"} mode
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="pe-press inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--pe-border-strong)] px-3.5 py-2 text-xs font-medium hover:bg-[var(--pe-subtle)]"
                  >
                    <Printer size={14} />
                    <span>Print statement</span>
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={requestResetDemo}
                    className="pe-press inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--pe-border-strong)] px-3.5 py-2 text-xs font-medium hover:bg-[var(--pe-subtle)] disabled:opacity-50"
                  >
                    <ArrowClockwise size={14} />
                    <span>Reset demo vault</span>
                  </button>
                </div>

                <p className="mt-6 text-xs text-[var(--pe-muted)]">
                  Support:{" "}
                  <a href="mailto:hello@payeven.app" className="underline">
                    hello@payeven.app
                  </a>{" "}
                  /{" "}
                  <a href="tel:+2348007293836" className="underline">
                    +234 800 729 3836
                  </a>{" "}
                  · Last updated Dec 7, 2026
                </p>
              </section>
            </div>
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

      <CreateCardModal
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
      />

      <CancellationMemoModal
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
      />

      <ReceiptModal
        open={receiptTx !== null}
        transaction={receiptTx}
        vault={vault}
        onClose={() => setReceiptTx(null)}
      />

      <TurboAgreementModal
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
            "Turbo Mode enabled and anchored on Stellar Testnet.",
            stellarExplorerTxUrl(
              updated.vault.turboPolicy?.stellarTxHash ?? null
            )
          );
        }}
      />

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
    </div>
  );
}
