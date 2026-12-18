import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeft,
  FileDown,
  Gift,
  Plus,
  RotateCcw,
  Settings,
  Sparkles,
  Trash2,
  Trophy,
  Upload,
  Users,
} from "lucide-react";
import { AdminPage } from "@/components/AdminLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DatePickerField } from "@/components/DatePickerField";
import { useConfirm } from "@/components/ConfirmDialog";
import { UndianPesertaPicker, type PickedEmployee } from "@/components/UndianPesertaPicker";
import {
  formatTanggalIndo,
  formatWaktu,
  sisaKuotaHadiah,
  type UndianHadiah,
  type UndianKategori,
  type UndianPemenang,
  type UndianPeserta,
  type UndianSettings,
  defaultUndianLogoLayout,
  type UndianLogoLayout,
  disAlasanLabel,
  fotoBerlaku,
  pemenangSah,
  type DisAlasan,
} from "@/lib/undian-ui";
import { LogoAdjuster } from "@/components/LogoAdjuster";
import { UndianAbsensiSyncCard } from "@/components/UndianAbsensiSyncCard";
import {
  addUndianHadiah,
  addUndianKategori,
  addUndianPeserta,
  deleteAllUndianPeserta,
  deleteUndianHadiah,
  deleteUndianKategori,
  deleteUndianPemenang,
  deleteUndianPeserta,
  getUndianEvent,
  importUndianPeserta,
  resetUndianPemenang,
  saveUndianEvent,
  setUndianPesertaKategori,
  undiUndianPemenang,
  type UndianPesertaInput,
  disqualifyUndianPemenang,
  setUndianPesertaAktif,
  undoDisqualifyUndianPemenang,
} from "@/lib/undian.functions";

export const Route = createFileRoute("/_authenticated/admin/tools/undian/$id")({
  head: () => ({
    meta: [
      { title: "Panggung Undian — SuperIT Apps" },
      {
        name: "description",
        content:
          "Jalankan undian doorprize acara: kocok pemenang per kategori dan hadiah, kelola peserta, dan unduh laporan pemenang.",
      },
      { property: "og:title", content: "Panggung Undian — SuperIT Apps" },
      { property: "og:description", content: "Panggung undian doorprize BRI BO Pringsewu." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

type Tab = "undian" | "laporan" | "peserta" | "pengaturan";

function Page() {
  const { id } = Route.useParams();
  const confirm = useConfirm();
  const [tab, setTab] = useState<Tab>("undian");

  const q = useQuery({
    queryKey: ["undian-event", id],
    queryFn: () => getUndianEvent({ data: { id } }),
    // Tab Peserta & undian tertaut absensi: ambil peserta baru tiap 20 detik.
    refetchInterval: (query) =>
      tab === "peserta" && query.state.data?.event?.absensiSync?.absensiEventId ? 20_000 : false,
  });
  const refresh = () => q.refetch();

  const event = q.data?.event as UndianSettings | undefined;
  const kategori = useMemo(() => (q.data?.kategori ?? []) as UndianKategori[], [q.data]);
  const hadiah = useMemo(() => (q.data?.hadiah ?? []) as UndianHadiah[], [q.data]);
  const peserta = useMemo(() => (q.data?.peserta ?? []) as UndianPeserta[], [q.data]);
  const pemenang = useMemo(() => (q.data?.pemenang ?? []) as UndianPemenang[], [q.data]);

  /* ------------------------------- panggung ------------------------------- */
  const [kategoriId, setKategoriId] = useState("");
  const [hadiahId, setHadiahId] = useState("");
  const [jumlah, setJumlah] = useState(1);
  const [rolling, setRolling] = useState(false);
  const [rollName, setRollName] = useState("");
  const [hasil, setHasil] = useState<UndianPemenang[]>([]);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);
  useEffect(() => {
    setHadiahId("");
    setJumlah(1);
  }, [kategoriId]);

  const sah = pemenangSah(pemenang);
  const belumMenang = peserta.filter(
    (p) => p.aktif && !sah.some((w) => w.pesertaId === p.id || w.nip === p.nip),
  ).length;
  /** Foto absensi tampil untuk pemenang di kategori ini (sesuai pengaturan). */
  const pakaiFoto = (w: UndianPemenang) =>
    !!event && fotoBerlaku(event.absensiSync, w.kategoriNama, kategori);
  const [zoomPhoto, setZoomPhoto] = useState<string | null>(null);

  /** Diskualifikasi pemenang di panggung, lalu kuota hadiahnya bisa diundi pengganti. */
  async function diskualifikasi(w: UndianPemenang, alasan: DisAlasan) {
    const ok = await confirm({
      title: `Diskualifikasi ${w.namaPeserta}?`,
      description:
        alasan === "tidak_hadir"
          ? "Alasan: tidak hadir. Peserta dinonaktifkan dari semua undian dan kuota hadiah kembali untuk diundi pengganti."
          : "Alasan: foto absensi tidak sesuai aturan. Peserta tidak bisa memenangkan hadiah ini lagi (hadiah lain tetap boleh) dan kuota kembali untuk diundi pengganti.",
      destructive: true,
    });
    if (!ok) return;
    try {
      await disqualifyUndianPemenang({ data: { eventId: id, id: w.id, alasan } });
      setHasil((prev) =>
        prev.map((x) => (x.id === w.id ? { ...x, status: "dis", alasan } : x)),
      );
      await refresh();
      toast.success(`${w.namaPeserta} didiskualifikasi. Silakan undi pengganti.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal mendiskualifikasi");
    }
  }

  async function batalDiskualifikasi(w: UndianPemenang) {
    try {
      await undoDisqualifyUndianPemenang({ data: { eventId: id, id: w.id } });
      setHasil((prev) =>
        prev.map((x) => (x.id === w.id ? { ...x, status: "menang", alasan: null } : x)),
      );
      await refresh();
      toast.success(`Diskualifikasi ${w.namaPeserta} dibatalkan`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal membatalkan");
    }
  }

  const hadiahTersedia = hadiah.filter((h) => h.kategoriId === kategoriId);
  const hadiahDipilih = hadiah.find((h) => h.id === hadiahId);
  const sisaKuota = hadiahDipilih ? sisaKuotaHadiah(hadiahDipilih, pemenang) : null;
  const maxJumlah = Math.max(1, Math.min(10, sisaKuota ?? 10));
  useEffect(() => {
    if (jumlah > maxJumlah) setJumlah(maxJumlah);
  }, [maxJumlah, jumlah]);

  /** Mengundi. `pengganti` = undi 1 orang untuk menggantikan yang didiskualifikasi. */
  async function jalankanUndian(pengganti?: { hadiahNama: string }) {
    if (rolling) return;
    let target = { kategoriId: kategoriId || null, hadiahId: hadiahId || null, jumlah };
    if (pengganti) {
      const h =
        hadiah.find((x) => x.nama === pengganti.hadiahNama && x.kategoriId === kategoriId) ??
        hadiah.find((x) => x.nama === pengganti.hadiahNama);
      if (!h) {
        toast.error("Hadiah tidak ditemukan untuk undi pengganti.");
        return;
      }
      target = { kategoriId: h.kategoriId, hadiahId: h.id, jumlah: 1 };
    } else {
      setHasil([]);
    }
    setRolling(true);
    const pool = peserta;
    timer.current = setInterval(() => {
      const r = pool[Math.floor(Math.random() * pool.length)];
      setRollName(r?.nama ?? "• • •");
    }, 70);
    try {
      const res = await undiUndianPemenang({
        data: { eventId: id, ...target },
      });
      await new Promise((r) => setTimeout(r, 2200));
      if (!res.success) {
        if (timer.current) clearInterval(timer.current);
        setRolling(false);
        setRollName("");
        toast.error(res.message);
        return;
      }
      const winners = res.winners as UndianPemenang[];
      for (let i = 0; i < winners.length; i++) {
        setHasil((prev) => [...prev, winners[i]!]);
        if (i < winners.length - 1) await new Promise((r) => setTimeout(r, 2000));
      }
      if (timer.current) clearInterval(timer.current);
      setRolling(false);
      setRollName("");
      await refresh();
      toast.success("Selamat kepada pemenang!");
    } catch (e) {
      if (timer.current) clearInterval(timer.current);
      setRolling(false);
      setRollName("");
      toast.error(e instanceof Error ? e.message : "Gagal mengundi");
    }
  }

  const n = Math.max(hasil.length, rolling ? jumlah : 0);
  const cols = n > 5 ? 2 : 1;
  const sizes =
    n > 5
      ? { card: "py-3", nama: "text-lg sm:text-xl", detail: "text-[0.7rem]" }
      : n > 2
        ? { card: "py-4", nama: "text-2xl sm:text-3xl", detail: "text-xs" }
        : { card: "py-8", nama: "text-3xl sm:text-5xl", detail: "text-sm" };

  /* -------------------------------- laporan -------------------------------- */
  async function exportExcel() {
    const XLSX = await import("xlsx");
    const rows = pemenang.map((p, i) => ({
      No: i + 1,
      "Personal Number": p.nip,
      "Nama Peserta": p.namaPeserta,
      "Unit Kerja": p.unitKerja,
      Kategori: p.kategoriNama,
      Hadiah: p.hadiahNama,
      "Waktu Menang": formatWaktu(p.createdAt),
      Status:
        p.status === "dis"
          ? `Diskualifikasi (${disAlasanLabel[p.alasan as DisAlasan] ?? p.alasan ?? "-"})`
          : "Menang",
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Daftar Pemenang");
    XLSX.writeFile(wb, `Pemenang-${event?.namaAcara ?? "Undian"}.xlsx`);
  }

  /* -------------------------------- peserta -------------------------------- */
  const [cari, setCari] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [importKategori, setImportKategori] = useState("all");
  const [pesertaForm, setPesertaForm] = useState({
    nip: "",
    nama: "",
    unitKerja: "",
    kategoriAkses: "all",
  });

  const pemenangIds = new Set(sah.map((w) => w.pesertaId).filter(Boolean));

  const filtered = peserta.filter(
    (p) =>
      p.nama.toLowerCase().includes(cari.toLowerCase()) ||
      p.nip.toLowerCase().includes(cari.toLowerCase()),
  );

  const namaKategoriAkses = (val: string) =>
    val === "all" ? "Semua Kategori" : (kategori.find((k) => k.id === val)?.nama ?? "Semua Kategori");

  async function onImportFile(file: File) {
    const XLSX = await import("xlsx");
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: "array" });
    const sheetName = wb.SheetNames[0];
    if (!sheetName) return;
    const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName]!);
    const rows: UndianPesertaInput[] = raw
      .map((r) => {
        const get = (...keys: string[]) => {
          for (const k of Object.keys(r)) {
            if (keys.some((key) => k.toLowerCase().trim() === key)) return String(r[k] ?? "").trim();
          }
          return "";
        };
        return {
          nip: get("personal number", "personalnumber", "pn", "nip"),
          nama: get("nama", "nama peserta", "name"),
          unitKerja: get("unit kerja", "unit", "unitkerja", "uker") || "-",
          kategoriAkses: importKategori,
        };
      })
      .filter((r) => r.nip && r.nama);
    if (rows.length === 0) {
      toast.error("Tidak ada baris valid. Kolom wajib: Personal Number, Nama, Unit Kerja");
      return;
    }
    const res = await importUndianPeserta({ data: { eventId: id, rows } });
    await refresh();
    toast.success(`${res.count} peserta diimpor`);
  }

  async function unduhTemplate() {
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.aoa_to_sheet([
      ["Personal Number", "Nama", "Unit Kerja"],
      ["12345678", "Budi Santoso", "Unit Bisnis Mikro"],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Peserta");
    XLSX.writeFile(wb, "template-peserta-undian.xlsx");
  }

  /* ------------------------------ pengaturan ------------------------------- */
  const [namaKategori, setNamaKategori] = useState("");
  const [tanggal, setTanggal] = useState("");
  const [logoLayout, setLogoLayout] = useState<UndianLogoLayout>(defaultUndianLogoLayout);
  useEffect(() => {
    if (event?.tanggal) setTanggal(event.tanggal);
  }, [event?.tanggal]);
  // Ikuti nilai tersimpan; dibandingkan sebagai teks agar refetch tidak menimpa editan.
  const savedLogoLayout = JSON.stringify(event?.logoLayout ?? defaultUndianLogoLayout);
  useEffect(() => {
    setLogoLayout(JSON.parse(savedLogoLayout) as UndianLogoLayout);
  }, [savedLogoLayout]);
  const [hadiahForm, setHadiahForm] = useState({ nama: "", kategoriId: "", jumlah: 1 });

  const tabs: { key: Tab; label: string; icon: typeof Gift }[] = [
    { key: "undian", label: "Undian", icon: Sparkles },
    { key: "laporan", label: "Laporan", icon: Trophy },
    { key: "peserta", label: "Peserta", icon: Users },
    { key: "pengaturan", label: "Pengaturan", icon: Settings },
  ];

  return (
    <AdminPage menuKey="tools">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Button asChild variant="ghost" size="sm" className="mb-1 -ml-2">
              <Link to="/admin/tools/undian">
                <ArrowLeft className="size-4" /> Kembali
              </Link>
            </Button>
            <h1 className="flex items-center gap-2 text-2xl font-bold">
              <Gift className="size-6" /> {event?.namaAcara ?? "Undian"}
            </h1>
            <p className="text-sm text-muted-foreground">
              {event?.namaKantor} · {formatTanggalIndo(event?.tanggal)}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {tabs.map((t) => (
              <Button
                key={t.key}
                size="sm"
                variant={tab === t.key ? "default" : "secondary"}
                onClick={() => setTab(t.key)}
              >
                <t.icon className="size-4" /> {t.label}
              </Button>
            ))}
          </div>
        </div>

        {q.isLoading ? <p className="text-sm text-muted-foreground">Memuat...</p> : null}

        {/* ------------------------------ PANGGUNG ------------------------------ */}
        {tab === "undian" && event ? (
          <div
            className="undian-stage rounded-3xl p-6 sm:p-8"
            style={{ ["--ud-accent" as string]: event.themeColor }}
          >
            <header className="text-center text-white">
              {event.logoUrl ? (
                <img
                  src={event.logoUrl}
                  alt="Logo acara"
                  className="mx-auto mb-4 object-contain"
                  style={undianLogoStyle(event.logoLayout)}
                />
              ) : null}
              <h2 className="text-3xl font-black uppercase tracking-wider drop-shadow-lg sm:text-4xl">
                {event.namaAcara}
              </h2>
              <p className="mt-2 text-xs font-semibold uppercase tracking-[0.2em] text-amber-300">
                {event.namaKantor} • {formatTanggalIndo(event.tanggal)}
              </p>
            </header>

            <div className="mt-6 rounded-3xl border border-white/25 bg-white/10 p-5 backdrop-blur-xl sm:p-6">
              <div className="mb-5 flex flex-wrap justify-center gap-3 text-center text-xs font-bold uppercase tracking-wide text-white">
                <span className="rounded-full bg-white/15 px-4 py-1.5">
                  Peserta: {peserta.length}
                </span>
                <span className="rounded-full bg-white/15 px-4 py-1.5">
                  Belum menang: {belumMenang}
                </span>
                <span className="rounded-full bg-white/15 px-4 py-1.5">
                  Pemenang: {sah.length}
                </span>
                {pemenang.length > sah.length ? (
                  <span className="rounded-full bg-red-500/40 px-4 py-1.5">
                    Diskualifikasi: {pemenang.length - sah.length}
                  </span>
                ) : null}
              </div>

              <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
                <div
                  className={`min-h-52 flex-1 rounded-2xl bg-black/25 p-4 text-center text-white sm:p-6 ${
                    cols === 2 ? "grid grid-cols-1 gap-3 sm:grid-cols-2" : "space-y-3"
                  }`}
                >
                  {hasil.map((w, i) => {
                    const dis = w.status === "dis";
                    const showPhoto = pakaiFoto(w);
                    const photoCls =
                      n > 5 ? "h-20 w-16" : n > 2 ? "h-28 w-24" : "h-48 w-40 sm:h-56 sm:w-44";
                    return (
                      <div
                        key={w.id}
                        className={`undian-pop flex items-center gap-4 rounded-xl px-5 text-left text-slate-900 ${sizes.card} ${
                          dis ? "bg-slate-300/90" : "bg-amber-300/95"
                        }`}
                      >
                        {showPhoto ? (
                          w.photoUrl ? (
                            <button
                              type="button"
                              title="Perbesar foto absensi"
                              onClick={() => setZoomPhoto(w.photoUrl ?? null)}
                              className={`shrink-0 overflow-hidden rounded-lg border-2 border-white/80 bg-black/20 shadow-lg ${photoCls}`}
                            >
                              <img
                                src={w.photoUrl}
                                alt={`Foto absensi ${w.namaPeserta}`}
                                className="size-full object-cover"
                              />
                            </button>
                          ) : (
                            <div
                              className={`flex shrink-0 items-center justify-center rounded-lg border-2 border-dashed border-slate-900/40 p-2 text-center text-[0.65rem] font-bold uppercase ${photoCls}`}
                            >
                              Tidak ada foto absensi
                            </div>
                          )
                        ) : null}
                        <div className={`min-w-0 flex-1 ${showPhoto ? "" : "text-center"}`}>
                          <div className="text-[0.65rem] font-bold uppercase tracking-widest opacity-70">
                            Pemenang {i + 1}
                            {dis ? " · DISKUALIFIKASI" : ""}
                          </div>
                          <div
                            className={`font-black uppercase leading-tight ${sizes.nama} ${dis ? "line-through opacity-60" : ""}`}
                          >
                            {w.namaPeserta}
                          </div>
                          <div className={`mt-1 font-semibold ${sizes.detail}`}>
                            {w.nip} — {w.unitKerja}
                          </div>
                          <div className="mt-1 text-[0.65rem] font-bold uppercase tracking-widest">
                            {w.hadiahNama}
                          </div>
                          {dis ? (
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <span className="rounded-full bg-red-600 px-2.5 py-0.5 text-[0.65rem] font-bold uppercase text-white">
                                {disAlasanLabel[(w.alasan as DisAlasan) ?? "foto"] ?? w.alasan}
                              </span>
                              <Button
                                size="sm"
                                disabled={rolling}
                                className="h-8 bg-slate-900 text-xs font-bold uppercase text-amber-300 hover:bg-slate-800"
                                onClick={() => void jalankanUndian({ hadiahNama: w.hadiahNama })}
                              >
                                <Sparkles className="size-3.5" /> Undi Pengganti
                              </Button>
                              <button
                                type="button"
                                className="text-[0.65rem] font-semibold underline opacity-70"
                                onClick={() => void batalDiskualifikasi(w)}
                              >
                                Batalkan
                              </button>
                            </div>
                          ) : !rolling ? (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {showPhoto ? (
                                <button
                                  type="button"
                                  className="rounded-md bg-slate-900/80 px-2 py-1 text-[0.65rem] font-bold uppercase text-white hover:bg-red-700"
                                  onClick={() => void diskualifikasi(w, "foto")}
                                >
                                  Dis: foto tidak sesuai
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className="rounded-md bg-slate-900/80 px-2 py-1 text-[0.65rem] font-bold uppercase text-white hover:bg-red-700"
                                onClick={() => void diskualifikasi(w, "tidak_hadir")}
                              >
                                Dis: tidak hadir
                              </button>
                            </div>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}

                  {rolling ? (
                    <div
                      className={`undian-glow flex min-h-40 items-center justify-center rounded-xl text-3xl font-black uppercase tracking-widest sm:text-5xl ${
                        cols === 2 ? "sm:col-span-2" : ""
                      }`}
                    >
                      {rollName || "• • •"}
                    </div>
                  ) : null}

                  {!rolling && hasil.length === 0 ? (
                    <div className="flex h-full min-h-40 flex-col items-center justify-center gap-2 opacity-80">
                      <Sparkles className="size-10 text-amber-300" />
                      <p className="text-lg font-semibold">Siap mengundi pemenang</p>
                    </div>
                  ) : null}
                </div>

                <div className="w-full shrink-0 space-y-4 lg:w-72">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold uppercase text-white">Kategori</Label>
                    <select
                      value={kategoriId}
                      onChange={(e) => setKategoriId(e.target.value)}
                      className="h-10 w-full rounded-md border border-white/30 bg-white/90 px-3 text-sm text-slate-900"
                    >
                      <option value="">Pilih kategori</option>
                      {kategori.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.nama}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold uppercase text-white">Hadiah</Label>
                    <select
                      value={hadiahId}
                      disabled={!kategoriId}
                      onChange={(e) => setHadiahId(e.target.value)}
                      className="h-10 w-full rounded-md border border-white/30 bg-white/90 px-3 text-sm text-slate-900 disabled:opacity-60"
                    >
                      <option value="">{kategoriId ? "Pilih hadiah" : "Pilih kategori dulu"}</option>
                      {hadiahTersedia.map((h) => {
                        const sisa = sisaKuotaHadiah(h, pemenang);
                        return (
                          <option key={h.id} value={h.id} disabled={sisa === 0}>
                            {h.nama} (sisa {sisa}/{h.jumlah})
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold uppercase text-white">
                      Jumlah {sisaKuota !== null ? `(maks ${maxJumlah})` : ""}
                    </Label>
                    <select
                      value={jumlah}
                      disabled={!hadiahId}
                      onChange={(e) => setJumlah(Number(e.target.value) || 1)}
                      className="h-10 w-full rounded-md border border-white/30 bg-white/90 px-3 text-sm text-slate-900 disabled:opacity-60"
                    >
                      {Array.from({ length: maxJumlah }, (_, i) => i + 1).map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>

                  <Button
                    onClick={() => void jalankanUndian()}
                    disabled={rolling || !hadiahId}
                    size="lg"
                    className="h-11 w-full bg-amber-400 font-black uppercase tracking-wide text-slate-900 hover:bg-amber-300"
                  >
                    {rolling ? "Mengundi..." : "Mulai Undian"}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {zoomPhoto ? (
          <div
            role="dialog"
            aria-label="Foto absensi"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
            onClick={() => setZoomPhoto(null)}
          >
            <img
              src={zoomPhoto.replace(/sz=w\d+/, "sz=w2000")}
              alt="Foto absensi pemenang"
              className="max-h-full max-w-full rounded-xl object-contain shadow-2xl"
            />
            <button
              type="button"
              className="absolute right-4 top-4 rounded-full bg-white/90 px-3 py-1 text-sm font-semibold text-slate-900"
            >
              Tutup
            </button>
          </div>
        ) : null}

        {/* ------------------------------- LAPORAN ------------------------------ */}
        {tab === "laporan" ? (
          <div className="glass-card space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold uppercase tracking-wide">Laporan Pemenang</h2>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => void exportExcel()}>
                  <FileDown className="size-4" /> Export Excel
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={async () => {
                    const ok = await confirm({
                      title: "Reset seluruh pemenang?",
                      description: "Semua data pemenang pada event ini akan dihapus.",
                      destructive: true,
                    });
                    if (!ok) return;
                    await resetUndianPemenang({ data: { eventId: id } });
                    setHasil([]);
                    await refresh();
                    toast.success("Data pemenang direset");
                  }}
                >
                  <RotateCcw className="size-4" /> Reset Pemenang
                </Button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/60">
                  <tr>
                    {["No", "Personal Number", "Nama", "Unit Kerja", "Kategori", "Hadiah", "Waktu", "Status"].map(
                      (h) => (
                        <th key={h} className="whitespace-nowrap px-3 py-2 text-left font-semibold">
                          {h}
                        </th>
                      ),
                    )}
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {pemenang.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-3 py-8 text-center text-muted-foreground">
                        Belum ada pemenang.
                      </td>
                    </tr>
                  ) : null}
                  {pemenang.map((p, i) => (
                    <tr
                      key={p.id}
                      className={`border-t border-border/60 ${p.status === "dis" ? "text-muted-foreground" : ""}`}
                    >
                      <td className="px-3 py-2">{i + 1}</td>
                      <td className="px-3 py-2 font-mono">{p.nip}</td>
                      <td
                        className={`px-3 py-2 font-semibold ${p.status === "dis" ? "line-through" : ""}`}
                      >
                        {p.photoUrl ? (
                          <button
                            type="button"
                            className="mr-2 inline-block size-8 overflow-hidden rounded align-middle"
                            onClick={() => setZoomPhoto(p.photoUrl ?? null)}
                            title="Lihat foto absensi"
                          >
                            <img src={p.photoUrl} alt="" className="size-full object-cover" />
                          </button>
                        ) : null}
                        {p.namaPeserta}
                      </td>
                      <td className="px-3 py-2">{p.unitKerja}</td>
                      <td className="px-3 py-2">{p.kategoriNama}</td>
                      <td className="px-3 py-2">{p.hadiahNama}</td>
                      <td className="whitespace-nowrap px-3 py-2">{formatWaktu(p.createdAt)}</td>
                      <td className="px-3 py-2">
                        {p.status === "dis" ? (
                          <div className="flex flex-col items-start gap-1">
                            <span className="rounded-full bg-destructive/15 px-2 py-0.5 text-xs font-semibold text-destructive">
                              Dis: {disAlasanLabel[p.alasan as DisAlasan] ?? p.alasan}
                            </span>
                            <button
                              type="button"
                              className="text-xs underline"
                              onClick={() => void batalDiskualifikasi(p)}
                            >
                              Batalkan
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-col items-start gap-1">
                            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                              Menang
                            </span>
                            <div className="flex gap-2 text-xs">
                              <button
                                type="button"
                                className="underline"
                                onClick={() => void diskualifikasi(p, "foto")}
                              >
                                Dis foto
                              </button>
                              <button
                                type="button"
                                className="underline"
                                onClick={() => void diskualifikasi(p, "tidak_hadir")}
                              >
                                Dis tidak hadir
                              </button>
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={async () => {
                            await deleteUndianPemenang({ data: { eventId: id, id: p.id } });
                            await refresh();
                          }}
                        >
                          <Trash2 className="size-4 text-destructive" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}

        {/* ------------------------------- PESERTA ------------------------------ */}
        {tab === "peserta" ? (
          <div className="glass-card space-y-4 p-5">
            <h2 className="text-lg font-bold uppercase tracking-wide">
              Peserta ({peserta.length})
            </h2>

            {event ? (
              <UndianAbsensiSyncCard
                eventId={id}
                sync={event.absensiSync}
                kategori={kategori}
                stats={q.data?.absensi ?? null}
                onChanged={refresh}
              />
            ) : null}

            <div className="grid gap-3 rounded-xl border border-border/60 p-3">
              <div className="grid gap-2">
                <Label className="text-xs font-bold uppercase">
                  1. Kategori peserta untuk penambahan ini
                </Label>
                <select
                  value={importKategori}
                  onChange={(e) => setImportKategori(e.target.value)}
                  className="h-10 w-full max-w-sm rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="all">Semua Kategori</option>
                  {kategori.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.nama}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="default" onClick={() => setPickerOpen(true)}>
                  <Users className="size-4" /> Impor dari Data Pekerja
                </Button>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-secondary px-3 py-2 text-sm font-semibold">
                  <Upload className="size-4" /> Upload Excel Peserta
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void onImportFile(f);
                      e.target.value = "";
                    }}
                  />
                </label>
                <Button variant="outline" onClick={() => void unduhTemplate()}>
                  Unduh Template
                </Button>
                <Button
                  variant="destructive"
                  onClick={async () => {
                    const ok = await confirm({
                      title: "Hapus SEMUA peserta?",
                      description: event?.absensiSync.absensiEventId
                        ? "Seluruh peserta dihapus. Peserta dari absensi yang dihapus tidak akan masuk lagi (bisa dipulihkan); yang baru absen setelah ini tetap masuk otomatis."
                        : "Seluruh peserta undian pada event ini akan dihapus.",
                      destructive: true,
                    });
                    if (!ok) return;
                    await deleteAllUndianPeserta({ data: { eventId: id } });
                    await refresh();
                  }}
                >
                  <Trash2 className="size-4" /> Hapus Semua
                </Button>
              </div>
            </div>

            <form
              className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto]"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!pesertaForm.nip || !pesertaForm.nama) return;
                await addUndianPeserta({
                  data: {
                    eventId: id,
                    nip: pesertaForm.nip,
                    nama: pesertaForm.nama,
                    unitKerja: pesertaForm.unitKerja || "-",
                    kategoriAkses: pesertaForm.kategoriAkses,
                  },
                });
                setPesertaForm({ nip: "", nama: "", unitKerja: "", kategoriAkses: "all" });
                await refresh();
              }}
            >
              <Input
                placeholder="Personal Number"
                value={pesertaForm.nip}
                onChange={(e) => setPesertaForm({ ...pesertaForm, nip: e.target.value })}
              />
              <Input
                placeholder="Nama"
                value={pesertaForm.nama}
                onChange={(e) => setPesertaForm({ ...pesertaForm, nama: e.target.value })}
              />
              <Input
                placeholder="Unit Kerja"
                value={pesertaForm.unitKerja}
                onChange={(e) => setPesertaForm({ ...pesertaForm, unitKerja: e.target.value })}
              />
              <select
                value={pesertaForm.kategoriAkses}
                onChange={(e) =>
                  setPesertaForm({ ...pesertaForm, kategoriAkses: e.target.value })
                }
                className="h-10 rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="all">Semua Kategori</option>
                {kategori.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.nama}
                  </option>
                ))}
              </select>
              <Button type="submit">
                <Plus className="size-4" /> Tambah
              </Button>
            </form>

            <Input
              value={cari}
              onChange={(e) => setCari(e.target.value)}
              placeholder="Cari nama / personal number"
              className="max-w-xs"
            />

            <div className="max-h-96 overflow-auto rounded-xl border border-border/60">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-muted/80">
                  <tr>
                    <th className="px-3 py-2 text-left">Personal Number</th>
                    <th className="px-3 py-2 text-left">Nama</th>
                    <th className="px-3 py-2 text-left">Unit Kerja</th>
                    <th className="px-3 py-2 text-left">Kategori</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {filtered.slice(0, 500).map((p) => (
                    <tr key={p.id} className="border-t border-border/60">
                      <td className="px-3 py-1.5 font-mono">{p.nip}</td>
                      <td className="px-3 py-1.5">
                        {p.nama}
                        {p.dariAbsensi ? (
                          <span className="ml-2 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">
                            Absensi
                          </span>
                        ) : null}
                        {pemenangIds.has(p.id) ? (
                          <span className="ml-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                            Menang
                          </span>
                        ) : null}
                        {!p.aktif ? (
                          <span className="ml-1 rounded-full bg-destructive/15 px-2 py-0.5 text-[10px] font-semibold text-destructive">
                            Nonaktif / tidak hadir
                          </span>
                        ) : null}
                      </td>
                      <td className="px-3 py-1.5">{p.unitKerja}</td>
                      <td className="px-3 py-1.5">
                        <select
                          aria-label={`Kategori undian ${p.nama}`}
                          value={
                            p.kategoriAkses === "all" ||
                            kategori.some((k) => k.id === p.kategoriAkses)
                              ? p.kategoriAkses
                              : "all"
                          }
                          onChange={async (e) => {
                            try {
                              await setUndianPesertaKategori({
                                data: { eventId: id, id: p.id, kategoriAkses: e.target.value },
                              });
                              await refresh();
                              toast.success(
                                `${p.nama}: ${namaKategoriAkses(e.target.value)}`,
                              );
                            } catch (err) {
                              toast.error(err instanceof Error ? err.message : "Gagal mengubah");
                            }
                          }}
                          className="h-8 w-full min-w-36 rounded-md border border-input bg-background px-2 text-xs"
                        >
                          <option value="all">Semua Kategori</option>
                          {kategori.map((k) => (
                            <option key={k.id} value={k.id}>
                              Hanya {k.nama}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="flex items-center gap-1 px-3 py-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-8 px-2 text-xs"
                          title={
                            p.aktif
                              ? "Nonaktifkan (tidak hadir): tidak ikut diundi"
                              : "Aktifkan lagi: ikut diundi"
                          }
                          onClick={async () => {
                            try {
                              await setUndianPesertaAktif({
                                data: { eventId: id, id: p.id, aktif: !p.aktif },
                              });
                              await refresh();
                            } catch (err) {
                              toast.error(err instanceof Error ? err.message : "Gagal mengubah");
                            }
                          }}
                        >
                          {p.aktif ? "Tidak hadir" : "Aktifkan"}
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Hapus ${p.nama}`}
                          onClick={async () => {
                            const ok = await confirm({
                              title: `Hapus ${p.nama} dari peserta?`,
                              description: p.dariAbsensi
                                ? "Peserta dari absensi ini tidak akan ditambahkan lagi saat sinkron (bisa dipulihkan lewat tombol Pulihkan)."
                                : "Peserta akan dihapus dari daftar undian ini.",
                              destructive: true,
                            });
                            if (!ok) return;
                            await deleteUndianPeserta({ data: { eventId: id, id: p.id } });
                            await refresh();
                          }}
                        >
                          <Trash2 className="size-4 text-destructive" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}

        {/* ------------------------------ PENGATURAN ---------------------------- */}
        {tab === "pengaturan" && event ? (
          <div className="space-y-4">
            <div className="glass-card space-y-3 p-5">
              <h2 className="text-lg font-bold uppercase tracking-wide">Identitas Acara</h2>
              <form
                className="grid gap-3 sm:grid-cols-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const fd = new FormData(e.currentTarget);
                  await saveUndianEvent({
                    data: {
                      id,
                      namaAcara: String(fd.get("namaAcara") ?? ""),
                      namaKantor: String(fd.get("namaKantor") ?? ""),
                      tanggal: tanggal,
                      themeColor: String(fd.get("themeColor") ?? "#1d6eb7"),
                      logoUrl: String(fd.get("logoUrl") ?? "") || null,
                      logoLayout,
                      bgUrl: String(fd.get("bgUrl") ?? "") || null,
                    },
                  });
                  await refresh();
                  toast.success("Pengaturan disimpan");
                }}
              >
                <div className="space-y-1.5">
                  <Label>Nama Acara</Label>
                  <Input name="namaAcara" defaultValue={event.namaAcara} />
                </div>
                <div className="space-y-1.5">
                  <Label>Nama Kantor</Label>
                  <Input name="namaKantor" defaultValue={event.namaKantor} />
                </div>
                <div className="space-y-1.5">
                  <Label>Tanggal</Label>
                  <DatePickerField value={tanggal} onChange={setTanggal} />
                </div>
                <div className="space-y-1.5">
                  <Label>Warna Tema</Label>
                  <Input
                    name="themeColor"
                    type="color"
                    className="h-10 p-1"
                    defaultValue={event.themeColor}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>URL Logo</Label>
                  <Input name="logoUrl" defaultValue={event.logoUrl ?? ""} />
                </div>
                <div className="space-y-1.5">
                  <Label>URL Background</Label>
                  <Input name="bgUrl" defaultValue={event.bgUrl ?? ""} />
                </div>
                {event.logoUrl ? (
                  <div className="space-y-2 sm:col-span-2">
                    <Label>Posisi & ukuran logo</Label>
                    <div className="grid gap-3 md:grid-cols-2">
                      <div
                        className="flex h-56 items-start justify-center overflow-hidden rounded-lg pt-6"
                        style={{ background: event.themeColor }}
                      >
                        <img
                          src={event.logoUrl}
                          alt="Pratinjau logo"
                          className="object-contain"
                          style={undianLogoStyle(logoLayout)}
                        />
                      </div>
                      <LogoAdjuster
                        sizeLabel="Tinggi logo"
                        value={logoLayout}
                        defaults={defaultUndianLogoLayout}
                        onChange={setLogoLayout}
                        size={{ min: 16, max: 320 }}
                        x={{ min: -600, max: 600 }}
                        y={{ min: -200, max: 300 }}
                      />
                    </div>
                  </div>
                ) : null}
                <div className="sm:col-span-2">
                  <Button type="submit">Simpan Pengaturan</Button>
                </div>
              </form>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="glass-card space-y-3 p-5">
                <h2 className="text-lg font-bold uppercase tracking-wide">Kategori Undian</h2>
                <form
                  className="flex gap-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!namaKategori.trim()) return;
                    await addUndianKategori({
                      data: { eventId: id, nama: namaKategori.trim() },
                    });
                    setNamaKategori("");
                    await refresh();
                  }}
                >
                  <Input
                    value={namaKategori}
                    onChange={(e) => setNamaKategori(e.target.value)}
                    placeholder="Nama kategori"
                  />
                  <Button type="submit">
                    <Plus className="size-4" />
                  </Button>
                </form>
                <ul className="space-y-2">
                  {kategori.map((k) => (
                    <li
                      key={k.id}
                      className="flex items-center justify-between rounded-lg bg-muted/60 px-3 py-2"
                    >
                      <span className="font-semibold">{k.nama}</span>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={async () => {
                          await deleteUndianKategori({ data: { eventId: id, id: k.id } });
                          await refresh();
                        }}
                      >
                        <Trash2 className="size-4 text-destructive" />
                      </Button>
                    </li>
                  ))}
                  {kategori.length === 0 ? (
                    <li className="text-sm text-muted-foreground">Belum ada kategori.</li>
                  ) : null}
                </ul>
              </div>

              <div className="glass-card space-y-3 p-5">
                <h2 className="text-lg font-bold uppercase tracking-wide">Daftar Hadiah</h2>
                <form
                  className="grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto]"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!hadiahForm.nama.trim()) return;
                    if (!hadiahForm.kategoriId) {
                      toast.error("Pilih kategori hadiah terlebih dahulu.");
                      return;
                    }
                    await addUndianHadiah({
                      data: {
                        eventId: id,
                        nama: hadiahForm.nama.trim(),
                        kategoriId: hadiahForm.kategoriId,
                        jumlah: hadiahForm.jumlah,
                      },
                    });
                    setHadiahForm({ nama: "", kategoriId: "", jumlah: 1 });
                    await refresh();
                  }}
                >
                  <Input
                    value={hadiahForm.nama}
                    onChange={(e) => setHadiahForm({ ...hadiahForm, nama: e.target.value })}
                    placeholder="Nama hadiah"
                  />
                  <select
                    value={hadiahForm.kategoriId}
                    onChange={(e) => setHadiahForm({ ...hadiahForm, kategoriId: e.target.value })}
                    className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value="">Pilih kategori…</option>
                    {kategori.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.nama}
                      </option>
                    ))}
                  </select>
                  <Input
                    type="number"
                    min={1}
                    value={hadiahForm.jumlah}
                    onChange={(e) =>
                      setHadiahForm({ ...hadiahForm, jumlah: Number(e.target.value) || 1 })
                    }
                    className="w-20"
                  />
                  <Button type="submit" disabled={kategori.length === 0}>
                    <Plus className="size-4" />
                  </Button>
                </form>
                {kategori.length === 0 ? (
                  <p className="text-sm text-destructive">
                    Buat kategori dulu sebelum menambah hadiah.
                  </p>
                ) : null}
                <ul className="space-y-2">
                  {hadiah.map((h) => (
                    <li
                      key={h.id}
                      className="flex items-center justify-between rounded-lg bg-muted/60 px-3 py-2"
                    >
                      <span className="font-semibold">
                        {h.nama} <span className="text-muted-foreground">×{h.jumlah}</span>
                        <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-bold text-primary">
                          {kategori.find((k) => k.id === h.kategoriId)?.nama ?? "Tanpa kategori"}
                        </span>
                      </span>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={async () => {
                          await deleteUndianHadiah({ data: { eventId: id, id: h.id } });
                          await refresh();
                        }}
                      >
                        <Trash2 className="size-4 text-destructive" />
                      </Button>
                    </li>
                  ))}
                  {hadiah.length === 0 ? (
                    <li className="text-sm text-muted-foreground">Belum ada hadiah.</li>
                  ) : null}
                </ul>
              </div>
            </div>
          </div>
        ) : null}

        <UndianPesertaPicker
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          existingNips={peserta.map((p) => p.nip)}
          onImport={async (rows: PickedEmployee[]) => {
            const res = await importUndianPeserta({
              data: {
                eventId: id,
                rows: rows.map((r) => ({
                  nip: r.nip,
                  nama: r.nama,
                  unitKerja: r.unitKerja,
                  kategoriAkses: importKategori,
                })),
              },
            });
            await refresh();
            toast.success(
              res.count ? `${res.count} pekerja ditambahkan` : "Tidak ada pekerja baru",
            );
          }}
        />
      </div>
    </AdminPage>
  );
}

/** Tinggi & geser logo di panggung undian. */
function undianLogoStyle(l: UndianLogoLayout | undefined) {
  const v = l ?? defaultUndianLogoLayout;
  return {
    height: v.size,
    transform: v.x || v.y ? `translate(${v.x}px, ${v.y}px)` : undefined,
  };
}
