import { test } from "node:test";
import assert from "node:assert/strict";
import { walletErrorMessage } from "./freighter";
import { POST } from "../app/api/dev-backend/[...path]/route";
import type { NextRequest } from "next/server";

test("wallet errors are safe to render as React text", () => {
  const fallback = "Unable to connect";
  assert.equal(walletErrorMessage({ code: 1, message: "Access declined" }, fallback), "Access declined");
  assert.equal(walletErrorMessage("Cancelled", fallback), "Cancelled");
  for (const value of [{ message: {} }, {}, null, 42, " "]) {
    assert.equal(walletErrorMessage(value, fallback), fallback);
  }
});

test("development proxy accepts only matching loopback origins", async (t) => {
  const saved = process.env;
  process.env = { ...saved, NODE_ENV: "development", NEXT_PUBLIC_API_URL: "http://127.0.0.1:4005" };
  t.after(() => { process.env = saved; });
  const upstream = t.mock.method(globalThis, "fetch", async () => new Response("ok"));
  async function check(host: string, origin: string, site = "same-origin") {
    const request = Object.assign(new Request("http://localhost:3005/api/dev-backend/api/auth/login", {
      method: "POST", headers: { host, origin, "sec-fetch-site": site },
    }), { nextUrl: new URL("http://localhost:3005/api/dev-backend/api/auth/login") });
    return (await POST(request as unknown as NextRequest)).status;
  }
  for (const host of ["127.0.0.1:3005", "localhost:3005", "[::1]:3005"]) {
    assert.equal(await check(host, "http://" + host), 200);
  }
  assert.equal(await check("localhost:3005", "http://127.0.0.1:3005"), 403);
  assert.equal(await check("localhost:3005", "http://localhost:3000"), 403);
  assert.equal(await check("example.com:3005", "http://example.com:3005"), 403);
  assert.equal(await check("localhost:3005", "http://localhost:3005", "cross-site"), 403);
  assert.equal(upstream.mock.callCount(), 3);
});
