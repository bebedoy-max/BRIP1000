import { createFileRoute } from "@tanstack/react-router";

// Jalur cadangan companion → Supabase lewat web app.
// Dipakai bila komputer pengguna tidak bisa menghubungi server Supabase secara
// langsung (DNS/ISP/proxy kantor memblokir), padahal web app bisa dibuka.
// Hanya meneruskan API auth & REST; otorisasi tetap oleh Supabase (RLS + JWT).
const ALLOWED = ["/auth/v1/", "/rest/v1/"];
const FORWARD_REQ = [
  "apikey",
  "authorization",
  "content-type",
  "accept",
  "accept-profile",
  "content-profile",
  "prefer",
  "range",
  "range-unit",
  "x-client-info",
  "x-supabase-api-version",
];
const FORWARD_RES = [
  "content-type",
  "content-range",
  "preference-applied",
  "location",
  "x-supabase-api-version",
];

async function forward(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const marker = "/api/public/companion/sb";
  const idx = url.pathname.indexOf(marker);
  const rest = idx >= 0 ? url.pathname.slice(idx + marker.length) : "";
  if (!ALLOWED.some((p) => rest.startsWith(p)) || rest.includes("..")) {
    return new Response(JSON.stringify({ error: "Path tidak diizinkan" }), {
      status: 404,
      headers: { "content-type": "application/json" },
    });
  }
  const { getSupabaseServerUrl } = await import("@/lib/supabase-server-url.server");
  const target = getSupabaseServerUrl().replace(/\/+$/, "") + rest + url.search;

  const headers = new Headers();
  for (const h of FORWARD_REQ) {
    const v = request.headers.get(h);
    if (v) headers.set(h, v);
  }
  const hasBody = !["GET", "HEAD"].includes(request.method);
  const upstream = await fetch(target, {
    method: request.method,
    headers,
    body: hasBody ? await request.arrayBuffer() : null,
    redirect: "manual",
  });

  const out = new Headers({ "cache-control": "no-store" });
  for (const h of FORWARD_RES) {
    const v = upstream.headers.get(h);
    if (v) out.set(h, v);
  }
  return new Response(request.method === "HEAD" ? null : await upstream.arrayBuffer(), {
    status: upstream.status,
    headers: out,
  });
}

async function handle({ request }: { request: Request }): Promise<Response> {
  try {
    return await forward(request);
  } catch (e) {
    return new Response(JSON.stringify({ error: `Proxy gagal: ${(e as Error).message}` }), {
      status: 502,
      headers: { "content-type": "application/json" },
    });
  }
}

export const Route = createFileRoute("/api/public/companion/sb/$")({
  server: {
    handlers: {
      GET: handle,
      POST: handle,
      PATCH: handle,
      PUT: handle,
      DELETE: handle,
      HEAD: handle,
    },
  },
});
