-- Undian: diskualifikasi pemenang (foto absensi tidak sesuai / tidak hadir).
-- Jalankan sekali di Supabase → SQL Editor. Aman dijalankan ulang.
ALTER TABLE public.undian_pemenang
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'menang',
  ADD COLUMN IF NOT EXISTS alasan text;

-- Muat ulang cache skema PostgREST agar kolom baru langsung terbaca.
NOTIFY pgrst, 'reload schema';
