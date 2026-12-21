import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronRight,
  Cpu,
  Flag,
  Globe2,
  Landmark,
  Newspaper,
  Scale,
  type LucideIcon,
} from "lucide-react";

import {
  getNews,
  NEWS_CATEGORIES,
  type NewsCategory,
  type NewsItem,
} from "@/lib/home-feeds.functions";
import { cn } from "@/lib/utils";
import { NewsArticleDialog } from "./NewsArticleDialog";
import { PanelLabel } from "./PanelLabel";

const THREE_HOURS = 3 * 60 * 60 * 1000;

const CATEGORY_ICON: Record<NewsCategory, LucideIcon> = {
  Dunia: Globe2,
  Nasional: Flag,
  Teknologi: Cpu,
  BRI: Landmark,
  Kebijakan: Scale,
};

/** "5 mnt lalu", "3 jam lalu", "2 hari lalu", atau tanggal untuk yang lebih lama. */
function timeAgo(date: string | null) {
  if (!date) return "";
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return "";
  const min = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
  if (min < 1) return "baru saja";
  if (min < 60) return `${min} mnt lalu`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} jam lalu`;
  const day = Math.round(h / 24);
  if (day < 7) return `${day} hari lalu`;
  return d.toLocaleDateString("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" });
}

function SourceMeta({ item, light }: { item: NewsItem; light?: boolean }) {
  const ago = timeAgo(item.date);
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-1.5 text-[11px]",
        light ? "text-white/80" : "text-muted-foreground",
      )}
    >
      <span
        className={cn(
          "truncate rounded-full px-2 py-0.5 font-semibold",
          light ? "bg-white/20 text-white" : "bg-primary/10 text-primary",
        )}
      >
        {item.source || "Berita"}
      </span>
      {ago ? <span className="shrink-0">· {ago}</span> : null}
    </div>
  );
}

function NewsSkeleton() {
  return (
    <div className="mt-4 space-y-3" aria-label="Memuat berita">
      <div className="h-28 animate-pulse rounded-2xl bg-primary/10" />
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex gap-3">
          <div className="size-8 shrink-0 animate-pulse rounded-lg bg-muted" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-full animate-pulse rounded bg-muted" />
            <div className="h-3 w-2/3 animate-pulse rounded bg-muted" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Panel berita perbankan, bisnis & keuangan (refresh tiap 3 jam). */
export function NewsPanel() {
  const q = useQuery({
    queryKey: ["home-news"],
    queryFn: () => getNews(),
    staleTime: THREE_HOURS,
    refetchInterval: THREE_HOURS,
    refetchIntervalInBackground: true,
    retry: 2,
    placeholderData: (prev) => prev,
  });
  const [activeCategory, setActiveCategory] = useState<NewsCategory>("Nasional");
  const [selected, setSelected] = useState<NewsItem | null>(null);
  const items = q.data?.[activeCategory] ?? [];
  const [headline, ...rest] = items;
  const ActiveIcon = CATEGORY_ICON[activeCategory];

  return (
    <div className="glass-card flex h-full min-w-0 flex-col p-5">
      <PanelLabel icon={Newspaper} label="Berita" accent="news" />

      {/* Kategori: chip bergeser horizontal (tidak menumpuk 2 baris di HP). */}
      <div className="relative mt-1 min-w-0">
        <div
          className="flex snap-x gap-2 overflow-x-auto pr-6 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          role="tablist"
          aria-label="Kategori berita"
        >
          {NEWS_CATEGORIES.map((category) => {
            const Icon = CATEGORY_ICON[category];
            const active = activeCategory === category;
            return (
              <button
                key={category}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveCategory(category)}
                className={cn(
                  "flex shrink-0 snap-start items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold transition-all",
                  active
                    ? "border-transparent bg-gradient-to-r from-primary to-chart-5 text-primary-foreground shadow-md shadow-primary/25"
                    : "border-border/60 bg-background/50 text-muted-foreground hover:border-primary/40 hover:text-foreground",
                )}
              >
                <Icon className="size-3.5" aria-hidden="true" />
                {category}
              </button>
            );
          })}
        </div>
        <div className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-card/80 to-transparent" />
      </div>

      <div role="tabpanel" aria-label={`Berita ${activeCategory}`} className="flex-1">
        {q.isLoading ? (
          <NewsSkeleton />
        ) : !items.length ? (
          <p className="mt-4 rounded-xl border border-dashed border-border/70 px-4 py-6 text-center text-sm text-muted-foreground">
            Belum ada berita {activeCategory.toLowerCase()}.
          </p>
        ) : (
          <>
            {headline ? (
              <button
                type="button"
                onClick={() => setSelected(headline)}
                className="group relative mt-4 block w-full overflow-hidden rounded-2xl bg-gradient-to-br from-primary via-primary/90 to-chart-5 p-4 text-left text-white shadow-lg shadow-primary/20"
              >
                <ActiveIcon
                  className="absolute -right-4 -bottom-4 size-28 text-white/10"
                  aria-hidden="true"
                />
                <span className="mb-2 inline-block rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase">
                  Sorotan
                </span>
                <h3 className="relative line-clamp-3 text-[15px] leading-snug font-bold group-hover:underline">
                  {headline.title}
                </h3>
                <div className="relative mt-2.5">
                  <SourceMeta item={headline} light />
                </div>
              </button>
            ) : null}

            <ol className="mt-3 divide-y divide-border/50">
              {rest.map((n, i) => (
                <li key={n.link}>
                  <button
                    type="button"
                    onClick={() => setSelected(n)}
                    className="group flex w-full items-start gap-3 py-3 text-left"
                  >
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-xs font-black text-primary tabular-nums">
                      {String(i + 2).padStart(2, "0")}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-sm leading-snug font-semibold transition-colors group-hover:text-primary">
                        {n.title}
                      </span>
                      <span className="mt-1 block">
                        <SourceMeta item={n} />
                      </span>
                    </span>
                    <ChevronRight
                      className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                      aria-hidden="true"
                    />
                  </button>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>

      <NewsArticleDialog item={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
