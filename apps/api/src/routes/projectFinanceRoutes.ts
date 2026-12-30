import { Router, type Request, type Response } from "express";
import { z } from "zod";
import {
  ProjectFinanceConflictError,
  ProjectFinanceNotFoundError,
  ProjectFinanceService,
} from "../services/projectFinanceService.js";
import type { ProjectSettlementService } from "../services/projectSettlementService.js";

const recipientSchema = z
  .object({
    collaboratorId: z.string().nullable().optional(),
    name: z.string().trim().min(1).max(60),
    stellarAddress: z.string().trim().min(56).max(56),
    amountXlm: z.string().trim().min(1).max(40),
  })
  .strict();

export function createProjectFinanceRouter(
  projects: ProjectFinanceService,
  settlement?: ProjectSettlementService
): Router {
  const router = Router({ mergeParams: true });
  const handle =
    (fn: (req: Request, res: Response) => Promise<unknown>) =>
    (req: Request, res: Response) => {
      res.set("Cache-Control", "no-store");
      void fn(req, res).catch((cause: unknown) => {
        if (res.headersSent) return;
        const message =
          cause instanceof z.ZodError
            ? "Invalid project finance request."
            : cause instanceof Error
              ? cause.message
              : "Project finance request failed.";
        const status =
          cause instanceof ProjectFinanceConflictError
            ? 409
            : cause instanceof ProjectFinanceNotFoundError || /not found/i.test(message)
              ? 404
              : 400;
        res.status(status).json({ error: message.slice(0, 240) });
      });
    };

  router.get(
    "/projects",
    handle(async (req, res) => {
      const vaultId = String(req.params.vaultId);
      res.json({ projects: await projects.listProjects(vaultId) });
    })
  );

  router.post(
    "/projects",
    handle(async (req, res) => {
      const vaultId = String(req.params.vaultId);
      const body = z
        .object({
          name: z.string().trim().min(1).max(80),
          clientName: z.string().trim().max(80).nullable().optional(),
          notes: z.string().trim().max(240).nullable().optional(),
        })
        .strict()
        .parse(req.body);
      res.status(201).json({ project: await projects.createProject(vaultId, body) });
    })
  );

  router.get(
    "/projects/:projectId/collaborators",
    handle(async (req, res) => {
      const vaultId = String(req.params.vaultId);
      res.json({ collaborators: await projects.listCollaborators(vaultId, String(req.params.projectId)) });
    })
  );

  router.post(
    "/projects/:projectId/collaborators",
    handle(async (req, res) => {
      const vaultId = String(req.params.vaultId);
      const body = z
        .object({
          name: z.string().trim().min(1).max(60),
          role: z.string().trim().max(60).nullable().optional(),
          stellarAddress: z.string().trim().min(56).max(56),
        })
        .strict()
        .parse(req.body);
      res.status(201).json({
        collaborator: await projects.addCollaborator(vaultId, String(req.params.projectId), body),
      });
    })
  );

  router.post(
    "/projects/:projectId/collaborators/:collaboratorId/confirm",
    handle(async (req, res) => {
      const vaultId = String(req.params.vaultId);
      const body = z
        .object({
          stellarAddress: z.string().trim().min(56).max(56),
        })
        .strict()
        .parse(req.body);
      res.json({
        collaborator: await projects.confirmCollaborator(
          vaultId,
          String(req.params.projectId),
          String(req.params.collaboratorId),
          body.stellarAddress
        ),
      });
    })
  );

  router.patch(
    "/projects/:projectId/collaborators/:collaboratorId",
    handle(async (req, res) => {
      const vaultId = String(req.params.vaultId);
      const body = z
        .object({
          stellarAddress: z.string().trim().min(56).max(56),
        })
        .strict()
        .parse(req.body);
      res.json(
        await projects.updateCollaboratorAddress(
          vaultId,
          String(req.params.projectId),
          String(req.params.collaboratorId),
          body.stellarAddress
        )
      );
    })
  );

  router.post(
    "/projects/:projectId/allocations",
    handle(async (req, res) => {
      const vaultId = String(req.params.vaultId);
      const body = z
        .object({
          kind: z.enum(["INCOME_ALLOCATION", "SAVINGS_RESERVE", "SAVINGS_DRAFT", "PAYOUT_DEDUCTION"]),
          amountXlm: z.string().trim().min(1).max(40),
          note: z.string().trim().max(240).optional(),
          idempotencyKey: z.string().trim().max(120).optional(),
        })
        .strict()
        .parse(req.body);
      res.status(201).json(await projects.recordAllocation(vaultId, String(req.params.projectId), body));
    })
  );

  router.get(
    "/projects/:projectId/allocations",
    handle(async (req, res) => {
      const vaultId = String(req.params.vaultId);
      res.json({ allocations: await projects.listAllocations(vaultId, String(req.params.projectId)) });
    })
  );

  router.get(
    "/payout-drafts",
    handle(async (req, res) => {
      const vaultId = String(req.params.vaultId);
      const projectId = typeof req.query.projectId === "string" ? req.query.projectId : undefined;
      res.json({ drafts: await projects.listPayoutDrafts(vaultId, projectId) });
    })
  );

  router.get(
    "/payout-drafts/:draftId",
    handle(async (req, res) => {
      const vaultId = String(req.params.vaultId);
      const draft = await projects.getPayoutDraft(vaultId, String(req.params.draftId));
      if (!draft) {
        res.status(404).json({ error: "Payout draft not found." });
        return;
      }
      res.json({ draft });
    })
  );

  // Strict schema: client-controlled spendable overrides are forbidden.
  router.post(
    "/payout-drafts",
    handle(async (req, res) => {
      const vaultId = String(req.params.vaultId);
      const body = z
        .object({
          projectId: z.string().min(1),
          threadId: z.string().nullable().optional(),
          asset: z.string().optional(),
          recipients: z.array(recipientSchema).min(1).max(100),
        })
        .strict()
        .parse(req.body);
      res.status(201).json({ draft: await projects.createPayoutDraft(vaultId, body) });
    })
  );

  // Strict schema: expectedVersion is mandatory; client balance overrides are forbidden.
  router.patch(
    "/payout-drafts/:draftId",
    handle(async (req, res) => {
      const vaultId = String(req.params.vaultId);
      const body = z
        .object({
          expectedVersion: z.number().int().positive(),
          recipients: z.array(recipientSchema).min(1).max(100),
        })
        .strict()
        .parse(req.body);
      res.json({ draft: await projects.updatePayoutDraft(vaultId, String(req.params.draftId), body) });
    })
  );

  // Strict schema: expectedVersion (or version alias) is mandatory.
  router.post(
    "/payout-drafts/:draftId/approve",
    handle(async (req, res) => {
      const vaultId = String(req.params.vaultId);
      const body = z
        .object({
          expectedVersion: z.number().int().positive().optional(),
          version: z.number().int().positive().optional(),
        })
        .strict()
        .refine((v) => v.expectedVersion !== undefined || v.version !== undefined, {
          message: "expectedVersion is required to approve a payout draft.",
        })
        .parse(req.body ?? {});
      const expectedVersion = body.expectedVersion ?? body.version!;
      res.json({
        draft: await projects.approvePayoutDraft(vaultId, String(req.params.draftId), expectedVersion),
      });
    })
  );

  router.post(
    "/payout-drafts/:draftId/cancel",
    handle(async (req, res) => {
      const vaultId = String(req.params.vaultId);
      res.json({ draft: await projects.cancelPayoutDraft(vaultId, String(req.params.draftId)) });
    })
  );

  router.get(
    "/preferences",
    handle(async (req, res) => {
      const vaultId = String(req.params.vaultId);
      const projectId = typeof req.query.projectId === "string" ? req.query.projectId : undefined;
      res.json({ preferences: await projects.listPreferences(vaultId, projectId) });
    })
  );

  if (settlement) {
    router.get(
      "/stellar-account-snapshot",
      handle(async (req, res) => {
        const vaultId = String(req.params.vaultId);
        const publicKey = typeof req.query.publicKey === "string" ? req.query.publicKey.trim() : "";
        if (!publicKey) {
          res.status(400).json({ error: "publicKey query parameter is required." });
          return;
        }
        const snapshot = await settlement.getAccountReserveSnapshot(vaultId, publicKey);
        res.json({ snapshot });
      })
    );

    router.get(
      "/payout-attempts",
      handle(async (req, res) => {
        const vaultId = String(req.params.vaultId);
        const projectId = typeof req.query.projectId === "string" ? req.query.projectId : undefined;
        res.json({ attempts: await settlement.listPayoutAttempts(vaultId, projectId) });
      })
    );

    router.post(
      "/payout-drafts/:draftId/prepare-tx",
      handle(async (req, res) => {
        const vaultId = String(req.params.vaultId);
        const body = z
          .object({
            expectedVersion: z.number().int().positive(),
            sourceAccount: z.string().trim().min(56).max(56),
          })
          .strict()
          .parse(req.body);
        res.status(201).json(
          await settlement.preparePayoutTransaction(vaultId, String(req.params.draftId), body)
        );
      })
    );

    router.post(
      "/payout-attempts/:attemptId/submit",
      handle(async (req, res) => {
        const vaultId = String(req.params.vaultId);
        const body = z
          .object({
            signedXdr: z.string().trim().min(20).max(65536),
          })
          .strict()
          .parse(req.body);
        res.json({
          attempt: await settlement.submitSignedPayoutTransaction(
            vaultId,
            String(req.params.attemptId),
            body.signedXdr
          ),
        });
      })
    );

    router.post(
      "/payout-attempts/:attemptId/reconcile",
      handle(async (req, res) => {
        const vaultId = String(req.params.vaultId);
        res.json({
          attempt: await settlement.reconcilePayoutAttempt(vaultId, String(req.params.attemptId)),
        });
      })
    );

    router.post(
      "/payout-attempts/:attemptId/reject",
      handle(async (req, res) => {
        const vaultId = String(req.params.vaultId);
        const body = z
          .object({
            reason: z.string().trim().max(240).optional(),
          })
          .strict()
          .parse(req.body ?? {});
        res.json({
          attempt: await settlement.markAttemptRejected(vaultId, String(req.params.attemptId), body.reason),
        });
      })
    );

    router.get(
      "/invoices",
      handle(async (req, res) => {
        const vaultId = String(req.params.vaultId);
        const projectId = typeof req.query.projectId === "string" ? req.query.projectId : undefined;
        res.json({ invoices: await settlement.listInvoices(vaultId, projectId) });
      })
    );

    router.post(
      "/projects/:projectId/invoices",
      handle(async (req, res) => {
        const vaultId = String(req.params.vaultId);
        const body = z
          .object({
            destinationAddress: z.string().trim().min(56).max(56),
            amountXlm: z.string().trim().min(1).max(40),
            clientLabel: z.string().trim().max(80).nullable().optional(),
            description: z.string().trim().max(200).nullable().optional(),
          })
          .strict()
          .parse(req.body);
        res.status(201).json({
          invoice: await settlement.createInvoice(vaultId, String(req.params.projectId), body),
        });
      })
    );

    router.post(
      "/invoices/:invoiceId/reconcile",
      handle(async (req, res) => {
        const vaultId = String(req.params.vaultId);
        res.json(await settlement.reconcileInvoicePayments(vaultId, String(req.params.invoiceId)));
      })
    );
  }

  return router;
}
