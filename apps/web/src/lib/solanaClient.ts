import { Connection } from "@solana/web3.js";
import { DEVNET_RPC } from "./solanaCheckout";
export { assertQuotedTransfer, createQuote, makeTransfer, MAX_NETWORK_FEE, verifyTransfer } from "./solanaCheckout";
export const rpc = new Connection(DEVNET_RPC, { commitment: "confirmed", disableRetryOnRateLimit: true });
