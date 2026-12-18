import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const listUndianEvents = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertAdmin, listEvents, isPanelAdmin } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    const res = await listEvents();
    return { ...res, panel: await isPanelAdmin(context.userId) };
  });

export const getUndianEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    const { assertAdmin, eventDetail } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    return eventDetail(data.id);
  });

export const saveUndianEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      id?: string;
      namaAcara: string;
      namaKantor: string;
      tanggal: string;
      themeColor: string;
      logoUrl: string | null;
      logoLayout?: { size: number; x: number; y: number };
      bgUrl: string | null;
    }) => data,
  )
  .handler(async ({ data, context }) => {
    const { assertAdmin, saveEvent } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    return { id: await saveEvent(data, context.userId) };
  });

export const deleteUndianEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    const { assertAdmin, deleteEvent } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    await deleteEvent(data.id);
    return { ok: true };
  });

export const addUndianKategori = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { eventId: string; nama: string }) => data)
  .handler(async ({ data, context }) => {
    const { assertAdmin, addKategori } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    await addKategori(data.eventId, data.nama);
    return { ok: true };
  });

export const deleteUndianKategori = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { eventId: string; id: string }) => data)
  .handler(async ({ data, context }) => {
    const { assertAdmin, deleteKategori } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    await deleteKategori(data.eventId, data.id);
    return { ok: true };
  });

export const addUndianHadiah = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { eventId: string; nama: string; kategoriId: string; jumlah: number }) => {
    if (!data.kategoriId) throw new Error("Kategori hadiah wajib dipilih.");
    return data;
  })
  .handler(async ({ data, context }) => {
    const { assertAdmin, addHadiah } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    await addHadiah(data.eventId, {
      nama: data.nama,
      kategoriId: data.kategoriId,
      jumlah: data.jumlah,
    });
    return { ok: true };
  });

export const deleteUndianHadiah = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { eventId: string; id: string }) => data)
  .handler(async ({ data, context }) => {
    const { assertAdmin, deleteHadiah } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    await deleteHadiah(data.eventId, data.id);
    return { ok: true };
  });

export type UndianPesertaInput = {
  nip: string;
  nama: string;
  unitKerja: string;
  kategoriAkses: string;
};

export const addUndianPeserta = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { eventId: string } & UndianPesertaInput) => data)
  .handler(async ({ data, context }) => {
    const { assertAdmin, addPeserta } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    await addPeserta(data.eventId, data);
    return { ok: true };
  });

export const importUndianPeserta = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { eventId: string; rows: UndianPesertaInput[] }) => data)
  .handler(async ({ data, context }) => {
    const { assertAdmin, importPeserta } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    return importPeserta(data.eventId, data.rows);
  });

export const listUndianEmployeeOptions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertAdmin, listEmployeeOptions } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    return listEmployeeOptions();
  });

export const importUndianPesertaPekerja = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { eventId: string; kategoriAkses: string }) => data)
  .handler(async ({ data, context }) => {
    const { assertAdmin, importPesertaFromEmployees } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    return importPesertaFromEmployees(data.eventId, data.kategoriAkses || "all");
  });

export const deleteUndianPeserta = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { eventId: string; id: string }) => data)
  .handler(async ({ data, context }) => {
    const { assertAdmin, deletePeserta } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    await deletePeserta(data.eventId, data.id);
    return { ok: true };
  });

export const deleteAllUndianPeserta = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { eventId: string }) => data)
  .handler(async ({ data, context }) => {
    const { assertAdmin, deleteAllPeserta } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    await deleteAllPeserta(data.eventId);
    return { ok: true };
  });

export const undiUndianPemenang = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      eventId: string;
      kategoriId: string | null;
      hadiahId: string | null;
      jumlah: number;
    }) => data,
  )
  .handler(async ({ data, context }) => {
    const { assertAdmin, undiPemenangServer } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    return undiPemenangServer(data);
  });

export const resetUndianPemenang = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { eventId: string }) => data)
  .handler(async ({ data, context }) => {
    const { assertAdmin, resetPemenang } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    await resetPemenang(data.eventId);
    return { ok: true };
  });

export const deleteUndianPemenang = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { eventId: string; id: string }) => data)
  .handler(async ({ data, context }) => {
    const { assertAdmin, deletePemenang } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    await deletePemenang(data.eventId, data.id);
    return { ok: true };
  });

/** Daftar absensi event untuk ditautkan sebagai sumber peserta. */
export const listUndianAbsensiOptions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertAdmin, listAbsensiOptions } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    return listAbsensiOptions();
  });

/** Simpan/lepas tautan absensi lalu sinkron peserta. */
export const saveUndianAbsensiSync = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      eventId: string;
      absensiEventId: string | null;
      kategoriAkses: string;
      showPhoto?: boolean;
      photoKategori?: string[];
    }) => data,
  )
  .handler(async ({ data, context }) => {
    const { assertAdmin, saveAbsensiSync } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    return saveAbsensiSync(data.eventId, {
      absensiEventId: data.absensiEventId,
      kategoriAkses: data.kategoriAkses,
      showPhoto: data.showPhoto,
      photoKategori: Array.isArray(data.photoKategori)
        ? data.photoKategori.filter((v) => typeof v === "string")
        : undefined,
    });
  });

/** Ambil peserta baru dari absensi sekarang juga. */
export const syncUndianPesertaAbsensi = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { eventId: string }) => data)
  .handler(async ({ data, context }) => {
    const { assertAdmin, syncPesertaFromAbsensi } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    const r = await syncPesertaFromAbsensi(data.eventId);
    return { added: r?.added ?? 0 };
  });

/** Kembalikan peserta absensi yang pernah dihapus. */
export const restoreUndianPesertaAbsensi = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { eventId: string }) => data)
  .handler(async ({ data, context }) => {
    const { assertAdmin, restoreExcludedPeserta } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    return restoreExcludedPeserta(data.eventId);
  });

/** Ubah kategori undian yang boleh diikuti satu peserta. */
export const setUndianPesertaKategori = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { eventId: string; id: string; kategoriAkses: string }) => data)
  .handler(async ({ data, context }) => {
    const { assertAdmin, setPesertaKategori } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    await setPesertaKategori(data.eventId, data.id, data.kategoriAkses || "all");
    return { ok: true };
  });

/** Diskualifikasi pemenang (foto tidak sesuai / tidak hadir). */
export const disqualifyUndianPemenang = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { eventId: string; id: string; alasan: "foto" | "tidak_hadir" }) => {
    if (data.alasan !== "foto" && data.alasan !== "tidak_hadir")
      throw new Error("Alasan tidak dikenal.");
    return data;
  })
  .handler(async ({ data, context }) => {
    const { assertAdmin, disqualifyPemenang } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    await disqualifyPemenang(data.eventId, data.id, data.alasan);
    return { ok: true };
  });

/** Batalkan diskualifikasi pemenang. */
export const undoDisqualifyUndianPemenang = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { eventId: string; id: string }) => data)
  .handler(async ({ data, context }) => {
    const { assertAdmin, undoDisqualify } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    await undoDisqualify(data.eventId, data.id);
    return { ok: true };
  });

/** Aktif/nonaktifkan peserta undian. */
export const setUndianPesertaAktif = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { eventId: string; id: string; aktif: boolean }) => data)
  .handler(async ({ data, context }) => {
    const { assertAdmin, setPesertaAktif } = await import("@/lib/undian.server");
    await assertAdmin(context.userId);
    await setPesertaAktif(data.eventId, data.id, !!data.aktif);
    return { ok: true };
  });
