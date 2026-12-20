// Meta tag pratinjau link event (WhatsApp, Telegram, dll.). Dipanggil hanya
// dari src/server.ts: HTML halaman /event/<id> ditulis ulang di server
// sehingga judul & thumbnail sesuai event, tanpa loader/server-fn di route.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const EVENT_PATH = /^\/event\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i;
const SITE = "BRI BO Pringsewu";

export function matchEventPath(pathname: string): string | null {
  const m = EVENT_PATH.exec(pathname);
  return m ? m[1] : null;
}

function requestOrigin(req: Request): string {
  const u = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || u.host;
  const proto = req.headers.get("x-forwarded-proto") || u.protocol.replace(":", "");
  return `${proto.split(",")[0].trim()}://${host.split(",")[0].trim()}`;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function loadMeta(id: string, origin: string) {
  const db = supabaseAdmin as any;
  const { data: ev } = await db
    .from("events")
    .select("id,nama_event,deskripsi,tanggal_mulai")
    .eq("id", id)
    .maybeSingle();
  if (!ev) return null;
  const { count } = await db
    .from("event_photos")
    .select("id", { count: "exact", head: true })
    .eq("event_id", id);
  const n = count ?? 0;
  const tgl = ev.tanggal_mulai
    ? new Date(ev.tanggal_mulai).toLocaleDateString("id-ID", { dateStyle: "long", timeZone: "Asia/Jakarta" })
    : "";
  const parts = [tgl, n ? `${n} foto` : ""].filter(Boolean).join(" · ");
  const base = (ev.deskripsi || "").trim() || `Galeri foto event ${SITE}.`;
  return {
    nama: String(ev.nama_event || "Galeri Event"),
    desc: parts ? `${parts} — ${base}` : base,
    image: n ? `${origin}/api/public/event-cover/${id}` : null,
    url: `${origin}/event/${id}`,
  };
}

/** Ganti title/description/og/twitter pada HTML halaman event. Gagal = HTML asli. */
export async function injectEventShareMeta(req: Request, res: Response, id: string): Promise<Response> {
  const type = res.headers.get("content-type") || "";
  if (res.status !== 200 || !type.includes("text/html")) return res;
  let meta;
  try {
    meta = await loadMeta(id, requestOrigin(req));
  } catch (e) {
    console.error("event share meta:", e);
    return res;
  }
  if (!meta) return res;
  const html = await res.text();
  const title = `${meta.nama} — ${SITE}`;
  const tags = [
    `<meta name="description" content="${esc(meta.desc)}"/>`,
    `<meta property="og:title" content="${esc(meta.nama)}"/>`,
    `<meta property="og:description" content="${esc(meta.desc)}"/>`,
    `<meta property="og:type" content="article"/>`,
    `<meta property="og:site_name" content="${SITE}"/>`,
    `<meta property="og:url" content="${esc(meta.url)}"/>`,
    `<meta name="twitter:card" content="summary_large_image"/>`,
    `<meta name="twitter:title" content="${esc(meta.nama)}"/>`,
    `<meta name="twitter:description" content="${esc(meta.desc)}"/>`,
    ...(meta.image
      ? [
          `<meta property="og:image" content="${esc(meta.image)}"/>`,
          `<meta property="og:image:alt" content="${esc(meta.nama)}"/>`,
          `<meta name="twitter:image" content="${esc(meta.image)}"/>`,
        ]
      : []),
  ].join("");
  const headEnd = html.indexOf("</head>");
  if (headEnd < 0) return new Response(html, res);
  let head = html.slice(0, headEnd);
  head = head
    .replace(/<title>[\s\S]*?<\/title>/gi, "")
    .replace(/<meta\s+(?:name|property)="(?:description|og:[^"]*|twitter:[^"]*)"[^>]*>/gi, "");
  const out = `${head}<title>${esc(title)}</title>${tags}${html.slice(headEnd)}`;
  const headers = new Headers(res.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  return new Response(out, { status: res.status, statusText: res.statusText, headers });
}
