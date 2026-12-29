import assert from "node:assert/strict";
import { test } from "node:test";
import { PayFairDatabase } from "../db/database.js";
import express from "express";
import { createPayFairRouter } from "./payfairRoutes.js";
import type { AuthRepository } from "../services/authService.js";
import type { PayFairService } from "../services/payfairService.js";

test("Stellar allowance routes and Bob action require the existing vault session and unlocked PIN", async t => {
  const database = new PayFairDatabase(":memory:");
  t.after(() => database.close());
  const app = express();
  app.use(express.json());
  const auth = {
    getSessionUser: async (token: string) => token === "owner" || token === "locked"
      ? { vaultId: "vault-a", name: "Test", email: "test@example.test" } : null,
    pinAccess: async (token: string) => token === "locked" ? "unlock" : "ready",
  } as unknown as AuthRepository;
  app.use("/api", createPayFairRouter({ getDatabase: () => database } as unknown as PayFairService, "", auth));
  const server = await new Promise<ReturnType<typeof app.listen>>(resolve => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  try {
    const address = server.address();
    assert(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}/api/vault`;
    const get = (vault: string, token?: string) => fetch(`${base}/${vault}/stellar-allowances/config`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    assert.equal((await get("vault-a")).status, 401);
    assert.equal((await get("vault-b", "owner")).status, 403);
    assert.equal((await get("vault-a", "locked")).status, 423);
    const response = await get("vault-a", "owner");
    assert.equal(response.status, 200);
    assert.equal((await response.json() as { network: string }).network, "Stellar Testnet");
    assert.equal(response.headers.get("cache-control"), "no-store");
    const chat = await fetch(`${base}/vault-a/chat`, {
      method: "POST", headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Bob, pay 2 XLM weekly on Stellar" }),
    });
    assert.equal(chat.status, 200);
    const reply = await chat.json() as { actions: Array<{ kind: string; draft: { paymentAmount: string; intervalDays: number } }> };
    assert.equal(reply.actions[0].kind, "stellar_allowance");
    assert.equal(reply.actions[0].draft.paymentAmount, "2");
    assert.equal(reply.actions[0].draft.intervalDays, 7);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
