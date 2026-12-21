import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { db } from "@/lib/face";
import { RotatingThumbGrid } from "@/components/RotatingThumbGrid";
import { getPublicEventPhotoCounts, getPublicEventPhotoPage } from "@/lib/public-events.functions";
import { getEventLikes } from "@/lib/event-likes.functions";
import { EventCardActions } from "@/components/EventCardActions";

type EventRow = {
  id: string;
  nama_event: string;
  deskripsi: string | null;
  tanggal_mulai: string | null;
};

export type EventSummaryRow = EventRow & { photos: string[]; photoCount: number };

const fmt = (d: string | null) =>
  d ? new Date(d).toLocaleDateString("id-ID", { dateStyle: "medium" }) : "—";

const THUMBS_PER_EVENT = 12;

/** Ambil foto & jumlah foto satu event; jatuh ke server function bila RLS menutup akses. */
async function loadOneEvent(
  e: EventRow,
  fallbackCounts: Record<string, number>,
): Promise<EventSummaryRow> {
  let photos: string[] = [];
  let photoCount = 0;

  const [{ data: rows }, { count }] = await Promise.all([
    db
      .from("event_photos")
      .select("drive_file_id,processed_at")
      .eq("event_id", e.id)
      .order("processed_at", { ascending: false })
      .limit(THUMBS_PER_EVENT),
    db.from("event_photos").select("id", { count: "exact", head: true }).eq("event_id", e.id),
  ]);

  photos = ((rows ?? []) as { drive_file_id: string }[]).map((p) => p.drive_file_id);
  photoCount = count ?? 0;

  if (!photos.length) {
    try {
      const fallback = await getPublicEventPhotoPage({
        data: { eventId: e.id, limit: THUMBS_PER_EVENT },
      });
      photos = fallback.map((p) => p.drive_file_id);
    } catch {
      /* biarkan kosong */
    }
  }
  if (!photoCount) photoCount = fallbackCounts[e.id] ?? photos.length;

  return { ...e, photos, photoCount };
}

async function loadEventSummary(): Promise<EventSummaryRow[]> {
  const { data, error } = await db
    .from("events")
    .select("id,nama_event,deskripsi,tanggal_mulai")
    .order("tanggal_mulai", { ascending: false, nullsFirst: false });
  if (error) throw error;
  const events = (data ?? []) as EventRow[];
  if (!events.length) return [];
  let counts: Record<string, number> = {};
  try {
    counts = await getPublicEventPhotoCounts();
  } catch {
    counts = {};
  }
  return Promise.all(events.map((e) => loadOneEvent(e, counts)));
}

/** Nomor halaman yang ditampilkan: 1 … 4 5 6 … 12 */
function pageList(current: number, total: number): (number | "…")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i);
  const out: (number | "…")[] = [0];
  const from = Math.max(1, current - 1);
  const to = Math.min(total - 2, current + 1);
  if (from > 1) out.push("…");
  for (let i = from; i <= to; i++) out.push(i);
  if (to < total - 2) out.push("…");
  out.push(total - 1);
  return out;
}

/**
 * Kluster kartu event berjalan: tiap kartu memuat grid thumbnail foto event
 * yang terus berganti secara acak. `limit` = jumlah event per halaman; event
 * lama dilihat lewat tombol halaman berikutnya.
 */
export function EventSummary({ limit }: { limit?: number }) {
  const q = useQuery({ queryKey: ["events-thumb-summary"], queryFn: loadEventSummary });
  const perPage = limit ?? 100;
  const all = q.data ?? [];
  const totalPages = Math.max(1, Math.ceil(all.length / perPage));
  const [page, setPage] = useState(0);
  const topRef = useRef<HTMLDivElement | null>(null);
  const jumped = useRef(false);
  useEffect(() => {
    if (page > totalPages - 1) setPage(totalPages - 1);
  }, [page, totalPages]);
  useEffect(() => {
    // Gulir ke awal daftar saat pindah halaman (bukan saat pertama tampil).
    if (!jumped.current) return;
    const el = topRef.current;
    if (el && el.getBoundingClientRect().top < 0) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [page]);
  const goTo = (p: number) => {
    jumped.current = true;
    setPage(Math.min(totalPages - 1, Math.max(0, p)));
  };
  const rows = useMemo(
    () => all.slice(page * perPage, page * perPage + perPage),
    [all, page, perPage],
  );
  const fromPath = useRouterState({ select: (st) => st.location.pathname });
  const likesQuery = useQuery({
    queryKey: ["event-likes"],
    queryFn: async () => {
      try {
        return await getEventLikes();
      } catch {
        return [];
      }
    },
  });
  const likeMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const row of likesQuery.data ?? []) map[row.event_id] = row.likes;
    return map;
  }, [likesQuery.data]);

  if (q.isLoading) return <p className="text-sm text-muted-foreground">Memuat event…</p>;
  if (!rows.length)
    return <p className="text-sm text-muted-foreground">Belum ada event berjalan.</p>;

  return (
    <div ref={topRef} className="scroll-mt-24 space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((e) => {
          const card = (
            <>
              <RotatingThumbGrid photos={e.photos} alt={`Foto event ${e.nama_event}`} />
              <div className="mt-3">
                <h3 className="font-semibold">{e.nama_event}</h3>
                <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <CalendarDays className="size-3.5" /> {fmt(e.tanggal_mulai)} · {e.photoCount} foto
                </p>
                {e.deskripsi ? (
                  <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{e.deskripsi}</p>
                ) : null}
              </div>
            </>
          );

          const base =
            "block rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

          return (
            <div
              key={e.id}
              className="glass-card p-4 transition-transform duration-200 hover:-translate-y-0.5 hover:border-primary/50"
            >
              <Link
                to="/event/$id"
                params={{ id: e.id }}
                search={{ from: fromPath }}
                aria-label={`Lihat foto event ${e.nama_event}`}
                className={base}
              >
                {card}
              </Link>
              <EventCardActions
                eventId={e.id}
                eventName={e.nama_event}
                likes={likeMap[e.id] ?? 0}
              />
            </div>
          );
        })}
      </div>
      {totalPages > 1 ? (
        <nav
          aria-label="Halaman event"
          className="flex flex-col items-center gap-2 sm:flex-row sm:justify-between"
        >
          <p className="text-xs text-muted-foreground">
            Menampilkan {page * perPage + 1}–{Math.min(all.length, (page + 1) * perPage)} dari{" "}
            {all.length} event
          </p>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => goTo(page - 1)}
              disabled={page === 0}
              className="glass-card flex h-9 items-center gap-1 rounded-full px-3 text-sm font-medium transition hover:border-primary/50 disabled:pointer-events-none disabled:opacity-40"
              aria-label="Event lebih baru"
            >
              <ChevronLeft className="size-4" />
              <span className="hidden sm:inline">Sebelumnya</span>
            </button>
            {pageList(page, totalPages).map((p, i) =>
              p === "…" ? (
                <span key={`gap-${i}`} className="px-1 text-sm text-muted-foreground">
                  …
                </span>
              ) : (
                <button
                  key={p}
                  type="button"
                  onClick={() => goTo(p)}
                  aria-current={p === page ? "page" : undefined}
                  className={`grid size-9 place-items-center rounded-full text-sm font-semibold transition ${
                    p === page
                      ? "bg-primary text-primary-foreground shadow-md shadow-primary/25"
                      : "glass-card hover:border-primary/50"
                  }`}
                >
                  {p + 1}
                </button>
              ),
            )}
            <button
              type="button"
              onClick={() => goTo(page + 1)}
              disabled={page >= totalPages - 1}
              className="glass-card flex h-9 items-center gap-1 rounded-full px-3 text-sm font-medium transition hover:border-primary/50 disabled:pointer-events-none disabled:opacity-40"
              aria-label="Event sebelumnya (lebih lama)"
            >
              <span className="hidden sm:inline">Berikutnya</span>
              <ChevronRight className="size-4" />
            </button>
          </div>
        </nav>
      ) : null}
    </div>
  );
}
