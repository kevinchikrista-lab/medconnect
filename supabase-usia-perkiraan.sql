-- =============================================
-- Pasien: tanda bahwa tanggal lahirnya PERKIRAAN.
-- Dipakai saat pasien didaftarkan dengan usia saja: tanggal lahirnya dihitung
-- dari usia, dan kolom ini mencatat bahwa tanggal itu bukan tanggal pasti.
-- Tidak mengubah data pasien yang sudah ada.
-- Jalankan sekali di Supabase SQL editor (proyek MedConnect).
-- =============================================

ALTER TABLE public.patients ADD COLUMN IF NOT EXISTS birth_date_estimated BOOLEAN NOT NULL DEFAULT false;

NOTIFY pgrst, 'reload schema';

SELECT 'Kolom tanda tanggal lahir perkiraan siap' as status;
