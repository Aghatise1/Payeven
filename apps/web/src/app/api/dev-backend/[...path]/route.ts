import type { NextRequest } from "next/server";

const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);

async function proxy(request: NextRequest) {
  const { hostname, pathname, search } = request.nextUrl;
  const apiBase = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "");
  if (process.env.NODE_ENV !== "development" || !loopback.has(hostname) || !apiBase) {
    return new Response(null, { status: 404 });
  }

  const requestOrigin = request.headers.get("origin");
  // Next normalises loopback IPs to localhost in nextUrl. Match the
  // browser's exact Host (including its port), never a forwarded host.
  const host = request.headers.get("host");
  const port = request.nextUrl.port;
  const localHost = [...loopback].some(name => host === (port ? name + ":" + port : name));
  const expectedOrigin = request.nextUrl.protocol + "//" + host;
  if (!localHost || (requestOrigin !== null && requestOrigin !== expectedOrigin) ||
      request.headers.get("sec-fetch-site") === "cross-site") {
    return Response.json({ error: "Blocked by the local API origin policy." }, { status: 403 });
  }

  const headers = new Headers({ accept: "application/json" });
  for (const key of ["authorization", "content-type"]) {
    const value = request.headers.get(key);
    if (value) headers.set(key, value);
  }

  try {
    const upstreamPath = pathname.slice("/api/dev-backend".length);
    const response = await fetch(apiBase + upstreamPath + search, {
      method: request.method,
      headers,
      body: request.method === "GET" ? undefined : await request.arrayBuffer(),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(60_000),
    });
    const responseHeaders = new Headers({ "cache-control": "no-store" });
    for (const key of ["content-type", "retry-after"]) {
      const value = response.headers.get(key);
      if (value) responseHeaders.set(key, value);
    }
    return new Response(response.body, { status: response.status, headers: responseHeaders });
  } catch {
    return Response.json({ error: "PayEven’s server could not be reached. Please try again shortly." }, {
      status: 502,
      headers: { "cache-control": "no-store" },
    });
  }
}

export { proxy as GET, proxy as POST, proxy as PATCH, proxy as PUT, proxy as DELETE };
