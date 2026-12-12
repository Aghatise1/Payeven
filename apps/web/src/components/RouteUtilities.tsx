"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";

const CookieBanner = dynamic(() => import("./SiteUtilities").then(module => module.CookieBanner), { ssr: false });
const FloatingUtilities = dynamic(() => import("./SiteUtilities").then(module => module.FloatingUtilities), { ssr: false });
const PwaInstallPrompt = dynamic(() => import("./PwaInstallPrompt").then(module => module.PwaInstallPrompt), { ssr: false });

export function RouteUtilities() {
  const path = usePathname();
  if (path === "/" || path === "/login" || path === "/signup" || path === "/solana-checkout") return null;
  return <>
    <CookieBanner />
    {path.startsWith("/dashboard") ? <PwaInstallPrompt /> : <FloatingUtilities />}
  </>;
}
