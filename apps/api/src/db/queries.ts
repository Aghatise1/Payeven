import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync } from "node:fs";
import type { SQLInputValue } from "node:sqlite";
import pg from "pg";
import type { DatabaseSync } from "node:sqlite";

type Row = Record<string, unknown>;
type Result = { rows: Row[]; changes: number };
type Query = (sql: string, params: SQLInputValue[], returnsRows: boolean) => Promise<Result>;

export class DatabaseQueries {
  constructor(
    private readonly query: Query,
    readonly transaction: <T>(action: () => Promise<T>) => Promise<T>,
    readonly engine: "sqlite" | "postgres" = "sqlite",
  ) {}

  async lockRow(table: "users" | "vaults", id: string): Promise<void> {
    await this.prepare("SELECT id FROM " + table + " WHERE id = ?" + (this.engine === "postgres" ? " FOR UPDATE" : "")).get(id);
  }

  prepare(sql: string) {
    return {
      get: async (...params: SQLInputValue[]) => (await this.query(sql, params, true)).rows[0],
      all: async (...params: SQLInputValue[]) => (await this.query(sql, params, true)).rows,
      run: async (...params: SQLInputValue[]) => ({ changes: (await this.query(sql, params, false)).changes }),
    };
  }
}

export function sqliteQueries(db: DatabaseSync): DatabaseQueries {
  const transactionContext = new AsyncLocalStorage<boolean>();
  let pending = Promise.resolve();
  function enqueue<T>(action: () => Promise<T>): Promise<T> {
    const result = pending.then(action);
    pending = result.then(() => {}, () => {});
    return result;
  }
  const query: Query = async (sql, params, returnsRows) => {
    const execute = async () => {
      const statement = db.prepare(sql);
      return returnsRows
        ? { rows: statement.all(...params), changes: 0 }
        : { rows: [], changes: Number(statement.run(...params).changes) };
    };
    return transactionContext.getStore() ? execute() : enqueue(execute);
  };
  return new DatabaseQueries(query, (action) => enqueue(() => transactionContext.run(true, async () => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = await action();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  })));
}

export async function connectPostgres(connectionString: string, schemaSql: string | null) {
  const url = new URL(connectionString);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!["postgres:", "postgresql:"].includes(url.protocol)) throw new Error("Invalid PayEven database protocol.");
  for (const name of ["sslmode", "sslcert", "sslkey", "sslrootcert", "uselibpqcompat", "ssl"]) {
    if (url.searchParams.has(name)) throw new Error("Remove SSL overrides from the PayEven database URL.");
  }
  const supabase = url.hostname.endsWith(".pooler.supabase.com") || url.hostname.endsWith(".supabase.co");
  // Trust Supabase's published database CA and retain hostname verification.
  const ca = supabase ? readFileSync(new URL("../../certs/supabase-prod-ca-2021.crt", import.meta.url), "utf8") : undefined;
  const pool = new pg.Pool({
    connectionString,
    ...(local ? {} : { ssl: { rejectUnauthorized: true, ca } }),
    max: 4,
    connectionTimeoutMillis: 10_000,
    types: {
      getTypeParser: (oid, format) => oid === 20
        ? (value: string) => {
            const parsed = Number(value);
            if (!Number.isSafeInteger(parsed)) throw new Error("Database integer is outside the supported range.");
            return parsed;
          }
        : pg.types.getTypeParser(oid, format),
    },
  });
  pool.on("error", () => console.error("[PayEven] An idle PostgreSQL connection was closed."));
  const context = new AsyncLocalStorage<pg.PoolClient>();
  async function transaction<T>(action: () => Promise<T>, initialise = false): Promise<T> {
    const client = await pool.connect();
    let broken = false;
    try {
      await client.query("BEGIN");
      if (initialise) {
        await client.query("SELECT pg_advisory_xact_lock(785375492)");
        await client.query("CREATE SCHEMA IF NOT EXISTS payeven_stellar_2026");
        await client.query("REVOKE ALL ON SCHEMA payeven_stellar_2026 FROM PUBLIC");
      }
      // Preserve the round-trip representation of wallet and ledger amounts.
      await client.query("SET LOCAL search_path = payeven_stellar_2026, pg_catalog; SET LOCAL extra_float_digits = 3");
      const result = await context.run(client, action);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        broken = true;
      }
      throw error;
    } finally {
      client.release(broken);
    }
  }
  const query: Query = async (sql, params) => {
    let index = 0;
    const bound = sql.replace(/\?/g, () => "$" + ++index);
    const execute = async () => {
      const result = await context.getStore()!.query(bound, [...params]);
      return { rows: result.rows, changes: result.rowCount ?? 0 };
    };
    return context.getStore() ? execute() : transaction(execute);
  };
  try {
    if (schemaSql) {
      await transaction(async () => { await context.getStore()!.query(schemaSql); }, true);
    } else {
      await transaction(async () => {
        await context.getStore()!.query("SELECT id FROM payeven_stellar_2026.vaults LIMIT 0");
      });
    }
  } catch (error) {
    await pool.end();
    throw error;
  }
  return { queries: new DatabaseQueries(query, transaction, "postgres"), close: () => pool.end() };
}
