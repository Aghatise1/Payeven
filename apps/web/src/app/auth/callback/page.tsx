"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { payfairApi } from "../../../lib/api";

export default function GoogleCallback() {
  const router = useRouter();
  const attempted = useRef(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (attempted.current) return;
    attempted.current = true;
    const code = new URLSearchParams(window.location.search).get("code");
    const verifier = sessionStorage.getItem("payeven_google_verifier");
    sessionStorage.removeItem("payeven_google_verifier");
    window.history.replaceState(null, "", "/auth/callback");
    if (!code || !verifier) {
      setError("Google sign-in did not finish. Start again from the sign-in page.");
      return;
    }
    void payfairApi.exchangeGoogle(code, verifier)
      .then(() => router.replace("/dashboard"))
      .catch((error: unknown) => setError(error instanceof Error ? error.message : "Google sign-in failed."));
  }, [router]);

  return (
    <main className="grid min-h-[100dvh] place-items-center p-6">
      <div className="space-y-4 text-center">
        <p role={error ? "alert" : "status"}>{error || "Finishing Google sign-in…"}</p>
        {error && <Link href="/login" className="underline">Back to sign in</Link>}
      </div>
    </main>
  );
}
