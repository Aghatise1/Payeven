import "../utilities.css";
import { Suspense } from "react";
import type { Metadata } from "next";
import { DashboardEntry } from "@/components/DashboardEntry";
import "../workspace.css";

export const metadata: Metadata = {
  title: "Dashboard",
  description:
    "Manage PayEven virtual debit cards, automated bills, Yield, 7-chain wallets, and Bob AI.",
};

export default function DashboardPage() {
  return <div className="pe-workspace"><Suspense><DashboardEntry /></Suspense></div>;
}
