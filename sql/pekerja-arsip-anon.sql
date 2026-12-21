-- Perbaikan: slide pekerja / Pemimpin Cabang tidak tampil untuk pengunjung tanpa login.
-- Hak baca anon pada tabel employees diberikan per kolom (employees-anon-lockdown.sql),
-- sehingga kolom baru archived_at belum boleh dibaca anon. Beri akses baca kolom itu.
GRANT SELECT (archived_at) ON public.employees TO anon;
NOTIFY pgrst, 'reload schema';
