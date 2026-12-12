import { ComputeBudgetProgram, PublicKey, SystemInstruction, SystemProgram, Transaction, type Connection } from "@solana/web3.js";

export const DEVNET_RPC = "https://api.devnet.solana.com";
export const QUOTE_LIFETIME_MS = 120_000;
export const MAX_NETWORK_FEE = 100_000;
export const LIGHTHOUSE_PROGRAM = new PublicKey("L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95");
const LAMPORTS_PER_SOL = 1_000_000_000;

export type CheckoutQuote = {
  usd: number;
  rate: number;
  lamports: number;
  recipient: string;
  expiresAt: number;
};

export function createQuote(usdText: string, recipientText: string, rate: number, timestamp: string): CheckoutQuote {
  if (!/^\d+(\.\d{1,2})?$/.test(usdText) || Number(usdText) < 0.01 || Number(usdText) > 1000) {
    throw new Error("Enter a bill amount from $0.01 to $1,000.");
  }
  let recipient: PublicKey;
  try {
    recipient = new PublicKey(recipientText.trim());
    if (!PublicKey.isOnCurve(recipient.toBytes()) || recipient.equals(SystemProgram.programId)) throw new Error();
  } catch {
    throw new Error("Enter a valid Solana wallet address.");
  }
  const usd = Number(usdText);
  const expiresAt = Date.parse(timestamp) + QUOTE_LIFETIME_MS;
  const lamports = Math.round((usd / rate) * LAMPORTS_PER_SOL);
  if (!Number.isFinite(rate) || rate <= 0 || !Number.isSafeInteger(lamports) || lamports <= 0 ||
      !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    throw new Error("A current CoinGecko quote is unavailable. Please try again.");
  }
  return { usd, rate, lamports, recipient: recipient.toBase58(), expiresAt };
}

export function formatSol(lamports: number): string {
  return (lamports / LAMPORTS_PER_SOL).toFixed(9).replace(/0+$/, "").replace(/\.$/, "");
}

export function makeTransfer(quote: CheckoutQuote, sender: PublicKey, blockhash: string): Transaction {
  if (Date.now() >= quote.expiresAt) throw new Error("This quote has expired. Get a fresh quote.");
  const recipient = new PublicKey(quote.recipient);
  if (sender.equals(recipient)) throw new Error("Use a different wallet for the recipient.");
  return new Transaction({ feePayer: sender, recentBlockhash: blockhash }).add(
    SystemProgram.transfer({ fromPubkey: sender, toPubkey: recipient, lamports: quote.lamports }),
  );
}

export function assertQuotedTransfer(transaction: Transaction, sender: string, quote: CheckoutQuote): void {
  const message = transaction.compileMessage();
  const transfers = transaction.instructions.filter(instruction => instruction.programId.equals(SystemProgram.programId));
  // Phantom can append Lighthouse assertions or add instructions to set the compute budget.
  const onlyAllowedPrograms = transaction.instructions.every(instruction =>
    instruction.programId.equals(SystemProgram.programId) ||
    instruction.programId.equals(LIGHTHOUSE_PROGRAM) ||
    (instruction.programId.equals(ComputeBudgetProgram.programId) && instruction.keys.length === 0),
  );
  if (message.header.numRequiredSignatures !== 1 || message.accountKeys[0]?.toBase58() !== sender ||
      transfers.length !== 1 || !onlyAllowedPrograms) {
    throw new Error("The transaction does not match this checkout.");
  }
  const transfer = SystemInstruction.decodeTransfer(transfers[0]);
  if (transfer.fromPubkey.toBase58() !== sender ||
      transfer.toPubkey.toBase58() !== quote.recipient || transfer.lamports !== BigInt(quote.lamports)) {
    throw new Error("The transfer does not match the quoted sender, recipient and amount.");
  }
}

export async function verifyTransfer(rpc: Pick<Connection, "getTransaction">, signature: string, sender: string, quote: CheckoutQuote) {
  const result = await rpc.getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  if (!result || !result.meta) return null;
  if (result.meta.err) throw new Error("Solana reported that the transfer failed.");
  const message = result.transaction.message;
  if (message.version !== "legacy") throw new Error("The confirmed transfer does not match this checkout.");
  assertQuotedTransfer(Transaction.populate(message), sender, quote);
  return { slot: result.slot, lamports: quote.lamports, fee: result.meta.fee };
}
