import { createFileRoute } from "@tanstack/react-router";

// Gambar pratinjau link event (og:image): foto terbaru event, diambil dari
// thumbnail Google Drive lalu disajikan dari domain web app agar WhatsApp,
// Telegram, dll. bisa menampilkannya dengan andal.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function fetchImage(url: string, headers?: Record<string, string>) {
  const res = await fetch(url, headers ? { headers, redirect: "follow" } : { redirect: "follow" });
  const type = res.headers.get("content-type") || "";
  if (!res.ok || !type.startsWith("image/")) return null;
  return { body: await res.arrayBuffer(), type };
}

export const Route = createFileRoute("/api/public/event-cover/$id")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const id = params.id;
        if (!UUID.test(id)) return new Response("Not found", { status: 404 });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: photo } = await (supabaseAdmin as any)
          .from("event_photos")
          .select("drive_file_id")
          .eq("event_id", id)
          .order("processed_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        const fileId: string | undefined = photo?.drive_file_id;
        if (!fileId || !/^[\w-]+$/.test(fileId)) return new Response("Not found", { status: 404 });

        let img = await fetchImage(`https://drive.google.com/thumbnail?id=${fileId}&sz=w1200`).catch(() => null);
        if (!img) {
          // File tidak publik: ambil thumbnail lewat akun Drive web app.
          try {
            const { getActiveAccount, accessToken } = await import("@/lib/drive.server");
            const token = await accessToken(await getActiveAccount());
            const meta = await fetch(
              `https://www.googleapis.com/drive/v3/files/${fileId}?fields=thumbnailLink&supportsAllDrives=true`,
              { headers: { Authorization: `Bearer ${token}` } },
            ).then((r) => (r.ok ? r.json() : null));
            const link: string | undefined = meta?.thumbnailLink;
            if (link) img = await fetchImage(link.replace(/=s\d+$/, "=s1200"), { Authorization: `Bearer ${token}` });
          } catch {
            img = null;
          }
        }
        if (!img) return new Response("Not found", { status: 404 });
        return new Response(img.body, {
          headers: {
            "content-type": img.type,
            "cache-control": "public, max-age=3600, s-maxage=86400",
          },
        });
      },
    },
  },
});
