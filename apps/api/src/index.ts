import "dotenv/config";
import { BobProjectJobs } from "./services/bobProjectJobs.js";
import { configuredTestWallet } from "./services/bobTestWallet.js";
import path from "node:path";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { ZodError } from "zod";
import { PayFairDatabase } from "./db/database.js";
import { AIAgentProvider } from "./providers/aiAgent.js";
import { createCardIssuerProvider } from "./providers/cardIssuer.js";
import { StellarTestnetProvider } from "./providers/stellar.js";
import { createStorageProvider } from "./providers/storage.js";
import { createPayFairRouter } from "./routes/payfairRoutes.js";
import { LocalAuthService } from "./services/authService.js";
import { MultiWalletService } from "./services/multiWalletService.js";
import { PayFairService } from "./services/payfairService.js";
import { PriceTriggerService } from "./services/priceTriggerService.js";
import { AutomationService } from "./services/automationService.js";
import { WeeklyReportService } from "./services/weeklyReportService.js";
import {
  migratePlaintextWalletSecrets,
  verifyWalletEncryptionKeyConfiguration,
} from "./services/secretVault.js";

const PORT = Number(process.env.PORT || 4000);
const IS_PROD = process.env.NODE_ENV === "production";
const CORS_ORIGINS = (process.env.CORS_ORIGIN || "http://localhost:3000")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const DATA_DIR = path.resolve(process.cwd(), "data");
const DB_PATH = process.env.SQLITE_DB_PATH || path.join(DATA_DIR, "payfair.db");

function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  if (CORS_ORIGINS.includes(origin)) return true;
  if (
    !IS_PROD &&
    /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/.test(
      origin
    )
  ) {
    return true;
  }
  return false;
}

function createRateLimiter(windowMs: number, maxRequests: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  setInterval(() => {
    const now = Date.now();
    for (const [ip, bucket] of hits) if (bucket.resetAt <= now) hits.delete(ip);
  }, windowMs).unref();
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || "local";
    const now = Date.now();
    const bucket = hits.get(ip);
    if (!bucket || now > bucket.resetAt) {
      hits.set(ip, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    bucket.count += 1;
    if (bucket.count > maxRequests) {
      const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfter));
      res.status(429).json({
        error: "Too many requests. Please wait a moment and try again.",
      });
      return;
    }
    next();
  };
}

export async function createApp(dbPath = DB_PATH) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  // HTTP Security Headers
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (IS_PROD) {
      res.setHeader(
        "Strict-Transport-Security",
        "max-age=63072000; includeSubDomains; preload"
      );
    }
    next();
  });

  app.use(
    cors({
      origin: (origin, cb) => {
        cb(null, isAllowedOrigin(origin));
      },
      credentials: true,
      maxAge: 600, // Cache preflight permission only, never private responses.
    })
  );

  // CSRF Origin Guard for mutating requests
  app.use((req, res, next) => {
    if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
      const origin = req.headers.origin;
      if (origin && !isAllowedOrigin(origin)) {
        res.status(403).json({ error: "Blocked by CSRF origin policy." });
        return;
      }
    }
    next();
  });

  // Rate limiting (stricter on auth & PIN endpoints)
  app.use("/api/auth", createRateLimiter(60_000, 30));
  app.use("/api/vault/:vaultId/chat", createRateLimiter(60_000, 45));
  app.use("/api/market", createRateLimiter(60_000, 60));
  app.use("/api", createRateLimiter(60_000, 200));

  app.use(express.json({ limit: "512kb" }));

  const databaseUrl = process.env.PAYEVEN_DATABASE_URL?.trim();
  if (!databaseUrl && process.env.PAYEVEN_DATABASE_REQUIRED === "true") {
    throw new Error("PAYEVEN_DATABASE_URL is required.");
  }
  const db = databaseUrl ? await PayFairDatabase.postgres(databaseUrl, process.env.PAYEVEN_DATABASE_MANAGE_SCHEMA !== "false") : new PayFairDatabase(dbPath);
  // Fail fast BEFORE modifying any database rows if production encryption key is missing or cannot decrypt existing secrets.
  await verifyWalletEncryptionKeyConfiguration(db);
  if (process.env.PAYEVEN_HOSTED_TESTNET_WALLET === "true") {
    const wallet = configuredTestWallet(db.db);
    if (!wallet) throw new Error("Hosted Testnet wallet requires PostgreSQL, Testnet Horizon and a dedicated 32-byte hex key.");
    await wallet.verifyStoredKeys();
  }

  const cardIssuer = createCardIssuerProvider();
  const stellar = new StellarTestnetProvider();
  const ai = new AIAgentProvider();
  const storage = createStorageProvider(DATA_DIR, db);

  const service = new PayFairService({
    db,
    cardIssuer,
    stellar,
    ai,
    storage,
  });

  const auth = new LocalAuthService(db, service);
  await migratePlaintextWalletSecrets(db);
  await auth.migrateLegacySessions();
  const multiWallet = new MultiWalletService(db, service);
  const priceTriggers = new PriceTriggerService(db);
  const automation = new AutomationService(db, storage);
  const weeklyReports = new WeeklyReportService(db);
  const priceTimer = setInterval(() => {
    void priceTriggers.evaluateActiveRules().catch(() => {});
  }, 60_000).unref();
  const nativeWallet = configuredTestWallet(db.db);
  const jobs = nativeWallet && new BobProjectJobs(db,nativeWallet);
  let polling=false;
  const jobTimer=setInterval(()=>{
    if(!jobs || polling) return;
    polling=true;
    void jobs.tick().catch(()=>console.error("Could not check scheduled Testnet payouts.")).finally(()=>{polling=false;});
  },10000).unref();
  const automationTimer = setInterval(() => {
    void automation.runDueBills().catch(() => {});
    void weeklyReports.runDueReports().catch(() => {});
  }, 15 * 60_000).unref();
  app.use("/api", createPayFairRouter(service, path.join(DATA_DIR, "receipts"), auth, multiWallet, priceTriggers, automation, weeklyReports, storage));

  app.use(
    (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      if (err instanceof ZodError) {
        res.status(400).json({
          error: "Validation failed",
          details: IS_PROD ? undefined : err.flatten(),
        });
        return;
      }
      const message =
        err instanceof Error && !IS_PROD
          ? err.message
          : err instanceof Error && err.message.length < 140 && !/sqlite|sql|syntax/i.test(err.message)
            ? err.message
            : "Request could not be completed.";
      res.status(400).json({ error: message });
    }
  );

  return {
    app,
    service,
    automation,
    weeklyReports,
    close: async () => {
      clearInterval(jobTimer);
      clearInterval(priceTimer);
      clearInterval(automationTimer);
      await db.close();
    },
  };
}

const isDirectRun =
  process.argv[1] &&
  (process.argv[1].endsWith("index.ts") || process.argv[1].endsWith("index.js"));

if (isDirectRun) {
  const { app } = await createApp().catch((err: unknown) => {
    // Do not log credentials, raw SQL, user data or connection strings.
    const code = err && typeof err === "object" && "code" in err ? String(err.code) : "";
    const site = err instanceof Error ? err.stack?.match(/(?:db|services|routes)\/[A-Za-z]+\.js:\d+/g)?.slice(0, 3) : [];
    console.error("[PayEven] Startup diagnostic", /^[A-Z0-9_]{4,30}$/.test(code) ? code : "NO_CODE", site?.join(", "));
    console.error("[PayEven] API startup failed. Check the database configuration and connectivity.");
    process.exit(1);
  });
  app.listen(PORT, () => {
    console.log(`[PayFair API] Listening on http://localhost:${PORT} (Stellar Testnet)`);
  });
}
