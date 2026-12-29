"use client";
import {StellarSwap} from "./StellarSwap";
import {issuer,parseSwap,type SwapInput} from "../lib/stellarSwap";
import {BobAccountPanel, useBobAccount} from "./BobAccountPanel";
import {BobTools} from "./BobTools";
import {walletSummary} from "@/lib/connectedWallets";

import { useStellarAllowance } from "./StellarAllowance";
import { SavedTransfer } from "./SavedTransfer";
import { parseStellarReceiptMessage, StellarReceiptCard } from "./StellarReceiptCard";
import { ProjectDraftReview } from "./ProjectDraftReview";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ArrowRight,
  Check,
  Clock,
  ArrowUp,
  CaretDown,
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
import { chatFollowUp, projectReply } from "../lib/projectChat";
import { payfairApi } from "../lib/api";
import { AgentOrbCanvas } from "./AgentOrbCanvas";
import { OgletFace, type BobMood, type OgletAgentId } from "./OgletAgentCrew";



interface ChatMessage {
  id: string;
  role: "user" | "agent";
  agentId: OgletAgentId;
  text: string;
  timestamp: string;
  transferId?: string;
  actions?: ChatAction[];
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
  const openStellarAllowance = useStellarAllowance();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [temporaryChat, setTemporaryChat] = useState(false);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const vaultId = snapshot.vault.id;
  const [swap,setSwap]=useState<{input:SwapInput;messageId:string}>();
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
    prevMsgCount.current = 0;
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
        prevMsgCount.current=0;
        try{sessionStorage.setItem(storageKey,saved.id)}catch{}
        setMessages(saved.messages);
      }
    }).catch(()=>{if(!cancelled)setHistoryError("Couldn’t load saved chats. Please refresh.")});
    return ()=>{cancelled=true};
  },[vaultId,storageKey,blankKey]);
  useEffect(()=>{
    if(temporaryChat || !messages.length || loaded.current===messages || thinking)return;

    // Never persist signed approval actions or wallet selections.
    const plain:ChatMessage[]=[];
    let bytes=0;
    for(const {id,role,text,timestamp,agentId,transferId} of messages.slice(-200).reverse()){
      const line={id,role,text,timestamp,agentId,transferId};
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
    const record=thread(id,messages.map(m => m.transferId ? {...m, actions: undefined} : m));
    setSessions(old=>[record,...old.filter(t=>t.id!==id)].slice(0,30));
    pendingWrite=pendingWrite.then(()=>payfairApi.threads(vaultId,{method:"POST",body:JSON.stringify({id,messages:plain})}))
      .then(()=>setHistoryError("")).catch(()=>setHistoryError("Couldn’t save chat history. Check your connection."));
  },[messages,thinking,temporaryChat,storageKey,vaultId]);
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
  const [modeView,setModeView] = useState(0);
  const [review,setReview] = useState<(Awaited<ReturnType<typeof payfairApi.bobPreview>> & {
    revision:string;requestId:string;text:string;
  }) | null>(null);
  const reviewRef = useRef<HTMLDialogElement>(null);
  const [confirming,setConfirming] = useState(false);
  useEffect(()=>{ if(review) reviewRef.current?.showModal(); },[review]);
  const modeRef = useRef<HTMLDialogElement>(null);
  const account = useBobAccount(vaultId);
  const turbo = account.data?.turbo === true;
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
    if (window.matchMedia("(min-width: 768px)").matches) {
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
  const profile = { id: selectedAgent, name: bobName };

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

  async function sendPrompt(raw: string, fromComposer = false) {
    if (/\bS[A-Z2-7]{55}\b/i.test(raw)) {
      setChatError("Remove the secret key. Bob only needs public Stellar addresses starting with G.");
      return;
    }
    const numeric=/^[\d,.]+$/.test(raw.trim());
    if(walletSelection && numeric && !currency){
      setChatError("Select an asset or switch to Naira.");
      return;
    }
    const text = walletSelection && numeric ? raw.trim()+" "+currency : raw.trim();
    if (!text || requestRef.current || account.busy) return;
    const request = new AbortController();
    requestRef.current = request;
    setChatError("");
    if (!temporaryChat) {
      const activeThreadId = currentId.current ||= chatId();
      try {
        sessionStorage.setItem(storageKey, activeThreadId);
        sessionStorage.removeItem(blankKey);
      } catch {}
    }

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

    setSwap(undefined);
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

    const projectOrder = /^(?:bob[, ]+)?(?:please\s+)?create (?:a )?(?:[a-z][a-z0-9 '’-]{0,59} )?project\b/i.test(text) && /\b(?:pay|send)\b/i.test(text);
    const direct = /^(?:send|pay|transfer)\b/i.test(text);
    const balance = /^(?:bob[,\s]+)?(?:what(?:['\u2019]s| is|s) |show (?:me )?|check |tell me )?(?:my )?(?:(?:current|available|payeven|turbo|wallet|xlm) )*balance[.?!]*$/i.test(text);
    const nativeBalance = balance && (turbo || account.source==="PayEven" || /\b(?:payeven|turbo)\b/i.test(text));
    const followUp=chatFollowUp(text,messages);
    if (followUp || projectOrder || nativeBalance || ((turbo || account.source==="PayEven") && direct)) {
      setThinking(true);
      let answer = "";
      try {
        if (followUp?.answer) {
          answer=followUp.answer;
        } else if(followUp?.name) {
          const jobs=await payfairApi.projectJobs(vaultId);
          const job=jobs.find(j=>j.name.toLowerCase()===followUp.name?.toLowerCase());
          answer=job ? projectReply(job,true) : "I couldn\u2019t find a payout for "+followUp.name+" in Projects.";
        } else if (projectOrder) {
          if (!fromComposer || temporaryChat || activeCustomBob && !activeCustomBob.isPrimary || !turbo || !account.data?.revision) {
            answer="Use Turbo in a saved chat with the main Bob for automatic project payouts from PayEven. Freighter requires signing. Nothing scheduled.";
          } else {
            const j=await payfairApi.projectPay(vaultId,account.data.revision,text,chatId());
            answer=projectReply(j);
            void account.refresh();
          }
        } else if (balance) {
          const fresh = await account.refresh();
          answer = fresh?.balance ? "PayEven Testnet wallet: "+fresh.balance+" XLM total, "+fresh.spendable+" XLM spendable before fees."
            : fresh?.inactive ? "Your PayEven Testnet wallet needs funding." : "Wallet balance unavailable. Refresh in Wallet.";
        } else if (!fromComposer || temporaryChat || activeCustomBob && !activeCustomBob.isPrimary || !account.data?.revision) {
          answer = !account.data?.revision ? "Open payment mode and check your PayEven wallet. Nothing sent." : "Use a saved chat with the main Bob for PayEven payments. Nothing sent.";
        } else if (!turbo) {
          const revision = account.data.revision;
          const preview = await payfairApi.bobPreview(vaultId,revision,text);
          if(request.signal.aborted) return;
          setReview({...preview,revision,requestId:chatId(),text});
          const asset = preview.asset ?? "XLM";
          const count = preview.recipients?.length ?? preview.destinations?.length ?? 1;
          answer = count > 1
            ? `PayEven wallet: ${preview.amount} ${asset} total across ${count} addresses requested. Review before sending.`
            : `PayEven wallet: ${preview.amount} ${asset} requested. Review before sending.`;
        } else {
          const p = await payfairApi.bobTransfer(vaultId,account.data.revision,chatId(),text);
          const isUsdc = p.destination.endsWith("|USDC");
          const asset = isUsdc ? "USDC" : "XLM";
          const cleanDest = isUsdc ? p.destination.slice(0, -5) : p.destination;
          const parts = cleanDest.split(",").map(s=>s.trim()).filter(Boolean);
          const destLabel = parts.length > 1
            ? `${parts.length} addresses:\n` + parts.map(part => {
                const [addr, amt] = part.split(":");
                return amt ? `• ${addr} · ${amt} ${asset}` : `• ${addr}`;
              }).join("\n")
            : parts[0]?.split(":")[0] ?? cleanDest;
          answer = (p.status==="confirmed" ? "Confirmed on Stellar Testnet" : p.status==="failed" ? "Testnet payment failed" : "Pending confirmation. Do not resend")+
            "\n"+p.amount+" "+asset+" to "+destLabel+"\nTransaction: "+p.tx_hash;
          void account.refresh();
        }
      } catch(e) {
        answer = e instanceof Error ? e.message : "Could not verify the result. Check PayEven wallet history before retrying.";
        void account.refresh();
      } finally {
        requestRef.current = null;
        if (!request.signal.aborted) {
          setMessages(prev=>[...prev,{id:"a_"+chatId(),role:"agent",agentId:selectedAgent,text:answer,timestamp:nowLabel}]);
          setThinking(false);
        }
      }
      return;
    }

    const bill = /\b(?:pay|send|checkout)\b/i.test(text) && /\bsol(?:ana)?\b/i.test(text);
    const conversion = /\b(?:convert|swap|exchange|bridge)\b/i.test(text) && /\b(?:xlm|btc|bitcoin|sol|solana|usdt|usdc)\b/i.test(text);
    if (conversion || bill) {
      setWalletSelection(undefined);
      const trade=turbo?parseSwap(text):parseSwap(text.replace(/\bUSD\b/gi,"USDC"));
      const open=trade && fromComposer && !temporaryChat && (!activeCustomBob || activeCustomBob.isPrimary);
      // Only typed, complete commands may execute here. Rendering a message,
      // restoring history and loading quotes must never start a swap.
      if(open && turbo && parseSwap(text) && account.data?.revision){
        const wallet=account.data;
        if(wallet.assets?.some(a=>a.code==="USDC" && a.issuer===issuer)){
          setThinking(true);
          let answer="";
          try{
            const payment=await payfairApi.bobExchange(vaultId,account.data.revision,{op:"turboSwap",text});
            const pair=trade.amount+" "+trade.from+" to "+(trade.from==="XLM"?"USDC":"XLM");
            const status=payment.status==="confirmed"?"Swapped "+pair+" on Stellar Testnet.":
              payment.status==="failed"?"Swap failed on Stellar Testnet. A fee may apply.":
              "Waiting for Stellar to confirm "+pair+". Do not retry.";
            answer=status+"\nPayEven wallet / Transaction: "+payment.tx_hash;
          }catch(e){
            answer=e instanceof Error?e.message:"Check PayEven wallet activity before retrying.";
          }finally{
            void account.refresh();
            if(requestRef.current===request)requestRef.current=null;
            if(!request.signal.aborted){
              setMessages(prev=>[...prev,{id:"a_"+chatId(),role:"agent",agentId:selectedAgent,text:answer,timestamp:nowLabel}]);
              setThinking(false);
            }
          }
          return;
        }
      }
      const messageId="a_"+chatId();
      if(open)setSwap({input:trade,messageId});
      setMessages(prev => [...prev, {
        id: messageId, role: "agent", agentId: selectedAgent, timestamp: nowLabel,
        text: open ? "Swap request for "+trade.amount+" "+trade.from+" to "+(trade.from==="XLM"?"USDC":"XLM")+" on Stellar Testnet." :
          trade ? "Use a saved chat with the main Bob for a swap quote." :
          turbo ? "Use both token names, for example Swap 10 USDC to XLM. Turbo executes complete commands immediately. Nothing sent." :
          "For a Stellar Testnet quote, type Swap 10 XLM to USDC or Swap 5 USDC to XLM. Nothing sent.",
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
        : await payfairApi.chatWithBob(
            snapshot.vault.id,
            text,
            request.signal,
            undefined,
            isAmount ? walletSelection : undefined,
            temporaryChat
          );
      if (request.signal.aborted) return;
      const buy = reply.actions.find(action=>action.kind==="buy_coin");
      if(buy?.kind==="buy_coin" && !buy.contract){setBuySymbol(buy.label.replace(/^Buy /i,"").toUpperCase());setWalletSelection(buy.token);selectNaira()}
      if (reply.actions.some(action => action.kind === "review_wallet") || /quote expired/i.test(reply.text)) setWalletSelection(undefined);
      const review = reply.actions.find(a => a.kind === "review_project_draft");
      const agentMsg: ChatMessage = {
        transferId: review?.kind === "review_project_draft" && review.draft.projectId.startsWith("direct_") ? review.draftId : undefined,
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

  async function confirmPayEven(pin:string) {
    if(!review || confirming) return;
    setConfirming(true);
    let result = "";
    try {
      if (account.data?.turbo || review.revision!==account.data?.revision || account.source!=="PayEven")
        throw new Error("Payment settings changed. Review again.");
      const p = await payfairApi.bobConfirm(vaultId,review.revision,review.requestId,review.text,review.maxFee,pin);
      const isUsdc = p.destination.endsWith("|USDC");
      const asset = isUsdc ? "USDC" : "XLM";
      const cleanDest = isUsdc ? p.destination.slice(0, -5) : p.destination;
      const parts = cleanDest.split(",").map(s=>s.trim()).filter(Boolean);
      const destLabel = parts.length > 1
        ? `${parts.length} addresses:\n` + parts.map(part => {
            const [addr, amt] = part.split(":");
            return amt ? `• ${addr} · ${amt} ${asset}` : `• ${addr}`;
          }).join("\n")
        : parts[0]?.split(":")[0] ?? cleanDest;
      result = (p.status==="confirmed" ? "Confirmed on Stellar Testnet" : p.status==="failed" ? "Testnet payment failed" : "Pending confirmation. Do not resend")+
        "\n"+p.amount+" "+asset+" to "+destLabel+"\nTransaction: "+p.tx_hash;
    } catch(e) {
      result = (e instanceof Error ? e.message : "Could not verify this payment.")+" Check your PayEven wallet history before retrying.";
    } finally {
      setConfirming(false);
      reviewRef.current?.close();
      void account.refresh();
    }
    setMessages(prev=>[...prev,{id:"a_"+chatId(),role:"agent",agentId:selectedAgent,text:result,
      timestamp:new Date().toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}]);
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
    <div className="flex min-h-0 flex-1 flex-col bg-[var(--pe-card)]">
      {/* Header + Agent Switcher Bar */}
      <div className="flex max-h-[22dvh] shrink-0 flex-wrap items-center justify-between gap-2 overflow-y-auto px-4 py-2">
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
        </div>
      </div>

      {/* Main 12-Col Chat Stage + Right Inspector Rail (Agentix Screen 3 layout) */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Center Conversation Stage: native 60fps document scroll on mobile, inner scroll on desktop */}
        <section className="pe-chat-stage flex min-h-0 min-w-0 flex-1 flex-col md:overflow-hidden">
          {/* Stage Top Bar: Active Bob + Inline Rename + 5-Kind Switcher + New Chat */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--pe-border)] px-4 py-2">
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

              <button
                type="button"
                aria-pressed={temporaryChat}
                disabled={thinking}
                onClick={() => {
                  setChatError("");
                  setWalletSelection(undefined);
                  setInput("");
                  if (!temporaryChat) {
                    setTemporaryChat(true);
                    setMessages([]);
                  } else {
                    setTemporaryChat(false);
                    const restored = sessions.find((t) => t.id === currentId.current) ?? sessions[0];
                    if (restored) {
                      loaded.current = restored.messages;
                      setMessages(restored.messages);
                    } else {
                      loaded.current = [];
                      setMessages([]);
                    }
                  }
                }}
                className={`pe-press inline-flex min-h-11 shrink-0 whitespace-nowrap cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                  temporaryChat
                    ? "border-[var(--pe-accent)] bg-[var(--pe-accent)]/15 text-[var(--pe-ink)]"
                    : "border-[var(--pe-border-strong)] bg-[var(--pe-card)] text-[var(--pe-muted)] hover:border-[var(--pe-accent)] hover:text-[var(--pe-ink)]"
                }`}
              >
                <span>{temporaryChat ? "Temporary chat: On" : "Temporary chat"}</span>
              </button>
              <button type="button" aria-haspopup="dialog"
                onClick={() => historyRef.current?.showModal()}
                className="pe-press inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-[var(--pe-muted)] hover:bg-[var(--pe-subtle)]">
                <Clock size={15} />
                History
              </button>
              <button
                type="button"
                onClick={() => {
                  setTemporaryChat(false);
                  startNewChat();
                }}
                disabled={thinking}
                className="pe-press inline-flex min-h-11 shrink-0 whitespace-nowrap cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2 text-xs font-medium text-[var(--pe-ink)] hover:border-[var(--pe-accent)]"
              >
                <Plus size={13} weight="bold" />
                <span>New chat</span>
              </button>
            </div>
          </div>

          {temporaryChat && (
            <div
              role="status"
              className="flex items-center justify-between gap-2 border-b border-[var(--pe-border)] bg-[var(--pe-subtle)] px-5 py-2 text-[11px] text-[var(--pe-muted)]"
            >
              <span>
                Temporary chat is on. Messages, project context, and personalisation preferences will not be saved.
              </span>
              <button
                type="button"
                onClick={() => {
                  setTemporaryChat(false);
                  const restored = sessions.find((t) => t.id === currentId.current) ?? sessions[0];
                  if (restored) {
                    loaded.current = restored.messages;
                    setMessages(restored.messages);
                  } else {
                    loaded.current = [];
                    setMessages([]);
                  }
                }}
                className="font-medium text-[var(--pe-ink)] underline"
              >
                Turn off
              </button>
            </div>
          )}

          {/* Center Body: native page scroll on mobile (generous bottom clearance above fixed pill composer), inner scroll on desktop */}
          <div ref={threadRef} className="min-h-0 flex-1 px-4 pt-3 pb-36 sm:px-5 sm:pb-36 md:overflow-y-auto md:overscroll-contain md:pt-4 md:pb-6">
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
                      "Create a project called Wedding Shoot.",
                      "Draft 50 XLM each for Alex, Sam and Chris. Do not send.",
                      "How much will I have left?",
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
                  {messages.map((msg, index) => {
                    const isUser = msg.role === "user";
                    const saved = !isUser && !msg.actions && (msg.transferId || /^(Direct transfer .*Stellar Testnet|You already approved this transfer\.)/.test(msg.text));
                    const transfer = saved || msg.actions?.some(a => a.kind === "review_project_draft" && a.draft.projectId.startsWith("direct_"));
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

                        {(() => {
                          const receipt = !isUser && !transfer && swap?.messageId !== msg.id && !saved
                            ? parseStellarReceiptMessage(msg.text)
                            : null;
                          return (
                        <div
                          className={transfer || swap?.messageId===msg.id || receipt ? "min-w-0 w-full max-w-[32rem] text-xs" : `min-w-0 max-w-[88%] overflow-hidden rounded-2xl px-4 py-3 text-xs leading-relaxed ${
                            isUser
                              ? "pe-focal-white font-medium"
                              : "border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] text-[var(--pe-ink)]"
                          }`}
                        >
                          {swap && msg.id===swap.messageId ? <StellarSwap inline key={msg.id+account.source+String(turbo)}
                            id={vaultId} address={snapshot.vault.walletMode==="FREIGHTER"?snapshot.vault.stellarPublicKey:""}
                            native={account.data} setupOnly={turbo} start={turbo?"PayEven":account.source} initial={swap.input}
                            refresh={account.refresh} close={()=>{setSwap(undefined);void account.refresh();}}
                            onReceipt={text=>setMessages(prev=>prev.map(m=>m.id===msg.id?{...m,text}:m))}/>
                            : saved ? <SavedTransfer vaultId={vaultId} transferId={msg.transferId} messageId={msg.id}
                            prompt={messages[index-1]?.role === "user" ? messages[index-1].text : ""}
                            previousApproval={msg.text.startsWith("You already approved")}
                            walletAddress={snapshot.vault.stellarPublicKey} onConnected={onWalletApproved} />
                            : receipt ? <StellarReceiptCard receipt={receipt} />
                            : !transfer && <p className={"whitespace-pre-wrap break-words [overflow-wrap:anywhere]"}>{msg.role === "agent" ? msg.text.split(/(Market data by CoinGecko)/g).map((part,i) =>
                            part === "Market data by CoinGecko" ? <a key={i} className="underline underline-offset-2" href="https://www.coingecko.com/" target="_blank" rel="noreferrer">Price data by CoinGecko</a> : part
                          ) : msg.text}</p>}

                          {msg.actions && msg.actions.length > 0 && (
                            <div className={transfer ? "w-full" : "mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--pe-border)] pt-2.5"}>
                              {msg.actions.map((act) => act.kind === "review_project_draft" ? (
                                <ProjectDraftReview key={`${act.draftId}-v${act.draft.version}`} vaultId={vaultId} initialDraft={act.draft} walletAddress={snapshot.vault.stellarPublicKey} onConnected={onWalletApproved} />
                              ) : act.kind === "review_wallet" ? (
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
                          );
                        })()}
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

          {/* Message and payment controls */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendPrompt(input, true);
            }}
            className="pointer-events-none fixed inset-x-0 bottom-0 z-30 shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:pointer-events-auto md:static md:inset-auto md:z-auto md:border-t md:border-[var(--pe-border)] md:bg-[var(--pe-card-solid)]/80 md:px-5 md:pt-3 md:pb-4"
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
            <div className="pe-bob-composer pointer-events-auto mx-auto w-full max-w-4xl">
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
                  if (window.matchMedia("(min-width: 768px)").matches) {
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
              <div className="flex items-center gap-1">
                <BobTools choose={(question) => { setInput(question); composerRef.current?.focus(); }} />
                <button type="button" aria-haspopup="dialog" disabled={busy}
                  onClick={() => modeRef.current?.showModal()}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-xs font-medium text-[var(--pe-ink)] hover:bg-[var(--pe-subtle)]">
                  {turbo ? <Lightning size={16} weight="fill" /> : <ShieldCheck size={16} />}
                  {turbo ? "Turbo" : account.data ? "Ask first" : "Wallet"} <CaretDown size={12} />
                </button>
                <button type="submit" disabled={!input.trim() || thinking || account.busy} aria-label="Send message"
                  className="pe-press ml-auto grid size-11 shrink-0 place-items-center rounded-full bg-[var(--pe-accent)] text-[var(--pe-accent-ink)] transition-opacity hover:opacity-90 disabled:opacity-40">
                  <ArrowUp size={20} weight="bold" />
                </button>
              </div>
            </div>
          </form>
        </section>

        <dialog ref={reviewRef} aria-label="Review PayEven transfer" onClose={()=>setReview(null)}
          onCancel={e=>{ if(confirming) e.preventDefault(); }}
          className="pe-modal m-auto max-h-[90dvh] w-[min(92vw,24rem)] overflow-y-auto rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card-solid)] p-5 text-[var(--pe-ink)] backdrop:bg-black/60">
          {review && <form className="space-y-4 text-sm" onSubmit={e=>{
            e.preventDefault();
            const form=e.currentTarget;
            const pin=String(new FormData(form).get("pin"));
            form.reset();
            void confirmPayEven(pin);
          }}>
            <h2 className="font-semibold">PayEven wallet / Stellar Testnet</h2>
            <p className="text-2xl font-semibold">{review.amount} {review.asset ?? "XLM"}</p>
            {(review.recipients?.length ?? review.destinations?.length ?? 1) > 1 && (
              <p className="text-xs text-[var(--pe-muted)]">
                One atomic Stellar Testnet transaction · {review.recipients?.length ?? review.destinations?.length} recipients
              </p>
            )}
            <p>From <span className="block break-all font-mono text-xs">{review.address}</span></p>
            <div>
              <p>To {(review.recipients?.length ?? review.destinations?.length ?? 1) > 1 ? `(${review.recipients?.length ?? review.destinations?.length} recipients)` : ""}</p>
              {review.recipients && review.recipients.length > 1 ? (
                <ul className="mt-1 space-y-1">
                  {review.recipients.map((r) => (
                    <li key={r.destination} className="flex items-center justify-between gap-2 rounded-lg bg-[var(--pe-subtle)] px-2.5 py-1.5 font-mono text-[11px]">
                      <span className="truncate" title={r.destination}>{r.destination.slice(0, 8)}…{r.destination.slice(-6)}</span>
                      <span className="shrink-0 font-semibold">{r.amount} {review.asset ?? "XLM"}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="block break-all font-mono text-xs">{review.destination.replace(/\|USDC$/, "")}</span>
              )}
            </div>
            <p>Maximum fee: {review.maxFee} XLM</p>
            <label className="block">App PIN
              <input name="pin" autoComplete="off" required type="password" pattern="[0-9]{4}" inputMode="numeric" maxLength={4}
                className="mt-1 block w-full rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-3"/>
            </label>
            <div className="flex justify-between gap-3">
              <button type="button" disabled={confirming} onClick={()=>reviewRef.current?.close()}>Cancel</button>
              <button disabled={confirming} className="min-h-11 rounded-xl bg-[var(--pe-accent)] px-4 font-semibold text-[var(--pe-accent-ink)]">{confirming?"Checking...":"Confirm and send"}</button>
            </div>
          </form>}
        </dialog>

        <dialog ref={modeRef} aria-label="Payment mode" onClose={()=>setModeView(v=>v+1)}
          className="pe-modal m-auto max-h-[90dvh] overflow-y-auto w-[min(92vw,23rem)] rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card-solid)] p-5 text-[var(--pe-ink)] backdrop:bg-black/60"
          onClick={e => { if (e.target === e.currentTarget) modeRef.current?.close(); }}>
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Payment mode</h2>
            <button type="button" aria-label="Close payment mode" className="grid size-11 place-items-center" onClick={() => modeRef.current?.close()}><X size={18} /></button>
          </div>
          <BobAccountPanel key={modeView} account={account} chat />
        </dialog>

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
