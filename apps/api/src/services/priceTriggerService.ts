import type { PayFairDatabase } from "../db/database.js";
import { lookupCoinGeckoToken } from "./coingeckoService.js";
import { sendSecurityAlertEmail } from "./emailService.js";

export interface PriceTriggerRule {
  id: string;
  vaultId: string;
  side: "BUY" | "SELL" | "ALERT";
  assetSymbol: string;
  direction: "BELOW" | "ABOVE";
  targetPriceUsd: number;
  amountUsd: number;
  status: "ACTIVE" | "TRIGGERED" | "CANCELLED";
  lastCheckedPriceUsd: number | null;
  lastCheckedAt: string | null;
  triggeredAt: string | null;
  createdAt: string;
}

interface RuleRow {
  id: string;
  vault_id: string;
  side: "BUY" | "SELL" | "ALERT";
  asset_symbol: string;
  direction: "BELOW" | "ABOVE";
  target_price_usd: number;
  amount_usd: number;
  status: "ACTIVE" | "TRIGGERED" | "CANCELLED";
  last_checked_price_usd: number | null;
  last_checked_at: string | null;
  triggered_at: string | null;
  created_at: string;
}

function mapRow(r: RuleRow): PriceTriggerRule {
  return {
    id: r.id,
    vaultId: r.vault_id,
    side: r.side,
    assetSymbol: r.asset_symbol,
    direction: r.direction,
    targetPriceUsd: r.target_price_usd,
    amountUsd: r.amount_usd,
    status: r.status,
    lastCheckedPriceUsd: r.last_checked_price_usd,
    lastCheckedAt: r.last_checked_at,
    triggeredAt: r.triggered_at,
    createdAt: r.created_at,
  };
}

export class PriceTriggerService {
  constructor(private readonly db: PayFairDatabase) {}

  public async listRules(vaultId: string): Promise<PriceTriggerRule[]> {
    const rows = await this.db.db
      .prepare(
        "SELECT * FROM price_trigger_rules WHERE vault_id = ? AND status != 'CANCELLED' ORDER BY created_at DESC"
      )
      .all(vaultId) as unknown as RuleRow[];
    return rows.map(mapRow);
  }

  public async createRule(
    vaultId: string,
    input: {
      side: "BUY" | "SELL" | "ALERT";
      assetSymbol: string;
      direction: "BELOW" | "ABOVE";
      targetPriceUsd: number;
      amountUsd: number;
    }
  ): Promise<{ rule: PriceTriggerRule; livePriceUsd: number | null; attribution: string | null }> {
    const id = this.db.generateId("trg");
    const now = new Date().toISOString();
    const symbol = input.assetSymbol.trim().toUpperCase();

    const intel = await lookupCoinGeckoToken(symbol);
    const livePrice = intel.priceUsd;
    const hitNow =
      livePrice !== null &&
      ((input.direction === "BELOW" && livePrice <= input.targetPriceUsd) ||
        (input.direction === "ABOVE" && livePrice >= input.targetPriceUsd));

    const status = hitNow ? "TRIGGERED" : "ACTIVE";
    const triggeredAt = hitNow ? now : null;

    await this.db.db
      .prepare(
        `INSERT INTO price_trigger_rules (
          id, vault_id, side, asset_symbol, direction, target_price_usd,
          amount_usd, status, last_checked_price_usd, last_checked_at,
          triggered_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        vaultId,
        input.side,
        symbol,
        input.direction,
        input.targetPriceUsd,
        input.amountUsd,
        status,
        livePrice,
        now,
        triggeredAt,
        now
      );

    const row = await this.db.db
      .prepare("SELECT * FROM price_trigger_rules WHERE id = ?")
      .get(id) as unknown as RuleRow;
    return { rule: mapRow(row), livePriceUsd: livePrice, attribution: livePrice === null ? null : intel.attribution };
  }

  public async cancelRule(vaultId: string, ruleId: string): Promise<PriceTriggerRule[]> {
    await this.db.db
      .prepare(
        "UPDATE price_trigger_rules SET status = 'CANCELLED' WHERE id = ? AND vault_id = ?"
      )
      .run(ruleId, vaultId);
    return await this.listRules(vaultId);
  }

  /**
   * Evaluates all ACTIVE price triggers (for a specific vault or across all vaults in cloud background loop)
   * against live CoinGecko mainnet prices.
   */
  public async evaluateActiveRules(vaultId?: string): Promise<{
    checked: number;
    triggered: PriceTriggerRule[];
  }> {
    const rows = (
      vaultId
        ? await this.db.db
            .prepare(
              "SELECT * FROM price_trigger_rules WHERE vault_id = ? AND status = 'ACTIVE'"
            )
            .all(vaultId)
        : await this.db.db
            .prepare("SELECT * FROM price_trigger_rules WHERE status = 'ACTIVE'")
            .all()
    ) as unknown as RuleRow[];

    if (rows.length === 0) return { checked: 0, triggered: [] };

    const symbols = [...new Set(rows.map((r) => r.asset_symbol))];
    const prices = new Map<string, number>();
    await Promise.all(
      symbols.map(async (sym) => {
        const intel = await lookupCoinGeckoToken(sym);
        if (intel.priceUsd !== null) prices.set(sym, intel.priceUsd);
      })
    );

    const now = new Date().toISOString();
    const triggered: PriceTriggerRule[] = [];

    for (const r of rows) {
      const live = prices.get(r.asset_symbol);
      if (live === undefined) continue;
      const isHit =
        (r.direction === "BELOW" && live <= r.target_price_usd) ||
        (r.direction === "ABOVE" && live >= r.target_price_usd);

      if (isHit) {
        const changed = await this.db.db
          .prepare(
            "UPDATE price_trigger_rules SET status = 'TRIGGERED', last_checked_price_usd = ?, last_checked_at = ?, triggered_at = ? WHERE id = ? AND status = 'ACTIVE'"
          )
          .run(live, now, now, r.id);
        if (!changed.changes) continue;
        const recipient = await this.db.db.prepare(
          "SELECT email, name FROM users WHERE vault_id = ? AND email_verified_at IS NOT NULL"
        ).get(r.vault_id) as { email: string; name: string } | undefined;
        if (recipient) void sendSecurityAlertEmail(
          recipient.email, recipient.name, "Crypto price target reached",
          `${r.asset_symbol} reached ${live} USD. Your target was ${r.target_price_usd} USD. This alert does not execute a trade.`,
        ).catch(() => {});
        const updated = await this.db.db
          .prepare("SELECT * FROM price_trigger_rules WHERE id = ?")
          .get(r.id) as unknown as RuleRow;
        triggered.push(mapRow(updated));
      } else {
        await this.db.db
          .prepare(
            "UPDATE price_trigger_rules SET last_checked_price_usd = ?, last_checked_at = ? WHERE id = ?"
          )
          .run(live, now, r.id);
      }
    }

    return { checked: rows.length, triggered };
  }
}
