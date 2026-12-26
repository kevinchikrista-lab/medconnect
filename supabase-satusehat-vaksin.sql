-- Tanggal kedaluwarsa vaksin, wajib untuk Imunisasi di SATUSEHAT.
-- Hanya menambah satu kolom kosong; data yang ada tidak diubah. Aman diulang.
BEGIN;
ALTER TABLE public.vaccinations ADD COLUMN IF NOT EXISTS expiry_date date;
COMMIT;
NOTIFY pgrst, 'reload schema';
