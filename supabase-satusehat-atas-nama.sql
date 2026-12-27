-- Dua kolom kosong di rekam medis; data yang ada tidak diubah. Aman diulang.
-- location_detail : alamat home care (dari supabase-homecare-address.sql, belum
--   pernah dijalankan). Tanpa kolom ini server menolak baris rekam medis yang
--   membawanya, lalu aplikasi menyimpan ulang tanpa diagnosis_code dan
--   payment_type.
-- satusehat_akun  : home care dilayani atas nama klinik atau praktik mandiri.
BEGIN;
ALTER TABLE public.medical_records ADD COLUMN IF NOT EXISTS location_detail text;
ALTER TABLE public.medical_records ADD COLUMN IF NOT EXISTS satusehat_akun text
  CHECK (satusehat_akun IN ('klinik','praktik'));
COMMIT;
NOTIFY pgrst, 'reload schema';
