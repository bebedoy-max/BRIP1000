import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarCheck, Link2, RefreshCw, RotateCcw, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { formatTanggalIndo, type UndianAbsensiSync, type UndianKategori } from "@/lib/undian-ui";
import {
  listUndianAbsensiOptions,
  restoreUndianPesertaAbsensi,
  saveUndianAbsensiSync,
  syncUndianPesertaAbsensi,
} from "@/lib/undian.functions";

const selectCls =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60";

/** Pengaturan "ambil peserta dari absensi" pada tab Peserta undian. */
export function UndianAbsensiSyncCard({
  eventId,
  sync,
  kategori,
  stats,
  onChanged,
}: {
  eventId: string;
  sync: UndianAbsensiSync;
  kategori: UndianKategori[];
  stats: { total: number; ditambahkan: number; dikecualikan: number } | null;
  onChanged: () => Promise<unknown> | void;
}) {
  const options = useQuery({
    queryKey: ["undian-absensi-options"],
    queryFn: () => listUndianAbsensiOptions(),
  });
  const [absensiId, setAbsensiId] = useState(sync.absensiEventId ?? "");
  const [kategoriAkses, setKategoriAkses] = useState(sync.kategoriAkses);
  const [showPhoto, setShowPhoto] = useState(sync.showPhoto);
  const [photoKategori, setPhotoKategori] = useState<string[]>(sync.photoKategori);
  const photoKey = sync.photoKategori.join(",");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setAbsensiId(sync.absensiEventId ?? "");
    setKategoriAkses(sync.kategoriAkses);
    setShowPhoto(sync.showPhoto);
    setPhotoKategori(photoKey ? photoKey.split(",") : []);
  }, [sync.absensiEventId, sync.kategoriAkses, sync.showPhoto, photoKey]);

  const linked = !!sync.absensiEventId;
  const dirty =
    absensiId !== (sync.absensiEventId ?? "") ||
    kategoriAkses !== sync.kategoriAkses ||
    showPhoto !== sync.showPhoto ||
    [...photoKategori].sort().join(",") !== [...sync.photoKategori].sort().join(",");
  // Kategori yang sudah dihapus diabaikan.
  const validPhotoKategori = photoKategori.filter((pk) => kategori.some((k) => k.id === pk));
  const linkedName = options.data?.find((o) => o.id === sync.absensiEventId)?.nama;

  const run = async (fn: () => Promise<unknown>, done?: (r: unknown) => string) => {
    setBusy(true);
    try {
      const r = await fn();
      if (done) toast.success(done(r));
      await onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal menyimpan");
    } finally {
      setBusy(false);
    }
  };

  const added = (r: unknown) => (r as { added?: number })?.added ?? 0;

  return (
    <div className="grid gap-3 rounded-xl border border-primary/40 bg-primary/5 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label className="flex items-center gap-2 text-xs font-bold uppercase">
          <CalendarCheck className="size-4" /> Ambil peserta otomatis dari Absensi Event
        </Label>
        {linked ? (
          <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-semibold text-primary-foreground">
            Tertaut{linkedName ? `: ${linkedName}` : ""}
          </span>
        ) : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label className="text-xs">Absensi sumber peserta</Label>
          <select
            value={absensiId}
            disabled={busy || options.isLoading}
            onChange={(e) => setAbsensiId(e.target.value)}
            className={selectCls}
          >
            <option value="">— Tidak ditautkan —</option>
            {(options.data ?? []).map((o) => (
              <option key={o.id} value={o.id}>
                {o.nama} · {formatTanggalIndo(o.tanggal)} ({o.jumlah} absen)
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1.5">
          <Label className="text-xs">Kategori undian untuk peserta dari absensi</Label>
          <select
            value={kategoriAkses}
            disabled={busy || !absensiId}
            onChange={(e) => setKategoriAkses(e.target.value)}
            className={selectCls}
          >
            <option value="all">Semua Kategori</option>
            {kategori.map((k) => (
              <option key={k.id} value={k.id}>
                {k.nama}
              </option>
            ))}
          </select>
        </div>
      </div>

      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={showPhoto}
          disabled={busy || !absensiId}
          onChange={(e) => setShowPhoto(e.target.checked)}
        />
        <span>
          <span className="font-medium">Tampilkan foto absensi pemenang di panggung</span>
          <span className="block text-xs text-muted-foreground">
            Foto selfie absensi muncul saat nama pemenang keluar, untuk dicek panitia (misal syarat
            grand prize: foto dengan background yang disiapkan). Pemenang bisa didiskualifikasi lalu
            diundi pengganti.
          </span>
        </span>
      </label>

      {showPhoto && absensiId ? (
        <div className="ml-6 grid gap-1.5">
          <Label className="text-xs">Tampilkan foto untuk kategori</Label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setPhotoKategori([])}
              className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                validPhotoKategori.length === 0
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-input hover:bg-secondary"
              }`}
            >
              Semua kategori
            </button>
            {kategori.map((k) => {
              const on = validPhotoKategori.includes(k.id);
              return (
                <button
                  key={k.id}
                  type="button"
                  disabled={busy}
                  aria-pressed={on}
                  onClick={() =>
                    setPhotoKategori((prev) => {
                      const cur = prev.filter((pk) => kategori.some((x) => x.id === pk));
                      return on ? cur.filter((x) => x !== k.id) : [...cur, k.id];
                    })
                  }
                  className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                    on
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-input hover:bg-secondary"
                  }`}
                >
                  {on ? "✓ " : ""}
                  {k.nama}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            {validPhotoKategori.length === 0
              ? "Foto tampil untuk pemenang semua kategori."
              : `Foto hanya tampil untuk kategori: ${kategori
                  .filter((k) => validPhotoKategori.includes(k.id))
                  .map((k) => k.nama)
                  .join(", ")}. Kategori lain tampil tanpa foto.`}
          </p>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          disabled={busy || !dirty}
          onClick={() =>
            void run(
              () =>
                saveUndianAbsensiSync({
                  data: {
                    eventId,
                    absensiEventId: absensiId || null,
                    kategoriAkses,
                    showPhoto,
                    photoKategori: validPhotoKategori,
                  },
                }),
              (r) =>
                absensiId
                  ? `Tautan absensi disimpan · ${added(r)} peserta ditambahkan`
                  : "Tautan absensi dilepas",
            )
          }
        >
          {absensiId ? <Link2 className="size-4" /> : <Unlink className="size-4" />}
          {absensiId ? "Simpan & Ambil Peserta" : "Lepas Tautan"}
        </Button>
        {linked ? (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() =>
              void run(
                () => syncUndianPesertaAbsensi({ data: { eventId } }),
                (r) => `${added(r)} peserta baru dari absensi`,
              )
            }
          >
            <RefreshCw className={`size-4 ${busy ? "animate-spin" : ""}`} /> Ambil Sekarang
          </Button>
        ) : null}
        {linked && sync.excluded.length > 0 ? (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() =>
              void run(
                () => restoreUndianPesertaAbsensi({ data: { eventId } }),
                (r) => `${added(r)} peserta dipulihkan`,
              )
            }
          >
            <RotateCcw className="size-4" /> Pulihkan {sync.excluded.length} yang dihapus
          </Button>
        ) : null}
      </div>

      <p className="text-xs text-muted-foreground">
        {linked && stats
          ? `${stats.total} orang sudah absen · ${stats.dikecualikan} dihapus admin (tidak diikutkan). `
          : ""}
        Peserta yang absen otomatis masuk daftar setiap halaman ini dibuka, setiap 20 detik di tab
        Peserta, dan sesaat sebelum mengundi. Peserta yang Anda hapus tidak akan masuk lagi.
        Kategori tiap peserta bisa diubah langsung di tabel di bawah.
      </p>
    </div>
  );
}
