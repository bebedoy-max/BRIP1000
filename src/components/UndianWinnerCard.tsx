import { Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { disAlasanLabel, type DisAlasan, type UndianPemenang } from "@/lib/undian-ui";

export type WinnerCardSizes = {
  card: string;
  nama: string;
  detail: string;
  hadiah: string;
  photo: string;
};

/** Ukuran kartu pemenang: nama paling besar; makin sedikit pemenang, makin besar. */
export function winnerCardSizes(n: number): WinnerCardSizes {
  if (n > 5)
    return {
      card: "pb-4 pt-14 sm:pt-4",
      nama: "text-xl sm:text-4xl",
      detail: "text-sm sm:text-lg",
      hadiah: "text-xs sm:text-base",
      photo: "h-24 w-20 sm:h-28 sm:w-24",
    };
  if (n > 2)
    return {
      card: "pb-5 pt-14 sm:pt-5",
      nama: "text-2xl sm:text-5xl lg:text-6xl",
      detail: "text-sm sm:text-xl",
      hadiah: "text-xs sm:text-lg",
      photo: "h-32 w-24 sm:h-36 sm:w-28",
    };
  return {
    card: "pb-8 pt-14 sm:pt-8",
    nama: "text-2xl sm:text-6xl lg:text-7xl",
    detail: "text-base sm:text-2xl",
    hadiah: "text-sm sm:text-xl",
    photo: "h-52 w-40 sm:h-64 sm:w-52",
  };
}

/** Kartu satu pemenang di panggung undian, dengan tombol X diskualifikasi di pojok kanan atas. */
export function UndianWinnerCard({
  w,
  showPhoto,
  sizes,
  rolling,
  menuOpen,
  onToggleMenu,
  onCloseMenu,
  onDis,
  onUndo,
  onPengganti,
  onZoom,
}: {
  w: UndianPemenang;
  showPhoto: boolean;
  sizes: WinnerCardSizes;
  rolling: boolean;
  menuOpen: boolean;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  onDis: (alasan: DisAlasan) => void;
  onUndo: () => void;
  onPengganti: () => void;
  onZoom: (url: string) => void;
}) {
  const dis = w.status === "dis";
  return (
    <div
      className={`undian-pop relative flex flex-col items-center gap-4 rounded-xl px-5 text-center text-slate-900 sm:flex-row sm:gap-5 sm:px-7 sm:pr-20 sm:text-left ${sizes.card} ${
        dis ? "bg-slate-300/90" : "bg-amber-300/95"
      }`}
    >
      {/* Tombol diskualifikasi (pojok kanan atas) */}
      {!dis && !rolling ? (
        <div className="absolute right-3 top-3 z-20">
          <button
            type="button"
            aria-label={`Diskualifikasi ${w.namaPeserta}`}
            aria-expanded={menuOpen}
            title="Diskualifikasi"
            onClick={() => onToggleMenu()}
            className={`group flex size-10 items-center justify-center rounded-full shadow-lg ring-2 ring-white/80 transition duration-200 hover:scale-110 hover:bg-red-600 active:scale-95 ${
              menuOpen ? "bg-red-600" : "bg-slate-900/85"
            }`}
          >
            <X
              className={`size-5 text-white transition-transform duration-200 group-hover:rotate-90 ${
                menuOpen ? "rotate-90" : ""
              }`}
              strokeWidth={3}
            />
          </button>
          {menuOpen ? (
            <>
              <div className="fixed inset-0 z-10" aria-hidden onClick={onCloseMenu} />
              <div className="undian-pop absolute right-0 top-12 z-20 w-64 overflow-hidden rounded-xl bg-slate-900 text-left text-white shadow-2xl ring-1 ring-white/20">
                <p className="border-b border-white/10 px-4 py-2.5 text-[0.7rem] font-bold uppercase tracking-widest text-amber-300">
                  Diskualifikasi karena
                </p>
                {showPhoto ? (
                  <button
                    type="button"
                    className="block w-full px-4 py-3 text-left text-sm font-semibold hover:bg-red-600"
                    onClick={() => {
                      onCloseMenu();
                      onDis("foto");
                    }}
                  >
                    Foto absensi tidak sesuai aturan
                  </button>
                ) : null}
                <button
                  type="button"
                  className="block w-full px-4 py-3 text-left text-sm font-semibold hover:bg-red-600"
                  onClick={() => {
                    onCloseMenu();
                    onDis("tidak_hadir");
                  }}
                >
                  Tidak hadir
                </button>
                <button
                  type="button"
                  className="block w-full border-t border-white/10 px-4 py-2.5 text-left text-xs text-white/70 hover:bg-white/10"
                  onClick={onCloseMenu}
                >
                  Batal
                </button>
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      {showPhoto ? (
        w.photoUrl ? (
          <button
            type="button"
            title="Perbesar foto absensi"
            onClick={() => onZoom(w.photoUrl ?? "")}
            className={`shrink-0 overflow-hidden rounded-lg border-2 border-white/80 bg-black/20 shadow-lg ${sizes.photo}`}
          >
            <img
              src={w.photoUrl}
              alt={`Foto absensi ${w.namaPeserta}`}
              className="size-full object-cover"
            />
          </button>
        ) : (
          <div
            className={`flex shrink-0 items-center justify-center rounded-lg border-2 border-dashed border-slate-900/40 p-2 text-center text-xs font-bold uppercase ${sizes.photo}`}
          >
            Tidak ada foto absensi
          </div>
        )
      ) : null}
      <div className={`w-full min-w-0 flex-1 ${showPhoto ? "" : "sm:text-center"}`}>
        <div
          className={`break-words font-black uppercase leading-[1.05] ${sizes.nama} ${dis ? "line-through opacity-60" : ""}`}
        >
          {w.namaPeserta}
        </div>
        <div className={`mt-2 font-bold ${sizes.detail}`}>
          {w.nip} — {w.unitKerja}
        </div>
        <div className={`mt-1 font-black uppercase tracking-widest opacity-80 ${sizes.hadiah}`}>
          {w.hadiahNama}
        </div>
        {dis ? (
          <div
            className={`mt-3 flex flex-wrap items-center justify-center gap-2 ${showPhoto ? "sm:justify-start" : ""}`}
          >
            <span className="rounded-full bg-red-600 px-3 py-1 text-xs font-bold uppercase text-white">
              Diskualifikasi: {disAlasanLabel[(w.alasan as DisAlasan) ?? "foto"] ?? w.alasan}
            </span>
            <Button
              size="sm"
              disabled={rolling}
              className="h-9 bg-slate-900 text-xs font-bold uppercase text-amber-300 hover:bg-slate-800"
              onClick={onPengganti}
            >
              <Sparkles className="size-3.5" /> Undi Pengganti
            </Button>
            <button
              type="button"
              className="text-xs font-semibold underline opacity-70"
              onClick={onUndo}
            >
              Batalkan
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
