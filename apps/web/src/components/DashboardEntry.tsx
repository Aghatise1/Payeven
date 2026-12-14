"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { AuthUser, DashboardSnapshot } from "@payfair/shared";
import { payfairApi, pendingPinMode } from "@/lib/api";
import { PinGate } from "./PinGate";

const Workspace = dynamic(() => import("./DashboardClient").then(m => m.DashboardClient), {
  loading: () => <div role="status" className="grid min-h-dvh place-items-center">Opening PayEven…</div>,
});

export function DashboardEntry() {
  // Only a just-issued session has this in-memory hint. A refresh always
  // asks the server for the session and PIN state through DashboardClient.
  const [mode, setMode] = useState<"setup" | "unlock" | null>();
  const [initial, setInitial] = useState<{ user: AuthUser; snapshot: DashboardSnapshot }>();
  useEffect(() => {
    const gate = pendingPinMode();
    setMode(gate);
    if (gate) void import("./DashboardClient").catch(() => {});
  }, []);

  useEffect(() => {
    const leave = () => {
      setInitial(undefined);
      setMode(undefined);
      window.location.replace("/login");
    };
    const sync = (event: StorageEvent) => {
      if (event.key === "payeven_session_token" || event.key === null) leave();
    };
    window.addEventListener("storage", sync);
    window.addEventListener("payeven-session-expired", leave);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("payeven-session-expired", leave);
    };
  }, []);

  if (mode === undefined) return null;
  if (!mode) return <Workspace initial={initial} />;
  return <PinGate mode={mode} onDone={async (user, snapshot) => {
    if (snapshot) setInitial({ user, snapshot });
    setMode(null);
  }} onSignOut={async () => {
    void payfairApi.authLogout();
    window.location.replace("/login");
  }} />;
}
