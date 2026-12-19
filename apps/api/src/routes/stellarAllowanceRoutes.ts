import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { StellarAllowanceService } from "../services/stellarAllowanceService.js";

const account = z.string().min(56).max(56);
const contract = z.string().min(56).max(56);
const amount = z.string().min(1).max(40);
const timestamp = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const terms = z.object({
  owner: account, agent: account, recipient: account, paymentAmount: amount,
  totalBudget: amount, firstDue: timestamp, intervalSeconds: timestamp, expiresAt: timestamp,
});
const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), terms }),
  z.object({ action: z.literal("fund"), contractId: contract, signer: account, amount }),
  z.object({ action: z.literal("withdraw"), contractId: contract, signer: account, amount }),
  z.object({ action: z.literal("pay"), contractId: contract, signer: account }),
  z.object({ action: z.literal("revoke"), contractId: contract, signer: account }),
]);

export function createStellarAllowanceRouter(allowance = new StellarAllowanceService()): Router {
  const router = Router({ mergeParams: true });
  const handle = (fn: (req: Request, res: Response) => Promise<unknown>) =>
    (req: Request, res: Response) => {
      res.set("Cache-Control", "no-store");
      void fn(req, res).catch((cause: unknown) => {
        if (res.headersSent) return;
        const message = cause instanceof z.ZodError ? "Invalid Stellar allowance request."
          : cause instanceof Error ? cause.message : "Stellar allowance request failed.";
        res.status(400).json({ error: message.slice(0, 240) });
      });
    };
  // Mounted after the existing vault session, ownership and PIN middleware.
  router.get("/config", handle(async (_req, res) => res.json(allowance.configuration())));
  router.get("/records", handle(async (req, res) =>
    res.json(await allowance.listRecords(String(req.params.vaultId)))));
  router.get("/state/:contractId", handle(async (req, res) =>
    res.json(await allowance.state(contract.parse(req.params.contractId), String(req.params.vaultId)))));
  router.post("/prepare", handle(async (req, res) =>
    res.json(await allowance.prepare(String(req.params.vaultId), requestSchema.parse(req.body)))));
  router.post("/submit", handle(async (req, res) => {
    const body = z.object({ id: z.string().uuid(), signedXdr: z.string().min(1).max(100_000) }).parse(req.body);
    return res.json(await allowance.submit(String(req.params.vaultId), body.id, body.signedXdr));
  }));
  router.get("/confirmation/:hash", handle(async (req, res) => {
    const expires = z.coerce.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).parse(req.query.expiresAt);
    return res.json(await allowance.confirmation(z.string().length(64).parse(req.params.hash), expires, String(req.params.vaultId)));
  }));
  return router;
}
