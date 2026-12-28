import "../utilities.css";
import { Suspense } from "react";
import type { Metadata } from "next";
import { DashboardEntry } from "@/components/DashboardEntry";
import "../workspace.css";

export const metadata: Metadata = {
  title: "Dashboard",
  description:
    "Track project invoices, review crew payouts with Bob and check Stellar Testnet activity.",
};

export default function DashboardPage() {
  return <div className="pe-workspace"><Suspense><DashboardEntry /></Suspense></div>;
}
