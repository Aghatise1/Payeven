import "dotenv/config";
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
import { LocalSqliteAuthService } from "./services/authService.js";
import { PayFairService } from "./services/payfairService.js";

const PORT = Number(process.env.PORT || 4000);
const CORS_ORIGIN = process.env.CORS_ORIGIN || "http://localhost:3000";
const DATA_DIR = path.resolve(process.cwd(), "data");
const DB_PATH = process.env.SQLITE_DB_PATH || path.join(DATA_DIR, "payfair.db");

export function createApp(dbPath = DB_PATH) {
  const app = express();
  app.use(
    cors({
      origin: (origin, cb) => {
        if (
          !origin ||
          origin === CORS_ORIGIN ||
          /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/.test(
            origin
          )
        ) {
          cb(null, true);
        } else {
          cb(null, false);
        }
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: "2mb" }));

  const db = new PayFairDatabase(dbPath);
  const cardIssuer = createCardIssuerProvider();
  const stellar = new StellarTestnetProvider();
  const ai = new AIAgentProvider();
  const storage = createStorageProvider(DATA_DIR);

  const service = new PayFairService({
    db,
    cardIssuer,
    stellar,
    ai,
    storage,
  });

  const auth = new LocalSqliteAuthService(db, service);
  app.use("/api", createPayFairRouter(service, path.join(DATA_DIR, "receipts"), auth));

  app.use(
    (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      if (err instanceof ZodError) {
        res.status(400).json({
          error: "Validation failed",
          details: err.flatten(),
        });
        return;
      }
      const message =
        err instanceof Error ? err.message : "Internal server error";
      res.status(400).json({ error: message });
    }
  );

  return { app, service };
}

const isDirectRun =
  process.argv[1] &&
  (process.argv[1].endsWith("index.ts") || process.argv[1].endsWith("index.js"));

if (isDirectRun) {
  const { app } = createApp();
  app.listen(PORT, () => {
    console.log(`[PayFair API] Listening on http://localhost:${PORT} (Stellar Testnet)`);
  });
}
