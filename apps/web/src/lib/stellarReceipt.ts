export interface ParsedStellarReceipt {
  status: "confirmed" | "pending" | "failed";
  title: string;
  totalAmount: string;
  asset: "XLM" | "USDC";
  isSwap: boolean;
  swapSummary?: string;
  recipients: Array<{ address: string; role?: string; amount?: string }>;
  txHash: string;
}

function formatCleanAmount(raw: string): string {
  const cleaned = raw.trim().replace(/,/g, "");
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return raw;
  const [whole, frac] = cleaned.split(".");
  const formattedWhole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  if (!frac) return formattedWhole;
  const trimmedFrac = frac.replace(/0+$/, "");
  return trimmedFrac ? `${formattedWhole}.${trimmedFrac}` : formattedWhole;
}

export function parseStellarReceiptMessage(text: string): ParsedStellarReceipt | null {
  const txMatch = /Transaction:\s*([0-9a-f]{64})/i.exec(text);
  if (!txMatch) return null;
  const txHash = txMatch[1];

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const first = lines[0] ?? "";

  let status: "confirmed" | "pending" | "failed" = "pending";
  if (/^(?:Confirmed on Stellar Testnet|Swapped\b)/i.test(first)) status = "confirmed";
  else if (/failed/i.test(first)) status = "failed";

  // Inline Ask First receipts store the result after the wallet name.
  // Parse these before the generic "10 XLM to ..." transfer pattern.
  const reviewed = /^(\d+(?:\.\d+)?) (XLM|USDC) to (USDC|XLM) swap on (Freighter|PayEven) Testnet: (confirmed|failed|unknown|pending)\.\s*Transaction: [0-9a-f]{64}$/i.exec(first);
  if (reviewed) {
    const recorded=reviewed[5].toLowerCase();
    status=recorded==="confirmed"?"confirmed":recorded==="failed"?"failed":"pending";
  }
  // Swap receipt format
  const swapMatch = /^(Swapped|Swap failed|Waiting for Stellar to confirm)\s+(.+?)\s+on Stellar Testnet/i.exec(first);
  if (reviewed || swapMatch || /Swapped\s+\d/i.test(first)) {
    const amtMatch = /(\d+(?:\.\d+)?)\s*(XLM|USDC)/i.exec(first);
    return {
      status,
      title:
        status === "confirmed"
          ? "Swap confirmed on Stellar Testnet"
          : status === "failed"
            ? "Swap failed on Stellar Testnet"
            : "Swap pending confirmation",
      totalAmount: amtMatch ? formatCleanAmount(amtMatch[1]) : "",
      asset: (amtMatch?.[2]?.toUpperCase() as "XLM" | "USDC") || "XLM",
      isSwap: true,
      swapSummary: reviewed ? reviewed[1]+" "+reviewed[2]+" to "+reviewed[3]+" via "+reviewed[4] : first,
      recipients: [],
      txHash,
    };
  }

  // Transfer receipt format
  const amtLine = lines.find((l) => /^\d+(?:,\d{3})*(?:\.\d+)?\s+(XLM|USDC)\s+to\b/i.test(l));
  if (!amtLine) return null;
  const amtMatch = /^(\d+(?:,\d{3})*(?:\.\d+)?)\s+(XLM|USDC)\s+to\s+(.+)$/i.exec(amtLine);
  if (!amtMatch) return null;

  const totalAmount = formatCleanAmount(amtMatch[1]);
  const asset = amtMatch[2].toUpperCase() as "XLM" | "USDC";
  const tail = amtMatch[3].trim();
  const project = lines.find(l=>l.startsWith("Project: "))?.slice(9);

  const recipients: Array<{ address: string; role?: string; amount?: string }> = [];
  if (/^G[A-Z2-7]{55}$/.test(tail)) {
    recipients.push({ address: tail, amount: totalAmount });
  } else {
    for (const line of lines) {
      const bullet = /^[•\-*]\s*(G[A-Z2-7]{55})(?:\s*[·:—-]\s*(\d+(?:\.\d+)?)\s*(?:XLM|USDC)?)?(?: \| ([a-z][a-z0-9 '\u2019-]{0,59}))?$/i.exec(line);
      if (bullet) {
        recipients.push({
          address: bullet[1],
          role: bullet[3],
          amount: bullet[2] ? formatCleanAmount(bullet[2]) : undefined,
        });
      }
    }
  }

  // If equal batch without per-line amounts, derive clean per-recipient amount
  if (recipients.length > 1 && recipients.every((r) => !r.amount)) {
    const rawTotal = Number(amtMatch[1].replace(/,/g, ""));
    if (Number.isFinite(rawTotal) && rawTotal > 0) {
      const per = formatCleanAmount((rawTotal / recipients.length).toFixed(7));
      for (const r of recipients) r.amount = per;
    }
  }

  return {
    status,
    title:
      status === "confirmed"
        ? (project ? project+" \u00b7 Confirmed on Stellar Testnet" : "Confirmed on Stellar Testnet")
        : status === "failed"
          ? "Stellar Testnet payment failed"
          : "Pending confirmation",
    totalAmount,
    asset,
    isSwap: false,
    recipients,
    txHash,
  };
}
