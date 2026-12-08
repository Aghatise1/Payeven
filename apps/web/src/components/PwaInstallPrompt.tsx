"use client";

import { useEffect, useState } from "react";
import { DownloadSimple, X } from "@phosphor-icons/react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function PwaInstallPrompt() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    if (typeof window === "undefined") return;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Ignore registration errors in restricted contexts
      });
    }

    const alreadyDismissed = window.localStorage.getItem("payeven_pwa_dismissed") === "1";
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;

    if (alreadyDismissed || isStandalone) return;

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
      setDismissed(false);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    return () => window.removeEventListener("beforeinstallprompt", onBeforeInstall);
  }, []);

  if (dismissed || !deferred) return null;

  async function handleInstall() {
    if (!deferred) return;
    await deferred.prompt();
    const choice = await deferred.userChoice;
    if (choice.outcome === "accepted") {
      setDismissed(true);
    }
    setDeferred(null);
  }

  function handleDismiss() {
    setDismissed(true);
    try {
      window.localStorage.setItem("payeven_pwa_dismissed", "1");
    } catch {
      // Ignore
    }
  }

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-2xl border border-white/15 bg-[#141418]/95 px-3.5 py-2.5 text-white shadow-2xl backdrop-blur-md">
      <button
        type="button"
        onClick={() => void handleInstall()}
        className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold"
      >
        <DownloadSimple size={15} weight="bold" />
        <span>Install PayEven App</span>
      </button>
      <button
        type="button"
        onClick={handleDismiss}
        aria-label="Dismiss install prompt"
        className="cursor-pointer rounded-lg p-1 text-white/60 hover:text-white"
      >
        <X size={13} />
      </button>
    </div>
  );
}
