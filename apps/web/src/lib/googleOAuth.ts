export async function startGoogleOAuth(intent: "signin" | "link") {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!supabaseUrl) throw new Error("Google sign-in is temporarily unavailable.");

  const verifier = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, "0")).join("");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  const url = new URL("/auth/v1/authorize", supabaseUrl);
  url.search = new URLSearchParams({
    provider: "google",
    redirect_to: new URL("/auth/callback", window.location.origin).href,
    code_challenge: challenge,
    code_challenge_method: "s256",
    ...(intent === "link" ? { prompt: "select_account" } : {}),
  }).toString();
  sessionStorage.setItem("payeven_google_verifier", verifier);
  sessionStorage.setItem("payeven_google_intent", intent);
  window.location.assign(url);
}
