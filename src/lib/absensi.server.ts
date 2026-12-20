/** Helper server-only untuk SuperIT Apps — Absensi Event. */
import type { AbsensiEntry, AbsensiFields, AbsensiSettings } from "@/lib/absensi-ui";
import type { NewEmployeeInput } from "@/lib/absensi-ui";
import {
  NAMA_MATCH_MIN,
  statusKaryawanOptions,
  namaSimilarity,
  normalizeAbsensiRules,
  normalizeLogoLayout,
  normalizeNama,
} from "@/lib/absensi-ui";
import { driveImageUrl } from "@/lib/drive-entities";

type Db = { from: (t: string) => any };

async function admin(): Promise<Db> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Db;
}

export type AbsensiEventRow = Record<string, any>;

const defaultFields: AbsensiFields = {
  nama: true,
  personalNumber: true,
  unitKerja: true,
  noTelp: true,
  fotoSelfie: true,
};

/**
 * Kolom `fields` (jsonb) menyimpan field yang ditampilkan dan, di kunci `_rules`,
 * aturan validasi absensi.
 */
function splitFields(raw: unknown) {
  const { _rules, ...rest } = ((raw ?? {}) as Record<string, unknown>) ?? {};
  return {
    fields: { ...defaultFields, ...(rest as Partial<AbsensiFields>) },
    rules: normalizeAbsensiRules(_rules),
  };
}

export function toSettings(row: AbsensiEventRow): AbsensiSettings {
  return {
    id: String(row["id"]),
    slug: String(row["slug"]),
    eventName: String(row["event_name"] ?? ""),
    officeName: String(row["office_name"] ?? ""),
    eventDate: String(row["event_date"] ?? ""),
    logo: row["logo"] ?? null,
    logoLeft: row["logo_left"] ?? null,
    logoRight: row["logo_right"] ?? null,
    logoLeftSize: Number(row["logo_left_size"] ?? 136),
    logoRightSize: Number(row["logo_right_size"] ?? 136),
    logoLeftTop: Number(row["logo_left_top"] ?? 14),
    logoRightTop: Number(row["logo_right_top"] ?? 14),
    ...normalizeLogoLayout(row["logo_layout"]),
    background: row["background"] ?? null,
    cardBackground: row["card_background"] ?? null,
    themeColor: String(row["theme_color"] ?? "gold"),
    ...splitFields(row["fields"]),
    unitKerjaList: (row["unit_kerja_list"] as string[]) ?? [],
    isOpen: row["is_open"] !== false,
  };
}

/** Level admin panel (superadmin / it_admin) boleh mengelola semua absensi event. */
export async function isPanelAdmin(userId: string) {
  const db = await admin();
  const { data } = await db.from("user_roles").select("role").eq("user_id", userId);
  const roles = (data ?? []).map((r: { role: string }) => r.role);
  return roles.includes("superadmin") || roles.includes("it_admin");
}

/** Admin panel atau admin khusus event ini. */
export async function assertEventAdmin(userId: string, eventId: string) {
  if (await isPanelAdmin(userId)) return;
  const db = await admin();
  const { data } = await db
    .from("absensi_event_admins")
    .select("id")
    .eq("event_id", eventId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!data) throw new Error("Anda bukan admin absensi event ini.");
}

export async function assertCanCreate(userId: string) {
  if (!(await isPanelAdmin(userId))) throw new Error("Akses admin diperlukan.");
}

export async function listEventsFor(userId: string) {
  const db = await admin();
  const panel = await isPanelAdmin(userId);
  let ids: string[] | null = null;
  if (!panel) {
    const { data } = await db.from("absensi_event_admins").select("event_id").eq("user_id", userId);
    ids = (data ?? []).map((r: { event_id: string }) => r.event_id);
  }
  // Daftar cukup kolom ringan: logo/background (base64) tidak ikut diambil.
  let q = db
    .from("absensi_events")
    .select("id,slug,event_name,office_name,event_date,fields,is_open,created_at")
    .order("created_at", { ascending: false });
  if (ids) {
    if (!ids.length)
      return { panel, events: [] as AbsensiSettings[], counts: {} as Record<string, number> };
    q = q.in("id", ids);
  }
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const events: AbsensiSettings[] = ((data ?? []) as AbsensiEventRow[]).map(toSettings);

  const counts: Record<string, number> = {};
  await Promise.all(
    events.map(async (ev) => {
      const { count } = await db
        .from("absensi_entries")
        .select("id", { count: "exact", head: true })
        .eq("event_id", ev.id);
      counts[ev.id] = count ?? 0;
    }),
  );
  return { panel, events, counts };
}

/**
 * Cache singkat di memori server. Halaman absensi publik dibuka puluhan pekerja
 * sekaligus; tanpa cache setiap ketikan/klik mengambil ulang data event dari database.
 */
const memo = new Map<string, { until: number; value: Promise<unknown> }>();
function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = memo.get(key);
  if (hit && hit.until > Date.now()) return hit.value as Promise<T>;
  const value = load().catch((err) => {
    memo.delete(key);
    throw err;
  });
  memo.set(key, { until: Date.now() + ttlMs, value });
  if (memo.size > 200) {
    const now = Date.now();
    for (const [k, v] of memo) if (v.until <= now) memo.delete(k);
  }
  return value;
}
function forgetEventCache() {
  for (const k of memo.keys()) if (k.startsWith("ev:") || k.startsWith("meta:")) memo.delete(k);
}

/** Daftar unit kerja diambil langsung dari database uker web app. */
export function listUnitKerja(): Promise<string[]> {
  return cached("ukers", 5 * 60_000, loadUnitKerja);
}

async function loadUnitKerja(): Promise<string[]> {
  try {
    const db = await admin();
    const { data } = await db.from("ukers").select("nama_uker").order("nama_uker");
    const names = (data ?? [])
      .map((r: { nama_uker?: string | null }) => (r.nama_uker ?? "").trim())
      .filter(Boolean) as string[];
    const { sortUkerNames } = await import("@/lib/uker-order");
    return sortUkerNames(Array.from(new Set(names)));
  } catch {
    return [];
  }
}

export async function getEventById(id: string) {
  const db = await admin();
  const { data, error } = await db.from("absensi_events").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Absensi event tidak ditemukan.");
  const settings = toSettings(data);
  return { ...settings, unitKerjaList: await listUnitKerja() };
}

/** Data lengkap event untuk halaman publik (termasuk logo & background). */
export function getEventBySlug(slug: string) {
  return cached(`ev:${slug}`, 15_000, async () => {
    const db = await admin();
    const { data } = await db.from("absensi_events").select("*").eq("slug", slug).maybeSingle();
    if (!data) return null;
    const settings = toSettings(data);
    return { ...settings, unitKerjaList: await listUnitKerja() };
  });
}

/**
 * Data ringkas event (tanpa gambar) untuk saran nama, pencocokan & kirim absen.
 * Gambar event disimpan base64 di database dan bisa ratusan KB, jadi jangan
 * diambil pada setiap ketikan.
 */
export function getEventMetaBySlug(slug: string) {
  return cached(`meta:${slug}`, 10_000, async () => {
    const db = await admin();
    const { data } = await db
      .from("absensi_events")
      .select("id,slug,event_name,fields,is_open")
      .eq("slug", slug)
      .maybeSingle();
    if (!data) return null;
    const { fields, rules } = splitFields(data["fields"]);
    return {
      id: String(data["id"]),
      eventName: String(data["event_name"] ?? ""),
      isOpen: data["is_open"] !== false,
      fields,
      rules,
    };
  });
}

/** Default tampilan untuk absensi event baru. */
export async function getDisplayDefaults(): Promise<Record<string, unknown> | null> {
  try {
    const db = await admin();
    const { data } = await db
      .from("absensi_display_defaults")
      .select("data")
      .eq("id", "default")
      .maybeSingle();
    return (data?.data as Record<string, unknown>) ?? null;
  } catch {
    return null;
  }
}

export async function saveDisplayDefaults(payload: Record<string, unknown>) {
  const db = await admin();
  const { error } = await db
    .from("absensi_display_defaults")
    .upsert({ id: "default", data: payload, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

export type SavePayload = Omit<AbsensiSettings, "id"> & { id?: string };

export async function saveEvent(payload: SavePayload, userId: string) {
  forgetEventCache();
  const db = await admin();
  const row: Record<string, unknown> = {
    slug: payload.slug,
    event_name: payload.eventName,
    office_name: payload.officeName,
    event_date: payload.eventDate,
    logo: payload.logo,
    logo_left: payload.logoLeft,
    logo_right: payload.logoRight,
    logo_left_size: payload.logoLeftSize,
    logo_right_size: payload.logoRightSize,
    logo_left_top: payload.logoLeftTop,
    logo_right_top: payload.logoRightTop,
    logo_layout: {
      logoSize: payload.logoSize,
      logoX: payload.logoX,
      logoY: payload.logoY,
      logoLeftX: payload.logoLeftX,
      logoRightX: payload.logoRightX,
    },
    background: payload.background,
    card_background: payload.cardBackground,
    theme_color: payload.themeColor,
    fields: { ...payload.fields, _rules: normalizeAbsensiRules(payload.rules) },
    unit_kerja_list: payload.unitKerjaList,
    is_open: payload.isOpen,
    updated_at: new Date().toISOString(),
  };
  /** Kolom opsional (belum tentu ada di database lama) — dilepas bila ditolak. */
  const optional = ["logo_left_top", "logo_right_top", "logo_layout"];
  /** Lepas kolom opsional yang disebut di pesan error; null bila bukan error kolom. */
  const withoutMissing = (r: Record<string, unknown>, msg?: string) => {
    if (!msg || !/column|schema cache/i.test(msg)) return null;
    const missing = optional.filter((c) => c in r && msg.includes(c));
    if (!missing.length) return null;
    const next = { ...r };
    for (const c of missing) delete next[c];
    return next;
  };

  if (payload.id) {
    let body = row;
    for (let i = 0; i <= optional.length; i++) {
      const { error } = await db.from("absensi_events").update(body).eq("id", payload.id);
      if (!error) return payload.id;
      const retry = withoutMissing(body, error.message);
      if (!retry) throw new Error(error.message);
      body = retry;
    }
    throw new Error("Gagal menyimpan absensi event.");
  }
  let body: Record<string, unknown> = { ...row, created_by: userId };
  for (let i = 0; i <= optional.length; i++) {
    const { data, error } = await db.from("absensi_events").insert(body).select("id").maybeSingle();
    if (!error) return String(data?.id);
    const retry = withoutMissing(body, error.message);
    if (!retry) throw new Error(error.message);
    body = retry;
  }
  throw new Error("Gagal menyimpan absensi event.");
}

export async function deleteEvent(id: string) {
  forgetEventCache();
  const db = await admin();
  const entries = await listEntries(id);
  const fileIds = entries.map((e) => e.photoFileId).filter(Boolean) as string[];
  if (fileIds.length) {
    try {
      const { getActiveAccount, accessToken, deleteFromDrive } = await import("@/lib/drive.server");
      const acc = await getActiveAccount();
      const token = await accessToken(acc);
      for (const fid of fileIds) await deleteFromDrive(token, fid);
    } catch (err) {
      console.error("Gagal menghapus foto absensi di Drive:", err);
    }
  }
  const { error } = await db.from("absensi_events").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

type EntryRow = AbsensiEntry & { photoFileId: string | null };

export async function listEntries(eventId: string): Promise<EntryRow[]> {
  const db = await admin();
  const { data, error } = await db
    .from("absensi_entries")
    .select("*")
    .eq("event_id", eventId)
    .order("submitted_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((r: Record<string, any>) => ({
    id: String(r["id"]),
    submittedAt: String(r["submitted_at"]),
    nama: r["nama"] ?? null,
    personalNumber: r["personal_number"] ?? null,
    unitKerja: r["unit_kerja"] ?? null,
    noTelp: r["no_telp"] ?? null,
    photoUrl: r["photo_url"] ?? null,
    photoThumbnailUrl: r["photo_thumbnail_url"] ?? null,
    photoFileId: r["photo_file_id"] ?? null,
  }));
}

export async function deleteEntry(eventId: string, entryId: string) {
  const db = await admin();
  const { data } = await db
    .from("absensi_entries")
    .select("photo_file_id")
    .eq("id", entryId)
    .eq("event_id", eventId)
    .maybeSingle();
  await removeDriveFiles([data?.photo_file_id].filter(Boolean) as string[]);
  const { error } = await db
    .from("absensi_entries")
    .delete()
    .eq("id", entryId)
    .eq("event_id", eventId);
  if (error) throw new Error(error.message);
}

export async function clearEntries(eventId: string) {
  const db = await admin();
  const entries = await listEntries(eventId);
  await removeDriveFiles(entries.map((e) => e.photoFileId).filter(Boolean) as string[]);
  const { error } = await db.from("absensi_entries").delete().eq("event_id", eventId);
  if (error) throw new Error(error.message);
}

async function removeDriveFiles(fileIds: string[]) {
  if (!fileIds.length) return;
  try {
    const { getActiveAccount, accessToken, deleteFromDrive } = await import("@/lib/drive.server");
    const acc = await getActiveAccount();
    const token = await accessToken(acc);
    for (const fid of fileIds) await deleteFromDrive(token, fid);
  } catch (err) {
    console.error("Gagal menghapus foto absensi di Drive:", err);
  }
}

export type NewEntry = {
  slug: string;
  nama?: string;
  personalNumber?: string;
  unitKerja?: string;
  noTelp?: string;
  fotoSelfie?: string | null;
  /** ID pekerja bila nama dipilih dari saran. */
  employeeId?: string | null;
};

export type InsertResult =
  | { ok: true; nama: string | null }
  | {
      ok: false;
      field: "nama" | "personalNumber";
      message: string;
      /** Nama tidak ada di Data Pekerja: form menawarkan opsi "pekerja baru". */
      notRegistered?: boolean;
    };

type EmployeeMatch = {
  id: string;
  nama: string;
  personalNumber: string;
  unitKerja: string;
  ukerId: string | null;
  noTelp: string;
};

const toMatch = (r: Record<string, any>): EmployeeMatch => ({
  id: String(r["id"]),
  nama: String(r["nama"] ?? "").trim(),
  personalNumber: String(r["personal_number"] ?? "").trim(),
  unitKerja: String(r["uker"]?.["nama_uker"] ?? "").trim(),
  ukerId: r["uker_id"] ? String(r["uker_id"]) : null,
  noTelp: String(r["no_telepon"] ?? "").trim(),
});

const EMP_SELECT = "id,nama,personal_number,uker_id,no_telepon,uker:ukers(nama_uker)";
const EMP_SELECT_BASIC = "id,nama,personal_number,uker_id,uker:ukers(nama_uker)";

/** Select pekerja; bila kolom no_telepon belum ada, ulangi tanpa kolom itu. */
async function selectEmployees(build: (q: any) => any): Promise<Record<string, any>[]> {
  const db = await admin();
  let res = await build(db.from("employees").select(EMP_SELECT));
  if (res.error && /no_telepon/.test(String(res.error.message ?? ""))) {
    res = await build(db.from("employees").select(EMP_SELECT_BASIC));
  }
  if (res.error) throw new Error(res.error.message);
  const d = res.data;
  return (Array.isArray(d) ? d : d ? [d] : []) as Record<string, any>[];
}

export type NamaMatchResult =
  | { status: "match"; emp: EmployeeMatch; score: number }
  | { status: "ambiguous"; candidates: EmployeeMatch[] }
  | { status: "none" };

/**
 * Cari pekerja dengan nama paling mirip (>= 70%). Bila ada lebih dari satu
 * pekerja dengan kemiripan setara (mis. nama kembar), hasilnya "ambiguous".
 */
export async function findEmployeeByNama(namaRaw: string): Promise<NamaMatchResult> {
  const nama = normalizeNama(namaRaw);
  if (nama.length < 3) return { status: "none" };
  const words = Array.from(new Set(nama.split(" ").filter((w) => w.length >= 3))).slice(0, 5);
  if (!words.length) return { status: "none" };
  const db = await admin();
  // Skor dihitung dari kolom ringan (id, nama) saja; data lengkap diambil untuk yang terpilih.
  const score = async (keys: string[]) => {
    const { data } = await db
      .from("employees")
      .select("id,nama")
      .is("archived_at", null)
      .or(keys.map((k) => `nama.ilike.%${k}%`).join(","))
      .limit(1000);
    return ((data ?? []) as Record<string, any>[])
      .map((r) => ({ id: String(r["id"]), score: namaSimilarity(String(r["nama"] ?? ""), nama) }))
      .filter((x) => x.score >= NAMA_MATCH_MIN)
      .sort((x, y) => y.score - x.score);
  };
  let scored = await score(words);
  // Semua kata salah ketik: coba lagi dengan 3 huruf awal tiap kata.
  if (!scored.length) {
    const prefixes = Array.from(new Set(words.map((w) => w.slice(0, 3))));
    if (words.some((w) => w.length > 3)) scored = await score(prefixes);
  }
  if (!scored.length) return { status: "none" };
  const best = scored[0]!;
  const tied = scored.filter((x) => best.score - x.score < 0.02).slice(0, 8);
  const ids = tied.map((x) => x.id);
  const rows = (await selectEmployees((q) => q.in("id", ids))).map(toMatch);
  const byId = new Map(rows.map((e) => [e.id, e]));
  const emps = ids.map((id) => byId.get(id)).filter((e): e is EmployeeMatch => !!e);
  if (emps.length > 1) return { status: "ambiguous", candidates: emps };
  if (!emps[0]) return { status: "none" };
  return { status: "match", emp: emps[0], score: best.score };
}

async function employeeById(id: string): Promise<EmployeeMatch | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const rows = await selectEmployees((q) => q.eq("id", id).limit(1));
  return rows[0] ? toMatch(rows[0]) : null;
}

/**
 * Cari pekerja di Data Pekerja: dari saran (ID), Personal Number, atau nama
 * yang diketik (mirip minimal 70%).
 */
async function matchEmployee(
  record: NewEntry,
): Promise<{ emp: EmployeeMatch } | { error: InsertResult & { ok: false } }> {
  const pn = (record.personalNumber ?? "").trim();
  const namaTyped = record.nama ?? "";
  const nama = normalizeNama(namaTyped);

  if (record.employeeId) {
    const emp = await employeeById(record.employeeId);
    if (emp && (!nama || namaSimilarity(emp.nama, nama) >= NAMA_MATCH_MIN)) return { emp };
  }

  if (pn) {
    const rows = await selectEmployees((q) => q.eq("personal_number", pn).limit(1));
    const emp = rows[0] ? toMatch(rows[0]) : null;
    if (emp && (!nama || namaSimilarity(emp.nama, nama) >= NAMA_MATCH_MIN)) return { emp };
  }

  if (!nama) {
    if (pn) {
      return {
        error: {
          ok: false,
          field: "personalNumber",
          message: "Personal Number tidak terdaftar di Data Pekerja.",
        },
      };
    }
    return { error: { ok: false, field: "nama", message: "Nama wajib diisi." } };
  }

  const found = await findEmployeeByNama(nama);
  if (found.status === "match") return { emp: found.emp };
  if (found.status === "ambiguous") {
    return {
      error: {
        ok: false,
        field: "nama",
        message: `Ada ${found.candidates.length} pekerja dengan nama mirip ${namaTyped.trim().toUpperCase()}. Pilih nama Anda dari daftar saran.`,
      },
    };
  }
  return {
    error: {
      ok: false,
      field: "nama",
      notRegistered: true,
      message:
        "Nama tidak ditemukan di Data Pekerja. Periksa ejaan atau pilih dari daftar saran. Bila Anda pekerja baru, centang pilihan pekerja baru di bawah lalu isi data pekerja.",
    },
  };
}

/** Perbarui Data Pekerja dengan isian terbaru dari pekerja (PN, unit kerja, no. telp). */
async function updateEmployeeFromEntry(
  emp: EmployeeMatch,
  entry: { personalNumber: string | null; unitKerja: string | null; noTelp: string | null },
) {
  try {
    const db = await admin();
    const patch: Record<string, string> = {};
    const pn = entry.personalNumber ?? "";
    if (/^\d{8}$/.test(pn) && pn !== emp.personalNumber) {
      // PN unik: jangan timpa bila sudah dipakai pekerja lain.
      const { data: other } = await db
        .from("employees")
        .select("id")
        .eq("personal_number", pn)
        .neq("id", emp.id)
        .limit(1);
      if (!other?.length) patch["personal_number"] = pn;
    }
    const telp = entry.noTelp ?? "";
    if (/^\d{9,15}$/.test(telp) && telp !== emp.noTelp) patch["no_telepon"] = telp;
    const unit = (entry.unitKerja ?? "").trim();
    if (unit && unit.toUpperCase() !== emp.unitKerja.toUpperCase()) {
      const { data: uk } = await db.from("ukers").select("id").ilike("nama_uker", unit).limit(1);
      const ukerId = uk?.[0]?.["id"] ? String(uk[0]["id"]) : null;
      if (ukerId && ukerId !== emp.ukerId) patch["uker_id"] = ukerId;
    }
    if (!Object.keys(patch).length) return;
    let { error } = await db.from("employees").update(patch).eq("id", emp.id);
    if (error && /no_telepon/.test(error.message) && patch["no_telepon"]) {
      delete patch["no_telepon"];
      if (Object.keys(patch).length) {
        ({ error } = await db.from("employees").update(patch).eq("id", emp.id));
      } else error = null;
    }
    if (error) console.error("Gagal memperbarui Data Pekerja dari absensi:", error.message);
  } catch (err) {
    console.error("Gagal memperbarui Data Pekerja dari absensi:", err);
  }
}

/** Simpan selfie ke Google Drive milik panel (folder Foto Absensi/<nama event>). */
async function storePhoto(dataUrl: string, personName: string, eventName: string) {
  const match = /^data:(image\/[a-zA-Z+]+);base64,(.+)$/.exec(dataUrl);
  if (!match) throw new Error("Format foto tidak dikenali.");
  const { getActiveAccount, accessToken, ensureEntityFolder, uploadToDrive } =
    await import("@/lib/drive.server");
  const acc = await getActiveAccount();
  const token = await accessToken(acc);
  const folderId = await ensureEntityFolder(acc, token, "absensi", eventName || "Absensi");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const name = `${personName || "peserta"}-${stamp}.jpg`.replace(/[\\/]/g, "-");
  const bytes = Uint8Array.from(atob(match[2]!), (c) => c.charCodeAt(0));
  const file = await uploadToDrive({
    token,
    folderId,
    name,
    mimeType: match[1]!,
    bytes,
  });
  return {
    photo_file_id: file.id,
    photo_url: driveImageUrl(file.id, 1400),
    photo_thumbnail_url: driveImageUrl(file.id, 300),
  };
}

export async function insertEntry(record: NewEntry): Promise<InsertResult> {
  const event = await getEventMetaBySlug(record.slug);
  if (!event) throw new Error("Absensi event tidak ditemukan.");
  if (!event.isOpen) throw new Error("Absensi event ini sudah ditutup.");

  const db = await admin();
  let nama = record.nama?.trim() || null;
  let personalNumber = record.personalNumber?.trim() || null;
  let unitKerja = record.unitKerja?.trim() || null;

  const noTelp = record.noTelp?.trim() || null;

  // Cocokkan ke Data Pekerja. Nama mengikuti database; PN, unit kerja & no. telp
  // mengikuti isian pekerja (paling mutakhir), database dipakai bila kosong.
  let emp: EmployeeMatch | null = null;
  if (event.rules.onlyEmployees || event.rules.updateEmployees) {
    const m = await matchEmployee(record);
    if ("error" in m) {
      if (event.rules.onlyEmployees) return m.error;
    } else {
      emp = m.emp;
      nama = emp.nama.toUpperCase();
      personalNumber = personalNumber || emp.personalNumber || null;
      unitKerja = unitKerja || emp.unitKerja || null;
    }
  }

  // Tidak bisa absen dua kali: cocokkan Personal Number, atau nama bila tanpa PN.
  if (event.rules.noDuplicate) {
    // Ambil hanya baris yang mungkin sama (PN sama atau nama memuat kata yang sama),
    // bukan seluruh absensi event.
    const namaKey = normalizeNama(nama ?? "");
    const pns = [personalNumber, emp?.personalNumber]
      .map((v) => (v ?? "").trim())
      .filter((v) => /^\d+$/.test(v));
    const longest = namaKey.split(" ").reduce((a, w) => (w.length > a.length ? w : a), "");
    const conds = [
      ...(pns.length ? [`personal_number.in.(${Array.from(new Set(pns)).join(",")})`] : []),
      ...(longest ? [`nama.ilike.%${longest}%`] : []),
    ];
    const { data: prev } = conds.length
      ? await db
          .from("absensi_entries")
          .select("nama, personal_number, submitted_at")
          .eq("event_id", event.id)
          .or(conds.join(","))
          .limit(500)
      : { data: [] };
    const dup = ((prev ?? []) as Record<string, any>[]).find((r) => {
      const rpn = String(r["personal_number"] ?? "").trim();
      // PN sesuai isian, atau PN pekerja di database (bila PN-nya baru saja diperbarui).
      if (rpn && emp?.personalNumber && rpn === emp.personalNumber) return true;
      if (personalNumber && rpn) return rpn === personalNumber;
      return !!namaKey && normalizeNama(String(r["nama"] ?? "")) === namaKey;
    });
    if (dup) {
      const t = new Date(String(dup["submitted_at"]));
      const jam = Number.isNaN(t.getTime())
        ? ""
        : ` pukul ${t.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" })} WIB`;
      const usePn = !!personalNumber && event.fields.personalNumber;
      return {
        ok: false,
        field: usePn || !event.fields.nama ? "personalNumber" : "nama",
        message: `${(nama ?? "Peserta ini").toUpperCase()} sudah absen${jam}. Absensi hanya bisa sekali.`,
      };
    }
  }

  let photo: Record<string, string | null> = {
    photo_file_id: null,
    photo_url: null,
    photo_thumbnail_url: null,
  };
  if (record.fotoSelfie) {
    photo = await storePhoto(record.fotoSelfie, nama ?? "", event.eventName);
  }
  const { error } = await db.from("absensi_entries").insert({
    event_id: event.id,
    nama,
    personal_number: personalNumber,
    unit_kerja: unitKerja,
    no_telp: noTelp,
    ...photo,
  });
  if (error) throw new Error(error.message);
  if (emp && event.rules.updateEmployees) {
    await updateEmployeeFromEntry(emp, {
      personalNumber: event.fields.personalNumber ? personalNumber : null,
      unitKerja: event.fields.unitKerja ? unitKerja : null,
      noTelp: event.fields.noTelp ? noTelp : null,
    });
  }
  return { ok: true, nama };
}

export type EventAdminView = { id: string; userId: string; email: string | null };

export async function listEventAdmins(eventId: string): Promise<EventAdminView[]> {
  const db = await admin();
  const { data, error } = await db
    .from("absensi_event_admins")
    .select("id,user_id,email")
    .eq("event_id", eventId)
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((r: Record<string, any>) => ({
    id: String(r["id"]),
    userId: String(r["user_id"]),
    email: r["email"] ?? null,
  }));
}

export async function addEventAdmin(eventId: string, email: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const clean = email.trim().toLowerCase();
  const { data: list } = await (supabaseAdmin as any).auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  });
  const user = (list?.users ?? []).find(
    (u: { email?: string }) => (u.email ?? "").toLowerCase() === clean,
  );
  if (!user) throw new Error("User dengan email tersebut belum terdaftar di panel.");
  const db = await admin();
  const { error } = await db
    .from("absensi_event_admins")
    .upsert(
      { event_id: eventId, user_id: user.id, email: clean },
      { onConflict: "event_id,user_id" },
    );
  if (error) throw new Error(error.message);
}

export async function removeEventAdmin(eventId: string, id: string) {
  const db = await admin();
  const { error } = await db
    .from("absensi_event_admins")
    .delete()
    .eq("id", id)
    .eq("event_id", eventId);
  if (error) throw new Error(error.message);
}

/** Cari pekerja untuk saran nama pada form absensi publik (maks 5). */
/**
 * Saran nama untuk form absensi publik. Hanya untuk event absensi yang valid dan TIDAK
 * mengembalikan Personal Number (dipakai sebagai kredensial vote/registrasi): hanya
 * petunjuk 3 digit terakhir untuk membedakan nama yang sama.
 */
export async function searchEmployeesByName(term: string, slug: string) {
  const q = term
    .trim()
    .replace(/[%,()*\\]/g, " ")
    .trim();
  if (q.length < 2 || !slug) return [];
  try {
    if (!(await getEventMetaBySlug(slug))) return [];
    const db = await admin();
    const { data } = await db
      .from("employees")
      .select("id,nama,personal_number,uker:ukers(nama_uker)")
      .ilike("nama", `%${q}%`)
      .is("archived_at", null)
      .order("nama", { ascending: true })
      .limit(8);
    return (data ?? []).map((r: Record<string, any>) => {
      const pn = r["personal_number"] ? String(r["personal_number"]) : "";
      return {
        id: String(r["id"] ?? ""),
        nama: String(r["nama"] ?? ""),
        pnHint: pn ? `••••••${pn.slice(-2)}` : "",
        unitKerja: String(r["uker"]?.["nama_uker"] ?? ""),
      };
    });
  } catch {
    return [];
  }
}

export type AbsensiEmployeeDetail = {
  id: string;
  nama: string;
  personalNumber: string;
  unitKerja: string;
  noTelp: string;
};

const toDetail = (e: EmployeeMatch): AbsensiEmployeeDetail => ({
  id: e.id,
  nama: e.nama,
  personalNumber: e.personalNumber,
  unitKerja: e.unitKerja,
  noTelp: e.noTelp,
});

/** Form absensi publik: data satu pekerja yang dipilih dari saran. */
export async function employeeDetailForAbsensi(id: string, slug: string) {
  if (!slug || !(await getEventMetaBySlug(slug))) return null;
  const emp = await employeeById(id);
  return emp ? toDetail(emp) : null;
}

/** Form absensi publik: cocokkan nama ketikan (>= 70% mirip) ke Data Pekerja. */
export async function matchNamaForAbsensi(nama: string, slug: string) {
  if (!slug || !(await getEventMetaBySlug(slug))) return { status: "none" as const };
  const r = await findEmployeeByNama(nama);
  if (r.status === "match") return { status: "match" as const, emp: toDetail(r.emp) };
  if (r.status === "ambiguous") {
    return {
      status: "ambiguous" as const,
      candidates: r.candidates.slice(0, 8).map((e) => ({
        id: e.id,
        nama: e.nama,
        pnHint: e.personalNumber ? `••••••${e.personalNumber.slice(-2)}` : "",
        unitKerja: e.unitKerja,
      })),
    };
  }
  return { status: "none" as const };
}

/* ------------------- pendaftaran pekerja baru (form absensi) ------------------- */

/**
 * Jabatan yang boleh dipilih sendiri oleh pekerja baru: hanya level akses "Pekerja".
 * Jabatan berlevel Admin/Manajemen menentukan hak akses akun web, jadi hanya admin
 * yang boleh mengaturnya dari menu Data Pekerja.
 */
const selfJabatanAllowed = (level: unknown) => {
  const v = String(level ?? "").trim();
  return v === "" || v === "Pekerja";
};

export async function listJabatanForAbsensi(slug: string) {
  const ev = slug ? await getEventMetaBySlug(slug) : null;
  if (!ev || !ev.rules.onlyEmployees) return [];
  return cached("jabatan", 5 * 60_000, async () => {
    const db = await admin();
    const { data } = await db
      .from("job_titles")
      .select("id,nama_jabatan,akses_level")
      .order("nama_jabatan");
    return ((data ?? []) as Record<string, any>[])
      .filter((r) => selfJabatanAllowed(r["akses_level"]))
      .map((r) => ({ id: String(r["id"]), nama: String(r["nama_jabatan"] ?? "") }))
      .filter((r) => r.nama);
  });
}

export type RegisterResult =
  | { ok: true; emp: AbsensiEmployeeDetail }
  | {
      ok: false;
      field: "nama" | "personalNumber" | "unitKerja" | "noTelp" | "jabatanId" | "statusKaryawan";
      message: string;
    };

const titleCase = (v: string) =>
  v
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(^|[\s.'-])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase());

/** Tambahkan pekerja baru ke Data Pekerja dari form absensi publik. */
export async function registerEmployeeFromAbsensi(
  input: NewEmployeeInput,
): Promise<RegisterResult> {
  const ev = await getEventMetaBySlug(String(input.slug ?? ""));
  if (!ev) throw new Error("Absensi event tidak ditemukan.");
  if (!ev.isOpen) throw new Error("Absensi event ini sudah ditutup.");
  if (!ev.rules.onlyEmployees) throw new Error("Pendaftaran pekerja baru tidak tersedia.");

  const nama = titleCase(String(input.nama ?? "")).slice(0, 80);
  const pn = String(input.personalNumber ?? "").trim();
  const telp = String(input.noTelp ?? "").replace(/\D/g, "");
  const unit = String(input.unitKerja ?? "").trim();
  const status = String(input.statusKaryawan ?? "").trim();
  const jabatanId = String(input.jabatanId ?? "").trim();

  if (normalizeNama(nama).length < 3)
    return { ok: false, field: "nama", message: "Isi nama lengkap Anda." };
  if (!/^\d{8}$/.test(pn))
    return { ok: false, field: "personalNumber", message: "Personal Number harus 8 digit angka." };
  if (!unit) return { ok: false, field: "unitKerja", message: "Pilih unit kerja." };
  if (!jabatanId) return { ok: false, field: "jabatanId", message: "Pilih jabatan." };
  if (!statusKaryawanOptions.includes(status))
    return { ok: false, field: "statusKaryawan", message: "Pilih status karyawan." };
  if (!/^\d{9,15}$/.test(telp))
    return { ok: false, field: "noTelp", message: "Nomor telepon hanya angka (9-15 digit)." };

  const db = await admin();
  const [{ data: dupPn }, { data: uk }, { data: jab }] = await Promise.all([
    db.from("employees").select("id").eq("personal_number", pn).limit(1),
    db.from("ukers").select("id").ilike("nama_uker", unit).limit(1),
    db.from("job_titles").select("id,akses_level").eq("id", jabatanId).maybeSingle(),
  ]);
  if (dupPn?.length) {
    return {
      ok: false,
      field: "personalNumber",
      message:
        "Personal Number ini sudah terdaftar di Data Pekerja. Ketik nama Anda di kolom Nama lalu pilih dari daftar saran.",
    };
  }
  const ukerId = uk?.[0]?.["id"] ? String(uk[0]["id"]) : null;
  if (!ukerId) return { ok: false, field: "unitKerja", message: "Unit kerja tidak dikenal." };
  if (!jab || !selfJabatanAllowed(jab["akses_level"])) {
    return { ok: false, field: "jabatanId", message: "Jabatan tidak valid." };
  }

  const { data: row, error } = await db
    .from("employees")
    .insert({
      nama,
      personal_number: pn,
      uker_id: ukerId,
      jabatan_id: jabatanId,
      status_karyawan: status,
      no_telepon: telp,
    })
    .select("id")
    .maybeSingle();
  if (error) {
    if (/duplicate|unique/i.test(error.message)) {
      return {
        ok: false,
        field: "personalNumber",
        message: "Personal Number ini sudah terdaftar di Data Pekerja.",
      };
    }
    throw new Error(error.message);
  }
  const emp = await employeeById(String(row?.["id"] ?? ""));
  if (!emp) throw new Error("Gagal menyimpan data pekerja.");
  return { ok: true, emp: { ...toDetail(emp), unitKerja: emp.unitKerja || unit } };
}
