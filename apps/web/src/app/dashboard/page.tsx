import type { Metadata } from "next";
import { DashboardClient } from "@/components/DashboardClient";
import "../workspace.css";

export const metadata: Metadata = {
  title: "Vault",
  description:
    "Manage PayEven virtual cards, recurring bills, Stellar Yield, and security settings.",
};

export default function DashboardPage() {
  return <div className="pe-workspace"><DashboardClient /></div>;
}
