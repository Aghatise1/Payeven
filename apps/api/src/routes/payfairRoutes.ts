import fs from "node:fs";
import path from "node:path";
import { Router, type NextFunction, type Request, type Response } from "express";
import {
  CreateSubCardSchema,
  CreateTaskSchema,
  LoginSchema,
  ParseBatchListSchema,
  SignTurboAgreementSchema,
  SignUpSchema,
  SimulateChargeSchema,
  UpdateActivitySchema,
} from "@payfair/shared";
import { z } from "zod";
import { MAX_BOB_MESSAGE_LENGTH } from "@payfair/shared";
import { buildBobReply } from "../services/bobChat.js";
import type { AuthRepository } from "../services/authService.js";
import type { PayFairService } from "../services/payfairService.js";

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
  auth?: AuthRepository
): Router {
  const router = Router();

  router.get("/health", (_req, res) => {
    res.json({ ok: true, service: "payeven-api", network: "STELLAR_TESTNET" });
  });

  // --- Local SQLite Authentication (ready to swap to Supabase) ---
  if (auth) {
    router.post(
      "/auth/signup",
      asyncHandler(async (req, res) => {
        const input = SignUpSchema.parse(req.body);
        const session = await auth.signUp(input);
        res.status(201).json(session);
      })
    );

    router.post(
      "/auth/login",
      asyncHandler(async (req, res) => {
        const input = LoginSchema.parse(req.body);
        const session = await auth.login(input);
        res.json(session);
      })
    );

    router.get("/auth/me", (req, res) => {
      const token = extractBearerToken(req);
      const user = auth.getSessionUser(token);
      if (!user) {
        res.status(401).json({ error: "Not signed in" });
        return;
      }
      res.json({ user });
    });

    router.post("/auth/logout", (req, res) => {
      const token = extractBearerToken(req);
      auth.logout(token);
      res.json({ ok: true });
    });
  }

  // --- Vault / Session Bootstrap ---
  router.get(
    "/vault",
    asyncHandler(async (req, res) => {
      const vaultId =
        typeof req.query.vaultId === "string" ? req.query.vaultId : undefined;
      const snapshot = vaultId
        ? service.getDashboardSnapshot(vaultId)
        : await service.getOrCreateDefaultDemoVault();
      res.json(snapshot);
    })
  );

  router.post(
    "/vault/demo",
    asyncHandler(async (req, res) => {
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
      const snapshot = service.createSubCard(String(req.params.vaultId), input);
      res.status(201).json(snapshot);
    })
  );

  router.patch(
    "/vault/:vaultId/cards/:cardId/activity",
    asyncHandler(async (req, res) => {
      const input = UpdateActivitySchema.parse(req.body);
      const snapshot = service.updateCardActivity(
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
      const snapshot = service.unfreezeCard(
        String(req.params.vaultId),
        String(req.params.cardId)
      );
      res.json(snapshot);
    })
  );

  router.delete(
    "/vault/:vaultId/cards/:cardId",
    asyncHandler(async (req, res) => {
      const snapshot = service.deleteSubCard(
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
      const result = service.simulateCardCharge(
        String(req.params.vaultId),
        String(req.params.cardId),
        input.merchant,
        input.amountNgn
      );
      res.json(result);
    })
  );

  router.post("/vault/:vaultId/chat", asyncHandler(async (req, res) => {
    const user = auth?.getSessionUser(extractBearerToken(req));
    if (!user) {
      res.status(401).json({ error: "Sign in to message Bob." });
      return;
    }
    if (user.vaultId !== req.params.vaultId) {
      res.status(403).json({ error: "Bob can only read your own vault." });
      return;
    }
    const { message } = z.object({
      message: z.string().trim().min(1).max(MAX_BOB_MESSAGE_LENGTH),
    }).parse(req.body);
    res.json(buildBobReply(message, service.getDashboardSnapshot(user.vaultId)));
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
      const snapshot = service.rejectProposal(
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
      const snapshot = service.createTask(String(req.params.vaultId), input);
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
      const snapshot = service.deleteTask(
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
      res.json(snapshot);
    })
  );

  // --- Local Storage Receipt Serving (mirrors Cloudinary/R2 URLs) ---
  router.get("/media/receipts/:filename", (req, res) => {
    const safeName = path.basename(String(req.params.filename));
    const filePath = path.join(receiptsDir, safeName);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: "Receipt not found" });
      return;
    }
    res.type("application/json").send(fs.readFileSync(filePath, "utf8"));
  });

  return router;
}
