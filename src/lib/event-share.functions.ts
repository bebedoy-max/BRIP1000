import { createServerFn } from "@tanstack/react-start";

export type EventShareMeta = {
  id: string;
  nama: string;
  deskripsi: string | null;
  tanggal: string | null;
  photoCount: number;
  /** URL absolut gambar pratinjau (og:image), null bila event belum punya foto. */
  image: string | null;
  url: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Publik: data ringkas event untuk meta tag pratinjau link (WhatsApp, dll). */
export const getEventShareMeta = createServerFn({ method: "GET" })
  .inputValidator((data: { id: string }) => {
    if (!data || typeof data.id !== "string" || !UUID.test(data.id)) throw new Error("ID event tidak valid");
    return { id: data.id };
  })
  .handler(async ({ data }): Promise<EventShareMeta | null> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getRequest } = await import("@tanstack/react-start/server");
    const db = supabaseAdmin as any;

    const { data: ev } = await db
      .from("events")
      .select("id,nama_event,deskripsi,tanggal_mulai")
      .eq("id", data.id)
      .maybeSingle();
    if (!ev) return null;

    const { count } = await db
      .from("event_photos")
      .select("id", { count: "exact", head: true })
      .eq("event_id", data.id);

    const req = getRequest();
    let origin = "";
    if (req) {
      const u = new URL(req.url);
      const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || u.host;
      const proto = req.headers.get("x-forwarded-proto") || u.protocol.replace(":", "");
      origin = `${proto.split(",")[0]}://${host.split(",")[0]}`;
    }

    return {
      id: ev.id,
      nama: ev.nama_event,
      deskripsi: ev.deskripsi,
      tanggal: ev.tanggal_mulai,
      photoCount: count ?? 0,
      image: count ? `${origin}/api/public/event-cover/${ev.id}` : null,
      url: `${origin}/event/${ev.id}`,
    };
  });
