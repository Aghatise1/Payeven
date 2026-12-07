"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ArrowRight,
  Clock,
  PaperPlaneTilt,
  Plus,
  Sparkle,
  Lightning,
  ShieldCheck,
} from "@phosphor-icons/react";
import {
  formatNgn,
  MAX_BOB_MESSAGE_LENGTH,
  type BobChatAction as ChatAction,
  type AgentProposal,
  type DashboardSnapshot,
} from "@payfair/shared";
import { payfairApi } from "../lib/api";
import { AgentOrbCanvas } from "./AgentOrbCanvas";
import { OgletFace, type OgletAgentId } from "./OgletAgentCrew";



interface ChatMessage {
  id: string;
  role: "user" | "agent";
  agentId: OgletAgentId;
  text: string;
  timestamp: string;
  actions?: ChatAction[];
}

interface ChatSession {
  id: string;
  agentId: OgletAgentId;
  title: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export const OGLET_PROFILES: Array<{
  id: OgletAgentId;
  name: string;
  role: string;
  accent: string;
  tagline: string;
  prompts: string[];
}> = [
  {
    id: "cookie",
    name: "Cookie",
    role: "Trial Guard",
    accent: "#F0B90B",
    tagline: "Monitors free trials and freezes burner cards before surprise renewals.",
    prompts: [
      "Which free trials are expiring soon?",
      "Scan all cards for risky renewals",
      "How much can I save by canceling idle plans?",
      "Explain how my 14-day idle rule works",
    ],
  },
  {
    id: "bean",
    name: "Bean",
    role: "Card Mint",
    accent: "#4C7DFF",
    tagline: "Manages merchant-locked virtual cards, spend limits, and freezes.",
    prompts: [
      "Summarize my active virtual cards",
      "Which card has the highest monthly budget?",
      "How many card slots do I have left?",
      "Show me frozen vs active cards",
    ],
  },
  {
    id: "pebble",
    name: "Pebble",
    role: "Bill Pilot",
    accent: "#F2542D",
    tagline: "Automates recurring bills, payroll splits, and batch registrations.",
    prompts: [
      "What bills are scheduled right now?",
      "Calculate my total upcoming bill payout",
      "Check if Turbo Mode is enabled for bills",
      "Take me to Bills to run a batch",
    ],
  },
  {
    id: "sun",
    name: "Sun",
    role: "Yield Scout",
    accent: "#A6A2FF",
    tagline: "Sweeps idle Naira into Stellar Testnet Yield at 14.5% APY.",
    prompts: [
      "How much am I earning on Stellar Yield?",
      "Project my 12-month yield & swept savings",
      "Add ₦100,000 to my Main Vault",
      "Show my Stellar yield vault address",
    ],
  },
  {
    id: "wobble",
    name: "Wobble",
    role: "Spend Auditor",
    accent: "#E879B9",
    tagline: "Audits 30-day app usage and finds cheaper alternative plans.",
    prompts: [
      "Run a full spend audit right now",
      "Which subscriptions have low 30d usage?",
      "Show cheaper swaps for my idle services",
      "Give me a December 2026 treasury brief",
    ],
  },
];

interface AiChatWorkspaceProps {
  snapshot: DashboardSnapshot;
  busy: boolean;

  onScan: () => Promise<void>;
  onTopUp: () => Promise<void>;
  onApproveProposal: (proposal: AgentProposal) => void;
  onNavigateTab: (tab: "cards" | "alerts" | "bills" | "yield" | "settings") => void;
}


export function AiChatWorkspace({
  snapshot,
  busy,
  onScan,
  onTopUp,
  onApproveProposal,
  onNavigateTab,
}: AiChatWorkspaceProps) {
  const reduceMotion = useReducedMotion();
  const selectedAgent: OgletAgentId = "cookie";
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const requestRef = useRef<AbortController | null>(null);
  const [chatError, setChatError] = useState("");
  useEffect(() => () => requestRef.current?.abort(), []);
  useLayoutEffect(() => {
    const field = composerRef.current;
    if (!field) return;
    function resize() {
      if (!field) return;
      field.style.height = "0px";
      field.style.height = `${field.scrollHeight}px`;
    }
    let width = field.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width === field.clientWidth) return;
      width = field.clientWidth;
      resize();
    });
    if (field.parentElement) observer.observe(field.parentElement, { box: "border-box" });
    resize();
    return () => observer.disconnect();
  }, [input]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "nearest" });
  }, [messages, reduceMotion]);

  const profile = {
    ...OGLET_PROFILES[0],
    name: "Bob",
    role: "PayEven assistant",
    tagline: "One place to manage your cards, payments, and Stellar vault.",
    prompts: ["Review my subscriptions", "Summarize my active virtual cards", "What bills are scheduled right now?", "How much am I earning on Stellar Yield?"],
  };

  const pendingProposals = snapshot.proposals.filter(
    (p) => p.status === "PENDING_APPROVAL"
  );

  const promptCount = messages.filter((m) => m.role === "user").length;
  const ringPct = Math.min(100, Math.max(12, promptCount * 20 + pendingProposals.length * 14));
  const ringCircumference = 2 * Math.PI * 30;
  const ringOffset = ringCircumference * (1 - ringPct / 100);

  function startNewChat() {
    if (thinking) return;
    if (messages.length > 0) {
      const firstUser = messages.find((m) => m.role === "user");
      setSessions((prev) => [
        {
          id: `sess_${Date.now()}`,
          agentId: selectedAgent,
          title: firstUser?.text.slice(0, 42) || `${profile.name} session`,
          updatedAt: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
          messages,
        },
        ...prev.slice(0, 5),
      ]);
    }
    setChatError("");
    setMessages([]);
    setInput("");
  }

  async function sendPrompt(raw: string) {
    const text = raw.trim();
    if (!text || requestRef.current) return;
    const request = new AbortController();
    requestRef.current = request;
    setChatError("");

    const nowLabel = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: "user",
      agentId: selectedAgent,
      text,
      timestamp: nowLabel,
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setThinking(true);

    try {
      const reply = await payfairApi.chatWithBob(snapshot.vault.id, text, request.signal);
      if (request.signal.aborted) return;
      const agentMsg: ChatMessage = {
        id: `a_${Date.now() + 1}`,
        role: "agent",
        agentId: selectedAgent,
        text: reply.text,
        timestamp: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
        actions: reply.actions,
      };
      setMessages((prev) => [...prev, agentMsg]);
    } catch (error) {
      if (request.signal.aborted) return;
      setMessages((prev) => prev.filter((message) => message.id !== userMsg.id));
      setInput((draft) => draft || raw);
      setChatError(error instanceof Error ? error.message : "Bob is unavailable. Try again.");
    } finally {
      requestRef.current = null;
      if (!request.signal.aborted) setThinking(false);
    }
  }

  async function executeAction(action: ChatAction) {
    if (action.kind === "scan") {
      await onScan();
      return;
    }
    if (action.kind === "topup") {
      await onTopUp();
      return;
    }
    if (action.kind === "approve_first" && pendingProposals[0]) {
      onApproveProposal(pendingProposals[0]);
      return;
    }
    if (
      action.kind === "cards" ||
      action.kind === "bills" ||
      action.kind === "yield" ||
      action.kind === "alerts"
    ) {
      onNavigateTab(action.kind);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header + Agent Switcher Bar */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[var(--pe-ink)]">
            AI Chat
          </h2>
          <p className="mt-0.5 text-xs text-[var(--pe-muted)]">
            Your cards, bills, and Stellar vault. One conversation with Bob.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] px-3 py-1.5 text-xs text-[var(--pe-muted)]">
            {snapshot.vault.autonomyMode === "TURBO" ? (
              <>
                <Lightning size={13} weight="fill" className="text-[var(--pe-accent)]" />
                <span className="font-medium text-[var(--pe-ink)]">Signed Turbo</span>
              </>
            ) : (
              <>
                <ShieldCheck size={13} weight="fill" className="text-[var(--pe-accent)]" />
                <span className="font-medium text-[var(--pe-ink)]">Ask-First Guard</span>
              </>
            )}
          </span>
        </div>
      </div>

      {/* Main 12-Col Chat Stage + Right Inspector Rail (Agentix Screen 3 layout) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Center Conversation Stage (8 cols) */}
        <section className="pe-glass-panel flex min-h-[540px] flex-col justify-between overflow-hidden rounded-[20px] lg:col-span-9 min-w-0">
          {/* Stage Top Bar */}
          <div className="flex items-center justify-between gap-3 border-b border-[var(--pe-border)] px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <OgletFace agent={profile.id} size={28} />
              <div>
                <p className="text-xs font-semibold text-[var(--pe-ink)]">
                  {profile.name} · {profile.role}
                </p>
                <p className="text-[11px] text-[var(--pe-muted)]">
                  Connected to live Stellar Testnet vault
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={startNewChat}
              disabled={thinking}
              className="pe-press inline-flex shrink-0 whitespace-nowrap cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--pe-ink)] hover:border-[var(--pe-accent)]"
            >
              <Plus size={12} weight="bold" />
              <span>New chat</span>
            </button>
          </div>

          {/* Center Body: Orb Hero Empty State OR Live Chat Thread */}
          <div className="flex-1 overflow-y-auto px-5 py-6">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center py-6 text-center">
                <div className="relative flex items-center justify-center">
                  <AgentOrbCanvas
                    accentHex="#c7c7cd"
                    thinking={thinking}
                    size={152}
                  />
                  <div className="pointer-events-none absolute -bottom-1 rounded-full border border-[var(--pe-border-strong)] bg-[var(--pe-card-solid)] p-1 shadow-lg">
                    <OgletFace agent={profile.id} size={28} />
                  </div>
                </div>

                <h3 className="mt-5 text-lg font-semibold tracking-tight text-[var(--pe-ink)]">
                  Start a conversation with {profile.name}
                </h3>
                <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--pe-muted)]">
                  {profile.tagline}
                </p>

                <div className="mt-5 flex max-w-lg flex-wrap items-center justify-center gap-2">
                  {profile.prompts.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => sendPrompt(p)}
                      className="pe-press cursor-pointer rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-1.5 text-xs text-[var(--pe-ink)] transition-colors hover:border-[var(--pe-accent)]/60 hover:bg-[var(--pe-accent-soft)]"
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <AnimatePresence initial={false}>
                  {messages.map((msg) => {
                    const isUser = msg.role === "user";
                    return (
                      <motion.div
                        key={msg.id}
                        initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
                        className={`flex items-start gap-3 ${
                          isUser ? "justify-end" : "justify-start"
                        }`}
                      >
                        {!isUser && (
                          <div className="mt-0.5 shrink-0">
                            <OgletFace agent={msg.agentId} size={28} />
                          </div>
                        )}

                        <div
                          className={`min-w-0 max-w-[88%] rounded-2xl px-4 py-3 text-xs leading-relaxed ${
                            isUser
                              ? "pe-focal-white font-medium"
                              : "border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] text-[var(--pe-ink)]"
                          }`}
                        >
                          <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{msg.text}</p>

                          {msg.actions && msg.actions.length > 0 && (
                            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--pe-border)] pt-2.5">
                              {msg.actions.map((act) => (
                                <button
                                  key={act.label}
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void executeAction(act)}
                                  className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--pe-accent)] px-3 py-1.5 text-[11px] font-semibold text-[var(--pe-accent-ink)] hover:opacity-90 disabled:opacity-50"
                                >
                                  <Sparkle size={12} weight="fill" />
                                  <span>{act.label}</span>
                                  <ArrowRight size={11} weight="bold" />
                                </button>
                              ))}
                            </div>
                          )}

                          <p
                            className={`mt-1.5 font-mono text-[10px] ${
                              isUser ? "opacity-55" : "text-[var(--pe-muted)]"
                            }`}
                          >
                            {msg.timestamp}
                          </p>
                        </div>
                      </motion.div>
                    );
                  })}
                </AnimatePresence>

                {thinking && (
                  <div className="flex items-center gap-3 text-xs text-[var(--pe-muted)]">
                    <AgentOrbCanvas accentHex="#c7c7cd" thinking size={34} />
                    <span>{profile.name} is inspecting your vault...</span>
                  </div>
                )}
                <div ref={endRef} />
              </div>
            )}
          </div>

          {/* Frosted Prompt Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendPrompt(input);
            }}
            className="px-3 pb-3 sm:px-5 sm:pb-5"
          >
            {chatError && <p role="alert" className="mb-2 text-sm text-[var(--pe-ink)]">{chatError}</p>}
            <div className="pe-bob-composer">
              <textarea
                ref={composerRef}
                rows={2}
                value={input}
                maxLength={MAX_BOB_MESSAGE_LENGTH}
                aria-label="Message Bob"
                placeholder="Message Bob"
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing &&
                    window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <button
                type="submit"
                disabled={!input.trim() || thinking}
                aria-label="Send message"
                className="pe-press flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[10px] bg-[var(--pe-accent)] text-[var(--pe-accent-ink)] transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                <PaperPlaneTilt size={15} weight="fill" />
              </button>
            </div>
          </form>
        </section>

        {/* Right Inspector Rail (4 cols) */}
        <aside className="flex flex-col gap-4 lg:col-span-3 min-w-0">
          {/* Try Asking */}
          <div className="pe-glass-panel rounded-[20px] p-4">
            <div className="flex items-center gap-2">
              <Sparkle size={14} weight="fill" className="text-[var(--pe-accent)]" />
              <h3 className="text-xs font-semibold text-[var(--pe-ink)]">
                Try asking {profile.name}
              </h3>
            </div>
            <div className="mt-3 space-y-1.5">
              {profile.prompts.map((p) => (
                <button
                  key={`rail-${p}`}
                  type="button"
                  onClick={() => sendPrompt(p)}
                  className="pe-press flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] px-3 py-2 text-left text-xs text-[var(--pe-ink)] transition-colors hover:border-[var(--pe-accent)]/50"
                >
                  <span className="truncate">{p}</span>
                  <ArrowRight size={12} className="shrink-0 text-[var(--pe-muted)]" />
                </button>
              ))}
            </div>
          </div>

          {/* Signature Vivid Emerald Activity Card (Agentix Focal Accent) */}
          <div className="pe-focal-emerald rounded-[20px] p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold">Your activity</h3>
              <span className="font-mono text-[11px] font-semibold opacity-80">
                Live Vault
              </span>
            </div>

            <div className="mt-4 flex items-center gap-4">
              <div className="relative flex h-[74px] w-[74px] shrink-0 items-center justify-center">
                <svg width="74" height="74" viewBox="0 0 74 74" className="-rotate-90">
                  <circle
                    cx="37"
                    cy="37"
                    r="30"
                    fill="none"
                    stroke="rgba(32,32,36,0.16)"
                    strokeWidth="6"
                  />
                  <circle
                    cx="37"
                    cy="37"
                    r="30"
                    fill="none"
                    stroke="#202024"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                  />
                </svg>
                <div className="absolute text-center">
                  <p className="font-mono text-base font-bold leading-none tabular-nums">
                    {promptCount}
                  </p>
                  <p className="mt-0.5 text-[9px] font-medium opacity-75">
                    prompts
                  </p>
                </div>
              </div>

              <div className="min-w-0 flex-1 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="opacity-80">Saved</span>
                  <span className="font-mono font-bold tabular-nums">
                    {formatNgn(snapshot.vault.totalSavedNgn)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="opacity-80">Stellar APY</span>
                  <span className="font-mono font-bold tabular-nums">
                    {snapshot.vault.yieldApy}%
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="opacity-80">Pending</span>
                  <span className="font-mono font-bold tabular-nums">
                    {pendingProposals.length} alert{pendingProposals.length === 1 ? "" : "s"}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Your History */}
          <div className="pe-glass-panel flex-1 rounded-[20px] p-4">
            <div className="flex items-center gap-2">
              <Clock size={14} className="text-[var(--pe-muted)]" />
              <h3 className="text-xs font-semibold text-[var(--pe-ink)]">
                Your history
              </h3>
            </div>

            {sessions.length === 0 ? (
              <p className="mt-3 text-xs leading-relaxed text-[var(--pe-muted)]">
                Conversations with {profile.name} will appear here when you start a new chat.
              </p>
            ) : (
              <div className="mt-3 space-y-1.5">
                {sessions.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    disabled={thinking}
                    onClick={() => {
                      setChatError("");
                      setMessages(s.messages);
                    }}
                    className="pe-press flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] px-3 py-2 text-left text-xs hover:border-[var(--pe-accent)]/50"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <OgletFace agent={s.agentId} size={18} />
                      <span className="truncate font-medium text-[var(--pe-ink)]">
                        {s.title}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-[var(--pe-muted)]">
                      {s.updatedAt}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
