/** Helper server-only untuk SuperIT Apps — Undian. */
import type {
  UndianHadiah,
  UndianKategori,
  UndianPemenang,
  UndianPeserta,
  UndianSettings,
  UndianLogoLayout,
} from "@/lib/undian-ui";
import { normalizeAbsensiSync, normalizeUndianLogoLayout } from "@/lib/undian-ui";
import type { DisAlasan, UndianAbsensiOption, UndianAbsensiSync } from "@/lib/undian-ui";

type Db = { from: (t: string) => any };
type Row = Record<string, any>;

async function admin(): Promise<Db> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Db;
}

export function toSettings(row: Row): UndianSettings {
  return {
    id: String(row["id"]),
    namaAcara: String(row["nama_acara"] ?? "Undian Doorprize"),
    namaKantor: String(row["nama_kantor"] ?? "BRI BO Pringsewu"),
    tanggal: String(row["tanggal"] ?? ""),
    themeColor: String(row["theme_color"] ?? "#1d6eb7"),
    logoUrl: row["logo_url"] ?? null,
    logoLayout: normalizeUndianLogoLayout(row["logo_layout"]),
    absensiSync: normalizeAbsensiSync(row["absensi_sync"]),
    bgUrl: row["bg_url"] ?? null,
  };
}

const toKategori = (r: Row): UndianKategori => ({ id: String(r["id"]), nama: String(r["nama"]) });

const toHadiah = (r: Row): UndianHadiah => ({
  id: String(r["id"]),
  nama: String(r["nama"]),
  kategoriId: r["kategori_id"] ? String(r["kategori_id"]) : null,
  jumlah: Number(r["jumlah"] ?? 1),
});

const toPeserta = (r: Row): UndianPeserta => ({
  id: String(r["id"]),
  nip: String(r["nip"] ?? ""),
  nama: String(r["nama"] ?? ""),
  unitKerja: String(r["unit_kerja"] ?? "-"),
  kategoriAkses: String(r["kategori_akses"] ?? "all"),
  aktif: r["aktif"] !== false,
});

const toPemenang = (r: Row): UndianPemenang => ({
  id: String(r["id"]),
  pesertaId: r["peserta_id"] ? String(r["peserta_id"]) : null,
  namaPeserta: String(r["nama_peserta"] ?? ""),
  nip: String(r["nip"] ?? ""),
  unitKerja: String(r["unit_kerja"] ?? "-"),
  kategoriNama: String(r["kategori_nama"] ?? "-"),
  hadiahNama: String(r["hadiah_nama"] ?? "-"),
  createdAt: String(r["created_at"] ?? ""),
  status: r["status"] === "dis" ? "dis" : "menang",
  alasan: r["alasan"] ? String(r["alasan"]) : null,
});

/* ------------------------------- otorisasi ------------------------------- */

export async function isPanelAdmin(userId: string) {
  const db = await admin();
  const { data } = await db.from("user_roles").select("role").eq("user_id", userId);
  const roles = (data ?? []).map((r: { role: string }) => r.role);
  return roles.includes("superadmin") || roles.includes("it_admin");
}

export async function assertAdmin(userId: string) {
  if (!(await isPanelAdmin(userId))) throw new Error("Akses admin diperlukan.");
}

/* --------------------------------- event --------------------------------- */

export async function listEvents() {
  const db = await admin();
  const { data, error } = await db
    .from("undian_events")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  const events = (data ?? []).map(toSettings);
  const counts: Record<string, { peserta: number; pemenang: number }> = {};
  for (const ev of events) counts[ev.id] = { peserta: 0, pemenang: 0 };
  const [{ data: ps }, { data: pm }] = await Promise.all([
    db.from("undian_peserta").select("event_id"),
    db.from("undian_pemenang").select("event_id"),
  ]);
  for (const r of (ps ?? []) as Row[]) {
    const c = counts[String(r["event_id"])];
    if (c) c.peserta += 1;
  }
  for (const r of (pm ?? []) as Row[]) {
    const c = counts[String(r["event_id"])];
    if (c) c.pemenang += 1;
  }
  return { events, counts };
}

export type SaveEventPayload = {
  id?: string;
  namaAcara: string;
  namaKantor: string;
  tanggal: string;
  themeColor: string;
  logoUrl: string | null;
  logoLayout?: UndianLogoLayout;
  bgUrl: string | null;
};

export async function saveEvent(payload: SaveEventPayload, userId: string) {
  const db = await admin();
  const row: Record<string, unknown> = {
    nama_acara: payload.namaAcara,
    nama_kantor: payload.namaKantor,
    tanggal: payload.tanggal,
    theme_color: payload.themeColor,
    logo_url: payload.logoUrl,
    bg_url: payload.bgUrl,
    updated_at: new Date().toISOString(),
  };
  if (payload.logoLayout) row["logo_layout"] = normalizeUndianLogoLayout(payload.logoLayout);
  /** Kolom logo_layout opsional (sql/logo-layout.sql) — dilepas bila belum ada. */
  const missingLayout = (msg?: string) =>
    "logo_layout" in row &&
    !!msg &&
    msg.includes("logo_layout") &&
    /column|schema cache/i.test(msg);
  if (payload.id) {
    let { error } = await db.from("undian_events").update(row).eq("id", payload.id);
    if (error && missingLayout(error.message)) {
      delete row["logo_layout"];
      ({ error } = await db.from("undian_events").update(row).eq("id", payload.id));
    }
    if (error) throw new Error(error.message);
    return payload.id;
  }
  row["created_by"] = userId;
  let { data, error } = await db.from("undian_events").insert(row).select("id").maybeSingle();
  if (error && missingLayout(error.message)) {
    delete row["logo_layout"];
    ({ data, error } = await db.from("undian_events").insert(row).select("id").maybeSingle());
  }
  if (error) throw new Error(error.message);
  return String(data?.id);
}

export async function deleteEvent(id: string) {
  const db = await admin();
  const { error } = await db.from("undian_events").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

export async function eventDetail(eventId: string) {
  const db = await admin();
  const synced = await syncPesertaFromAbsensi(eventId).catch((e) => {
    console.error("Sinkron peserta dari absensi gagal:", e);
    return null;
  });
  const [ev, kat, had, pes, pem] = await Promise.all([
    db.from("undian_events").select("*").eq("id", eventId).maybeSingle(),
    db.from("undian_kategori").select("*").eq("event_id", eventId).order("created_at"),
    db.from("undian_hadiah").select("*").eq("event_id", eventId).order("created_at"),
    db.from("undian_peserta").select("*").eq("event_id", eventId).order("nama"),
    db
      .from("undian_pemenang")
      .select("*")
      .eq("event_id", eventId)
      .order("created_at", { ascending: true }),
  ]);
  if (!ev.data) throw new Error("Event undian tidak ditemukan.");
  return {
    event: toSettings(ev.data),
    kategori: (kat.data ?? []).map(toKategori),
    hadiah: (had.data ?? []).map(toHadiah),
    peserta: (pes.data ?? []).map((r: Row) => ({
      ...toPeserta(r),
      dariAbsensi: synced?.keys.has(String(r["nip"])) ?? false,
    })),
    pemenang: await withPhotos(eventId, (pem.data ?? []).map(toPemenang)),
    absensi: synced
      ? { total: synced.total, ditambahkan: synced.added, dikecualikan: synced.excluded }
      : null,
  };
}

/* ------------------------------ kategori/hadiah --------------------------- */

export async function addKategori(eventId: string, nama: string) {
  const db = await admin();
  const { error } = await db.from("undian_kategori").insert({ event_id: eventId, nama });
  if (error) throw new Error(error.message);
}

export async function deleteKategori(eventId: string, id: string) {
  const db = await admin();
  const { error } = await db.from("undian_kategori").delete().eq("id", id).eq("event_id", eventId);
  if (error) throw new Error(error.message);
}

export async function addHadiah(
  eventId: string,
  input: { nama: string; kategoriId: string; jumlah: number },
) {
  const db = await admin();
  const { error } = await db.from("undian_hadiah").insert({
    event_id: eventId,
    kategori_id: input.kategoriId,
    nama: input.nama,
    jumlah: Math.max(1, Number(input.jumlah) || 1),
  });
  if (error) throw new Error(error.message);
}

export async function deleteHadiah(eventId: string, id: string) {
  const db = await admin();
  const { error } = await db.from("undian_hadiah").delete().eq("id", id).eq("event_id", eventId);
  if (error) throw new Error(error.message);
}

/* -------------------------------- peserta -------------------------------- */

export type PesertaInput = {
  nip: string;
  nama: string;
  unitKerja: string;
  kategoriAkses: string;
};

export async function addPeserta(eventId: string, input: PesertaInput) {
  const db = await admin();
  const { error } = await db.from("undian_peserta").insert({
    event_id: eventId,
    nip: input.nip,
    nama: input.nama,
    unit_kerja: input.unitKerja || "-",
    kategori_akses: input.kategoriAkses || "all",
    aktif: true,
  });
  if (error) throw new Error(error.message);
}

export async function importPeserta(eventId: string, rows: PesertaInput[]) {
  const db = await admin();
  const clean = (rows ?? []).filter((r) => r.nip && r.nama).slice(0, 5000);
  if (clean.length === 0) return { ok: false, count: 0 };
  const { error } = await db.from("undian_peserta").insert(
    clean.map((r) => ({
      event_id: eventId,
      nip: r.nip,
      nama: r.nama,
      unit_kerja: r.unitKerja || "-",
      kategori_akses: r.kategoriAkses || "all",
      aktif: true,
    })),
  );
  if (error) throw new Error(error.message);
  return { ok: true, count: clean.length };
}

/** Daftar pekerja untuk picker impor peserta (lengkap dengan jabatan). */
export type EmployeeOption = { nip: string; nama: string; unitKerja: string; jabatan: string };

export async function listEmployeeOptions(): Promise<EmployeeOption[]> {
  const db = await admin();
  const { data, error } = await db
    .from("employees")
    .select("nama,personal_number,uker:ukers(nama_uker),jabatan:job_titles(nama_jabatan)")
    .not("personal_number", "is", null)
    .is("archived_at", null)
    .order("nama", { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[])
    .map((r) => ({
      nip: String(r["personal_number"] ?? "").trim(),
      nama: String(r["nama"] ?? "").trim(),
      unitKerja: String(r["uker"]?.["nama_uker"] ?? "-"),
      jabatan: String(r["jabatan"]?.["nama_jabatan"] ?? "-"),
    }))
    .filter((r) => r.nip && r.nama);
}

/** Impor peserta langsung dari Data Pekerja web app ini. */
export async function importPesertaFromEmployees(eventId: string, kategoriAkses: string) {
  const db = await admin();
  const options = await listEmployeeOptions();
  const existing = await db.from("undian_peserta").select("nip").eq("event_id", eventId);
  const already = new Set((existing.data ?? []).map((r: Row) => String(r["nip"])));
  const rows: PesertaInput[] = options
    .filter((o) => !already.has(o.nip))
    .map((o) => ({ nip: o.nip, nama: o.nama, unitKerja: o.unitKerja, kategoriAkses }));
  return importPeserta(eventId, rows);
}

export async function deletePeserta(eventId: string, id: string) {
  const db = await admin();
  const { data: row } = await db
    .from("undian_peserta")
    .select("nip")
    .eq("id", id)
    .eq("event_id", eventId)
    .maybeSingle();
  const { error } = await db.from("undian_peserta").delete().eq("id", id).eq("event_id", eventId);
  if (error) throw new Error(error.message);
  // Bila undian ditautkan ke absensi, catat agar peserta ini tidak ditambahkan lagi.
  const sync = await readAbsensiSync(eventId);
  const nip = row ? String(row["nip"]) : "";
  if (sync.absensiEventId && nip && !sync.excluded.includes(nip)) {
    await writeAbsensiSync(eventId, { ...sync, excluded: [...sync.excluded, nip] });
  }
}

export async function deleteAllPeserta(eventId: string) {
  const db = await admin();
  const { data: rows } = await db.from("undian_peserta").select("nip").eq("event_id", eventId);
  const { error } = await db.from("undian_peserta").delete().eq("event_id", eventId);
  if (error) throw new Error(error.message);
  // Bila ditautkan ke absensi, peserta yang dihapus tidak disinkron ulang
  // (yang baru absen setelah ini tetap masuk).
  const sync = await readAbsensiSync(eventId);
  if (sync.absensiEventId) {
    const nips = ((rows ?? []) as Row[]).map((r) => String(r["nip"]));
    await writeAbsensiSync(eventId, {
      ...sync,
      excluded: Array.from(new Set([...sync.excluded, ...nips])),
    });
  }
}

/* ------------------------- peserta dari absensi -------------------------- */

const norm = (v: unknown) => String(v ?? "").trim();

/** Kunci peserta dari satu baris absensi: Personal Number, atau ID absen bila kosong. */
function absensiKey(r: Row) {
  const pn = norm(r["personal_number"]);
  return pn || `ABS-${String(r["id"]).replace(/-/g, "").slice(0, 10).toUpperCase()}`;
}

async function readAbsensiSync(eventId: string): Promise<UndianAbsensiSync> {
  const db = await admin();
  const { data, error } = await db
    .from("undian_events")
    .select("absensi_sync")
    .eq("id", eventId)
    .maybeSingle();
  if (error) {
    if (/absensi_sync/.test(error.message)) return normalizeAbsensiSync(null);
    throw new Error(error.message);
  }
  return normalizeAbsensiSync(data?.["absensi_sync"]);
}

async function writeAbsensiSync(eventId: string, sync: UndianAbsensiSync) {
  const db = await admin();
  const { error } = await db
    .from("undian_events")
    .update({ absensi_sync: sync, updated_at: new Date().toISOString() })
    .eq("id", eventId);
  if (error) {
    if (/absensi_sync/.test(error.message))
      throw new Error(
        "Kolom absensi_sync belum ada. Jalankan sql/undian-absensi-sync.sql di Supabase SQL Editor.",
      );
    throw new Error(error.message);
  }
}

/**
 * Tambahkan peserta yang sudah absen di absensi event tertaut (bila belum ada).
 * Peserta yang pernah dihapus admin (daftar `excluded`) tidak ditambahkan lagi.
 * Mengembalikan null bila undian tidak ditautkan ke absensi.
 */
export async function syncPesertaFromAbsensi(eventId: string) {
  const sync = await readAbsensiSync(eventId);
  if (!sync.absensiEventId) return null;
  const db = await admin();
  const [entries, existing] = await Promise.all([
    db
      .from("absensi_entries")
      .select("id, nama, personal_number, unit_kerja")
      .eq("event_id", sync.absensiEventId)
      .order("submitted_at", { ascending: true }),
    db.from("undian_peserta").select("nip").eq("event_id", eventId),
  ]);
  if (entries.error) throw new Error(entries.error.message);
  if (existing.error) throw new Error(existing.error.message);

  const excluded = new Set(sync.excluded);
  const have = new Set(((existing.data ?? []) as Row[]).map((r) => String(r["nip"])));
  const keys = new Set<string>();
  const seenNoPn = new Set<string>();
  const rows: Row[] = [];
  for (const r of (entries.data ?? []) as Row[]) {
    const nama = norm(r["nama"]);
    if (!nama) continue;
    const key = absensiKey(r);
    // Tanpa Personal Number: satu orang yang absen dua kali dihitung sekali.
    if (!norm(r["personal_number"])) {
      const id = `${nama.toUpperCase()}|${norm(r["unit_kerja"]).toUpperCase()}`;
      if (seenNoPn.has(id)) continue;
      seenNoPn.add(id);
    }
    if (keys.has(key)) continue;
    keys.add(key);
    if (excluded.has(key) || have.has(key)) continue;
    rows.push({
      event_id: eventId,
      nip: key,
      nama,
      unit_kerja: norm(r["unit_kerja"]) || "-",
      kategori_akses: sync.kategoriAkses || "all",
      aktif: true,
    });
  }
  if (rows.length) {
    const { error } = await db.from("undian_peserta").insert(rows);
    if (error) throw new Error(error.message);
  }
  return { keys, total: keys.size, added: rows.length, excluded: sync.excluded.length };
}

/** Tambahkan foto selfie absensi ke data pemenang (bila opsi tampilkan foto aktif). */
async function withPhotos(eventId: string, list: UndianPemenang[]): Promise<UndianPemenang[]> {
  if (!list.length) return list;
  const sync = await readAbsensiSync(eventId).catch(() => null);
  if (!sync?.showPhoto || !sync.absensiEventId) return list;
  const db = await admin();
  // Hanya kategori terpilih (kosong = semua kategori).
  let namaKategori: Set<string> | null = null;
  if (sync.photoKategori.length) {
    const { data: kat } = await db
      .from("undian_kategori")
      .select("id, nama")
      .eq("event_id", eventId);
    namaKategori = new Set(
      ((kat ?? []) as Row[])
        .filter((k) => sync.photoKategori.includes(String(k["id"])))
        .map((k) => String(k["nama"])),
    );
  }
  const { data } = await db
    .from("absensi_entries")
    .select("id, personal_number, photo_url, submitted_at")
    .eq("event_id", sync.absensiEventId)
    .order("submitted_at", { ascending: true });
  // Absen terakhir yang ada fotonya menang.
  const photos = new Map<string, string>();
  for (const r of (data ?? []) as Row[]) {
    if (r["photo_url"]) photos.set(absensiKey(r), String(r["photo_url"]));
  }
  return list.map((w) =>
    namaKategori && !namaKategori.has(w.kategoriNama)
      ? w
      : { ...w, photoUrl: photos.get(w.nip) ?? null },
  );
}

/** Daftar absensi event yang bisa ditautkan (terbaru dulu). */
export async function listAbsensiOptions(): Promise<UndianAbsensiOption[]> {
  const db = await admin();
  const { data, error } = await db
    .from("absensi_events")
    .select("id, event_name, event_date")
    .order("event_date", { ascending: false });
  if (error) throw new Error(error.message);
  const list = (data ?? []) as Row[];
  const counts = await Promise.all(
    list.map((r) =>
      db
        .from("absensi_entries")
        .select("id", { count: "exact", head: true })
        .eq("event_id", r["id"]),
    ),
  );
  return list.map((r, i) => ({
    id: String(r["id"]),
    nama: String(r["event_name"] ?? "Absensi"),
    tanggal: String(r["event_date"] ?? ""),
    jumlah: Number((counts[i] as { count?: number | null }).count ?? 0),
  }));
}

/** Simpan tautan absensi; daftar peserta dikecualikan direset bila absensinya diganti. */
export async function saveAbsensiSync(
  eventId: string,
  input: {
    absensiEventId: string | null;
    kategoriAkses: string;
    showPhoto?: boolean | undefined;
    photoKategori?: string[] | undefined;
  },
) {
  const cur = await readAbsensiSync(eventId);
  const same = cur.absensiEventId === input.absensiEventId;
  await writeAbsensiSync(eventId, {
    absensiEventId: input.absensiEventId || null,
    kategoriAkses: input.kategoriAkses || "all",
    excluded: same ? cur.excluded : [],
    showPhoto: input.showPhoto ?? cur.showPhoto,
    photoKategori: input.photoKategori ?? cur.photoKategori,
  });
  return syncPesertaFromAbsensi(eventId).then((r) => (r ? { added: r.added } : { added: 0 }));
}

/** Kembalikan peserta absensi yang pernah dihapus admin. */
export async function restoreExcludedPeserta(eventId: string) {
  const cur = await readAbsensiSync(eventId);
  await writeAbsensiSync(eventId, { ...cur, excluded: [] });
  const r = await syncPesertaFromAbsensi(eventId);
  return { added: r?.added ?? 0 };
}

/** Ubah kategori akses satu peserta ("all" atau ID kategori). */
export async function setPesertaKategori(eventId: string, id: string, kategoriAkses: string) {
  const db = await admin();
  if (kategoriAkses !== "all") {
    const { data } = await db
      .from("undian_kategori")
      .select("id")
      .eq("id", kategoriAkses)
      .eq("event_id", eventId)
      .maybeSingle();
    if (!data) throw new Error("Kategori tidak ditemukan.");
  }
  const { error } = await db
    .from("undian_peserta")
    .update({ kategori_akses: kategoriAkses })
    .eq("id", id)
    .eq("event_id", eventId);
  if (error) throw new Error(error.message);
}

/* -------------------------------- pemenang -------------------------------- */

export async function resetPemenang(eventId: string) {
  const db = await admin();
  const { error } = await db.from("undian_pemenang").delete().eq("event_id", eventId);
  if (error) throw new Error(error.message);
}

export async function deletePemenang(eventId: string, id: string) {
  const db = await admin();
  const { error } = await db.from("undian_pemenang").delete().eq("id", id).eq("event_id", eventId);
  if (error) throw new Error(error.message);
}

const MISSING_STATUS =
  "Kolom diskualifikasi belum ada. Jalankan sql/undian-diskualifikasi.sql di Supabase SQL Editor.";

/**
 * Diskualifikasi pemenang. Kuota hadiahnya kembali sehingga bisa diundi pengganti.
 * - "foto": tidak bisa menang hadiah yang sama lagi (hadiah lain tetap boleh).
 * - "tidak_hadir": peserta dinonaktifkan dari semua undian.
 */
export async function disqualifyPemenang(eventId: string, id: string, alasan: DisAlasan) {
  const db = await admin();
  const { data: row } = await db
    .from("undian_pemenang")
    .select("*")
    .eq("id", id)
    .eq("event_id", eventId)
    .maybeSingle();
  if (!row) throw new Error("Data pemenang tidak ditemukan.");
  const { error } = await db
    .from("undian_pemenang")
    .update({ status: "dis", alasan })
    .eq("id", id)
    .eq("event_id", eventId);
  if (error) {
    if (/status|alasan/.test(error.message)) throw new Error(MISSING_STATUS);
    throw new Error(error.message);
  }
  if (alasan === "tidak_hadir") {
    let q = db.from("undian_peserta").update({ aktif: false }).eq("event_id", eventId);
    q = row["peserta_id"] ? q.eq("id", row["peserta_id"]) : q.eq("nip", row["nip"]);
    const { error: e2 } = await q;
    if (e2) throw new Error(e2.message);
  }
}

/** Batalkan diskualifikasi (pemenang sah lagi; peserta diaktifkan lagi). */
export async function undoDisqualify(eventId: string, id: string) {
  const db = await admin();
  const { data: row } = await db
    .from("undian_pemenang")
    .select("*")
    .eq("id", id)
    .eq("event_id", eventId)
    .maybeSingle();
  if (!row) throw new Error("Data pemenang tidak ditemukan.");
  // Kuota hadiah mungkin sudah terisi pengganti.
  const [{ data: h }, { data: all }] = await Promise.all([
    db
      .from("undian_hadiah")
      .select("jumlah")
      .eq("event_id", eventId)
      .eq("nama", row["hadiah_nama"])
      .maybeSingle(),
    db.from("undian_pemenang").select("*").eq("event_id", eventId),
  ]);
  if (h) {
    const sah = ((all ?? []) as Row[]).filter(
      (p) => p["status"] !== "dis" && p["hadiah_nama"] === row["hadiah_nama"],
    ).length;
    if (sah >= Number(h["jumlah"] ?? 0)) {
      throw new Error(
        `Kuota hadiah "${row["hadiah_nama"]}" sudah terisi pengganti. Hapus/diskualifikasi penggantinya dulu.`,
      );
    }
  }
  const { error } = await db
    .from("undian_pemenang")
    .update({ status: "menang", alasan: null })
    .eq("id", id)
    .eq("event_id", eventId);
  if (error) throw new Error(error.message);
  if (row["alasan"] === "tidak_hadir") {
    let q = db.from("undian_peserta").update({ aktif: true }).eq("event_id", eventId);
    q = row["peserta_id"] ? q.eq("id", row["peserta_id"]) : q.eq("nip", row["nip"]);
    await q;
  }
}

/** Aktif/nonaktifkan peserta (nonaktif = tidak ikut diundi). */
export async function setPesertaAktif(eventId: string, id: string, aktif: boolean) {
  const db = await admin();
  const { error } = await db
    .from("undian_peserta")
    .update({ aktif })
    .eq("id", id)
    .eq("event_id", eventId);
  if (error) throw new Error(error.message);
}

export type UndiInput = {
  eventId: string;
  kategoriId: string | null;
  hadiahId: string | null;
  jumlah: number;
};

export async function undiPemenangServer(input: UndiInput) {
  const db = await admin();
  const eventId = input.eventId;
  // Peserta yang baru absen ikut terdaftar sebelum diundi.
  await syncPesertaFromAbsensi(eventId).catch((e) =>
    console.error("Sinkron peserta dari absensi gagal:", e),
  );
  const jumlah = Math.min(Math.max(Number(input.jumlah) || 1, 1), 10);

  const [{ data: peserta }, { data: pemenang }] = await Promise.all([
    db
      .from("undian_peserta")
      .select("id, nip, nama, unit_kerja, kategori_akses, aktif")
      .eq("event_id", eventId),
    db.from("undian_pemenang").select("*").eq("event_id", eventId),
  ]);

  // Pemenang yang didiskualifikasi tidak menghabiskan kuota & boleh menang hadiah lain.
  const sah = ((pemenang ?? []) as Row[]).filter((p) => p["status"] !== "dis");
  let hadiahNama = "-";
  let kategoriId = input.kategoriId;
  if (input.hadiahId) {
    const { data: h } = await db
      .from("undian_hadiah")
      .select("nama, jumlah, kategori_id")
      .eq("id", input.hadiahId)
      .eq("event_id", eventId)
      .maybeSingle();
    if (!h) return { success: false as const, message: "Hadiah tidak ditemukan.", winners: [] };
    kategoriId = h["kategori_id"] ? String(h["kategori_id"]) : kategoriId;
    hadiahNama = String(h["nama"]);
    const terpakai = sah.filter((p: Row) => p["hadiah_nama"] === h["nama"]).length;
    const sisaKuota = Math.max(0, (Number(h["jumlah"]) || 0) - terpakai);
    if (sisaKuota <= 0) {
      return {
        success: false as const,
        message: `Kuota hadiah "${h["nama"]}" sudah habis (${h["jumlah"]} pemenang).`,
        winners: [],
      };
    }
    if (jumlah > sisaKuota) {
      return {
        success: false as const,
        message: `Sisa kuota hadiah "${h["nama"]}" tinggal ${sisaKuota}. Kurangi jumlah pemenang.`,
        winners: [],
      };
    }
  }

  const wonIds = new Set(sah.map((p: Row) => p["peserta_id"]));
  const wonNips = new Set(sah.map((p: Row) => p["nip"]));
  // Didiskualifikasi untuk hadiah ini → tidak diundi lagi untuk hadiah yang sama.
  const disHadiah = ((pemenang ?? []) as Row[]).filter(
    (p) => p["status"] === "dis" && p["hadiah_nama"] === hadiahNama,
  );
  const disIds = new Set(disHadiah.map((p) => p["peserta_id"]));
  const disNips = new Set(disHadiah.map((p) => p["nip"]));

  const eligible = ((peserta ?? []) as Row[]).filter(
    (p) =>
      p["aktif"] !== false &&
      !wonIds.has(p["id"]) &&
      !wonNips.has(p["nip"]) &&
      !disIds.has(p["id"]) &&
      !disNips.has(p["nip"]) &&
      (p["kategori_akses"] === "all" || p["kategori_akses"] === kategoriId),
  );

  if (eligible.length < jumlah) {
    return {
      success: false as const,
      message: `Peserta yang belum menang tersisa ${eligible.length} orang (butuh ${jumlah}).`,
      winners: [],
    };
  }

  const shuffled = [...eligible];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  const selected = shuffled.slice(0, jumlah);

  let kategoriNama = "Kategori Undian";
  if (kategoriId) {
    const { data: k } = await db
      .from("undian_kategori")
      .select("nama")
      .eq("id", kategoriId)
      .maybeSingle();
    if (k) kategoriNama = String(k["nama"]);
  }

  const rows = selected.map((p) => ({
    event_id: eventId,
    peserta_id: p["id"],
    nama_peserta: p["nama"],
    nip: p["nip"],
    unit_kerja: p["unit_kerja"] ?? "-",
    kategori_nama: kategoriNama,
    hadiah_nama: hadiahNama,
  }));

  const { data: inserted, error } = await db.from("undian_pemenang").insert(rows).select();
  if (error) throw new Error(error.message);

  return {
    success: true as const,
    message: "Undian berhasil",
    winners: await withPhotos(eventId, (inserted ?? []).map(toPemenang)),
  };
}
