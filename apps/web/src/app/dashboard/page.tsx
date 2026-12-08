import type { Metadata } from "next";
import { DashboardClient } from "@/components/DashboardClient";
import "../workspace.css";

export const metadata: Metadata = {
  title: "Dashboard",
  description:
    "Manage PayEven virtual debit cards, automated bills, Multi-Chain Yield, 7-chain wallets, and Bob AI.",
};

export default function DashboardPage() {
  return <div className="pe-workspace"><DashboardClient /></div>;
}
