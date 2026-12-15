"use client";

import { preparePayment, useSolPayment } from "./SolPayment";

import { useMemo, useState } from "react";
import {
  ArrowSquareOut,
  CalendarBlank,
  CaretDown,
  Check,
  Play,
  Plus,
  Sparkle,
  Trash,
  X,
} from "@phosphor-icons/react";
import {
  formatNgn,
  stellarExplorerTxUrl,
  type AgentTask,
  type BobBillsAction,
  type AutonomyMode,
  type TaskRecipient,
  type TaskSchedule,
  type TaskType,
} from "@payfair/shared";
import { payfairApi } from "@/lib/api";
import { UtilitiesPanel } from "./UtilitiesPanel";

interface BillsViewProps {
  bobAction?: BobBillsAction | null;
  vaultId: string;
  autonomyMode: AutonomyMode;
  tasks: AgentTask[];
  busy: boolean;
  onRunBill: (taskId: string) => Promise<void>;
  onRequestDeleteBill: (task: AgentTask) => void;
  onCreateBill: (payload: {
    title: string;
    tag: string;
    taskType: TaskType;
    schedule: TaskSchedule;
    recipients: TaskRecipient[];
  }) => Promise<void>;
}

function computeNextDueDate(schedule: TaskSchedule, status: AgentTask["status"]): string {
  if (status === "COMPLETED" && schedule === "ONE_TIME") return "Paid";
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();

  let target: Date;
  if (schedule === "MONTHLY_1ST") {
    target = d <= 1 ? new Date(y, m, 1) : new Date(y, m + 1, 1);
  } else if (schedule === "MONTHLY_28TH") {
    target = d <= 28 ? new Date(y, m, 28) : new Date(y, m + 1, 28);
  } else if (schedule === "WEEKLY") {
    target = new Date(now.getTime() + 7 * 86_400_000);
  } else {
    target = new Date(now.getTime() + 3 * 86_400_000);
  }

  return `Due ${target.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })}`;
}

function formatFrequency(schedule: TaskSchedule): string {
  if (schedule === "MONTHLY_1ST") return "Monthly · 1st";
  if (schedule === "MONTHLY_28TH") return "Monthly · 28th";
  if (schedule === "WEEKLY") return "Weekly";
  return "One-time";
}

type BillCategory = "SUBSCRIPTION" | TaskType;

function inferDraftCategory(title: string): BillCategory {
  if (/spotify|netflix|youtube|icloud|apple|prime|canva|chatgpt|claude|adobe|showmax|subscription/i.test(title)) {
    return "SUBSCRIPTION";
  }
  return "RECURRING_BILL";
}

function toTaskType(category: BillCategory): TaskType {
  return category === "SUBSCRIPTION" ? "RECURRING_BILL" : category;
}

function toCategoryTag(category: BillCategory): string {
  if (category === "SUBSCRIPTION") return "Subscriptions";
  if (category === "RECURRING_BILL") return "Bills";
  if (category === "PEOPLE_PAYOUT") return "Payroll";
  return "Batch";
}

export function TaskStudio({
  bobAction,
  vaultId,
  autonomyMode,
  tasks,
  busy,
  onRunBill,
  onRequestDeleteBill,
  onCreateBill,
}: BillsViewProps) {
  const draft = bobAction?.kind === "review_bill" ? bobAction.bill : null;
  const openPayment = useSolPayment();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(Boolean(draft));
  const [entryMode, setEntryMode] = useState<"single" | "batch">("single");

  // Shared modal fields
  const [title, setTitle] = useState(draft ? draft.title : "Airtel Home Wi-Fi");
  const [category, setCategory] = useState<BillCategory>(
    draft ? inferDraftCategory(draft.title) : "RECURRING_BILL"
  );
  const taskType = toTaskType(category);
  const [schedule, setSchedule] = useState<TaskSchedule | "">(draft ? draft.schedule ?? "" : "MONTHLY_1ST");

  // Single-bill fields
  const [recipientName, setRecipientName] = useState(draft ? "" : "Airtel Nigeria");
  const [recipientIdentifier, setRecipientIdentifier] = useState(draft ? "" : "08024419902");
  const [singleAmount, setSingleAmount] = useState(draft ? draft.amountNgn ?? "" : "5000");

  // Batch-import fields
  const [defaultAmount, setDefaultAmount] = useState(7700);
  const [rawText, setRawText] = useState("");
  const [parsedRecipients, setParsedRecipients] = useState<TaskRecipient[]>([]);
  const [parseSummary, setParseSummary] = useState<string | null>(null);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [parsing, setParsing] = useState(false);

  const [formError, setFormError] = useState<string | null>(null);
  const [invalidField, setInvalidField] = useState<
    "title" | "schedule" | "recipientName" | "recipientIdentifier" | "singleAmount" | "rawText" | null
  >(null);

  const totalScheduled = useMemo(
    () => tasks.reduce((sum, t) => sum + t.totalAmountNgn, 0),
    [tasks]
  );

  function openAddModal() {
    setFormError(null);
    setInvalidField(null);
    setParsedRecipients([]);
    setParseSummary(null);
    setParseWarnings([]);
    setModalOpen(true);
  }

  async function handleParseBatch() {
    setFormError(null);
    if (rawText.trim().length < 5) {
      setFormError("Paste at least one recipient name and account or phone number.");
      return;
    }
    setParsing(true);
    try {
      const res = await payfairApi.parseBatchList(
        vaultId,
        rawText,
        taskType,
        Number(defaultAmount)
      );
      setParsedRecipients(res.recipients);
      setParseSummary(res.summary);
      setParseWarnings(res.warnings);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not validate pasted list.");
    } finally {
      setParsing(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setInvalidField(null);
    if (title.trim().length < 2) {
      setInvalidField("title");
      setFormError("Enter a bill, subscription, or payout name (at least 2 characters).");
      return;
    }

    if (!schedule) {
      setInvalidField("schedule");
      setFormError("Choose a due schedule.");
      return;
    }

    let recipients: TaskRecipient[] = [];
    if (entryMode === "single") {
      if (recipientName.trim().length < 2) {
        setInvalidField("recipientName");
        setFormError("Enter a beneficiary or provider name (e.g. Spotify or Airtel Nigeria).");
        return;
      }
      if (recipientIdentifier.trim().length < 3) {
        setInvalidField("recipientIdentifier");
        setFormError("Enter an account ID, email, or phone number for this beneficiary.");
        return;
      }
      if (Number(singleAmount) <= 0 || Number.isNaN(Number(singleAmount))) {
        setInvalidField("singleAmount");
        setFormError("Enter an amount above ₦0.");
        return;
      }
      recipients = [
        {
          name: recipientName.trim(),
          identifier: recipientIdentifier.trim(),
          amountNgn: Number(singleAmount),
        },
      ];
    } else {
      if (parsedRecipients.length === 0) {
        setInvalidField("rawText");
        setFormError("Validate your pasted recipient list before saving.");
        return;
      }
      recipients = parsedRecipients;
    }

    const categoryTag = toCategoryTag(category);

    try {
      await onCreateBill({
        title: title.trim(),
        tag: categoryTag,
        taskType,
        schedule,
        recipients,
      });
      setModalOpen(false);
      setRawText("");
      setParsedRecipients([]);
      setParseSummary(null);
      setParseWarnings([]);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not save bill.");
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* Clean List-First Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[var(--pe-ink)]">
            Bills &amp; Payouts
          </h2>
          <p className="mt-0.5 text-xs text-[var(--pe-muted)]">
            {tasks.length} scheduled ·{" "}
            <span className="font-mono text-[var(--pe-ink)] tabular-nums">
              {formatNgn(totalScheduled)}
            </span>{" "} total
          </p>
        </div>

        <button
          type="button"
          onClick={openAddModal}
          className="pe-press inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--pe-invert-bg)] px-4 text-xs font-semibold text-[var(--pe-invert-ink)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)]"
        >
          <Plus size={14} weight="bold" />
          <span>Add bill or payout</span>
        </button>
      </div>

      {/* Nigerian Utilities Quick Pay (Testnet Simulation) */}
      <UtilitiesPanel openAirtime={bobAction?.kind === "airtime"} />

      {/* List-First Bills Container */}
      <section
        aria-label="Scheduled bills and payouts"
        className="pe-glass-panel overflow-hidden rounded-2xl"
      >
        {tasks.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-semibold text-[var(--pe-ink)]">
              No bills or payouts scheduled
            </p>
            <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-[var(--pe-muted)]">
              Add a recurring household bill like Wi-Fi or rent, or paste a group payout list.
            </p>
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="pe-press mt-5 inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--pe-accent)] px-4 py-2.5 text-xs font-semibold text-[var(--pe-accent-ink)] hover:opacity-90"
            >
              <Plus size={14} weight="bold" />
              <span>Schedule your first bill</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[var(--pe-border)]">
            {tasks.map((task) => {
              const expanded = expandedId === task.id;
              const detailsId = `bill-details-${task.id}`;
              const explorerUrl = stellarExplorerTxUrl(task.lastTxHash);
              const dueLabel = computeNextDueDate(task.schedule, task.status);

              return (
                <div key={task.id} className="px-5 py-4">
                  {/* Prominent Single-Row Summary: Name · Next Due Date · Amount · Details */}
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <h3 className="text-sm font-semibold text-[var(--pe-ink)] sm:text-[15px]">
                          {task.title}
                        </h3>
                        <span className="inline-flex items-center gap-1 text-xs text-[var(--pe-muted)]">
                          <CalendarBlank size={12} />
                          <span>{dueLabel}</span>
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
                      <span className="font-mono text-base font-semibold text-[var(--pe-ink)] tabular-nums">
                        {formatNgn(task.totalAmountNgn)}
                      </span>

                      <div className="flex flex-wrap items-center gap-2">
                        {task.recipients.length === 1 && (
                          <button type="button" disabled={busy}
                            onFocus={preparePayment} onPointerEnter={preparePayment} onClick={() => openPayment({ bill: { title: task.title, ngn: task.totalAmountNgn } })}
                            className="pe-press min-h-11 cursor-pointer rounded-xl border border-[var(--pe-border-strong)] px-3.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)]">
                            Pay with SOL
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void onRunBill(task.id)}
                          className="pe-press inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--pe-invert-bg)] px-3.5 text-xs font-semibold text-[var(--pe-invert-ink)] hover:opacity-90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)]"
                        >
                          <Play size={12} weight="fill" />
                          <span>
                            {autonomyMode === "TURBO" ? "Pay now" : "Queue"}
                          </span>
                        </button>

                        <button
                          type="button"
                          aria-expanded={expanded}
                          aria-controls={detailsId}
                          onClick={() =>
                            setExpandedId(expanded ? null : task.id)
                          }
                          className="pe-press inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-xl border border-[var(--pe-border-strong)] px-3 text-xs font-medium text-[var(--pe-muted)] hover:text-[var(--pe-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)]"
                        >
                          <span>{expanded ? "Hide" : "Details"}</span>
                          <CaretDown
                            size={12}
                            className={expanded ? "rotate-180" : undefined}
                          />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Row Disclosure: Recipients, Schedule, Receipt, Delete */}
                  <div
                    id={detailsId}
                    hidden={!expanded}
                    className="mt-4 space-y-3 border-t border-[var(--pe-border)] pt-4 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[var(--pe-muted)]">
                      <span>
                        Schedule:{" "}
                        <strong className="text-[var(--pe-ink)]">
                          {formatFrequency(task.schedule)}
                        </strong>{" "}
                        · {task.recipients.length} recipient
                        {task.recipients.length === 1 ? "" : "s"}
                      </span>
                      {task.status === "COMPLETED" && (
                        <span className="inline-flex items-center gap-1 font-medium text-[var(--pe-ink)]">
                          <Check size={12} weight="bold" />
                          <span>Settled</span>
                        </span>
                      )}
                    </div>

                    <div className="divide-y divide-[var(--pe-border)] rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] px-3.5">
                      {task.recipients.map((r, i) => (
                        <div
                          key={`${r.identifier}-${i}`}
                          className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                        >
                          <div className="min-w-0">
                            <span className="font-medium text-[var(--pe-ink)]">
                              {r.name}
                            </span>
                            <span className="ml-2 font-mono text-[11px] text-[var(--pe-muted)]">
                              {r.identifier}
                            </span>
                          </div>
                          <span className="font-mono font-semibold text-[var(--pe-ink)] tabular-nums">
                            {formatNgn(r.amountNgn)}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div>
                        {explorerUrl ? (
                          <a
                            href={explorerUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-xs text-[var(--pe-ink)] underline"
                          >
                            <span>View Stellar Testnet receipt</span>
                            <ArrowSquareOut size={12} />
                          </a>
                        ) : (
                          <span className="text-[11px] text-[var(--pe-muted)]">
                            Not yet settled on-chain
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onRequestDeleteBill(task)}
                        className="pe-press inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-xl px-3 text-xs text-[var(--pe-muted)] hover:bg-[var(--pe-subtle)] hover:text-[var(--pe-ink)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)]"
                      >
                        <Trash size={13} />
                        <span>Delete bill</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Add Bill or Payout Modal (keeps main view calm and uncluttered) */}
      {modalOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-bill-title"
            className="pe-modal max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--pe-border-strong)] bg-[var(--pe-card-solid)] p-6 text-[var(--pe-ink)]"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3
                  id="add-bill-title"
                  className="text-lg font-semibold tracking-tight"
                >
                  Add bill or payout
                </h3>
                <p className="mt-0.5 text-xs text-[var(--pe-muted)]">
                  Create a single recurring bill or validate a pasted batch list.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close dialog"
                className="pe-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl text-[var(--pe-muted)] hover:bg-[var(--pe-subtle)] hover:text-[var(--pe-ink)]"
              >
                <X size={18} />
              </button>
            </div>

            {/* Single vs Batch Toggle */}
            <div className="mt-4 inline-flex rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-1 text-xs">
              <button
                type="button"
                onClick={() => {
                  setEntryMode("single");
                  setFormError(null);
                  setInvalidField(null);
                }}
                className={`min-h-11 cursor-pointer rounded-lg px-3.5 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)] ${
                  entryMode === "single"
                    ? "bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]"
                    : "text-[var(--pe-muted)]"
                }`}
              >
                Single bill
              </button>
              <button
                type="button"
                onClick={() => {
                  setEntryMode("batch");
                  setFormError(null);
                  setInvalidField(null);
                }}
                className={`min-h-11 cursor-pointer rounded-lg px-3.5 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)] ${
                  entryMode === "batch"
                    ? "bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]"
                    : "text-[var(--pe-muted)]"
                }`}
              >
                Batch import
              </button>
            </div>

            <form onSubmit={handleSave} noValidate className="mt-4 space-y-4">
              <p className="text-[11px] text-[var(--pe-muted)]">
                Fields marked with <span className="font-semibold text-red-500" aria-hidden="true">*</span> are required.
              </p>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="bill-title" className="text-xs font-medium">
                  Bill or payout name <span className="text-red-500" aria-hidden="true">*</span>
                </label>
                <input
                  id="bill-title"
                  required
                  aria-required="true"
                  aria-invalid={invalidField === "title"}
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (invalidField === "title") setInvalidField(null);
                  }}
                  placeholder={
                    category === "SUBSCRIPTION"
                      ? "e.g. Spotify Premium"
                      : category === "PEOPLE_PAYOUT"
                        ? "e.g. Monthly Staff Salary"
                        : "e.g. Airtel Home Wi-Fi"
                  }
                  className={`min-h-11 rounded-xl border bg-[var(--pe-subtle)] px-3 py-2 text-[16px] sm:text-xs outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)] ${
                    invalidField === "title"
                      ? "border-red-500"
                      : "border-[var(--pe-border-strong)]"
                  }`}
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="bill-type" className="text-xs font-medium">
                    Category
                  </label>
                  <select
                    id="bill-type"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as BillCategory)}
                    className="min-h-11 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2 text-[16px] sm:text-xs outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)]"
                  >
                    <option value="SUBSCRIPTION">Subscription</option>
                    <option value="RECURRING_BILL">Utility / Rent bill</option>
                    <option value="PEOPLE_PAYOUT">Payroll / Person payout</option>
                    <option value="BATCH_REGISTRATION">Group batch</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="bill-schedule" className="text-xs font-medium">
                    Due schedule <span className="text-red-500" aria-hidden="true">*</span>
                  </label>
                  <select
                    id="bill-schedule"
                    required
                    aria-required="true"
                    aria-invalid={invalidField === "schedule"}
                    value={schedule}
                    onChange={(e) => {
                      setSchedule(e.target.value as TaskSchedule | "");
                      if (invalidField === "schedule") setInvalidField(null);
                    }}
                    className={`min-h-11 rounded-xl border bg-[var(--pe-subtle)] px-3 py-2 text-[16px] sm:text-xs outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)] ${
                      invalidField === "schedule"
                        ? "border-red-500"
                        : "border-[var(--pe-border-strong)]"
                    }`}
                  >
                    <option value="" disabled>Choose a due schedule</option>
                    <option value="MONTHLY_1ST">1st of every month</option>
                    <option value="MONTHLY_28TH">28th of every month</option>
                    <option value="WEEKLY">Weekly</option>
                    <option value="ONE_TIME">One-time</option>
                  </select>
                </div>
              </div>

              {entryMode === "single" ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="rec-name" className="text-xs font-medium">
                      Beneficiary <span className="text-red-500" aria-hidden="true">*</span>
                    </label>
                    <input
                      id="rec-name"
                      required
                      aria-required="true"
                      aria-invalid={invalidField === "recipientName"}
                      value={recipientName}
                      onChange={(e) => {
                        setRecipientName(e.target.value);
                        if (invalidField === "recipientName") setInvalidField(null);
                      }}
                      placeholder={
                        category === "SUBSCRIPTION" ? "e.g. Spotify" : "e.g. Airtel Nigeria"
                      }
                      className={`min-h-11 rounded-xl border bg-[var(--pe-subtle)] px-3 py-2 text-[16px] sm:text-xs outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)] ${
                        invalidField === "recipientName"
                          ? "border-red-500"
                          : "border-[var(--pe-border-strong)]"
                      }`}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="rec-id" className="text-xs font-medium">
                      Account / Phone <span className="text-red-500" aria-hidden="true">*</span>
                    </label>
                    <input
                      id="rec-id"
                      required
                      aria-required="true"
                      aria-invalid={invalidField === "recipientIdentifier"}
                      value={recipientIdentifier}
                      onChange={(e) => {
                        setRecipientIdentifier(e.target.value);
                        if (invalidField === "recipientIdentifier") setInvalidField(null);
                      }}
                      placeholder={
                        category === "SUBSCRIPTION"
                          ? "e.g. Account email or ID"
                          : "e.g. 08024419902"
                      }
                      className={`min-h-11 rounded-xl border bg-[var(--pe-subtle)] px-3 py-2 font-mono text-[16px] sm:text-xs outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)] ${
                        invalidField === "recipientIdentifier"
                          ? "border-red-500"
                          : "border-[var(--pe-border-strong)]"
                      }`}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="rec-amt" className="text-xs font-medium">
                      Amount (₦) <span className="text-red-500" aria-hidden="true">*</span>
                    </label>
                    <input
                      id="rec-amt"
                      type="number"
                      min={0.01}
                      step={0.01}
                      required
                      aria-required="true"
                      aria-invalid={invalidField === "singleAmount"}
                      value={singleAmount}
                      onChange={(e) => {
                        setSingleAmount(e.target.value);
                        if (invalidField === "singleAmount") setInvalidField(null);
                      }}
                      placeholder="e.g. 4500"
                      className={`min-h-11 rounded-xl border bg-[var(--pe-subtle)] px-3 py-2 font-mono text-[16px] sm:text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)] ${
                        invalidField === "singleAmount"
                          ? "border-red-500"
                          : "border-[var(--pe-border-strong)]"
                      }`}
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="batch-default" className="text-xs font-medium">
                      Default amount per recipient (₦)
                    </label>
                    <input
                      id="batch-default"
                      type="number"
                      min={100}
                      value={defaultAmount}
                      onChange={(e) => setDefaultAmount(Number(e.target.value))}
                      placeholder="e.g. 7700"
                      className="min-h-11 w-40 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2 font-mono text-[16px] sm:text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)]"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="batch-raw" className="text-xs font-medium">
                      Paste recipients (Name, Account/Phone, Optional Amount) <span className="text-red-500" aria-hidden="true">*</span>
                    </label>
                    <textarea
                      id="batch-raw"
                      rows={5}
                      aria-required="true"
                      aria-invalid={invalidField === "rawText"}
                      value={rawText}
                      onChange={(e) => {
                        setRawText(e.target.value);
                        if (invalidField === "rawText") setInvalidField(null);
                      }}
                      placeholder={"1. Ibrahim Lawal, 08039914420, 7700\n2. Chioma Nwankwo, 08162209811, 7700"}
                      className={`rounded-xl border bg-[var(--pe-subtle)] p-3 font-mono text-[16px] sm:text-xs leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)] ${
                        invalidField === "rawText"
                          ? "border-red-500"
                          : "border-[var(--pe-border-strong)]"
                      }`}
                    />
                  </div>

                  <button
                    type="button"
                    disabled={parsing}
                    onClick={() => void handleParseBatch()}
                    className="pe-press inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-4 py-2 text-xs font-semibold hover:border-[var(--pe-accent)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)]"
                  >
                    <Sparkle size={14} weight="bold" />
                    <span>
                      {parsing ? "Validating recipients..." : "Validate pasted list"}
                    </span>
                  </button>

                  {parseSummary && (
                    <div className="space-y-1.5 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-3 text-xs">
                      <p className="font-medium text-[var(--pe-ink)]">
                        {parseSummary}
                      </p>
                      {parseWarnings.map((w, i) => (
                        <p key={i} className="text-[var(--pe-muted)]">
                          {w}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {formError && (
                <p
                  role="alert"
                  className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-300"
                >
                  {formError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="pe-press min-h-11 cursor-pointer rounded-xl border border-[var(--pe-border-strong)] px-4 py-2 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    busy || (entryMode === "batch" && parsedRecipients.length === 0)
                  }
                  className="pe-press min-h-11 cursor-pointer rounded-xl bg-[var(--pe-invert-bg)] px-4 py-2 text-xs font-semibold text-[var(--pe-invert-ink)] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)]"
                >
                  {busy
                    ? "Saving..."
                    : entryMode === "batch"
                      ? `Save batch (${parsedRecipients.length})`
                      : "Save bill"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
