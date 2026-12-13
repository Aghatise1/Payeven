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
  const storage = { getItem: (k: string) => values.get(k), setItem: (k: string, v: string) => values.set(k, v) };
  const location = { href: "https://example.test/" };
  const win = Object.assign(new EventTarget(), { location, localStorage: storage });
  const context = {
    module: { exports: {} }, fetch, URL, AbortSignal, setTimeout, clearTimeout,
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
