/** Tipe & helper klien untuk SuperIT Apps — Undian. */

export type UndianSettings = {
  id: string;
  namaAcara: string;
  namaKantor: string;
  tanggal: string;
  themeColor: string;
  logoUrl: string | null;
  /** Tinggi (px) & geser (px) logo di panggung undian. */
  logoLayout: UndianLogoLayout;
  bgUrl: string | null;
  /** Tautan ke Absensi Event untuk mengisi peserta otomatis. */
  absensiSync: UndianAbsensiSync;
};

export type UndianAbsensiSync = {
  /** ID absensi event sumber peserta; null = tidak ditautkan. */
  absensiEventId: string | null;
  /** Kategori akses untuk peserta dari absensi ("all" atau ID kategori). */
  kategoriAkses: string;
  /** Kunci peserta (Personal Number) yang dihapus admin, tidak disinkron ulang. */
  excluded: string[];
  /** Tampilkan foto selfie absensi pemenang di panggung. */
  showPhoto: boolean;
  /** ID kategori yang menampilkan foto; kosong = semua kategori. */
  photoKategori: string[];
};

/** Apakah pemenang di kategori ini perlu ditampilkan foto absensinya. */
export function fotoBerlaku(
  sync: UndianAbsensiSync,
  kategoriNama: string,
  kategori: UndianKategori[],
) {
  if (!sync.showPhoto || !sync.absensiEventId) return false;
  if (!sync.photoKategori.length) return true;
  return kategori.some((k) => sync.photoKategori.includes(k.id) && k.nama === kategoriNama);
}

export function normalizeAbsensiSync(raw: unknown): UndianAbsensiSync {
  const src = (raw ?? {}) as Record<string, unknown>;
  const id = src["absensiEventId"];
  const kat = src["kategoriAkses"];
  const ex = src["excluded"];
  return {
    absensiEventId: typeof id === "string" && id ? id : null,
    kategoriAkses: typeof kat === "string" && kat ? kat : "all",
    excluded: Array.isArray(ex) ? ex.filter((v): v is string => typeof v === "string") : [],
    showPhoto: src["showPhoto"] === true,
    photoKategori: Array.isArray(src["photoKategori"])
      ? (src["photoKategori"] as unknown[]).filter((v): v is string => typeof v === "string")
      : [],
  };
}

export type UndianLogoLayout = { size: number; x: number; y: number };

export const defaultUndianLogoLayout: UndianLogoLayout = { size: 80, x: 0, y: 0 };

export function normalizeUndianLogoLayout(raw: unknown): UndianLogoLayout {
  const src = (raw ?? {}) as Record<string, unknown>;
  const d = defaultUndianLogoLayout;
  const num = (v: unknown, def: number) => (Number.isFinite(Number(v)) ? Number(v) : def);
  return { size: num(src["size"], d.size), x: num(src["x"], d.x), y: num(src["y"], d.y) };
}

export type UndianKategori = { id: string; nama: string };

export type UndianHadiah = {
  id: string;
  nama: string;
  kategoriId: string | null;
  jumlah: number;
};

export type UndianPeserta = {
  id: string;
  nip: string;
  nama: string;
  unitKerja: string;
  kategoriAkses: string;
  aktif: boolean;
  /** Peserta ini berasal dari absensi yang ditautkan. */
  dariAbsensi?: boolean;
};

/** Pilihan absensi event untuk ditautkan ke undian. */
export type UndianAbsensiOption = { id: string; nama: string; tanggal: string; jumlah: number };

export type UndianPemenang = {
  id: string;
  pesertaId: string | null;
  namaPeserta: string;
  nip: string;
  unitKerja: string;
  kategoriNama: string;
  hadiahNama: string;
  createdAt: string;
  /** "menang" atau "dis" (didiskualifikasi). */
  status: "menang" | "dis";
  /** Alasan diskualifikasi. */
  alasan: string | null;
  /** Foto selfie absensi (bila opsi tampilkan foto aktif). */
  photoUrl?: string | null;
};

export type DisAlasan = "foto" | "tidak_hadir";

export const disAlasanLabel: Record<DisAlasan, string> = {
  foto: "Foto absensi tidak sesuai aturan",
  tidak_hadir: "Tidak hadir",
};

/** Pemenang sah (bukan yang didiskualifikasi). */
export const pemenangSah = (list: UndianPemenang[]) => list.filter((p) => p.status !== "dis");

const BULAN = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

export function formatTanggalIndo(dateStr?: string | null) {
  if (!dateStr) return "-";
  const [y, m, d] = dateStr.split("-");
  if (!y || !m || !d) return dateStr;
  return `${parseInt(d, 10)} ${BULAN[parseInt(m, 10) - 1] ?? m} ${y}`;
}

export function formatWaktu(iso?: string | null) {
  if (!iso) return "-";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" });
}

/** Sisa kuota hadiah = jumlah dikurangi pemenang yang sudah menerima hadiah itu. */
export function sisaKuotaHadiah(hadiah: UndianHadiah, pemenang: UndianPemenang[]) {
  const terpakai = pemenangSah(pemenang).filter((p) => p.hadiahNama === hadiah.nama).length;
  return Math.max(0, (Number(hadiah.jumlah) || 0) - terpakai);
}
