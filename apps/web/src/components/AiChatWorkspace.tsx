"use client";
import {BobTools} from "./BobTools";
import {walletSummary} from "@/lib/connectedWallets";

import { preparePayment, useSolPayment } from "./SolPayment";
import { useStellarAllowance } from "./StellarAllowance";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ArrowRight,
  Check,
  Clock,
  PaperPlaneTilt,
  PencilSimple,
  Plus,
  Sparkle,
  Lightning,
  ShieldCheck,
  X,
} from "@phosphor-icons/react";
import {
  MAX_BOB_MESSAGE_LENGTH,
  type BobChatAction as ChatAction,
  type BobBillsAction,
  type AgentProposal,
  type DashboardSnapshot,
} from "@payfair/shared";
import { payfairApi } from "../lib/api";
import { AgentOrbCanvas } from "./AgentOrbCanvas";
import { OgletFace, type BobMood, type OgletAgentId } from "./OgletAgentCrew";



interface ChatMessage {
  id: string;
  role: "user" | "agent";
  agentId: OgletAgentId;
  text: string;
  timestamp: string;
  actions?: ChatAction[];
  checkoutUsd?: string;
  swap?: {from:"SOL"|"USDC";value:string};
}

let pendingWrite = Promise.resolve();
function thread(id:string, messages:ChatMessage[], updatedAt = new Date().toISOString()):ChatSession {
  return {id, messages, agentId: messages[0].agentId,
    title: messages.find(m=>m.role==="user")?.text.slice(0,55) || "Chat with Bob",
    updatedAt: new Date(updatedAt).toLocaleString([], {month:"short", day:"numeric", hour:"2-digit",minute:"2-digit"})};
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

import type { CustomBob } from "./AgentsStudio";

interface AiChatWorkspaceProps {
  toolRequest?: {prompt:string};
  onToolLoaded:()=>void;
  snapshot: DashboardSnapshot;
  busy: boolean;
  activeBobId?: string;

  onScan: () => Promise<void>;
  onTopUp: () => Promise<void>;
  onWalletApproved: (updated: DashboardSnapshot) => void;
  onApproveProposal: (proposal: AgentProposal) => void;
  onOpenBills: (action: BobBillsAction) => void;
  onNavigateTab: (tab: "cards" | "alerts" | "bills" | "yield" | "settings") => void;
}

const CUSTOM_BOBS_KEY = "payeven_custom_bobs_v1";
const ACTIVE_BOB_KEY = "payeven_active_bob_id_v1";

const TASK_DOMAIN_KEYWORDS: Record<string, RegExp> = {
  "Subscriptions & Free Trials": /\b(sub|subs|subscription|trial|trials|netflix|spotify|adobe|cancel|renew|renewal|unused|idle)\b/i,
  "Virtual Cards": /\b(card|cards|verve|mastercard|visa|amex|freeze|unfreeze|cvv|limit|cap|debit)\b/i,
  "Airtime & Data": /\b(airtime|data|mtn|airtel|glo|9mobile|recharge|bundle|gb|mb|phone)\b/i,
  "DStv & Utilities": /\b(dstv|gotv|cable|tv|power|electric|electricity|meter|ikedc|ekedc|aedc|ibedc|jamb|waec|neco|utility|utilities)\b/i,
  "Salary Payouts": /\b(salary|salaries|payroll|staff|crew|payout|payouts|wage|wages|payday)\b/i,
  "Recurring Bills": /\b(bill|bills|rent|recurring|due|schedule|autopay|pay)\b/i,
  "Crypto Price Triggers": /\b(price|prices|btc|bitcoin|eth|ethereum|sol|solana|xlm|stellar|sui|ton|pol|bonk|jup|wif|coingecko|trigger|triggers|alert|alerts|buy|sell|market|crypto|token|coin)\b/i,
  "Yield Sweeps": /\b(yield|apy|interest|sweep|idle|vault|earn|profit|savings|save|compound)\b/i,
  "Spend Audits": /\b(spend|spending|audit|budget|expense|expenses|balance|summary|report|scan)\b/i,
  "Wallet Monitoring": /\b(wallet|wallets|chain|chains|address|faucet|testnet|devnet|rpc|balance|transfer|send|receive)\b/i,
  "Batch Payouts": /\b(batch|bulk|csv|candidates|list|dedupe|duplicates|payout|payouts)\b/i,
};

function isGreetingOrIntro(text: string): boolean {
  return /^(?:(?:hi+|hey+|hello+|yo|sup|good\s+(?:morning|afternoon|evening))(?:[\s,.!]+(?:there|@?bob))?|who are you|what can you do|help|intro|introduce yourself)[!?. ]*$/i.test(text.trim());
}

function isWithinBobDomain(text: string, tasks: string[]): boolean {
  if (tasks.length === 0) return false;
  return tasks.some((t) => {
    const regex = TASK_DOMAIN_KEYWORDS[t];
    return regex ? regex.test(text) : false;
  });
}

function formatOutOfScopeReply(bob: CustomBob): string {
  const scope =
    bob.tasks.length > 0
      ? bob.tasks.join(", ")
      : "no assigned tasks yet (assign tasks to me in Your Bobs)";
  if (bob.tone === "Concise") {
    return `Out of scope. I (${bob.name}) only handle: ${scope}. Go back to the main Bob chat for anything else.`;
  }
  if (bob.tone === "Serious") {
    return `Domain restriction: I am ${bob.name}, dedicated strictly to ${scope}. I cannot operate outside those tasks—please switch back to the main Bob chat for this request.`;
  }
  if (bob.tone === "Playful") {
    return `Whoa, that's outside my lane! I'm ${bob.name} and you only assigned me to ${scope}. Hop back over to the main Bob chat for that one!`;
  }
  return `I'm ${bob.name}, and I'm only dedicated to ${scope}. I can't handle requests outside those tasks—please go back to the main Bob chat and they'll take care of it for you.`;
}

function formatDedicatedIntro(bob: CustomBob): string {
  const scope =
    bob.tasks.length > 0
      ? bob.tasks.join(", ")
      : "no tasks yet—assign tasks to me in the Bobs tab";
  const prefLine = bob.preferences?.trim() ? `\nMy saved rule: "${bob.preferences.trim()}"` : "";
  return `Hi! I'm ${bob.name} (${bob.tone} mode), your dedicated Bob for: ${scope}.${prefLine}\nAsk me anything inside those tasks—for anything else, I'll send you back to the main Bob chat.`;
}


const BOB_KINDS: Array<{ id: OgletAgentId; label: string }> = [
  { id: "cookie", label: "Classic Bob" },
  { id: "bean", label: "Tall Bob" },
  { id: "pebble", label: "Pebble Bob" },
  { id: "sun", label: "Star Bob" },
  { id: "wobble", label: "Cloud Bob" },
];

// Local Wi-Fi previews lack secure-context randomUUID on some phones.
function chatId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  return Array.from(bytes, (b, i) => ([4, 6, 8, 10].includes(i) ? "-" : "") + b.toString(16).padStart(2, "0")).join("");
}

export function AiChatWorkspace({
  toolRequest,onToolLoaded,
  snapshot,
  busy,
  activeBobId,
  onScan,
  onTopUp,
  onWalletApproved,
  onApproveProposal,
  onNavigateTab,
  onOpenBills,
}: AiChatWorkspaceProps) {
  const reduceMotion = useReducedMotion();
  const [customBobs, setCustomBobs] = useState<CustomBob[]>([]);
  const [currentBobId, setCurrentBobId] = useState<string>(activeBobId || "bob_primary");
  const [selectedAgent, setSelectedAgent] = useState<OgletAgentId>("cookie");
  const [bobName, setBobName] = useState("Bob");
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("Bob");
  const [input, setInput] = useState("");
  const [composerFocused, setComposerFocused] = useState(false);
  const [lookAt, setLookAt] = useState<{ x: number; y: number } | null>(null);
  const [thinking, setThinking] = useState(false);
  const [orbPromptsOpen, setOrbPromptsOpen] = useState(true);
  const openPayment = useSolPayment();
  const openStellarAllowance = useStellarAllowance();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const vaultId = snapshot.vault.id;
  const storageKey = "bob-current-"+vaultId;
  const blankKey = storageKey + ":blank";
  const [currency,setCurrency] = useState("NGN");
  const [buySymbol,setBuySymbol] = useState("");
  const [balances,setBalances] = useState<NonNullable<DashboardSnapshot["simulatedAssets"]>>([]);
  const [scan,setScan] = useState<"idle"|"loading"|"ready"|"error">("idle");
  const scanId=useRef(0);
  function selectNaira(){
    scanId.current++;
    setScan("idle");
    setCurrency("NGN");
    setChatError("");
  }
  async function scanWallet(){
    const id=++scanId.current;
    setCurrency("");
    setScan("loading");
    setChatError("");
    try{
      const latest=await payfairApi.getVault(vaultId);
      if(id!==scanId.current)return;
      if(!latest.simulatedAssets)throw Error("Wallet unavailable");
      setBalances(latest.simulatedAssets.filter(a=>!a.contract && a.units>0 && a.symbol!==buySymbol &&
        /^(BTC|ETH|SOL|XLM|POL|USDC|USDT|JUP|WIF|PYTH|BONK|TON|SUI)$/.test(a.symbol)));
      setScan("ready");
    }catch{if(id===scanId.current)setScan("error")}
  }
  const [historyError,setHistoryError] = useState("");
  const [clearing,setClearing] = useState(false);
  const currentId = useRef("");
  const loaded = useRef<ChatMessage[]>([]);
  const prevMsgCount = useRef(0);
  function openThread(session?:ChatSession, explicitNew = false) {
    currentId.current = session?.id || chatId();
    loaded.current = session?.messages ?? [];
    prevMsgCount.current = loaded.current.length;
    setMessages(loaded.current);
    try {
      sessionStorage.setItem(storageKey, currentId.current);
      if (explicitNew) sessionStorage.setItem(blankKey, "1");
      else sessionStorage.removeItem(blankKey);
    } catch {}
    setInput("");
    setWalletSelection(undefined);
    selectNaira();
  }
  useEffect(()=>{
    let cancelled=false;
    pendingWrite.then(()=>payfairApi.threads<ChatSession>(vaultId)).then(rows=>{
      if(cancelled)return;
      const list = rows.filter(row=>row.messages.length).map(row=>thread(row.id,row.messages,row.updatedAt));
      setSessions(old=>[...old,...list.filter(row=>!old.some(t=>t.id===row.id))]);
      let id="";
      let explicitBlank=false;
      try{
        id=sessionStorage.getItem(storageKey)||"";
        explicitBlank=sessionStorage.getItem(blankKey)==="1";
      } catch {}
      const saved=list.find(t=>t.id===id) ?? list[0];
      if(!currentId.current && !explicitBlank && saved){
        currentId.current=saved.id;
        loaded.current=saved.messages;
        prevMsgCount.current=saved.messages.length;
        try{sessionStorage.setItem(storageKey,saved.id)}catch{}
        setMessages(saved.messages);
      }
    }).catch(()=>{if(!cancelled)setHistoryError("Couldn’t load saved chats. Please refresh.")});
    return ()=>{cancelled=true};
  },[vaultId,storageKey,blankKey]);
  useEffect(()=>{
    if(!messages.length || loaded.current===messages || thinking)return;

    // Never persist signed approval actions or wallet selections.
    const plain:ChatMessage[]=[];
    let bytes=0;
    for(const {id,role,text,timestamp,agentId} of messages.slice(-200).reverse()){
      const line={id,role,text,timestamp,agentId};
      bytes+=new TextEncoder().encode(JSON.stringify(line)).length;
      if(bytes>480000)break;
      plain.unshift(line);
    }
    // Continue long conversations in a fresh history entry before the request limit.
    if (plain.length < messages.length) {
      currentId.current = chatId();
      setMessages(messages.slice(Math.max(0,loaded.current.length)));
      return;
    }
    loaded.current=messages;
    const id=currentId.current ||= chatId();
    try{
      sessionStorage.setItem(storageKey,id);
      sessionStorage.removeItem(blankKey);
    }catch{}
    const record=thread(id,messages);
    setSessions(old=>[record,...old.filter(t=>t.id!==id)].slice(0,30));
    pendingWrite=pendingWrite.then(()=>payfairApi.threads(vaultId,{method:"POST",body:JSON.stringify({id,messages:plain})}))
      .then(()=>setHistoryError("")).catch(()=>setHistoryError("Couldn’t save chat history. Check your connection."));
  },[messages,thinking,storageKey,vaultId]);
  async function clearHistory(){
    if(thinking || clearing || approvingWallet.current.size || !window.confirm("Delete all saved chats? Wallet activity will be kept."))return;
    setClearing(true);
    try{
      await pendingWrite;
      await payfairApi.threads(vaultId,{method:"DELETE"});
      setSessions([]);
      openThread();
      setHistoryError("");
      historyRef.current?.close();
    }catch{setHistoryError("Couldn’t clear history. Please retry.")}
    finally{setClearing(false)}
  }
  const threadRef = useRef<HTMLDivElement>(null);
  const historyRef = useRef<HTMLDialogElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [walletSelection, setWalletSelection] = useState<string>();
  const [walletReviews, setWalletReviews] = useState<Record<string, { status: "sending" | "saved" | "dismissed" | "error"; error?: string }>>({});
  const approvingWallet = useRef(new Set<string>());

  const requestRef = useRef<AbortController | null>(null);
  const [chatError, setChatError] = useState("");
  useEffect(() => () => requestRef.current?.abort(), []);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(CUSTOM_BOBS_KEY);
      const parsed = raw ? (JSON.parse(raw) as CustomBob[]) : [];
      if (Array.isArray(parsed) && parsed.length > 0) {
        const migrated = parsed.map((b) =>
          b.id === "bob_primary" && b.name === "Cookie" ? { ...b, name: "Bob" } : b
        );
        setCustomBobs(migrated);
        window.localStorage.setItem(CUSTOM_BOBS_KEY, JSON.stringify(migrated));
        const targetId =
          activeBobId || window.localStorage.getItem(ACTIVE_BOB_KEY) || migrated[0].id;
        const matched = migrated.find((b) => b.id === targetId) ?? migrated[0];
        setCurrentBobId(matched.id);
        setSelectedAgent(matched.kind);
        setBobName(matched.name);
        setNameDraft(matched.name);
        return;
      }
      const savedKind = window.localStorage.getItem("payeven_bob_kind") as OgletAgentId | null;
      if (savedKind && BOB_KINDS.some((k) => k.id === savedKind)) {
        setSelectedAgent(savedKind);
      }
      const savedName = window.localStorage.getItem("payeven_bob_name");
      if (savedName && savedName.trim()) {
        setBobName(savedName.trim());
        setNameDraft(savedName.trim());
      }
    } catch {
      // Ignore storage errors
    }
  }, [activeBobId]);

  const activeCustomBob =
    customBobs.find((b) => b.id === currentBobId) ??
    customBobs[0] ??
    null;

  function switchActiveBob(bob: CustomBob) {
    if (approvingWallet.current.size || requestRef.current) return;
    setCurrentBobId(bob.id);
    setSelectedAgent(bob.kind);
    setBobName(bob.name);
    setNameDraft(bob.name);
    setWalletSelection(undefined);
    openThread();
    setChatError("");
    try {
      window.localStorage.setItem(ACTIVE_BOB_KEY, bob.id);
      window.localStorage.setItem("payeven_bob_kind", bob.kind);
      window.localStorage.setItem("payeven_bob_name", bob.name);
    } catch {
      // Ignore
    }
  }

  function switchToMainBob() {
    const primary = customBobs.find((b) => b.isPrimary) ?? customBobs[0];
    if (primary) {
      switchActiveBob(primary);
    }
  }

  function selectBobKind(kind: OgletAgentId) {
    setSelectedAgent(kind);
    setCustomBobs((prev) => {
      if (prev.length === 0) return prev;
      const next = prev.map((b) => (b.id === currentBobId ? { ...b, kind } : b));
      try {
        window.localStorage.setItem(CUSTOM_BOBS_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
    try {
      window.localStorage.setItem("payeven_bob_kind", kind);
    } catch {
      // Ignore
    }
  }

  function commitBobName(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const cleaned = nameDraft.trim().slice(0, 24) || "Bob";
    setBobName(cleaned);
    setNameDraft(cleaned);
    setEditingName(false);
    setCustomBobs((prev) => {
      if (prev.length === 0) return prev;
      const next = prev.map((b) =>
        b.id === currentBobId ? { ...b, name: cleaned } : b
      );
      try {
        window.localStorage.setItem(CUSTOM_BOBS_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
    try {
      window.localStorage.setItem("payeven_bob_name", cleaned);
    } catch {
      // Ignore
    }
  }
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
  }, []);
  useLayoutEffect(() => {
    const field = composerRef.current;
    if (!field) return;
    field.style.height = "0px";
    field.style.height = `${field.scrollHeight}px`;
  }, [input]);
  useEffect(() => {
    const grew = messages.length > prevMsgCount.current;
    prevMsgCount.current = messages.length;
    if (!messages.length || !grew) return;
    if (window.matchMedia("(min-width: 1024px)").matches) {
      const thread = threadRef.current;
      if (thread) thread.scrollTop = thread.scrollHeight;
    } else {
      window.scrollTo({
        top: document.documentElement.scrollHeight,
        behavior: reduceMotion ? "auto" : "smooth",
      });
    }
  }, [messages.length, scan, reduceMotion]);


  function inferMoodFromText(text: string): BobMood {
    if (/saved|covered|today is|settled|healthy|welcome|draft|created|approved|earned|active|ready|hi|hello/i.test(text)) {
      return "happy";
    }
    return "happy";
  }

  function updateLookAtComposer(charCount: number) {
    const field = composerRef.current;
    if (!field) return;
    const rect = field.getBoundingClientRect();
    const progress = Math.min(1, charCount / 40);
    setLookAt({
      x: rect.left + 20 + progress * Math.max(40, rect.width - 60),
      y: rect.top + rect.height / 2,
    });
  }

  const latestAgentMessage = [...messages].reverse().find((m) => m.role === "agent");
  const bobMood: BobMood = thinking
    ? "thinking"
    : latestAgentMessage
      ? inferMoodFromText(latestAgentMessage.text)
      : "happy";

  const activeKindMeta =
    BOB_KINDS.find((k) => k.id === selectedAgent) ?? BOB_KINDS[0];
  const profile = {
    ...(OGLET_PROFILES.find((p) => p.id === selectedAgent) ?? OGLET_PROFILES[0]),
    id: selectedAgent,
    name: bobName,
    role: `${activeKindMeta.label} · PayEven assistant`,
    tagline: "",
    prompts: ["Review my subscriptions", "Summarize my active virtual cards", "What bills are scheduled right now?", "How much am I earning in Yield?"],
  };

  const pendingProposals = snapshot.proposals.filter(
    (p) => p.status === "PENDING_APPROVAL"
  );


  function startNewChat() {
    if (thinking) return;
    if(approvingWallet.current.size)return;
    setChatError("");
    openThread(undefined, true);
  }

  useEffect(()=>{
    if(toolRequest){
      setInput(toolRequest.prompt);
      onToolLoaded();
    }
  },[toolRequest,onToolLoaded]);

  async function sendPrompt(raw: string) {
    const numeric=/^[\d,.]+$/.test(raw.trim());
    if(walletSelection && numeric && !currency){
      setChatError("Select an asset or switch to Naira.");
      return;
    }
    const text = walletSelection && numeric ? raw.trim()+" "+currency : raw.trim();
    if (!text || requestRef.current) return;
    const request = new AbortController();
    requestRef.current = request;
    setChatError("");
    try { sessionStorage.removeItem(blankKey); } catch {}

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

    // Dedicated Bob domain enforcement: specialist Bobs stay strictly in their assigned tasks
    if (activeCustomBob && !activeCustomBob.isPrimary) {
      if (isGreetingOrIntro(text)) {
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now() + 1}`,
            role: "agent",
            agentId: selectedAgent,
            text: formatDedicatedIntro(activeCustomBob),
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          },
        ]);
        requestRef.current = null;
        return;
      }
      if (!isWithinBobDomain(text, activeCustomBob.tasks)) {
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now() + 1}`,
            role: "agent",
            agentId: selectedAgent,
            text: formatOutOfScopeReply(activeCustomBob),
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          },
        ]);
        requestRef.current = null;
        return;
      }
    }

    const bill = /\b(?:pay|send|checkout)\b/i.test(text) && /\bsol(?:ana)?\b/i.test(text);
    const conversion = /\b(?:convert|swap|exchange|bridge)\b/i.test(text) && /\b(?:btc|bitcoin|sol|solana|usdt|usdc)\b/i.test(text);
    if (conversion || bill) {
      const match = text.match(/\b(?:convert|swap|exchange)\s+(?:(\d+(?:\.\d+)?)\s*)?(sol(?:ana)?|usdc)\s+(?:for|to|into)\s+(sol(?:ana)?|usdc)\b/i);
      const swap = match && /^sol/i.test(match[2]) !== /^sol/i.test(match[3]) && !/\b(?:btc|bitcoin|usdt|bridge)\b/i.test(text)
        ? {from:/^sol/i.test(match[2]) ? "SOL" as const : "USDC" as const,value:match[1] || ""} : undefined;
      if (bill && !conversion) preparePayment();
      setWalletSelection(undefined);
      const usd = text.match(/(?:\$|\bUSD\s*)(\d+(?:\.\d{1,2})?)(?!\d|[.,]\d)/i)?.[1];
      setMessages(prev => [...prev, {
        id: "a_" + Date.now(), role: "agent", agentId: selectedAgent, timestamp: nowLabel,
        swap,
        text: swap ? "Review the Devnet rate and minimum amount before signing in your wallet." : conversion
          ? "I support SOL and USDC swaps on Solana Devnet. Try “Swap 0.01 SOL for USDC”. Other pairs and bridges aren’t available."
          : "Review the bill amount and enter the recipient. Your selected wallet signs with its own Devnet SOL balance. Your PayEven balance stays unchanged.",
        checkoutUsd: conversion ? undefined : usd || "",
      }]);
      requestRef.current = null;
      return;
    }
    setThinking(true);

    try {
      const isAmount = /^(?:(?:use|spend|with|ngn)\s+)?[₦$]?\s*[\d,.]+\s*[a-z]*$/i.test(text);
      if (!isAmount) setWalletSelection(undefined);
      const reply = /^(?:show |check |list )?(?:my )?(?:connected|linked) wallets?(?: balances?)?\??$/i.test(text)
        ? {text:await walletSummary(snapshot.vault.id),actions:[]}
        : await payfairApi.chatWithBob(snapshot.vault.id, text, request.signal, undefined, isAmount ? walletSelection : undefined);
      if (request.signal.aborted) return;
      const buy = reply.actions.find(action=>action.kind==="buy_coin");
      if(buy?.kind==="buy_coin" && !buy.contract){setBuySymbol(buy.label.replace(/^Buy /i,"").toUpperCase());setWalletSelection(buy.token);selectNaira()}
      if (reply.actions.some(action => action.kind === "review_wallet") || /quote expired/i.test(reply.text)) setWalletSelection(undefined);
      const agentMsg: ChatMessage = {
        id: `a_${Date.now() + 1}`,
        role: "agent",
        agentId: selectedAgent,
        text: reply.text,
        timestamp: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
        actions: reply.actions.filter(a=>a.kind!=="buy_coin" || !!a.contract),
      };
      setMessages((prev) => [...prev, agentMsg]);
    } catch (error) {
      if (request.signal.aborted) return;
      setMessages((prev) => prev.filter((message) => message.id !== userMsg.id));
      setInput((draft) => draft || raw);
      const rawMsg = error instanceof Error ? error.message : "";
      const friendlyError =
        !navigator.onLine || /failed to fetch|networkerror|load failed|abort/i.test(rawMsg)
          ? "Can't reach PayEven right now. Check your internet connection and tap Send to try again — your message is still in the box."
          : rawMsg || "Bob couldn't reply just now. Your message is still in the box — tap Send to try again.";
      setChatError(friendlyError);
    } finally {
      requestRef.current = null;
      if (!request.signal.aborted) setThinking(false);
    }
  }

  async function approveWallet(action: Extract<ChatAction, { kind: "review_wallet" }>) {
    if (approvingWallet.current.has(action.token)) return;
    approvingWallet.current.add(action.token);
    setWalletReviews(previous => ({ ...previous, [action.token]: { status: "sending" } }));
    try {
      const result = await payfairApi.approveBobWallet(snapshot.vault.id, action.token);
      onWalletApproved(result.snapshot);
      const d=action.draft;
      setMessages(old=>[...old,{id:chatId(),role:"agent",agentId:selectedAgent,
        text:d.kind==="buy"?"Purchase successful · "+Number(d.units.toPrecision(10))+" "+d.symbol+" credited to your simulated wallet.":"Simulated payment successful.",
        timestamp:new Date().toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}]);
      setWalletReviews(previous => ({ ...previous, [action.token]: { status: "saved" } }));
    } catch (error) {
      setWalletReviews(previous => ({ ...previous, [action.token]: {
        status: "error", error: error instanceof Error ? error.message : "Could not approve this operation.",
      } }));
    } finally {
      approvingWallet.current.delete(action.token);
    }
  }

  async function executeAction(action: ChatAction) {
    if (action.kind === "stellar_allowance") { openStellarAllowance(action.draft); return; }
    if (action.kind === "buy_coin") {
      selectNaira(); setBuySymbol(action.label.replace(/^Buy /i,"").toUpperCase()); setWalletSelection(action.token);
      setMessages(previous => [...previous, {
        id: "wallet-amount-" + Date.now(), role: "agent", agentId: selectedAgent,
        text: "How much would you like to spend?",
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      }]);
      return;
    }
    if (action.kind === "airtime" || action.kind === "review_bill") {
      onOpenBills(action);
      return;
    }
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
            {activeCustomBob && !activeCustomBob.isPrimary
              ? `${activeCustomBob.name} · Dedicated Chat`
              : "AI Chat"}
          </h2>
          <p className="mt-0.5 text-xs text-[var(--pe-muted)]">
            {activeCustomBob && !activeCustomBob.isPrimary
              ? `Dedicated to: ${activeCustomBob.tasks.length > 0 ? activeCustomBob.tasks.join(", ") : "No tasks assigned yet"} · ${activeCustomBob.tone}`
              : null}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {customBobs.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {customBobs.map((b) => {
                const isCurrent = b.id === activeCustomBob?.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => switchActiveBob(b)}
                    className={`pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      isCurrent
                        ? "border-[var(--pe-invert-bg)] bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]"
                        : "border-[var(--pe-border-strong)] bg-[var(--pe-card)] text-[var(--pe-ink)] hover:border-[var(--pe-accent)]"
                    }`}
                  >
                    <OgletFace agent={b.kind} size={16} />
                    <span>{b.name}</span>
                    {b.isPrimary && <span className="font-mono text-[9px] opacity-70">Main</span>}
                  </button>
                );
              })}
            </div>
          )}
          {activeCustomBob && !activeCustomBob.isPrimary && (
            <button
              type="button"
              onClick={switchToMainBob}
              className="pe-press cursor-pointer rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--pe-ink)] hover:border-[var(--pe-accent)]"
            >
              Back to Main Bob
            </button>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] px-3 py-1.5 text-xs text-[var(--pe-muted)]">
            {snapshot.vault.autonomyMode === "TURBO" ? (
              <>
                <Lightning size={13} weight="fill" className="text-[var(--pe-accent)]" />
                <span className="font-medium text-[var(--pe-ink)]">Signed Turbo</span>
              </>
            ) : (
              <>
                <ShieldCheck size={13} weight="fill" className="text-[var(--pe-accent)]" />
                <span className="font-medium text-[var(--pe-ink)]">Ask first</span>
              </>
            )}
          </span>
        </div>
      </div>

      {/* Main 12-Col Chat Stage + Right Inspector Rail (Agentix Screen 3 layout) */}
      <div className="min-w-0">
        {/* Center Conversation Stage: native 60fps document scroll on mobile, inner scroll on desktop */}
        <section className="pe-chat-stage pe-glass-panel flex min-h-[calc(100dvh-13rem)] flex-col rounded-[20px] min-w-0 lg:h-[calc(100dvh-9rem)] lg:overflow-hidden">
          {/* Stage Top Bar: Active Bob + Inline Rename + 5-Kind Switcher + New Chat */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--pe-border)] px-5 py-3.5">
            <div className="flex min-w-0 items-center gap-3">
              <OgletFace
                agent={profile.id}
                size={36}
                mood={bobMood}
                lookAt={composerFocused ? lookAt : null}
                trackPointer={!composerFocused}
              />
              <div className="min-w-0">
                {editingName ? (
                  <form
                    onSubmit={commitBobName}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      autoFocus
                      maxLength={24}
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          setNameDraft(bobName);
                          setEditingName(false);
                        }
                      }}
                      aria-label="Rename Bob"
                      className="w-32 rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-2 py-0.5 text-xs font-semibold text-[var(--pe-ink)] outline-none"
                    />
                    <button
                      type="submit"
                      aria-label="Save name"
                      className="pe-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)]"
                    >
                      <Check size={14} weight="bold" />
                    </button>
                    <button
                      type="button"
                      aria-label="Cancel rename"
                      onClick={() => {
                        setNameDraft(bobName);
                        setEditingName(false);
                      }}
                      className="pe-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl border border-[var(--pe-border-strong)] text-[var(--pe-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)]"
                    >
                      <X size={14} weight="bold" />
                    </button>
                  </form>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-xs font-semibold text-[var(--pe-ink)]">
                      {profile.name}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setNameDraft(bobName);
                        setEditingName(true);
                      }}
                      title={`Rename ${profile.name}`}
                      aria-label={`Rename ${profile.name}`}
                      className="pe-press inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl text-[var(--pe-muted)] hover:bg-[var(--pe-subtle)] hover:text-[var(--pe-ink)]"
                    >
                      <PencilSimple size={15} />
                    </button>
                    <span className="text-[11px] text-[var(--pe-muted)]">
                      · {activeKindMeta.label}
                    </span>
                  </div>
                )}
                <p className="text-[11px] text-[var(--pe-muted)]">
                  PayEven assistant
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Compact 5-Bob Kind Switcher (44px touch targets, wraps cleanly on narrow mobile) */}
              <div
                role="group"
                aria-label="Switch Bob kind"
                className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-1"
              >
                {BOB_KINDS.map((k) => {
                  const active = k.id === selectedAgent;
                  return (
                    <button
                      key={k.id}
                      type="button"
                      title={k.label}
                      aria-label={k.label}
                      aria-pressed={active}
                      onClick={() => selectBobKind(k.id)}
                      className={`pe-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg transition-colors ${
                        active
                          ? "bg-[var(--pe-invert-bg)] shadow-xs"
                          : "opacity-75 hover:opacity-100"
                      }`}
                    >
                      <OgletFace agent={k.id} size={24} trackPointer={false} />
                    </button>
                  );
                })}
              </div>

              <BobTools choose={setInput} />
              <button type="button" aria-haspopup="dialog"
                onClick={() => historyRef.current?.showModal()}
                className="pe-press inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-[var(--pe-muted)] hover:bg-[var(--pe-subtle)]">
                <Clock size={15} />
                History
              </button>
              <button
                type="button"
                onClick={startNewChat}
                disabled={thinking}
                className="pe-press inline-flex min-h-11 shrink-0 whitespace-nowrap cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2 text-xs font-medium text-[var(--pe-ink)] hover:border-[var(--pe-accent)]"
              >
                <Plus size={13} weight="bold" />
                <span>New chat</span>
              </button>
            </div>
          </div>

          {/* Center Body: native page scroll on mobile (generous bottom clearance above fixed pill composer), inner scroll on desktop */}
          <div ref={threadRef} className="min-h-0 flex-1 px-4 pt-3 pb-44 sm:px-5 sm:pb-40 lg:overflow-y-auto lg:overscroll-contain lg:pt-4 lg:pb-6">
            {messages.length === 0 ? (
              <div className="flex min-h-full flex-col items-center justify-start py-1 text-center lg:justify-center lg:py-2">
                <button
                  type="button"
                  aria-expanded={orbPromptsOpen}
                  aria-label={
                    orbPromptsOpen
                      ? `Hide ${profile.name} suggested prompts`
                      : `Reveal ${profile.name} suggested prompts`
                  }
                  onClick={() => setOrbPromptsOpen((v) => !v)}
                  className="pe-press group relative flex h-[112px] w-[112px] cursor-pointer items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)] lg:h-[132px] lg:w-[132px] xl:h-[176px] xl:w-[176px]"
                >
                  <div className="pointer-events-none flex scale-[0.52] items-center justify-center lg:scale-[0.6] xl:scale-[0.8]">
                    <AgentOrbCanvas
                      accentHex="#d2d2da"
                      thinking={thinking}
                      size={220}
                    />
                  </div>
                  {/* Bob Mascot */}
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center transition-transform duration-200 group-hover:scale-105">
                    <div className="rounded-full border border-white/15 bg-black/35 p-2 shadow-lg xl:p-2.5">
                      <OgletFace
                        agent={profile.id}
                        size={64}
                        mood={bobMood}
                        lookAt={composerFocused ? lookAt : null}
                        trackPointer={!composerFocused}
                      />
                    </div>
                  </div>
                </button>

                <h3 className="mt-2 text-base font-semibold tracking-tight text-[var(--pe-ink)] sm:text-lg xl:mt-3 xl:text-xl">
                  Start a conversation with {profile.name}
                </h3>
                <p className="mt-1 max-w-md text-xs leading-relaxed text-[var(--pe-muted)]">
                  Tap {profile.name} to {orbPromptsOpen ? "hide" : "show"} starter prompts, switch Bob kinds above, or rename your Bob anytime.
                </p>

                {orbPromptsOpen && (
                  <div className="mt-2.5 flex max-w-xl flex-wrap items-center justify-center gap-1.5 sm:mt-3 sm:gap-2">
                    {[
                      "What is today's date?",
                      "Which free trials are expiring soon?",
                      "Check if my balance covers scheduled bills",
                      "Draft a ₦25,000 monthly bill for Airtel Home Wi-Fi",
                    ].map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => sendPrompt(p)}
                        className="pe-press min-h-11 cursor-pointer rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3.5 py-2 text-xs text-[var(--pe-ink)] transition-colors hover:border-[var(--pe-accent)]/60 hover:bg-[var(--pe-accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)]"
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                )}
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
                            <OgletFace
                              agent={selectedAgent}
                              size={36}
                              mood={inferMoodFromText(msg.text)}
                              trackPointer={false}
                            />
                          </div>
                        )}

                        <div
                          className={`min-w-0 max-w-[88%] overflow-hidden rounded-2xl px-4 py-3 text-xs leading-relaxed ${
                            isUser
                              ? "pe-focal-white font-medium"
                              : "border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] text-[var(--pe-ink)]"
                          }`}
                        >
                          <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{msg.role === "agent" ? msg.text.split(/(Market data by CoinGecko)/g).map((part,i) =>
                            part === "Market data by CoinGecko" ? <a key={i} className="underline underline-offset-2" href="https://www.coingecko.com/" target="_blank" rel="noreferrer">Price data by CoinGecko</a> : part
                          ) : msg.text}</p>

                          {msg.swap && <button type="button" className="mt-2 inline-flex min-h-11 items-center underline" onClick={() => openPayment({swap:msg.swap})}>Review swap →</button>}
                          {msg.checkoutUsd !== undefined && <button type="button" className="mt-2 inline-flex min-h-11 cursor-pointer items-center underline" onFocus={preparePayment} onPointerEnter={preparePayment} onClick={() => openPayment({ usd: msg.checkoutUsd })}>Review SOL payment →</button>}
                          {msg.actions && msg.actions.length > 0 && (
                            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--pe-border)] pt-2.5">
                              {msg.actions.map((act) => act.kind === "review_wallet" ? (
                                <div key={act.token} className="w-full space-y-2 rounded-xl border border-[var(--pe-border)] p-3">
                                  <p className="font-semibold">
                                    {act.draft.kind === "buy"
                                      ? "Buy " + act.draft.coin + " · $" + act.draft.amountUsd.toFixed(2)
                                      : "Send $" + act.draft.amountUsd.toFixed(2) + " each · $" +
                                        (act.draft.amountUsd * act.draft.recipients.length).toFixed(2) + " total"}
                                  </p>
                                  <p className="capitalize text-[var(--pe-muted)]">{act.draft.network}</p>
                                  {act.draft.kind === "buy" ? (
                                    <p className="break-all">
                                      About {act.draft.units.toPrecision(5)} {act.draft.symbol}<br />
                                      {act.draft.contract}
                                    </p>
                                  ) : (
                                    <ol className="list-decimal space-y-1 pl-5 font-mono [overflow-wrap:anywhere]">
                                      {act.draft.recipients.map(recipient => <li key={recipient}>{recipient}</li>)}
                                    </ol>
                                  )}
                                  <p>Demo debit · {act.draft.kind==="buy" && act.draft.funding ? act.draft.funding.units+" "+act.draft.funding.symbol : act.amountNgn.toLocaleString("en-NG", { style: "currency", currency: "NGN" })}</p>
                                  {walletReviews[act.token]?.status === "saved" ? (
                                    <p role="status" className="pe-complete font-semibold">✓ Approved · Simulation</p>
                                  ) : walletReviews[act.token]?.status === "dismissed" ? (
                                    <p role="status">Dismissed</p>
                                  ) : (
                                    <div className="flex flex-wrap gap-2">
                                      <button type="button" className="pe-press min-h-11 rounded-lg bg-[var(--pe-accent)] px-3.5 py-2 font-semibold text-[var(--pe-accent-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)]"
                                        disabled={walletReviews[act.token]?.status === "sending"}
                                        onClick={() => void approveWallet(act)}>
                                        {walletReviews[act.token]?.status === "sending" ? "Approving…" : "Approve"}
                                      </button>
                                      <button type="button" className="min-h-11 rounded-lg border border-[var(--pe-border)] px-3.5 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)]"
                                        disabled={walletReviews[act.token]?.status === "sending"}
                                        onClick={() => setWalletReviews(previous => ({ ...previous, [act.token]: { status: "dismissed" } }))}>
                                        Dismiss
                                      </button>
                                    </div>
                                  )}
                                  <p className="text-[var(--pe-muted)]">Simulation only. Approval uses demo funds and moves no real assets.</p>
                                  {walletReviews[act.token]?.error && <p role="alert">{walletReviews[act.token].error}</p>}
                                </div>
                              ) : (
                                <button
                                  key={act.label}
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void executeAction(act)}
                                  className="pe-press inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--pe-accent)] px-3.5 py-2 text-xs font-semibold text-[var(--pe-accent-ink)] hover:opacity-90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)]"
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

                {walletSelection && !thinking && (
                  <section className="pe-funding" aria-label="Payment source">
                    <div className="flex items-center gap-2">
                      <div className="pe-switch grow" role="group" aria-label="Pay with">
                        <button type="button" aria-pressed={currency==="NGN"} onClick={selectNaira}>Naira</button>
                        <button type="button" aria-pressed={currency!=="NGN"} onClick={scanWallet}>Crypto</button>
                      </div>
                      <button type="button" className="grid size-11 place-items-center rounded-full hover:bg-[var(--pe-subtle)]" aria-label="Cancel purchase draft"
                        onClick={()=>{selectNaira();setWalletSelection(undefined)}}><X size={17}/></button>
                    </div>
                    <div role="status" className="text-sm">
                      {scan==="loading" && <p>Checking wallet…</p>}
                      {scan==="error" && <button type="button" onClick={scanWallet}>Couldn’t load balances. Retry</button>}
                      {scan==="ready" && (balances.length ? <p>Which asset would you like to use?</p> : <p>No other supported assets in your simulated wallet. Try Naira.</p>)}
                    </div>
                    {scan==="ready" && !!balances.length && <div className="pe-assets">
                      {balances.map(a=><button key={a.symbol} type="button" aria-pressed={a.symbol===currency}
                        onClick={()=>{setCurrency(a.symbol);setChatError("");composerRef.current?.focus()}}>
                        <strong>{a.symbol}</strong><span>{a.units.toLocaleString("en-US",{maximumSignificantDigits:10})}</span>
                      </button>)}
                    </div>}
                  </section>
                )}
                {thinking && (
                  <div className="flex items-center gap-3 text-xs text-[var(--pe-muted)]">
                    <AgentOrbCanvas accentHex="#c7c7cd" thinking size={34} />
                    <span>{profile.name} is inspecting your vault...</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Expanding Floating Pill Bubble Composer — compact pill at rest, spreads open when typing */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendPrompt(input);
            }}
            className="pointer-events-none fixed inset-x-0 bottom-0 z-30 shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:pointer-events-auto lg:static lg:inset-auto lg:z-auto lg:border-t lg:border-[var(--pe-border)] lg:bg-[var(--pe-card-solid)]/80 lg:px-5 lg:pt-3 lg:pb-4"
          >
            {historyError && <p role="alert" className="px-4 text-xs">{historyError}</p>}
            {chatError && (
              <p
                role="alert"
                className="pointer-events-auto mx-auto mb-2 max-w-xl rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-card-solid)] px-3 py-1.5 text-center text-xs text-[var(--pe-ink)]"
              >
                {chatError}
              </p>
            )}
            <div
              className={`pe-bob-composer pointer-events-auto mx-auto bg-[var(--pe-card-solid)] lg:backdrop-blur-xl ${
                composerFocused || input.trim().length > 0
                  ? "w-full max-w-full rounded-[26px] py-2.5 pr-2.5 pl-4"
                  : "w-full max-w-[310px] rounded-full py-1.5 pr-2 pl-4 sm:max-w-[380px]"
              }`}
            >
              <textarea
                ref={composerRef}
                rows={1}
                value={input}
                maxLength={MAX_BOB_MESSAGE_LENGTH}
                aria-label={`Message ${profile.name}`}
                placeholder={walletSelection ? (currency ? "Amount in "+(currency==="NGN"?"naira (₦)":currency) : "Choose an asset") : `Ask ${profile.name} anything…`}
                className="max-h-36 overflow-y-auto text-[16px] sm:text-sm"
                onChange={(e) => {
                  setInput(e.target.value);
                  updateLookAtComposer(e.target.value.length);
                }}
                onFocus={(e) => {
                  setComposerFocused(true);
                  updateLookAtComposer(e.target.value.length);
                  if (window.matchMedia("(min-width: 1024px)").matches) {
                    const thread = threadRef.current;
                    if (thread) {
                      window.setTimeout(() => {
                        thread.scrollTop = thread.scrollHeight;
                      }, 120);
                    }
                  }
                }}
                onBlur={() => {
                  setComposerFocused(false);
                  setLookAt(null);
                }}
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
                className="pe-press flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[var(--pe-accent)] text-[var(--pe-accent-ink)] transition-opacity hover:opacity-90 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)] focus-visible:ring-offset-2"
              >
                <PaperPlaneTilt size={16} weight="fill" />
              </button>
            </div>
          </form>
        </section>

        <dialog ref={historyRef} aria-labelledby="bob-history-title"
          className="pe-chat-history pe-modal m-auto max-h-[80dvh] w-[min(92vw,28rem)] overflow-y-auto rounded-2xl border border-[var(--pe-border-strong)] bg-[var(--pe-card-solid)] p-5 text-[var(--pe-ink)]">
            <div className="flex items-center justify-between gap-4">
              <h3 id="bob-history-title" className="font-semibold">Chat history</h3>
              <form method="dialog"><button className="pe-press min-h-11 rounded-lg px-3 text-sm">Close</button></form>
            </div>

            {historyError && <p role="alert" className="mt-2 text-xs text-red-500">{historyError}</p>}
            {!!sessions.length && (
              <button
                type="button"
                className="mt-3 inline-flex min-h-11 cursor-pointer items-center rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 text-xs font-semibold text-red-600 transition-colors hover:bg-red-500/20 disabled:opacity-50 dark:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                disabled={thinking || clearing}
                onClick={clearHistory}
              >
                {clearing ? "Deleting chats..." : "Delete all chats"}
              </button>
            )}
            {sessions.length === 0 ? (
              <p className="mt-3 text-xs leading-relaxed text-[var(--pe-muted)]">
                Your chats with {profile.name} will appear here.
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
                      if(clearing || approvingWallet.current.size)return;
                      openThread(s);
                      historyRef.current?.close();
                    }}
                    className="pe-press flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] px-3 py-2 text-left text-xs hover:border-[var(--pe-accent)]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)]"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <OgletFace agent={s.agentId} size={18} trackPointer={false} />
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
        </dialog>
      </div>
    </div>
  );
}
