import {parseSwap} from "@payfair/shared/testnetSwap";
import { BobProjectJobs } from "../services/bobProjectJobs.js";
import { hashSessionToken } from "../services/authService.js";
import { configuredTestWallet, WalletNotice } from "../services/bobTestWallet.js";
import { createStellarAllowanceRouter } from "./stellarAllowanceRoutes.js";
import { createProjectFinanceRouter } from "./projectFinanceRoutes.js";
import { ProjectFinanceService, type WalletBalanceProvider } from "../services/projectFinanceService.js";
import { ProjectSettlementService } from "../services/projectSettlementService.js";
import { StellarTestnetProvider } from "../providers/stellar.js";
import { parseNonNegativeXlmToStroops } from "../services/stellarFinanceEngine.js";
import { handleBobProjectIntent } from "../services/bobProjectIntent.js";
import { stellarAllowanceReply } from "../services/stellarAllowanceIntent.js";
import { quoteImpact } from "../services/bobBillCheck.js";
import { followup, isFollowup } from "../services/bobPlanning.js";
import { normalizeBobQuestion } from "../services/bobQuestions.js";
import {getRate, unavailable} from "../services/naira.js";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Router, type NextFunction, type Request, type Response } from "express";
import {
  ChainSendSchema,
  CreateSubCardSchema,
  CreateTaskSchema,
  LoginSchema,
  ParseBatchListSchema,
  SignTurboAgreementSchema,
  SignUpSchema,
  SimulateChargeSchema,
  UpdateActivitySchema,
  UpdateCardMerchantsSchema,
  WalletChainIdSchema,
} from "@payfair/shared";
import { z } from "zod";
import { MAX_BOB_MESSAGE_LENGTH } from "@payfair/shared";
import { buildBobReplyAsync } from "../services/bobChat.js";
import { bobWalletReply, readWalletApproval } from "../services/bobWallet.js";
import type { BobWalletDraft } from "@payfair/shared";
import { lookupCoinGeckoToken } from "../services/coingeckoService.js";
import {
  getEmailProviderStatus,
  sendSecurityAlertEmail,
  sendWelcomeEmail,
} from "../services/emailService.js";
import { AccountNotFoundError, type AuthRepository } from "../services/authService.js";
import type { MultiWalletService } from "../services/multiWalletService.js";
import type { PayFairService } from "../services/payfairService.js";
import type { PriceTriggerService } from "../services/priceTriggerService.js";
import type { AutomationService } from "../services/automationService.js";
import type { WeeklyReportService } from "../services/weeklyReportService.js";
import type { StorageProvider } from "../providers/storage.js";

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

function extractBearerToken(req: Request): string {
  const header = req.headers.authorization || "";
  if (header.startsWith("Bearer ")) return header.slice(7).trim();
  return "";
}

export function createPayFairRouter(
  service: PayFairService,
  receiptsDir: string,
  auth?: AuthRepository,
  multiWallet?: MultiWalletService,
  priceTriggers?: PriceTriggerService,
  automation?: AutomationService,
  weeklyReports?: WeeklyReportService,
  storage?: StorageProvider
): Router {
  const router = Router();
  const bobWallet = auth ? configuredTestWallet(service.getDatabase().db) : null;

  router.get("/health", (_req, res) => {
    res.set("Cache-Control","no-store").json({ ok: true, projectPayouts: !!bobWallet, service: "payeven-api", release: process.env.RENDER_GIT_COMMIT?.slice(0, 12) || "local", network: "STELLAR_TESTNET" });
  });

  router.get("/market/usd-ngn", asyncHandler(async (_req,res)=>{
    const fx=await getRate();
    res.set("Cache-Control","no-store").status(fx ? 200 : 503).json(fx ?? {error:unavailable});
  }));

  // Live Mainnet Market Intelligence via CoinGecko (kept strictly separate from valueless Testnet balances)
  router.get(
    "/market/coingecko/lookup",
    asyncHandler(async (req, res) => {
      const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
      if (!q || q.length > 64) {
        res.status(400).json({ error: "Provide a token symbol, name, or Solana mint address." });
        return;
      }
      res.json(await lookupCoinGeckoToken(q));
    })
  );

  // --- Local SQLite Authentication (ready to swap to Supabase) ---
  const faucetRequests = new Set<string>();
  const emailTests = new Set<string>();
  if (auth) {
    const pinSchema = z.object({ pin: z.string().regex(/^\d{4}$/) });
    const codeSchema = z.string().regex(/^\d{6}$/);
    const emailSchema = z.string().trim().email().max(254);
    router.post("/auth/email-code", asyncHandler(async (req, res) => {
      const { email, purpose } = z.object({ email: emailSchema, purpose: z.enum(["signup", "reset"]) }).parse(req.body);
      res.json({ required: await auth.requestEmailCode(email, purpose) });
    }));
    router.post("/auth/reset-password", asyncHandler(async (req, res) => {
      const input = SignUpSchema.pick({ password: true }).extend({ email: emailSchema, code: codeSchema }).parse(req.body);
      await auth.resetPassword(input.email, input.code, input.password);
      res.json({ ok: true });
    }));
    const timeoutSchema = z.object({ timeoutMinutes: z.number().int().min(0).max(60) });
    const googleCode = z.object({
      code: z.string().min(1).max(256),
      verifier: z.string().regex(/^[a-f0-9]{64}$/),
    });
    router.post("/auth/google", asyncHandler(async (req, res) => {
      const { code, verifier } = googleCode.parse(req.body);
      res.json(await auth.exchangeSupabaseGoogleCode(code, verifier));
    }));
    router.post("/auth/google/link", asyncHandler(async (req, res) => {
      const token = extractBearerToken(req);
      const user = await auth.getSessionUser(token);
      if (!user) {
        res.status(401).json({ error: "Sign in with your PayEven password before connecting Google." });
        return;
      }
      if (await auth.pinAccess(token, user, true) !== "ready") {
        res.status(423).json({ error: "Unlock PayEven with your PIN, then start Connect Google again." });
        return;
      }
      const { code, verifier, password } = googleCode.extend({ password: z.string().min(1).max(128) }).parse(req.body);
      await auth.linkSupabaseGoogleCode(user, code, verifier, password);
      res.json({ ok: true });
    }));
    router.post("/auth/pin/:operation", asyncHandler(async (req, res) => {
      const token = extractBearerToken(req);
      const user = await auth.getSessionUser(token);
      if (!user) {
        res.status(401).json({ error: "Sign in first." });
        return;
      }
      const finishUnlock = async (account: typeof user) => {
        await auth.unlockSession(token);
        // PIN setup is already committed. If the snapshot fails, let the
        // client retry only the read rather than replaying PIN creation.
        const snapshot = req.query.dashboard === "1"
          ? await service.getDashboardSnapshot(account.vaultId).catch(() => undefined)
          : undefined;
        res.set("Cache-Control", "private, no-store").json({ user: account, pinAccess: "ready", snapshot });
      };
      const operation = req.params.operation;
      const access = await auth.pinAccess(token, user);
      if (operation==="request-reset" && access!=="setup") {
        if (!await auth.requestPinCode(user)) {
          res.status(409).json({error:"Could not send a code. Check that your email is verified and email delivery is configured. Wait a minute before retrying."});
          return;
        }
        res.json({ok:true});
      } else if(operation==="reset" && access!=="setup") {
        const body=pinSchema.extend({code:z.string().regex(/^[0-9]{6}$/)}).parse(req.body);
        if(!await auth.resetPin(user,body.code,body.pin)) {
          res.status(403).json({error:"Invalid or expired verification code."}); return;
        }
        res.json({ok:true});
      } else if (operation === "setup" && access === "setup") {
        const updated = await auth.setupPin(user.id, pinSchema.parse(req.body).pin);
        await finishUnlock(updated);
      } else if (operation === "unlock" && (access === "unlock" || access === "ready")) {
        if (!(await auth.verifyPin(user.id, pinSchema.parse(req.body).pin))) {
          res.status(403).json({ error: "Incorrect PIN or too many attempts. Try again in a few minutes." });
          return;
        }
        await finishUnlock(user);
      } else if (operation === "settings" && access === "ready") {
        const updated = await auth.updatePinSettings(user.id, timeoutSchema.parse(req.body).timeoutMinutes);
        await auth.unlockSession(token);
        res.json({ user: updated, pinAccess: "ready" });
      } else {
        res.status(409).json({ error: "PIN state changed. Refresh and try again." });
      }
    }));
    router.post(
      "/auth/signup",
      asyncHandler(async (req, res) => {
        const input = SignUpSchema.extend({ code: codeSchema.optional() }).parse(req.body);
        const session = await auth.signUp(input);
        if (await auth.emailVerified(session.user.id) || process.env.NODE_ENV !== "production") {
          void sendWelcomeEmail(input.email, input.name).catch(() => {});
        }
        res.status(201).json(session);
      })
    );

    router.get("/email/status", (_req, res) => {
      res.json(getEmailProviderStatus());
    });

    router.post(
      "/email/test",
      asyncHandler(async (req, res) => {
        const token = extractBearerToken(req);
        const user = await auth.getSessionUser(token);
        if (!user) {
          res.status(401).json({ error: "Sign in first." });
          return;
        }
        if (process.env.NODE_ENV === "production" && !(await auth.emailVerified(user.id))) {
          res.status(403).json({ error: "Verify your email before sending a test." });
          return;
        }
        if (emailTests.has(user.id)) {
          res.status(429).json({ error: "Wait a minute before sending another test." });
          return;
        }
        emailTests.add(user.id);
        setTimeout(() => emailTests.delete(user.id), 60_000).unref();
        const result = await sendSecurityAlertEmail(
          user.email,
          user.name,
          "PayEven Email Verification",
          "Your PayEven transactional email notifications (welcome emails, price trigger alerts, and security alerts) are active."
        );
        res.json(result);
      })
    );

    router.post(
      "/auth/login",
      asyncHandler(async (req, res) => {
        const input = LoginSchema.parse(req.body);
        try {
          res.json(await auth.login(input));
        } catch (error) {
          if (!(error instanceof AccountNotFoundError)) throw error;
          res.status(404).json({ error: error.message });
        }
      })
    );

    router.get("/auth/me", asyncHandler(async (req, res) => {
      const token = extractBearerToken(req);
      const user = await auth.getSessionUser(token);
      if (!user) {
        res.status(401).json({ error: "Not signed in" });
        return;
      }
      const dashboard = req.query.dashboard === "1";
      const pinAccess = await auth.pinAccess(token, user, dashboard || req.query.active === "1");
      res.set("Cache-Control", "private, no-store");
      const snapshot = dashboard && pinAccess === "ready"
        ? await service.getDashboardSnapshot(user.vaultId)
        : undefined;
      res.json({ user, pinAccess, snapshot });
    }));

    router.post("/auth/logout", asyncHandler(async (req, res) => {
      const token = extractBearerToken(req);
      await auth.logout(token);
      res.json({ ok: true });
    }));
  }

  // --- Vault / Session Bootstrap (Strict Per-Account Isolation) ---
  if (auth) {
    router.use("/vault/:vaultId", asyncHandler(async (req, res, next) => {
      const token = extractBearerToken(req);
      const user = await auth.getSessionUser(token);
      if (!user) {
        res.status(401).json({ error: "Sign in to access your vault." });
        return;
      }
      if (String(req.params.vaultId) !== user.vaultId) {
        res.status(403).json({ error: "Access denied: you can only access your own vault." });
        return;
      }
      const jobPoll = req.method==="GET" && req.path==="/bob-test-wallet/projects";
      if (await auth.pinAccess(token, user, !jobPoll) !== "ready") {
        res.status(423).json({ error: "Unlock your vault with your app PIN." });
        return;
      }
      next();
    }));
    const jobs = bobWallet && new BobProjectJobs(service.getDatabase(),bobWallet);
    const swapFields={revision:z.string().uuid(),requestId:z.string().uuid(),
      amount:z.string().regex(/^\d{1,12}(?:\.\d{1,7})?$/),from:z.enum(["XLM","USDC"])};
    const command = z.discriminatedUnion("op", [
      z.object({op:z.literal("projectPay"),revision:swapFields.revision,requestId:swapFields.requestId,text:z.string().max(1600)}).strict(),
      z.object({op:z.literal("cancelProjectPay"),job:z.string().uuid()}).strict(),
      z.object({op:z.literal("turboSwap"),revision:swapFields.revision,requestId:swapFields.requestId,text:z.string().max(100)}).strict(),
      z.object({op:z.literal("swap"),...swapFields,minimum:swapFields.amount}).strict(),
      z.object({op:z.literal("reviewSwap"),...swapFields,pin:z.string().regex(/^\d{4}$/),minimum:swapFields.amount}).strict(),
      z.object({op:z.literal("trustUSDC"),revision:swapFields.revision,requestId:swapFields.requestId,pin:z.string().regex(/^\d{4}$/)}).strict(),
      z.object({op:z.literal("create")}).strict(),
      z.object({op:z.literal("fund")}).strict(),
      z.object({op:z.literal("enable"),revision:z.string().uuid(),pin:z.string().regex(/^[0-9]{4}$/)}).strict(),
      z.object({op:z.literal("stop")}).strict(),
      z.object({op:z.literal("preview"),revision:z.string().uuid(),text:z.string().max(1600)}).strict(),
      z.object({op:z.literal("confirm"),pin:z.string().regex(/^[0-9]{4}$/),maxFee:z.string().regex(/^0[.][0-9]{7}$/),revision:z.string().uuid(),requestId:z.string().uuid(),text:z.string().max(1600)}).strict(),
      z.object({op:z.literal("send"),revision:z.string().uuid(),requestId:z.string().uuid(),text:z.string().max(1600)}).strict(),
    ]);
    const walletPath = "/vault/:vaultId/bob-test-wallet";
    const handleWallet = asyncHandler(async (req,res)=>{
      res.set("Cache-Control","private, no-store");
      if (!bobWallet) {
        res.status(403).json({error:"The PayEven Testnet wallet is unavailable on this server."}); return;
      }
      const id = String(req.params.vaultId);
      const token = extractBearerToken(req);
      const session = crypto.createHash("sha256").update("bob-testnet:"+token).digest("hex");
      try {
        if (req.method==="POST") {
          const input = command.parse(req.body);
          if (jobs && input.op==="projectPay") {
            res.json(await jobs.create(id,hashSessionToken(token),session,input.revision,input.requestId,input.text)); return;
          }
          if (jobs && input.op==="cancelProjectPay") {
            await jobs.cancel(id,input.job);res.json({ok:true});return;
          }
          if (input.op==="create") await bobWallet.create(id);
          if (input.op==="fund") {
            const row = await service.getDatabase().db.prepare("SELECT address FROM bob_test_wallets WHERE vault_id=?").get(id);
            if (!row) throw new WalletNotice("Create a PayEven wallet first.");
            const response = await fetch("https://friendbot.stellar.org?addr="+encodeURIComponent(String(row.address)), {
              redirect:"error", signal:AbortSignal.timeout(12000)
            });
            if (!response.ok) throw new WalletNotice("Friendbot could not fund this account. Refresh to check the balance.");
          }
          if (input.op==="stop") await bobWallet.mode(id,null,"");
          if (input.op==="preview") {
            res.json(await bobWallet.preview(id,session,input.revision,input.text)); return;
          }
          if (input.op==="enable" || input.op==="confirm" || input.op==="trustUSDC" || input.op==="reviewSwap") {
            const user = await auth.getSessionUser(token);
            if (!user || user.vaultId!==id || !await auth.verifyPin(user.id,input.pin))
              throw new WalletNotice("Check your app PIN or try again later.");
            if (input.op==="enable") await bobWallet.mode(id,session,input.revision);
          }
          if(input.op==="turboSwap"){
            const inputPair=parseSwap(input.text);
            if(!inputPair)throw new WalletNotice("Specify the amount and both test tokens. Nothing submitted.");
            const payment=await bobWallet.exchange(id,session,input.revision,input.requestId,inputPair,async()=>{
              const user=await auth.getSessionUser(token);
              return !!user && user.vaultId===id && await auth.pinAccess(token,user)==="ready";
            });
            res.json(payment);return;
          }
          if(input.op==="trustUSDC" || input.op==="swap" || input.op==="reviewSwap"){
            const result=await bobWallet.exchange(id,session,input.revision,input.requestId,
              input.op==="trustUSDC"?null:{from:input.from,amount:input.amount},async()=>{
                const user=await auth.getSessionUser(token);
                return !!user && user.vaultId===id && await auth.pinAccess(token,user)==="ready";
              },input.op==="trustUSDC"?undefined:input.minimum,input.op==="reviewSwap");
            res.json(result);return;
          }
          if (input.op==="send" || input.op==="confirm") {
            const payment = await bobWallet.send(id,session,input.revision,input.requestId,input.text, async()=>{
              const user = await auth.getSessionUser(token);
              return !!user && user.vaultId===id && await auth.pinAccess(token,user)==="ready";
            }, input.op==="confirm" ? input.maxFee : undefined);
            res.json(payment); return;
          }
          res.json({ok:true}); return;
        }
        res.json(await bobWallet.info(id,session));
      } catch (err) {
        res.status(400).json({error:err instanceof WalletNotice ? err.message : "Check your PayEven wallet and history before retrying."});
      }
    });
    router.get(walletPath+"/projects",asyncHandler(async(req,res)=>{
      res.set("Cache-Control","private, no-store");
      res.json(jobs ? await jobs.list(String(req.params.vaultId)) : []);
    }));
    router.get(walletPath,handleWallet);
    router.post(walletPath,handleWallet);
  }

  router.get(
    "/vault",
    asyncHandler(async (req, res) => {
      const requestedVaultId =
        typeof req.query.vaultId === "string" ? req.query.vaultId : undefined;
      if (auth) {
        const token = extractBearerToken(req);
        const user = await auth.getSessionUser(token);
        if (!user) {
          res.status(401).json({ error: "Sign in to access your vault." });
          return;
        }
        if (requestedVaultId && requestedVaultId !== user.vaultId) {
          res.status(403).json({ error: "Access denied: you can only access your own vault." });
          return;
        }
        if (await auth.pinAccess(token, user, true) !== "ready") {
          res.status(423).json({ error: "Unlock your vault with your app PIN." });
          return;
        }
        res.json(await service.getDashboardSnapshot(user.vaultId));
        return;
      }
      const snapshot = requestedVaultId
        ? await service.getDashboardSnapshot(requestedVaultId)
        : await service.getOrCreateDefaultDemoVault();
      res.json(snapshot);
    })
  );

  router.post(
    "/vault/demo",
    asyncHandler(async (req, res) => {
      if (auth) {
        const token = extractBearerToken(req);
        const user = await auth.getSessionUser(token);
        if (!user) {
          res.status(401).json({ error: "Sign in is required. Unauthenticated demo vault creation is disabled." });
          return;
        }
        res.status(403).json({ error: "Demo vault creation is disabled when account authentication is enabled." });
        return;
      }
      const body = z
        .object({
          displayName: z.string().min(2).max(60).optional(),
          freighterPublicKey: z.string().optional(),
        })
        .parse(req.body ?? {});
      const snapshot = await service.createDemoVault(
        body.displayName || "Adaeze Okonkwo",
        body.freighterPublicKey
      );
      res.status(201).json(snapshot);
    })
  );

  router.post("/vault/:vaultId/wallet", asyncHandler(async (req, res, next) => {
    try {
      res.json(await service.createTestnetWallet(String(req.params.vaultId)));
    } catch (error) {
      next(error);
    }
  }));

  // --- 7-Chain Unified Multi-Wallet Hub (Stellar + EVM + Solana + TON + Sui) ---
  router.get("/vault/:vaultId/wallets", asyncHandler(async (req, res, next) => {
    try {
      if (!multiWallet) {
        res.status(501).json({ error: "Multi-wallet service not initialized." });
        return;
      }
      res.json(await multiWallet.getPortfolio(String(req.params.vaultId)));
    } catch (error) {
      next(error);
    }
  }));

  router.post("/vault/:vaultId/wallets/create", asyncHandler(async (req, res, next) => {
    try {
      if (!multiWallet) {
        res.status(501).json({ error: "Multi-wallet service not initialized." });
        return;
      }
      res.status(201).json(await multiWallet.createUnifiedWallet(String(req.params.vaultId)));
    } catch (error) {
      next(error);
    }
  }));

  router.post("/vault/:vaultId/wallets/sync", asyncHandler(async (req, res) => {
    if (!multiWallet) {
      res.status(501).json({ error: "Multi-wallet service not initialized." });
      return;
    }
    res.json(await multiWallet.syncOnChainBalances(String(req.params.vaultId)));
  }));

  router.post("/vault/:vaultId/wallets/:chainId/faucet", asyncHandler(async (req, res) => {
    if (!multiWallet) {
      res.status(501).json({ error: "Multi-wallet service not initialized." });
      return;
    }
    const chainId = WalletChainIdSchema.parse(String(req.params.chainId));
    res.json(await multiWallet.requestChainFaucet(String(req.params.vaultId), chainId));
  }));

  router.post("/vault/:vaultId/wallets/:chainId/send", asyncHandler(async (req, res) => {
    if (!multiWallet) {
      res.status(501).json({ error: "Multi-wallet service not initialized." });
      return;
    }
    const chainId = WalletChainIdSchema.parse(String(req.params.chainId));
    const input = ChainSendSchema.parse(req.body);
    res.json(await multiWallet.sendFromChain(String(req.params.vaultId), chainId, input));
  }));

  router.post("/vault/:vaultId/wallet/faucet", asyncHandler(async (req, res) => {
    const vaultId = String(req.params.vaultId);
    if (faucetRequests.has(vaultId)) {
      res.status(429).json({ error: "Wait a minute before requesting testnet XLM again." });
      return;
    }
    faucetRequests.add(vaultId);
    setTimeout(() => faucetRequests.delete(vaultId), 60_000).unref();
    res.json(await service.requestTestnetFunds(vaultId));
  }));

  router.get("/vault/:vaultId/wallet/balance", asyncHandler(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ balance: await service.getTestnetWalletBalance(String(req.params.vaultId)) });
  }));

  router.post("/vault/:vaultId/wallet/recovery", asyncHandler(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (!req.secure && !["localhost", "127.0.0.1", "::1", "[::1]"].includes(req.hostname)) {
      res.status(403).json({ error: "Open PayEven over HTTPS or on localhost to recover a secret key." });
      return;
    }
    const user = await auth?.getSessionUser(extractBearerToken(req));
    if (!user || user.vaultId !== req.params.vaultId) {
      res.status(403).json({ error: "Sign in to your own vault." });
      return;
    }
    const { pin } = z.object({ pin: z.string().regex(/^\d{4}$/) }).parse(req.body);
    if (!(await auth?.verifyPin(user.id, pin))) {
      res.status(403).json({ error: "Incorrect PIN or too many attempts." });
      return;
    }
    res.json(await service.getTestnetWalletRecovery(user.vaultId));
  }));

  router.post(
    "/vault/:vaultId/connect-freighter",
    asyncHandler(async (req, res) => {
      const { publicKey } = z
        .object({
          publicKey: z
            .string()
            .regex(/^G[A-Z2-7]{55}$/, "Invalid Stellar public key"),
        })
        .parse(req.body);
      const snapshot = await service.connectFreighterWallet(
        String(req.params.vaultId),
        publicKey
      );
      res.json(snapshot);
    })
  );

  router.post(
    "/vault/:vaultId/fund",
    asyncHandler(async (req, res) => {
      const { amountNgn } = z
        .object({ amountNgn: z.number().min(1000).max(50_000_000) })
        .parse(req.body);
      const snapshot = await service.fundMainVault(
        String(req.params.vaultId),
        amountNgn
      );
      res.json(snapshot);
    })
  );

  // --- Virtual Sub-Cards (Max 10 per account) ---
  router.post(
    "/vault/:vaultId/cards",
    asyncHandler(async (req, res) => {
      const input = CreateSubCardSchema.parse(req.body);
      const snapshot = await service.createSubCard(String(req.params.vaultId), input);
      res.status(201).json(snapshot);
    })
  );

  router.patch(
    "/vault/:vaultId/cards/:cardId/merchants",
    asyncHandler(async (req, res) => {
      const input = UpdateCardMerchantsSchema.parse(req.body);
      const snapshot = await service.updateCardMerchants(
        String(req.params.vaultId),
        String(req.params.cardId),
        input.allowedMerchants
      );
      res.json(snapshot);
    })
  );

  router.patch(
    "/vault/:vaultId/cards/:cardId/activity",
    asyncHandler(async (req, res) => {
      const input = UpdateActivitySchema.parse(req.body);
      const snapshot = await service.updateCardActivity(
        String(req.params.vaultId),
        String(req.params.cardId),
        input.daysInactive,
        input.sessionsLast30d
      );
      res.json(snapshot);
    })
  );

  router.post(
    "/vault/:vaultId/cards/:cardId/freeze",
    asyncHandler(async (req, res) => {
      const { sweepToYield, cancellationMemo } = z
        .object({
          sweepToYield: z.boolean().default(true),
          cancellationMemo: z.string().max(240).optional(),
        })
        .parse(req.body ?? {});
      const result = await service.freezeCardAndOptionalSweep(
        String(req.params.vaultId),
        String(req.params.cardId),
        sweepToYield,
        cancellationMemo
      );
      res.json(result);
    })
  );

  router.post(
    "/vault/:vaultId/cards/:cardId/unfreeze",
    asyncHandler(async (req, res) => {
      const snapshot = await service.unfreezeCard(
        String(req.params.vaultId),
        String(req.params.cardId)
      );
      res.json(snapshot);
    })
  );

  router.delete(
    "/vault/:vaultId/cards/:cardId",
    asyncHandler(async (req, res) => {
      const snapshot = await service.deleteSubCard(
        String(req.params.vaultId),
        String(req.params.cardId)
      );
      res.json(snapshot);
    })
  );

  router.post(
    "/vault/:vaultId/cards/:cardId/simulate-charge",
    asyncHandler(async (req, res) => {
      const input = SimulateChargeSchema.parse(req.body);
      const result = await service.simulateCardCharge(
        String(req.params.vaultId),
        String(req.params.cardId),
        input.merchant,
        input.amountNgn
      );
      res.json(result);
    })
  );

  // The vault middleware above checks the session, ownership and PIN.
  const stellarLedger = new StellarTestnetProvider();
  const walletBalanceProvider: WalletBalanceProvider | undefined =
    typeof service.getTestnetWalletBalance === "function"
      ? async (vaultId: string) => {
          if (typeof service.getTestnetWalletSnapshot === "function") return service.getTestnetWalletSnapshot(vaultId);
          const raw = await service.getTestnetWalletBalance(vaultId).catch(() => null);
          if (raw === null) return null;
          try {
            return { totalStroops: parseNonNegativeXlmToStroops(raw) };
          } catch {
            return null;
          }
        }
      : undefined;
  const projectFinance =
    typeof service.getDatabase === "function"
      ? new ProjectFinanceService(service.getDatabase(), walletBalanceProvider)
      : null;
  const projectSettlement =
    projectFinance && typeof service.getDatabase === "function"
      ? new ProjectSettlementService(service.getDatabase(), projectFinance, stellarLedger)
      : undefined;
  if (auth) {
    router.use("/vault/:vaultId/stellar-allowances", createStellarAllowanceRouter());
    if (projectFinance) router.use("/vault/:vaultId", createProjectFinanceRouter(projectFinance, projectSettlement));
  }

  router.get("/vault/:vaultId/threads", asyncHandler(async (req, res) => {
    if (!auth) return void res.sendStatus(401);
    res.set("Cache-Control", "no-store").json(await service.chatHistory(String(req.params.vaultId)));
  }));
  router.post("/vault/:vaultId/threads", asyncHandler(async (req, res) => {
    if (!auth) return void res.sendStatus(401);
    const body = z.object({
      id: z.string().uuid(),
      messages: z.array(z.object({
        id: z.string().max(100), role: z.enum(["user", "agent"]),
        agentId: z.enum(["cookie","bean","pebble","sun","wobble"]),
        transferId: z.string().regex(/^draft_[a-f0-9]{12}$/).optional(),
        text: z.string().max(32000), timestamp: z.string().max(64)
      })).min(1).max(200)
    }).parse(req.body);
    await service.saveThread(String(req.params.vaultId), body.id, body.messages);
    res.json({saved:true});
  }));
  router.delete("/vault/:vaultId/threads", asyncHandler(async (req, res) => {
    if (!auth) return void res.sendStatus(401);
    await service.clearChatHistory(String(req.params.vaultId));
    res.json({cleared:true});
  }));

  router.post("/vault/:vaultId/chat", asyncHandler(async (req, res) => {
    const user = await auth?.getSessionUser(extractBearerToken(req));
    if (!user) {
      res.status(401).json({ error: "Sign in to message Bob." });
      return;
    }
    if (user.vaultId !== req.params.vaultId) {
      res.status(403).json({ error: "Bob can only read your own vault." });
      return;
    }
    const { message, timezone, selection, threadId, temporaryChat } = z.object({
      threadId: z.string().uuid().optional(),
      message: z.string().trim().min(1).max(MAX_BOB_MESSAGE_LENGTH),
      timezone: z.string().trim().max(80).optional(),
      selection: z.string().max(4096).optional(),
      temporaryChat: z.boolean().optional(),
    }).parse(req.body);
    const question = normalizeBobQuestion(message);
    const isTempChat = Boolean(temporaryChat);
    const effectiveThreadId = isTempChat ? undefined : threadId;
    const balanceQuestion = question.toLowerCase().replace(/[.?!,]+$/g, "").trim();
    if (projectSettlement && (/^(?:analyse|analyze|check|show|list|what is in|what's in|whats in|what does) (?:me )?(?:all (?:of )?)?(?:my |the )?(?:stellar |testnet |connected )*(?:wallets?|wallet assets|wallet balances|wallet holdings|assets|tokens)(?: contain)?$/.test(balanceQuestion) || /^(?:(?:what(?:'s|s| is| are)|show(?: me)?|check|tell me|give me|list) )?(?:my |our |the )?(?:(?:connected|current|stellar|testnet|wallet|crypto|xlm|usdc|token|available) )*(?:balances?|tokens?|holdings|assets)(?: in my wallet)?$|^how (?:much|many)(?: xlm| usdc| tokens| money)? (?:do i have|is in my wallet)(?: in my wallet)?$/.test(balanceQuestion))) {
      const { vault } = await service.getDashboardSnapshot(user.vaultId);
      const address = vault.stellarPublicKey;
      if (!address) return void res.json({ text: "No Stellar Testnet wallet is connected. Open Wallet to connect Freighter.", actions: [] });
      const balance = await projectSettlement.getAccountReserveSnapshot(user.vaultId, address).catch(() => null);
      if (!balance) return void res.json({ text: "I couldn't verify your Stellar Testnet balance. Check the address and try again.", actions: [] });
      const lines = [
        "Stellar Testnet · " + address.slice(0, 5) + "…" + address.slice(-5),
        balance.totalXlm + " XLM total · " + balance.spendableXlm + " XLM spendable",
        ...(balance.assets ?? []).map(a => a.balance + " " + a.code + " (issuer " + a.issuer.slice(0, 5) + "…" + a.issuer.slice(-5) + ")"),
      ];
      return void res.json({ text: lines.join("\n"), actions: [] });
    }
    if (projectFinance) {
      const projectReply = await handleBobProjectIntent({
        projects: projectFinance,
        readWallet: async () => {
          const address = (await service.getDashboardSnapshot(user.vaultId)).vault.stellarPublicKey;
          return projectSettlement && address ? projectSettlement.getAccountReserveSnapshot(user.vaultId, address) : null;
        },
        vaultId: user.vaultId,
        threadId: effectiveThreadId,
        temporaryChat: isTempChat,
        message: question,
      });
      if (projectReply) return void res.json(projectReply);
    }
    const stellarReply = stellarAllowanceReply(question);
    if (stellarReply) return void res.json(stellarReply);
    const tool = isTempChat ? null : await service.bobMoneyTools(user.vaultId, question);
    if (tool) return void res.json(tool);
    const walletReply = await bobWalletReply(user.vaultId, message, selection);
    if (walletReply) {
      const review = walletReply.actions.find(a => a.kind === "review_wallet");
      if (review?.kind === "review_wallet" && review.amountNgn > 0) {
        const impact = quoteImpact(await service.billPlan(user.vaultId), review.amountNgn);
        if (impact) walletReply.text += "\n\n" + impact;
      }
      res.json(walletReply);
      return;
    }
    const snapshot = await service.getDashboardSnapshot(user.vaultId);
    if (effectiveThreadId && isFollowup(question)) {
      const previous = await service.recentBobPrompts(user.vaultId, effectiveThreadId);
      const answer = followup(question, previous, snapshot);
      if (answer) return void res.json(answer);
    }
    const reply = await buildBobReplyAsync(
      message,
      snapshot,
      timezone,
      { name: user.name, email: user.email, createdAt: user.createdAt },
      priceTriggers
    );
    res.json(reply);
  }));

  router.post("/vault/:vaultId/chat/approve", asyncHandler(async (req, res) => {
    const user = await auth?.getSessionUser(extractBearerToken(req));
    if (!user || user.vaultId !== req.params.vaultId) {
      res.status(user ? 403 : 401).json({ error: "Sign in to approve your own wallet operation." });
      return;
    }
    const { token } = z.object({ token: z.string().min(1).max(8192) }).parse(req.body);
    const approval = readWalletApproval<{ type: string; draft: BobWalletDraft; amountNgn: number }>(user.vaultId, token);
    if (approval?.details.type !== "approval") {
      res.status(409).json({ error: "This review expired. Ask Bob to prepare it again." });
      return;
    }
    const { draft, amountNgn } = approval.details;
    const saved = await service.recordBobWalletSimulation(user.vaultId, approval.id, draft, amountNgn);
    if (!saved) {
      res.status(409).json({ error: draft.kind === "buy" && draft.funding ? "Not enough simulated " + draft.funding.symbol + ". Buy it with demo cash first or choose another payment asset." : "There is not enough available balance to approve this operation." });
      return;
    }
    res.json({ snapshot: await service.getDashboardSnapshot(user.vaultId) });
  }));

  // --- Bob Autonomous Cloud Price-Trigger Rules (CoinGecko-Powered) ---
  router.get("/vault/:vaultId/triggers", asyncHandler(async (req, res) => {
    if (!priceTriggers) {
      res.json({ rules: [] });
      return;
    }
    res.json({ rules: await priceTriggers.listRules(String(req.params.vaultId)) });
  }));

  router.post("/vault/:vaultId/triggers", asyncHandler(async (req, res) => {
    if (!priceTriggers) {
      res.status(501).json({ error: "Price triggers not initialized." });
      return;
    }
    const input = z.object({
      side: z.enum(["BUY", "SELL"]),
      assetSymbol: z.string().trim().min(2).max(16),
      direction: z.enum(["BELOW", "ABOVE"]),
      targetPriceUsd: z.number().positive(),
      amountUsd: z.number().positive().max(100_000),
    }).parse(req.body);
    res.status(201).json(await priceTriggers.createRule(String(req.params.vaultId), input));
  }));

  router.post("/vault/:vaultId/triggers/check", asyncHandler(async (req, res) => {
    if (!priceTriggers) {
      res.json({ checked: 0, triggered: [] });
      return;
    }
    res.json(await priceTriggers.evaluateActiveRules(String(req.params.vaultId)));
  }));

  router.delete("/vault/:vaultId/triggers/:ruleId", asyncHandler(async (req, res) => {
    if (!priceTriggers) {
      res.json({ rules: [] });
      return;
    }
    res.json({
      rules: await priceTriggers.cancelRule(String(req.params.vaultId), String(req.params.ruleId)),
    });
  }));

  // --- AI Subscription Guard & Proposal Queue ---
  router.post(
    "/vault/:vaultId/agent/scan",
    asyncHandler(async (req, res) => {
      const result = await service.runAgentScan(String(req.params.vaultId));
      res.json(result);
    })
  );

  router.post(
    "/vault/:vaultId/agent/proposals/:proposalId/approve",
    asyncHandler(async (req, res) => {
      const { cancellationMemo } = z
        .object({ cancellationMemo: z.string().max(240).optional() })
        .parse(req.body ?? {});
      const snapshot = await service.approveProposal(
        String(req.params.vaultId),
        String(req.params.proposalId),
        cancellationMemo
      );
      res.json(snapshot);
    })
  );

  router.post(
    "/vault/:vaultId/agent/proposals/:proposalId/reject",
    asyncHandler(async (req, res) => {
      const snapshot = await service.rejectProposal(
        String(req.params.vaultId),
        String(req.params.proposalId)
      );
      res.json(snapshot);
    })
  );

  // --- Tagged Tasks (Bills, Monthly Salary, JAMB Batch) ---
  router.post(
    "/vault/:vaultId/tasks/parse-batch",
    asyncHandler(async (req, res) => {
      const input = ParseBatchListSchema.parse(req.body);
      const parsed = await service.parseRawBatchList(
        input.rawText,
        input.taskType,
        input.defaultAmountNgn
      );
      res.json(parsed);
    })
  );

  router.post(
    "/vault/:vaultId/tasks",
    asyncHandler(async (req, res) => {
      const input = CreateTaskSchema.parse(req.body);
      const snapshot = await service.createTask(String(req.params.vaultId), input);
      res.status(201).json(snapshot);
    })
  );

  router.post(
    "/vault/:vaultId/tasks/:taskId/run",
    asyncHandler(async (req, res) => {
      const result = await service.triggerTask(
        String(req.params.vaultId),
        String(req.params.taskId)
      );
      res.json(result);
    })
  );

  router.delete(
    "/vault/:vaultId/tasks/:taskId",
    asyncHandler(async (req, res) => {
      const snapshot = await service.deleteTask(
        String(req.params.vaultId),
        String(req.params.taskId)
      );
      res.json(snapshot);
    })
  );

  // --- Turbo Autonomy Agreement & Emergency Kill Switch ---
  router.post(
    "/vault/:vaultId/turbo/sign",
    asyncHandler(async (req, res) => {
      const input = SignTurboAgreementSchema.parse(req.body);
      const snapshot = await service.signTurboAgreement(
        String(req.params.vaultId),
        input
      );
      res.json(snapshot);
    })
  );

  router.post(
    "/vault/:vaultId/turbo/kill-switch",
    asyncHandler(async (req, res) => {
      const snapshot = await service.triggerKillSwitch(
        String(req.params.vaultId)
      );
      const user = await auth?.getSessionUser(extractBearerToken(req));
      if (user) await auth?.sendAccountAlert(user.id, "Turbo Mode disabled", "The emergency kill switch disabled Turbo Mode for your vault.");
      res.json(snapshot);
    })
  );

  // --- Utilities Smartcard / Meter Real-Time Customer Verification ---
  // Uses live VTpass Merchant Verify API when VTPASS_API_KEY + VTPASS_PUBLIC_KEY are configured,
  // and falls back to deterministic Testnet preview verification otherwise.
  router.post(
    "/utilities/verify",
    asyncHandler(async (req, res) => {
      const serviceId = String(req.body?.serviceId ?? "").trim().toLowerCase();
      const billersCode = String(req.body?.billersCode ?? "").replace(/\s+/g, "").trim();

      if (!serviceId || billersCode.length < 8) {
        res.status(400).json({ error: "Enter a valid smartcard or meter number (at least 8 digits)." });
        return;
      }

      const vtApiKey = process.env.VTPASS_API_KEY?.trim();
      const vtSecretKey = process.env.VTPASS_SECRET_KEY?.trim();
      const vtBaseUrl = (process.env.VTPASS_BASE_URL || "https://sandbox.vtpass.com/api").replace(/\/+$/, "");

      if (vtApiKey && vtSecretKey) {
        try {
          const vtServiceMap: Record<string, string> = {
            dstv: "dstv",
            gotv: "gotv",
            ikedc: "ikeja-electric",
            ekedc: "eko-electric",
            aedc: "abuja-electric",
            ibedc: "ibadan-electric",
          };
          const mappedId = vtServiceMap[serviceId] || serviceId;
          const vtRes = await fetch(`${vtBaseUrl}/merchant-verify`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "api-key": vtApiKey,
              "secret-key": vtSecretKey,
            },
            body: JSON.stringify({
              billersCode,
              serviceID: mappedId,
              type: ["ikedc", "ekedc", "aedc", "ibedc"].includes(serviceId) ? "prepaid" : undefined,
            }),
            signal: AbortSignal.timeout(7000),
          });
          if (vtRes.ok) {
            const payload = await vtRes.json() as {
              content?: {
                Customer_Name?: string;
                Current_Bouquet?: string;
                Status?: string;
                Address?: string;
                error?: string;
              };
            };
            if (payload.content?.Customer_Name && !payload.content.error) {
              res.json({
                verified: true,
                source: "vtpass",
                customerName: payload.content.Customer_Name,
                currentPlan: payload.content.Current_Bouquet || payload.content.Address || "Active Account",
                status: payload.content.Status || "ACTIVE",
                billersCode,
              });
              return;
            }
          }
        } catch {
          // Fall through to deterministic Testnet verification
        }
      }

      // Deterministic Testnet preview lookup (honestly labeled as Testnet)
      const digitsOnly = billersCode.replace(/\D/g, "");
      let hash = 0;
      for (let i = 0; i < digitsOnly.length; i++) {
        hash = (hash * 31 + digitsOnly.charCodeAt(i)) >>> 0;
      }

      const sampleNames = [
        "AGHATISE OSAZEE",
        "CHUKWUMA OKAFOR",
        "ADEWALE BABATUNDE",
        "ZAINAB IBRAHIM",
        "TEMITOPE ADEBAYO",
        "IFUNANYA EZE",
        "OMOTAYO OGUNLEYE",
        "SADIYA MUSA",
        "EFOSA IGBINEDION",
        "NGOZI NWOSU",
      ];
      const dstvPlans = ["DStv Compact", "DStv Compact Plus", "DStv Premium", "DStv Confam"];
      const gotvPlans = ["GOtv Max", "GOtv Jolli", "GOtv Supa"];

      const customerName = sampleNames[hash % sampleNames.length];
      const currentPlan =
        serviceId === "dstv"
          ? dstvPlans[hash % dstvPlans.length]
          : serviceId === "gotv"
            ? gotvPlans[hash % gotvPlans.length]
            : `${serviceId.toUpperCase()} Prepaid Meter`;

      res.json({
        verified: true,
        source: "testnet-preview",
        customerName,
        currentPlan,
        status: "ACTIVE",
        billersCode,
      });
    })
  );

  // --- Financial Autopilot, Emergency Mode & Weekly Bob Report ---
  if (automation) {
    router.get("/vault/:vaultId/autopilot", asyncHandler(async (req, res) => {
      res.set("Cache-Control", "private, no-store").json(
        await automation.getAutopilotState(String(req.params.vaultId))
      );
    }));

    router.post("/vault/:vaultId/autopilot/allocations", asyncHandler(async (req, res) => {
      const body = z.object({
        reserveNgn: z.number().min(0).max(500_000_000).optional(),
        allocations: z.array(z.object({
          taskId: z.string().min(1).max(80),
          amountNgn: z.number().min(0).max(500_000_000),
        })).max(50),
      }).parse(req.body);
      const vaultId = String(req.params.vaultId);
      const autopilot = await automation.persistAllocations(vaultId, body);
      res.json({ autopilot, snapshot: await service.getDashboardSnapshot(vaultId) });
    }));

    router.post("/vault/:vaultId/autopilot/apply-plan", asyncHandler(async (req, res) => {
      const vaultId = String(req.params.vaultId);
      const autopilot = await automation.applySavedAutopilotPlan(vaultId);
      res.json({ autopilot, snapshot: await service.getDashboardSnapshot(vaultId) });
    }));

    router.post("/vault/:vaultId/autopilot/authorisations/:taskId", asyncHandler(async (req, res) => {
      const body = z.object({
        maxAmountNgn: z.number().positive().max(500_000_000),
        expiresAt: z.string().datetime(),
      }).parse(req.body);
      const vaultId = String(req.params.vaultId);
      const authorisation = await automation.authoriseTask(vaultId, String(req.params.taskId), body);
      res.status(201).json({ authorisation, snapshot: await service.getDashboardSnapshot(vaultId) });
    }));

    router.delete("/vault/:vaultId/autopilot/authorisations/:taskId", asyncHandler(async (req, res) => {
      const vaultId = String(req.params.vaultId);
      await automation.revokeAuthorisation(vaultId, String(req.params.taskId));
      res.json({ snapshot: await service.getDashboardSnapshot(vaultId) });
    }));

    router.patch("/vault/:vaultId/tasks/:taskId", asyncHandler(async (req, res) => {
      const body = CreateTaskSchema.partial().pick({
        title: true,
        schedule: true,
        recipients: true,
      }).parse(req.body);
      const vaultId = String(req.params.vaultId);
      const result = await automation.updateTaskMaterially(vaultId, String(req.params.taskId), body);
      res.json({ ...result, snapshot: await service.getDashboardSnapshot(vaultId) });
    }));

    router.post("/vault/:vaultId/autopilot/run-due", asyncHandler(async (req, res) => {
      const vaultId = String(req.params.vaultId);
      const outcomes = await automation.runDueBills(vaultId);
      res.json({ outcomes, snapshot: await service.getDashboardSnapshot(vaultId) });
    }));

    router.get("/vault/:vaultId/emergency/preview", asyncHandler(async (req, res) => {
      res.set("Cache-Control", "private, no-store").json(
        await automation.previewEmergencyMode(String(req.params.vaultId))
      );
    }));

    router.post("/vault/:vaultId/emergency/pause", asyncHandler(async (req, res) => {
      const body = z.object({
        taskIds: z.array(z.string().min(1).max(80)).min(1).max(50),
        confirm: z.literal(true),
      }).parse(req.body);
      const vaultId = String(req.params.vaultId);
      const result = await automation.pauseEmergencyBills(vaultId, body);
      res.json({ ...result, snapshot: await service.getDashboardSnapshot(vaultId) });
    }));

    router.post("/vault/:vaultId/emergency/resume", asyncHandler(async (req, res) => {
      const body = z.object({
        taskIds: z.array(z.string().min(1).max(80)).min(1).max(50),
      }).parse(req.body);
      const vaultId = String(req.params.vaultId);
      const result = await automation.resumeEmergencyBills(vaultId, body);
      res.json({ ...result, snapshot: await service.getDashboardSnapshot(vaultId) });
    }));
  }

  if (weeklyReports) {
    router.get("/vault/:vaultId/weekly-report/settings", asyncHandler(async (req, res) => {
      res.set("Cache-Control", "private, no-store").json(
        await weeklyReports.getSettings(String(req.params.vaultId))
      );
    }));

    router.patch("/vault/:vaultId/weekly-report/settings", asyncHandler(async (req, res) => {
      const user = await auth?.getSessionUser(extractBearerToken(req));
      if (!user || user.vaultId !== req.params.vaultId) {
        res.status(user ? 403 : 401).json({ error: "Sign in to update your weekly report preferences." });
        return;
      }
      const body = z.object({
        enabled: z.boolean(),
        timezone: z.string().trim().min(1).max(80).optional(),
        dayOfWeek: z.number().int().min(1).max(7).optional(),
        hourLocal: z.number().int().min(0).max(23).optional(),
      }).parse(req.body);
      const settings = await weeklyReports.updateSettings(user.vaultId, user.id, body);
      res.json({ settings, snapshot: await service.getDashboardSnapshot(user.vaultId) });
    }));

    router.get("/vault/:vaultId/weekly-report", asyncHandler(async (req, res) => {
      const week = typeof req.query.week === "string" ? req.query.week.trim().slice(0, 16) : undefined;
      res.set("Cache-Control", "private, no-store").json(
        await weeklyReports.getPrivateReport(String(req.params.vaultId), week)
      );
    }));

    router.get("/weekly-report/unsubscribe", asyncHandler(async (req, res) => {
      const token = typeof req.query.token === "string" ? req.query.token : "";
      const ok = await weeklyReports.unsubscribeByToken(token);
      res
        .status(ok ? 200 : 400)
        .type("text/html")
        .send(
          ok
            ? "<!doctype html><html lang='en'><body style='font-family:system-ui,sans-serif;padding:32px;max-width:480px;margin:auto'><h1>Unsubscribed</h1><p>Weekly Bob Report emails have been turned off for your PayEven account. You can turn them back on any time in Settings.</p></body></html>"
            : "<!doctype html><html lang='en'><body style='font-family:system-ui,sans-serif;padding:32px;max-width:480px;margin:auto'><h1>Invalid unsubscribe link</h1><p>This unsubscribe link is invalid or expired. Sign in to PayEven Settings to manage weekly reports.</p></body></html>"
        );
    }));
  }

  // External cron / sleeping-API scheduler tick (requires AUTOMATION_CRON_SECRET)
  router.post("/internal/automation/tick", asyncHandler(async (req, res) => {
    const secret = process.env.AUTOMATION_CRON_SECRET?.trim();
    if (!secret || secret.length < 16) {
      res.status(503).json({ error: "Scheduler secret is not configured." });
      return;
    }
    const provided = extractBearerToken(req);
    const a = Buffer.from(provided, "utf8");
    const b = Buffer.from(secret, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ error: "Unauthorized scheduler call." });
      return;
    }
    const autopilotOutcomes = automation ? await automation.runDueBills() : [];
    const reportResults = weeklyReports ? await weeklyReports.runDueReports() : [];
    res.json({ ok: true, autopilotOutcomes, reportResults });
  }));

  // --- Authenticated Receipt Serving (verifies session, PIN, and vault ownership) ---
  router.get("/media/receipts/:filename", asyncHandler(async (req, res) => {
    const rawName = String(req.params.filename || "");
    const safeName = path.basename(rawName);
    if (!/^[a-zA-Z0-9._-]+\.json$/.test(safeName) || safeName !== rawName) {
      res.status(400).json({ error: "Invalid receipt filename." });
      return;
    }

    let requesterVaultId: string | null = null;
    if (auth) {
      const token = extractBearerToken(req);
      const user = await auth.getSessionUser(token);
      if (!user) {
        res.status(401).json({ error: "Sign in to view this receipt." });
        return;
      }
      if (await auth.pinAccess(token, user, true) !== "ready") {
        res.status(423).json({ error: "Unlock your vault with your app PIN." });
        return;
      }
      requesterVaultId = user.vaultId;
    }

    let rawJson: string | null = null;
    let storedVaultId: string | null = null;
    if (storage?.getJsonReceipt) {
      const record = await storage.getJsonReceipt(safeName);
      if (record) {
        rawJson = record.rawJson;
        storedVaultId = record.vaultId;
      }
    }
    if (rawJson === null) {
      const filePath = path.join(receiptsDir, safeName);
      if (fs.existsSync(filePath)) {
        rawJson = fs.readFileSync(filePath, "utf8");
      }
    }
    if (rawJson === null) {
      res.status(404).json({ error: "Receipt not found" });
      return;
    }

    if (requesterVaultId) {
      let parsed: Record<string, unknown> | null = null;
      try {
        const obj = JSON.parse(rawJson);
        if (obj && typeof obj === "object" && !Array.isArray(obj)) {
          parsed = obj as Record<string, unknown>;
        }
      } catch {
        parsed = null;
      }
      const owned = storedVaultId
        ? storedVaultId === requesterVaultId
        : await service.verifyReceiptOwnership(requesterVaultId, safeName, parsed);
      if (!owned) {
        res.status(403).json({ error: "Access denied: you can only view receipts for your own vault." });
        return;
      }
    }

    res.set("Cache-Control", "private, no-store").type("application/json").send(rawJson);
  }));

  return router;
}
