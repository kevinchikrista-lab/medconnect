-- =============================================================================
-- TEMPAT MENGISI DATA SATUSEHAT & BPJS
--
-- Menggantikan supabase-satusehat-pondasi.sql, yang tidak pernah dijalankan.
-- Belum mengirim apa pun ke SATUSEHAT atau BPJS. Yang disiapkan:
--
--   patients.bpjs_number             nomor kartu JKN, 13 angka
--   medical_records.diagnosis_code   kode ICD-10, terpisah dari kalimatnya
--   practice_locations.ihs_id        kode lokasi SATUSEHAT
--   staff_identities                 NIK & nomor IHS nakes
--   drug_kfa                         nama obat -> kode KFA
--
-- NIK nakes sengaja di tabel sendiri, bukan di doctors: baris doctors dibaca
-- halaman depan dan akun pasien, sedangkan NIK hanya urusan pemilik klinik.
--
-- Kode KFA disimpan per NAMA OBAT, bukan per baris resep: sekali dipetakan
-- berlaku untuk semua resep, dan tidak hilang saat resepnya disunting.
--
-- Jalankan sekali di Supabase SQL editor, sesudah supabase-role-manager.sql.
-- Aman diulang. Tidak mengubah atau menghapus data yang sudah ada.
-- =============================================================================
BEGIN;

ALTER TABLE public.patients           ADD COLUMN IF NOT EXISTS bpjs_number    text;
ALTER TABLE public.medical_records    ADD COLUMN IF NOT EXISTS diagnosis_code text;
ALTER TABLE public.practice_locations ADD COLUMN IF NOT EXISTS ihs_id         text;

ALTER TABLE public.patients DROP CONSTRAINT IF EXISTS patients_bpjs_number_check;
ALTER TABLE public.patients ADD CONSTRAINT patients_bpjs_number_check
  CHECK (bpjs_number IS NULL OR bpjs_number ~ '^[0-9]{13}$');

CREATE TABLE IF NOT EXISTS public.staff_identities (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id  uuid NOT NULL UNIQUE REFERENCES public.doctors(id) ON DELETE CASCADE,
  nik        text CHECK (nik IS NULL OR nik ~ '^[0-9]{16}$'),
  ihs_number text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.drug_kfa (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  drug_key   text NOT NULL UNIQUE CHECK (drug_key = lower(btrim(drug_key)) AND drug_key <> ''),
  drug_name  text NOT NULL,
  kfa_code   text CHECK (kfa_code IS NULL OR kfa_code ~ '^9[0-9]{7}$'),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.staff_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.drug_kfa         ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staff_identities, public.drug_kfa FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_identities, public.drug_kfa TO authenticated;

DROP POLICY IF EXISTS "owner_all" ON public.staff_identities;
CREATE POLICY "owner_all" ON public.staff_identities
  FOR ALL TO authenticated
  USING      (coalesce(public.pos_my_role() IN ('owner','superadmin'), false))
  WITH CHECK (coalesce(public.pos_my_role() IN ('owner','superadmin'), false));

DROP POLICY IF EXISTS "staff_read" ON public.drug_kfa;
CREATE POLICY "staff_read" ON public.drug_kfa
  FOR SELECT TO authenticated USING (public.is_staff());
DROP POLICY IF EXISTS "owner_all" ON public.drug_kfa;
CREATE POLICY "owner_all" ON public.drug_kfa
  FOR ALL TO authenticated
  USING      (coalesce(public.pos_my_role() IN ('owner','superadmin'), false))
  WITH CHECK (coalesce(public.pos_my_role() IN ('owner','superadmin'), false));

COMMIT;

-- ---- Pemeriksa (tidak mengubah apa pun): semuanya harus OK --------------------
SELECT c.tabel || '.' || c.kolom AS yang_diperiksa,
       CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns i
                         WHERE i.table_schema = 'public' AND i.table_name = c.tabel AND i.column_name = c.kolom)
            THEN 'OK' ELSE 'BELUM' END AS keadaan
FROM (VALUES ('patients','bpjs_number'), ('medical_records','diagnosis_code'), ('practice_locations','ihs_id'),
             ('staff_identities','nik'), ('drug_kfa','kfa_code')) AS c(tabel, kolom);
