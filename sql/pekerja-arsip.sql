-- Arsip data pekerja (mis. pekerja rotasi ke kantor cabang lain).
-- Pekerja yang diarsipkan tidak tampil di Data Pekerja BO Pringsewu,
-- absensi, undian, vote, dll., tetapi datanya tetap tersimpan dan bisa
-- dilihat / dipulihkan dari tab "Arsip" di menu Data Pekerja.

ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS archived_at timestamptz;
ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS archived_note text;

CREATE INDEX IF NOT EXISTS employees_archived_at_idx ON public.employees (archived_at);

NOTIFY pgrst, 'reload schema';

-- Pengunjung tanpa login (anon) hanya punya hak baca per kolom; izinkan kolom arsip
-- agar slide pekerja & Pemimpin Cabang tetap tampil.
GRANT SELECT (archived_at) ON public.employees TO anon;
