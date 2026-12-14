export const MAX_SUB_CARDS = 10;
export const NGN_PER_XLM = 420; // Display conversion rate for Testnet simulation

const naira = new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  maximumFractionDigits: 0,
});

export function formatNgn(amount: number): string {
  return naira.format(Math.round(amount));
}

export function ngnToXlm(ngn: number): number {
  return Number((ngn / NGN_PER_XLM).toFixed(4));
}

export function stellarExplorerTxUrl(txHash: string | null): string | null {
  if (!txHash) return null;
  return `https://stellar.expert/explorer/testnet/tx/${txHash}`;
}
