import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { buildSync } from "esbuild";
import { resolve } from "node:path";

const base = "https://example.onrender.com";
function bundle(file: string) {
  return buildSync({
    entryPoints: [resolve(__dirname, file)], bundle: true, write: false, format: "cjs",
    define: { "process.env.NEXT_PUBLIC_API_URL": JSON.stringify(base) }
  }).outputFiles[0].text;
}
const client = bundle("api.ts");
const landing = bundle("../../landing/wake.js");

function setup(fetch: typeof globalThis.fetch) {
  const values = new Map<string, string>();
  const storage = { getItem: (k: string) => values.get(k), setItem: (k: string, v: string) => values.set(k, v), removeItem: (k: string) => values.delete(k) };
  const location = { href: "https://example.test/" };
  const win = Object.assign(new EventTarget(), { location, localStorage: storage });
  const context = {
    module: { exports: {} }, fetch, URL, Event, AbortSignal, setTimeout, clearTimeout,
    window: win, location, document: new EventTarget(), sessionStorage: storage,
  };
  runInNewContext(client, context);
  return { context, api: (context.module.exports as typeof import("./api")).payfairApi };
}

test("a successful landing wake avoids a second health check before login", async () => {
  const requests: string[] = [];
  const { context, api } = setup(async url => {
    requests.push(String(url));
    return Response.json({ ok: true, token: "test", user: { vaultId: "v" } });
  });
  runInNewContext(landing, context);
  await new Promise(resolve => setImmediate(resolve));
  await api.authLogin({ email: "test@example.test", password: "example" });
  assert.deepEqual(requests, [base + "/api/health", base + "/api/auth/login"]);
});

test("concurrent session reads share one wake and recover after a startup page", async () => {
  let reads = 0, health = 0;
  const { api } = setup(async url => {
    if (String(url).endsWith("/health")) {
      health++;
      await new Promise(resolve => setImmediate(resolve));
      return Response.json({ ok: true });
    }
    if (++reads <= 2) return new Response("Starting", { headers: { "content-type": "text/html" } });
    return Response.json({ pinAccess: "unlock" });
  });
  const sessions = await Promise.all([api.authMe(), api.dashboard()]);
  assert.equal(health, 1);
  assert.equal(reads, 4);
  assert.ok(sessions.every(s => s.pinAccess === "unlock"));
});

test("a failed wallet approval is never replayed", async () => {
  let attempts = 0;
  const { api } = setup(async () => {
    attempts++;
    return new Response("", { status: 502 });
  });
  await assert.rejects(api.approveBobWallet("v", "test"));
  assert.equal(attempts, 1);
});

test("a delayed response cannot populate another signed-in account", async () => {
  const { api, context } = setup(async () => {
    await new Promise(resolve => setImmediate(resolve));
    return Response.json({ user: { vaultId: "old" } });
  });
  const store = context.window.localStorage;
  store.setItem("payeven_session_token", "previous");
  const pending = api.dashboard();
  store.setItem("payeven_session_token", "new");
  await assert.rejects(pending, /Session changed/);
  assert.equal(store.getItem("payeven_session_token"), "new");
});

test("failed revocation still clears local credentials immediately", async () => {
  let attempts = 0;
  const { api, context } = setup(async () => { attempts++; throw Error("offline"); });
  const store = context.window.localStorage;
  store.setItem("payeven_session_token", "old");
  store.setItem("payeven_vault_id", "v");
  const pending = api.authLogout();
  assert.equal(store.getItem("payeven_session_token"), undefined);
  assert.equal(store.getItem("payeven_vault_id"), undefined);
  await pending;
  assert.equal(attempts, 1);
});

test("expired PIN sessions return the dashboard to login", async () => {
  const { api, context } = setup(async () => Response.json({error:"Expired"}, {status:401}));
  context.window.localStorage.setItem("payeven_session_token","expired");
  let expired = false;
  context.window.addEventListener("payeven-session-expired", () => { expired = true; });
  await assert.rejects(api.submitPin("unlock","1234"), /Expired/);
  assert.equal(expired, true);
  assert.equal(context.window.localStorage.getItem("payeven_session_token"), undefined);
});

test("invalid success data cannot create a signed-in session", async () => {
  const { api, context } = setup(async url =>
    String(url).endsWith("/health") ? Response.json({ok:true}) : new Response("broken"));
  await assert.rejects(api.authLogin({ email:"sample@example.test", password:"example" }), /Incomplete response/);
  assert.equal(context.window.localStorage.getItem("payeven_session_token"), undefined);
});

test("a warm Google callback skips the health request and keeps the PIN gate", async () => {
  const urls: string[] = [];
  const { api, context } = setup(async url => {
    urls.push(String(url));
    return Response.json({token:"session",user:{vaultId:"existing",hasPin:true}});
  });
  context.sessionStorage.setItem("payeven:ready:" + base, String(Date.now()));
  await api.exchangeGoogle("code","verifier");
  assert.equal((await api.dashboard()).pinAccess, "unlock");
  assert.deepEqual(urls,[base + "/api/auth/google"]);
  assert.equal(context.window.localStorage.getItem("payeven_vault_id"), "existing");
});

test("a client ahead of the project API never probes with a payment", async () => {
  const methods: string[] = [];
  let missingRouteCalls=0;
  const {api}=setup(async (url,init)=>{
    if(String(url).endsWith("/projects")) missingRouteCalls++;
    methods.push(init?.method ?? "GET");
    return String(url).endsWith("/projects") ? new Response("Not found",{status:404}) : Response.json({ok:true});
  });
  await assert.rejects(api.projectPay("v","rev","Create project Wedding. Pay now: ...","id"),/No instruction was submitted/);
  assert.equal(missingRouteCalls,0);
  assert.ok(methods.length>0);
  assert.ok(methods.every(method=>method==="GET"));
});

test("a supported project API receives exactly one payment instruction", async () => {
  let posted=0;
  const {api}=setup(async (url,init)=>{
    if(init?.method==="POST") {
      posted++;
      return Response.json({state:"scheduled"});
    }
    return Response.json(String(url).endsWith("/projects")?[]:{ok:true,projectPayouts:true});
  });
  assert.equal((await api.projectPay("v","rev","placeholder","id")).state,"scheduled");
  assert.equal(posted,1);
});
