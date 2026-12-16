-- Undian: ambil peserta otomatis dari Absensi Event.
-- Jalankan sekali di Supabase → SQL Editor. Aman dijalankan ulang.
-- Isi kolom: { "absensiEventId": uuid|null, "kategoriAkses": "all"|<id kategori>,
--              "excluded": [Personal Number peserta yang dihapus admin] }
ALTER TABLE public.undian_events
  ADD COLUMN IF NOT EXISTS absensi_sync jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Muat ulang cache skema PostgREST agar kolom baru langsung terbaca.
NOTIFY pgrst, 'reload schema';
