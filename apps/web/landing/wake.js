// One anonymous health request per visit, never periodic keep-alive traffic.
const base = process.env.NEXT_PUBLIC_API_URL.replace(/\/$/, "");
if (base && new URL(base, location.href).hostname.endsWith(".onrender.com")) {
  const key = "payeven:ready:" + base;
  function wake() {
    if (document.hidden) return;
    document.removeEventListener("visibilitychange", wake);
    try {
      const age = Date.now() - Number(sessionStorage.getItem(key));
      if (age >= 0 && age < 120000) return;
    } catch {}
    fetch(base + "/api/health", { credentials: "omit", cache: "no-store", keepalive: true })
      .then(response => response.ok && response.json())
      .then(data => {
        if (data?.ok === true) sessionStorage.setItem(key, String(Date.now()));
      }).catch(() => {});
  }
  document.addEventListener("visibilitychange", wake);
  wake();
}
