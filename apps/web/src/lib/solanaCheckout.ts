import { PublicKey, SystemInstruction, SystemProgram, Transaction, type Connection } from "@solana/web3.js";

export const DEVNET_RPC = "https://api.devnet.solana.com";
export const QUOTE_LIFETIME_MS = 120_000;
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

export async function verifyTransfer(rpc: Pick<Connection, "getTransaction">, signature: string, sender: string, quote: CheckoutQuote) {
  const result = await rpc.getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  if (!result || !result.meta) return null;
  if (result.meta.err) throw new Error("Solana reported that the transfer failed.");
  const message = result.transaction.message;
  if (message.version !== "legacy") throw new Error("The confirmed transfer does not match this checkout.");
  const transaction = Transaction.populate(message);
  const [instruction] = transaction.instructions;
  if (transaction.instructions.length !== 1 || !instruction?.programId.equals(SystemProgram.programId)) {
    throw new Error("The confirmed transfer does not match this checkout.");
  }
  const transfer = SystemInstruction.decodeTransfer(instruction);
  if (transfer.fromPubkey.toBase58() !== sender ||
      transfer.toPubkey.toBase58() !== quote.recipient || transfer.lamports !== BigInt(quote.lamports)) {
    throw new Error("The confirmed transfer does not match the quoted sender, recipient and amount.");
  }
  return { slot: result.slot, lamports: Number(transfer.lamports), fee: result.meta.fee };
}
