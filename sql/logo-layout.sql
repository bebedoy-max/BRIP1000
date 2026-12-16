-- Posisi & ukuran logo (tombol geser kiri/kanan/atas/bawah & perbesar/perkecil).
-- Jalankan sekali di Supabase → SQL Editor. Aman dijalankan ulang.

-- Absensi Event: ukuran & posisi logo tengah + geser horizontal logo pojok.
ALTER TABLE public.absensi_events
  ADD COLUMN IF NOT EXISTS logo_layout jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Undian: tinggi & posisi logo di panggung undian.
ALTER TABLE public.undian_events
  ADD COLUMN IF NOT EXISTS logo_layout jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Muat ulang cache skema PostgREST agar kolom baru langsung terbaca.
NOTIFY pgrst, 'reload schema';
