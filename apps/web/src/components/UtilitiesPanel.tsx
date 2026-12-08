"use client";

import { useEffect, useState } from "react";
import {
  Check,
  CheckCircle,
  DeviceMobile,
  GraduationCap,
  Lightning,
  SpinnerGap,
  Television,
  WifiHigh,
  X,
} from "@phosphor-icons/react";
import { formatNgn } from "@payfair/shared";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "") || "http://localhost:4000";

type CategoryId = "airtime" | "data" | "tv" | "electricity" | "education";
type TelcoId = "mtn" | "airtel" | "glo" | "9mobile";

function TelcoLogo({ id, size = 22 }: { id: TelcoId; size?: number }) {
  if (id === "mtn") {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <rect width="32" height="32" rx="16" fill="#FFCC00" />
        <ellipse cx="16" cy="16" rx="12" ry="7.2" fill="#141218" />
        <text
          x="16"
          y="18.6"
          textAnchor="middle"
          fill="#FFCC00"
          fontSize="7.4"
          fontWeight="900"
          fontFamily="system-ui, sans-serif"
          letterSpacing="0.4"
        >
          MTN
        </text>
      </svg>
    );
  }
  if (id === "airtel") {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <rect width="32" height="32" rx="16" fill="#E40000" />
        <path
          d="M21.8 11.2c-2.6-2.3-7.5-1.5-10.3 1.4-2.5 2.6-2.9 6.2-.9 7.9 1.6 1.4 4.3 1.2 6.8-.3-1.4 1.6-3.7 2.8-5.9 2.6 3.2 1.2 7.4-.2 9.8-3 2.2-2.6 2.5-6.8.5-8.6Z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }
  if (id === "glo") {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <rect width="32" height="32" rx="16" fill="#009E49" />
        <text
          x="16"
          y="19.6"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="10.2"
          fontWeight="900"
          fontFamily="system-ui, sans-serif"
          letterSpacing="-0.4"
        >
          glo
        </text>
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect width="32" height="32" rx="16" fill="#006837" />
      <circle cx="16" cy="16" r="10.5" fill="#A6CE39" fillOpacity="0.22" />
      <text
        x="16"
        y="20.2"
        textAnchor="middle"
        fill="#D9F99D"
        fontSize="13.5"
        fontWeight="900"
        fontFamily="system-ui, sans-serif"
      >
        9
      </text>
    </svg>
  );
}

function scrollInputAboveKeyboard(e: React.FocusEvent<HTMLInputElement>) {
  const el = e.currentTarget;
  window.setTimeout(() => {
    el.scrollIntoView({ behavior: "smooth", block: "center" });
  }, 150);
}

const TELCOS: Record<
  TelcoId,
  { name: string; bg: string; text: string; plans: Array<{ label: string; amountNgn: number }> }
> = {
  mtn: {
    name: "MTN",
    bg: "#FFCC00",
    text: "#141218",
    plans: [
      { label: "500MB · ₦300", amountNgn: 300 },
      { label: "3GB · ₦1,500", amountNgn: 1_500 },
      { label: "15GB · ₦5,000", amountNgn: 5_000 },
      { label: "40GB · ₦11,000", amountNgn: 11_000 },
    ],
  },
  airtel: {
    name: "Airtel",
    bg: "#E40000",
    text: "#FFFFFF",
    plans: [
      { label: "500MB · ₦300", amountNgn: 300 },
      { label: "3GB · ₦1,500", amountNgn: 1_500 },
      { label: "15GB · ₦5,000", amountNgn: 5_000 },
      { label: "5G Unlimited · ₦25,000", amountNgn: 25_000 },
    ],
  },
  glo: {
    name: "Glo",
    bg: "#027A48",
    text: "#FFFFFF",
    plans: [
      { label: "350MB · ₦200", amountNgn: 200 },
      { label: "2.5GB · ₦1,000", amountNgn: 1_000 },
      { label: "10GB · ₦3,000", amountNgn: 3_000 },
      { label: "29GB · ₦8,000", amountNgn: 8_000 },
    ],
  },
  "9mobile": {
    name: "9mobile",
    bg: "#006837",
    text: "#FFFFFF",
    plans: [
      { label: "500MB · ₦300", amountNgn: 300 },
      { label: "2GB · ₦1,200", amountNgn: 1_200 },
      { label: "11GB · ₦4,000", amountNgn: 4_000 },
    ],
  },
};

const MTN_PREFIXES = new Set([
  "0803", "0806", "0703", "0706", "0813", "0816", "0810", "0814",
  "0903", "0906", "0913", "0916", "0702", "0704",
]);
const AIRTEL_PREFIXES = new Set([
  "0802", "0808", "0708", "0812", "0701", "0902", "0901", "0904", "0907", "0912", "0911",
]);
const GLO_PREFIXES = new Set(["0805", "0807", "0705", "0815", "0811", "0905", "0915"]);
const NINE_PREFIXES = new Set(["0809", "0818", "0817", "0909", "0908"]);

function detectNigerianTelco(phone: string): TelcoId | null {
  let digits = phone.replace(/\D/g, "");
  if (digits.startsWith("234") && digits.length >= 6) {
    digits = "0" + digits.slice(3);
  }
  if (digits.length < 4) return null;
  const p4 = digits.slice(0, 4);
  if (MTN_PREFIXES.has(p4)) return "mtn";
  if (AIRTEL_PREFIXES.has(p4)) return "airtel";
  if (GLO_PREFIXES.has(p4)) return "glo";
  if (NINE_PREFIXES.has(p4)) return "9mobile";
  return null;
}

const TV_PROVIDERS = [
  {
    id: "dstv",
    name: "DStv",
    plans: [
      { label: "Compact · ₦15,700", amountNgn: 15_700 },
      { label: "Compact+ · ₦25,000", amountNgn: 25_000 },
      { label: "Premium · ₦37,000", amountNgn: 37_000 },
    ],
  },
  {
    id: "gotv",
    name: "GOtv",
    plans: [
      { label: "Jolli · ₦4,850", amountNgn: 4_850 },
      { label: "Max · ₦7,200", amountNgn: 7_200 },
      { label: "Supa · ₦9,600", amountNgn: 9_600 },
    ],
  },
] as const;

const DISCOS = ["IKEDC", "EKEDC", "AEDC", "IBEDC"] as const;

const EDU_EXAMS = [
  { id: "jamb", name: "JAMB UTME e-PIN", amountNgn: 7_700 },
  { id: "waec", name: "WAEC Result Checker", amountNgn: 3_500 },
  { id: "neco", name: "NECO Token", amountNgn: 1_200 },
] as const;

const CATEGORIES: Array<{
  id: CategoryId;
  label: string;
  bg: string;
  icon: typeof DeviceMobile;
}> = [
  { id: "airtime", label: "Airtime", bg: "#E40000", icon: DeviceMobile },
  { id: "data", label: "Data", bg: "#0052FF", icon: WifiHigh },
  { id: "tv", label: "TV", bg: "#0086D6", icon: Television },
  { id: "electricity", label: "Utilities", bg: "#F97316", icon: Lightning },
  { id: "education", label: "Education", bg: "#7C3AED", icon: GraduationCap },
];

export function UtilitiesPanel() {
  const [category, setCategory] = useState<CategoryId | null>(null);
  const [phone, setPhone] = useState("");
  const [telco, setTelco] = useState<TelcoId>("mtn");
  const [autoDetected, setAutoDetected] = useState(false);
  const [tvProvider, setTvProvider] = useState<"dstv" | "gotv">("dstv");
  const [disco, setDisco] = useState<(typeof DISCOS)[number]>("IKEDC");
  const [eduId, setEduId] = useState<(typeof EDU_EXAMS)[number]["id"]>("jamb");
  const [accountRef, setAccountRef] = useState("");
  const [amountNgn, setAmountNgn] = useState("1000");
  const [paying, setPaying] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifiedInfo, setVerifiedInfo] = useState<{
    customerName: string;
    currentPlan: string;
    source: string;
  } | null>(null);
  const [receipt, setReceipt] = useState<{
    title: string;
    ref: string;
    customerName?: string;
    amountNgn: number;
    simId: string;
  } | null>(null);

  useEffect(() => {
    if (category !== "tv" && category !== "electricity") {
      setVerifiedInfo(null);
      setVerifying(false);
      return;
    }
    const digits = accountRef.replace(/\D/g, "");
    const minLen = category === "tv" ? 10 : 10;
    if (digits.length < minLen) {
      setVerifiedInfo(null);
      setVerifying(false);
      return;
    }

    let cancelled = false;
    setVerifying(true);
    const serviceId = category === "tv" ? tvProvider : disco.toLowerCase();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`${API_BASE}/api/utilities/verify`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ serviceId, billersCode: digits }),
        });
        if (!res.ok) throw new Error("Verify failed");
        const data = (await res.json()) as {
          customerName?: string;
          currentPlan?: string;
          source?: string;
        };
        if (!cancelled && data.customerName) {
          setVerifiedInfo({
            customerName: data.customerName,
            currentPlan: data.currentPlan || "Active Account",
            source: data.source || "testnet-preview",
          });
        }
      } catch {
        if (!cancelled) setVerifiedInfo(null);
      } finally {
        if (!cancelled) setVerifying(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [category, tvProvider, disco, accountRef]);

  function openCategory(cat: CategoryId) {
    setCategory(cat);
    setPhone("");
    setAccountRef("");
    setAutoDetected(false);
    setVerifiedInfo(null);
    setVerifying(false);
    setReceipt(null);
    if (cat === "airtime") setAmountNgn("1000");
    else if (cat === "data") setAmountNgn("1500");
    else if (cat === "tv") setAmountNgn("15700");
    else if (cat === "electricity") setAmountNgn("15000");
    else setAmountNgn("7700");
  }

  function handlePhoneChange(val: string) {
    setPhone(val);
    const detected = detectNigerianTelco(val);
    if (detected) {
      setTelco(detected);
      setAutoDetected(true);
    } else {
      setAutoDetected(false);
    }
  }

  async function handleSimulatePay(e: React.FormEvent) {
    e.preventDefault();
    if (!category || paying) return;
    const amt = Number(amountNgn);
    const refValue = category === "airtime" || category === "data" ? phone.trim() : accountRef.trim();
    if (!refValue || !Number.isFinite(amt) || amt <= 0) return;

    setPaying(true);
    await new Promise((r) => window.setTimeout(r, 400));

    const label =
      category === "airtime"
        ? `${TELCOS[telco].name} Airtime`
        : category === "data"
          ? `${TELCOS[telco].name} Data`
          : category === "tv"
            ? tvProvider.toUpperCase()
            : category === "electricity"
              ? `${disco} Electricity`
              : EDU_EXAMS.find((e) => e.id === eduId)?.name || "Education PIN";

    const simId = `SIM-${category.toUpperCase()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    setReceipt({
      title: label,
      ref: refValue,
      customerName: verifiedInfo?.customerName,
      amountNgn: amt,
      simId,
    });
    setPaying(false);
  }

  const activeTvObj = TV_PROVIDERS.find((t) => t.id === tvProvider) ?? TV_PROVIDERS[0];

  return (
    <section className="pe-glass-panel rounded-2xl p-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Pay Services</h3>
        <span className="rounded-full border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--pe-muted)]">
          Testnet
        </span>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2.5 sm:grid-cols-5">
        {CATEGORIES.map((c) => {
          const Icon = c.icon;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => openCategory(c.id)}
              className="pe-press flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] px-3 py-3.5 text-center transition-colors hover:border-[var(--pe-accent)]"
            >
              <span
                style={{ backgroundColor: c.bg }}
                className="flex h-10 w-10 items-center justify-center rounded-full text-white shadow-sm"
              >
                <Icon size={18} weight="bold" />
              </span>
              <span className="text-xs font-semibold text-[var(--pe-ink)]">
                {c.label}
              </span>
            </button>
          );
        })}
      </div>

      {category && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="service-modal-title"
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/75 px-4 pt-5 pb-12 backdrop-blur-md sm:items-center sm:py-6"
        >
          <div className="pe-glass-panel my-auto w-full max-w-sm max-h-[82dvh] overflow-y-auto rounded-2xl p-5 pb-28 text-[var(--pe-ink)] shadow-2xl sm:pb-5">
            <div className="flex items-center justify-between gap-3">
              <h3 id="service-modal-title" className="text-base font-semibold capitalize">
                {category === "electricity" ? "Utilities & Power" : category}
              </h3>
              <button
                type="button"
                aria-label="Close service dialog"
                onClick={() => setCategory(null)}
                className="pe-press cursor-pointer rounded-lg p-1.5 text-[var(--pe-muted)] hover:bg-[var(--pe-subtle)] hover:text-[var(--pe-ink)]"
              >
                <X size={16} />
              </button>
            </div>

            {receipt ? (
              <div className="mt-5 space-y-4 text-center">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]">
                  <Check size={20} weight="bold" />
                </div>
                <div>
                  <p className="text-sm font-semibold">{receipt.title}</p>
                  {receipt.customerName && (
                    <p className="mt-0.5 text-xs font-medium text-[var(--pe-ink)]">
                      {receipt.customerName}
                    </p>
                  )}
                  <p className="mt-1 font-mono text-lg font-bold">
                    {formatNgn(receipt.amountNgn)}
                  </p>
                  <p className="mt-1 font-mono text-xs text-[var(--pe-muted)]">
                    {receipt.ref} · {receipt.simId}
                  </p>
                  <p className="mt-2 rounded-lg border border-[var(--pe-border)] bg-[var(--pe-subtle)] px-3 py-1.5 font-mono text-[10px] text-[var(--pe-muted)]">
                    Testnet simulation · No live funds debited
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCategory(null)}
                  className="pe-press w-full min-h-10 cursor-pointer rounded-xl bg-[var(--pe-invert-bg)] text-xs font-semibold text-[var(--pe-invert-ink)]"
                >
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={handleSimulatePay} className="mt-4 space-y-4">
                {(category === "airtime" || category === "data") && (
                  <>
                    <label className="block text-xs font-medium">
                      Phone number
                      <div className="relative mt-1.5 flex items-center">
                        <span className="pointer-events-none absolute left-2.5 flex items-center">
                          <TelcoLogo id={telco} size={22} />
                        </span>
                        <input
                          type="tel"
                          required
                          value={phone}
                          onFocus={scrollInputAboveKeyboard}
                          onChange={(e) => handlePhoneChange(e.target.value)}
                          placeholder="0803 000 0000"
                          className="w-full rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] py-2.5 pr-3 pl-10 font-mono text-xs text-[var(--pe-ink)] outline-none"
                        />
                      </div>
                    </label>

                    <div>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium">Network</span>
                        {autoDetected && (
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--pe-muted)]">
                            <TelcoLogo id={telco} size={14} />
                            Auto-detected: {TELCOS[telco].name}
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                        {(["mtn", "airtel", "glo", "9mobile"] as TelcoId[]).map((tid) => {
                          const active = telco === tid;
                          return (
                            <button
                              key={tid}
                              type="button"
                              onClick={() => {
                                setTelco(tid);
                                setAutoDetected(false);
                              }}
                              style={
                                active
                                  ? {
                                      borderColor: TELCOS[tid].bg,
                                      backgroundColor: `${TELCOS[tid].bg}22`,
                                    }
                                  : undefined
                              }
                              className={`pe-press flex cursor-pointer flex-col items-center gap-1 rounded-xl border px-1.5 py-2 text-[10px] font-semibold transition-colors ${
                                active
                                  ? "text-[var(--pe-ink)] shadow-sm"
                                  : "border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] text-[var(--pe-muted)]"
                              }`}
                            >
                              <TelcoLogo id={tid} size={24} />
                              <span>{TELCOS[tid].name}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {category === "data" && (
                      <div className="flex flex-wrap gap-1.5">
                        {TELCOS[telco].plans.map((p) => (
                          <button
                            key={p.label}
                            type="button"
                            onClick={() => setAmountNgn(String(p.amountNgn))}
                            className={`pe-press cursor-pointer rounded-lg border px-2.5 py-1.5 text-[11px] font-medium ${
                              Number(amountNgn) === p.amountNgn
                                ? "border-[var(--pe-invert-bg)] bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]"
                                : "border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] text-[var(--pe-ink)]"
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}

                {category === "tv" && (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      {TV_PROVIDERS.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setTvProvider(p.id);
                            setAmountNgn(String(p.plans[0].amountNgn));
                          }}
                          className={`pe-press cursor-pointer rounded-xl border py-2 text-xs font-semibold ${
                            tvProvider === p.id
                              ? "border-[var(--pe-invert-bg)] bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]"
                              : "border-[var(--pe-border-strong)] bg-[var(--pe-subtle)]"
                          }`}
                        >
                          {p.name}
                        </button>
                      ))}
                    </div>
                    <label className="block text-xs font-medium">
                      Smartcard / IUC number
                      <input
                        type="text"
                        inputMode="numeric"
                        required
                        value={accountRef}
                        onFocus={scrollInputAboveKeyboard}
                        onChange={(e) => setAccountRef(e.target.value)}
                        placeholder="7028194021"
                        className="mt-1.5 w-full rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2.5 font-mono text-xs outline-none"
                      />
                    </label>
                    {verifying && (
                      <div className="flex items-center gap-2 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] px-3 py-2 text-[11px] text-[var(--pe-muted)]">
                        <SpinnerGap size={14} className="animate-spin" />
                        Verifying {tvProvider.toUpperCase()} smartcard…
                      </div>
                    )}
                    {!verifying && verifiedInfo && (
                      <div className="flex items-start gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2.5">
                        <CheckCircle size={16} weight="fill" className="mt-0.5 shrink-0 text-emerald-400" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-[var(--pe-ink)]">
                            {verifiedInfo.customerName}
                          </p>
                          <p className="font-mono text-[10px] text-[var(--pe-muted)]">
                            {verifiedInfo.currentPlan} ·{" "}
                            {verifiedInfo.source === "vtpass" ? "Verified Live" : "Testnet Preview"}
                          </p>
                        </div>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      {activeTvObj.plans.map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => setAmountNgn(String(p.amountNgn))}
                          className={`pe-press cursor-pointer rounded-lg border px-2.5 py-1.5 text-[11px] font-medium ${
                            Number(amountNgn) === p.amountNgn
                              ? "border-[var(--pe-invert-bg)] bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]"
                              : "border-[var(--pe-border-strong)] bg-[var(--pe-subtle)]"
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {category === "electricity" && (
                  <>
                    <div className="grid grid-cols-4 gap-1.5">
                      {DISCOS.map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setDisco(d)}
                          className={`pe-press cursor-pointer rounded-lg border py-1.5 text-[11px] font-semibold ${
                            disco === d
                              ? "border-[var(--pe-invert-bg)] bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]"
                              : "border-[var(--pe-border-strong)] bg-[var(--pe-subtle)]"
                          }`}
                        >
                          {d}
                        </button>
                      ))}
                    </div>
                    <label className="block text-xs font-medium">
                      Meter number
                      <input
                        type="text"
                        inputMode="numeric"
                        required
                        value={accountRef}
                        onFocus={scrollInputAboveKeyboard}
                        onChange={(e) => setAccountRef(e.target.value)}
                        placeholder="4502 1904 881"
                        className="mt-1.5 w-full rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2.5 font-mono text-xs outline-none"
                      />
                    </label>
                    {verifying && (
                      <div className="flex items-center gap-2 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] px-3 py-2 text-[11px] text-[var(--pe-muted)]">
                        <SpinnerGap size={14} className="animate-spin" />
                        Verifying {disco} meter…
                      </div>
                    )}
                    {!verifying && verifiedInfo && (
                      <div className="flex items-start gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2.5">
                        <CheckCircle size={16} weight="fill" className="mt-0.5 shrink-0 text-emerald-400" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-[var(--pe-ink)]">
                            {verifiedInfo.customerName}
                          </p>
                          <p className="font-mono text-[10px] text-[var(--pe-muted)]">
                            {verifiedInfo.currentPlan} ·{" "}
                            {verifiedInfo.source === "vtpass" ? "Verified Live" : "Testnet Preview"}
                          </p>
                        </div>
                      </div>
                    )}
                  </>
                )}

                {category === "education" && (
                  <>
                    <div className="space-y-1.5">
                      {EDU_EXAMS.map((ex) => (
                        <button
                          key={ex.id}
                          type="button"
                          onClick={() => {
                            setEduId(ex.id);
                            setAmountNgn(String(ex.amountNgn));
                          }}
                          className={`pe-press flex w-full cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-xs font-medium ${
                            eduId === ex.id
                              ? "border-[var(--pe-invert-bg)] bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]"
                              : "border-[var(--pe-border-strong)] bg-[var(--pe-subtle)]"
                          }`}
                        >
                          <span>{ex.name}</span>
                          <span className="font-mono">{formatNgn(ex.amountNgn)}</span>
                        </button>
                      ))}
                    </div>
                    <label className="block text-xs font-medium">
                      Candidate phone / Profile code
                      <input
                        type="text"
                        required
                        value={accountRef}
                        onFocus={scrollInputAboveKeyboard}
                        onChange={(e) => setAccountRef(e.target.value)}
                        placeholder="0803 000 0000"
                        className="mt-1.5 w-full rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2.5 font-mono text-xs outline-none"
                      />
                    </label>
                  </>
                )}

                <label className="block text-xs font-medium">
                  Amount (₦)
                  <input
                    type="number"
                    required
                    min={100}
                    step={100}
                    value={amountNgn}
                    onFocus={scrollInputAboveKeyboard}
                    onChange={(e) => setAmountNgn(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2.5 font-mono text-xs outline-none"
                  />
                </label>

                <button
                  type="submit"
                  disabled={paying}
                  className="pe-press w-full min-h-11 cursor-pointer rounded-xl bg-[var(--pe-invert-bg)] py-2.5 text-xs font-semibold text-[var(--pe-invert-ink)] disabled:opacity-50"
                >
                  {paying
                    ? "Processing on Testnet…"
                    : `Pay ${formatNgn(Number(amountNgn || 0))} (Testnet)`}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
