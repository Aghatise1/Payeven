import type { Metadata } from "next";
import Checkout from "./Checkout";

export const metadata: Metadata = {
  title: "Solana bill checkout",
  description: "Preview a household bill in SOL and verify a Solana Devnet transfer.",
};

export default function SolanaCheckoutPage() {
  return <Checkout />;
}
