import { redirect } from "next/navigation";

export default function LegacyCheckout() {
  redirect("/dashboard?tab=wallet");
}
