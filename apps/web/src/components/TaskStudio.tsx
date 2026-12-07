"use client";

import { useState } from "react";
import {
  ArrowSquareOut,
  Check,
  Play,
  Plus,
  Sparkle,
  Trash,
} from "@phosphor-icons/react";
import {
  formatNgn,
  stellarExplorerTxUrl,
  type AgentTask,
  type AutonomyMode,
  type TaskRecipient,
  type TaskSchedule,
  type TaskType,
} from "@payfair/shared";
import { payfairApi } from "@/lib/api";

interface BillsViewProps {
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

const SAMPLE_LIST = `1. Ibrahim Lawal, 08039914420, 7700
2. Chioma Nwankwo, 08162209811, 7700
3. Samuel Ogunleye, 07084417703, 7700
4. Ibrahim Lawal (Duplicate), 08039914420, 7700`;

export function TaskStudio({
  vaultId,
  autonomyMode,
  tasks,
  busy,
  onRunBill,
  onRequestDeleteBill,
  onCreateBill,
}: BillsViewProps) {
  const [title, setTitle] = useState("JAMB 2026 UTME Batch B");
  const [taskType, setTaskType] = useState<TaskType>("BATCH_REGISTRATION");
  const [schedule, setSchedule] = useState<TaskSchedule>("ONE_TIME");
  const [defaultAmount, setDefaultAmount] = useState(7700);
  const [rawText, setRawText] = useState(SAMPLE_LIST);
  const [parsedRecipients, setParsedRecipients] = useState<TaskRecipient[]>([]);
  const [parseSummary, setParseSummary] = useState<string | null>(null);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [parsing, setParsing] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  async function handleParse() {
    setFormError(null);
    setFormSuccess(null);
    if (rawText.trim().length < 5) {
      setFormError("Paste at least one name and number or account.");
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
      setFormError(err instanceof Error ? err.message : "Could not parse list.");
    } finally {
      setParsing(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (parsedRecipients.length === 0) {
      setFormError("Validate your list first before saving.");
      return;
    }
    const categoryLabel =
      taskType === "RECURRING_BILL"
        ? "Bills"
        : taskType === "PEOPLE_PAYOUT"
          ? "Monthly Salary"
          : "JAMB Batch";
    try {
      await onCreateBill({
        title: title.trim(),
        tag: categoryLabel,
        taskType,
        schedule,
        recipients: parsedRecipients,
      });
      setParsedRecipients([]);
      setParseSummary(null);
      setParseWarnings([]);
      setFormSuccess(`Saved "${title.trim()}" under Bills.`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not save bill.");
    }
  }

  return (
    <div className="grid grid-cols-1 gap-8 xl:grid-cols-12">
      {/* Left: Clean monochrome Bills list */}
      <div className="xl:col-span-7">
        <div className="flex items-baseline justify-between gap-4 border-b border-[var(--pe-border)] pb-3.5">
          <div>
            <h2 className="text-base font-semibold">Scheduled bills &amp; payouts</h2>
            <p className="mt-0.5 text-xs text-[var(--pe-muted)]">
              {autonomyMode === "TURBO"
                ? "Turbo Mode active: bills settle atomically on Stellar right away."
                : "Ask-First active: running a bill sends it to your Cards queue for confirmation."}
            </p>
          </div>
          <span className="font-mono text-xs text-[var(--pe-muted)] tabular-nums">
            {tasks.length} bills
          </span>
        </div>

        {tasks.length === 0 ? (
          <p className="py-12 text-center text-sm text-[var(--pe-muted)]">
            No bills scheduled yet. Add a utility bill, payroll list, or exam
            batch on the right.
          </p>
        ) : (
          <div className="divide-y divide-[var(--pe-border)]">
            {tasks.map((task) => {
              const explorerUrl = stellarExplorerTxUrl(task.lastTxHash);
              return (
                <section key={task.id} className="py-6 first:pt-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--pe-muted)]">
                        <span className="rounded border border-[var(--pe-border-strong)] px-2 py-0.5 text-[11px] font-medium text-[var(--pe-ink)]">
                          {task.tag}
                        </span>
                        <span>
                          {task.schedule.replace("_", " ").toLowerCase()}
                        </span>
                        {task.status === "COMPLETED" && (
                          <span className="inline-flex items-center gap-1 font-medium text-[var(--pe-ink)]">
                            <Check size={12} weight="bold" />
                            <span>Paid</span>
                          </span>
                        )}
                      </div>
                      <h3 className="mt-2 text-base font-semibold">
                        {task.title}
                      </h3>
                    </div>

                    <div className="text-right">
                      <p className="font-mono text-lg font-semibold tabular-nums">
                        {formatNgn(task.totalAmountNgn)}
                      </p>
                      <p className="text-xs text-[var(--pe-muted)]">
                        {task.recipients.length} recipient
                        {task.recipients.length === 1 ? "" : "s"}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 divide-y divide-[var(--pe-border)] border-y border-[var(--pe-border)]">
                    {task.recipients.map((r, i) => (
                      <div
                        key={`${r.identifier}-${i}`}
                        className="flex items-center justify-between gap-4 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-medium">{r.name}</span>
                          <span className="ml-2.5 font-mono text-[11px] text-[var(--pe-muted)]">
                            {r.identifier}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono tabular-nums">
                          {formatNgn(r.amountNgn)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onRunBill(task.id)}
                        className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--pe-invert-bg)] px-3.5 py-1.5 text-xs font-semibold text-[var(--pe-invert-ink)] hover:opacity-90 disabled:opacity-50"
                      >
                        <Play size={13} weight="fill" />
                        <span>
                          {autonomyMode === "TURBO"
                            ? "Pay now on Stellar"
                            : "Queue payment"}
                        </span>
                      </button>

                      {explorerUrl && (
                        <a
                          href={explorerUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium underline"
                        >
                          <span>Stellar receipt</span>
                          <ArrowSquareOut size={13} />
                        </a>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onRequestDeleteBill(task)}
                      className="pe-press inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs text-[var(--pe-muted)] hover:bg-[var(--pe-rail)] hover:text-[var(--pe-ink)] disabled:opacity-50"
                    >
                      <Trash size={13} />
                      <span>Delete</span>
                    </button>
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>

      {/* Right: Add Bill or Batch List */}
      <div className="xl:col-span-5">
        <div className="rounded-2xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] p-5">
          <h3 className="text-base font-semibold">Add a bill or payout list</h3>
          <p className="mt-1 text-xs leading-relaxed text-[var(--pe-muted)]">
            Paste recipients (utility account, monthly salary list, or student
            exam batch). PayEven removes duplicates and totals the batch.
          </p>

          <form onSubmit={handleCreate} className="mt-4 space-y-3.5">
            <div className="flex flex-col gap-1">
              <label htmlFor="bill-title" className="text-xs font-medium">
                Bill name
              </label>
              <input
                id="bill-title"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-bg)] px-3 py-2 text-xs outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="bill-type" className="text-xs font-medium">
                  Type
                </label>
                <select
                  id="bill-type"
                  value={taskType}
                  onChange={(e) => setTaskType(e.target.value as TaskType)}
                  className="rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-bg)] px-2.5 py-2 text-xs outline-none"
                >
                  <option value="RECURRING_BILL">Utility bill</option>
                  <option value="PEOPLE_PAYOUT">Payroll</option>
                  <option value="BATCH_REGISTRATION">Group batch</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="bill-schedule" className="text-xs font-medium">
                  Frequency
                </label>
                <select
                  id="bill-schedule"
                  value={schedule}
                  onChange={(e) => setSchedule(e.target.value as TaskSchedule)}
                  className="rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-bg)] px-2.5 py-2 text-xs outline-none"
                >
                  <option value="ONE_TIME">One-time</option>
                  <option value="MONTHLY_1ST">1st of month</option>
                  <option value="MONTHLY_28TH">28th of month</option>
                  <option value="WEEKLY">Weekly</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="bill-amount" className="text-xs font-medium">
                  Amount (₦)
                </label>
                <input
                  id="bill-amount"
                  type="number"
                  min={500}
                  value={defaultAmount}
                  onChange={(e) => setDefaultAmount(Number(e.target.value))}
                  className="rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-bg)] px-2.5 py-2 font-mono text-xs tabular-nums outline-none"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="bill-raw" className="text-xs font-medium">
                Recipients (Name, Account or Phone, Optional Amount)
              </label>
              <textarea
                id="bill-raw"
                rows={5}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                className="rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-bg)] p-3 font-mono text-xs leading-relaxed outline-none"
              />
            </div>

            <button
              type="button"
              disabled={parsing}
              onClick={handleParse}
              className="pe-press inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-bg)] px-4 py-2 text-xs font-semibold hover:bg-[var(--pe-rail)] disabled:opacity-50"
            >
              <Sparkle size={14} weight="bold" />
              <span>{parsing ? "Checking list..." : "Validate list"}</span>
            </button>

            {formError && (
              <p
                role="alert"
                className="rounded-lg border border-[var(--pe-ink)] bg-[var(--pe-bg)] px-3 py-2 text-xs font-medium"
              >
                {formError}
              </p>
            )}

            {formSuccess && (
              <p
                role="status"
                className="flex items-center gap-2 rounded-lg bg-[var(--pe-invert-bg)] px-3 py-2 text-xs font-semibold text-[var(--pe-invert-ink)]"
              >
                <Check size={14} weight="bold" />
                <span>{formSuccess}</span>
              </p>
            )}

            {parseSummary && (
              <div className="space-y-2 border-t border-[var(--pe-border)] pt-3 text-xs">
                <p className="font-medium">{parseSummary}</p>
                {parseWarnings.map((w, i) => (
                  <p key={i} className="text-[var(--pe-muted)]">
                    {w}
                  </p>
                ))}
                <button
                  type="submit"
                  disabled={busy || parsedRecipients.length === 0}
                  className="pe-press mt-2 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[var(--pe-invert-bg)] px-4 py-2 text-xs font-semibold text-[var(--pe-invert-ink)] hover:opacity-90 disabled:opacity-50"
                >
                  <Plus size={14} weight="bold" />
                  <span>Save bill ({parsedRecipients.length} entries)</span>
                </button>
              </div>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
