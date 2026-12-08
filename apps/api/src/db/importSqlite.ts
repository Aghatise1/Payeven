import "dotenv/config";
import { DatabaseSync } from "node:sqlite";
import type { SQLInputValue } from "node:sqlite";
import { PayFairDatabase } from "./database.js";

// Parent rows precede referencing rows, and every runtime table is copied.
class ImportValidationError extends Error {}

const tables = [
  "vaults", "sub_cards", "agent_tasks", "agent_proposals", "ledger_transactions",
  "users", "sessions", "auth_email_codes", "wallet_chains", "price_trigger_rules",
] as const;

async function importSnapshot(filename: string, databaseUrl: string) {
  const source = new DatabaseSync(filename, { readOnly: true });
  try {
    source.exec("BEGIN");
    if (source.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok" ||
        source.prepare("PRAGMA foreign_key_check").all().length > 0) {
      throw new ImportValidationError("The SQLite snapshot failed integrity checks.");
    }
    const target = await PayFairDatabase.postgres(databaseUrl);
    try {
      return await target.db.transaction(async () => {
        // Protect the empty-target check and transfer from concurrent API writes.
        await target.db.prepare("LOCK TABLE " + tables.join(", ") + " IN EXCLUSIVE MODE").run();
        for (const table of tables) {
          if (await target.db.prepare("SELECT 1 FROM " + table + " LIMIT 1").get()) {
            throw new ImportValidationError("The target already contains application records. Import rolled back.");
          }
        }
        const counts: Record<string, number> = {};
        for (const table of tables) {
          const columns = source.prepare("PRAGMA table_info(" + table + ")").all().map(({ name }) => String(name));
          // Verification challenges were added after the first SQLite releases.
          if (table === "auth_email_codes" && columns.length === 0) {
            counts[table] = 0;
            continue;
          }
          if (columns.length === 0 || columns.some((name) => !/^[a-z][a-z0-9_]*$/.test(name))) {
            throw new ImportValidationError("Unexpected columns in " + table + ".");
          }
          const keys = table === "sessions" ? ["token"] : table === "auth_email_codes" ? ["email", "purpose"] : ["id"];
          const query = "SELECT " + columns.join(", ") + " FROM " + table;
          const select = target.db.prepare(query + " WHERE " + keys.map((name) => name + " = ?").join(" AND "));
          const insert = target.db.prepare(
            "INSERT INTO " + table + " (" + columns.join(", ") + ") VALUES (" + columns.map(() => "?").join(", ") + ")",
          );
          let count = 0;
          for (const row of source.prepare(query).iterate()) {
            await insert.run(...columns.map((name) => row[name] as SQLInputValue));
            const copied = await select.get(...keys.map((name) => row[name] as SQLInputValue));
            if (!copied || columns.some((name) => copied[name] !== row[name])) {
              throw new ImportValidationError("Record comparison failed for " + table + ".");
            }
            count++;
          }
          const saved = await target.db.prepare("SELECT count(*) AS total FROM " + table).get();
          if (saved?.total !== count) throw new ImportValidationError("Record count mismatch for " + table + ".");
          counts[table] = count;
        }
        return counts;
      });
    } finally {
      await target.close();
    }
  } finally {
    source.close();
  }
}

const filename = process.argv[2];
const databaseUrl = process.env.PAYEVEN_DATABASE_URL?.trim();
if (!filename || !databaseUrl) {
  console.error("Supply the verified SQLite snapshot path and set the server-only PAYEVEN_DATABASE_URL.");
  process.exitCode = 1;
} else {
  try {
    const counts = await importSnapshot(filename, databaseUrl);
    console.log("Import committed. Verified row counts:", counts);
  } catch (error) {
    // Driver errors may contain sensitive row data or connection metadata.
    const code = (error as { code?: unknown }).code;
    console.error(error instanceof ImportValidationError ? error.message : "Import failed. Check database connectivity and schema.", typeof code === "string" && /^[A-Z0-9]{5}$/.test(code) ? code : "");
    process.exitCode = 1;
  }
}
