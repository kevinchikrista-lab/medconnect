-- =============================================================================
-- 1. Asal hasil penunjang: nama klinik/lab luar. Kosong berarti dikerjakan di
--    klinik ini.
-- 2. Daftar profil bagi dokter terbatas dibuat sekali per permintaan, bukan per
--    baris (sekitar 2 detik menjadi seketika). Aksesnya tidak berubah.
-- 3. Sumber tanda "Pasien saya": ikut menghitung surat yang disetujui dokter,
--    kedatangan, home care, dan hasil penunjang, sama dengan pasien_dokter().
--    SECURITY INVOKER: isinya tetap dibatasi RLS akun yang memanggil.
--
-- Jalankan sekali di Supabase SQL editor, sesudah supabase-dokter-batas.sql dan
-- SEBELUM merge PR-nya. Aman diulang.
-- =============================================================================
BEGIN;

ALTER TABLE public.lab_results ADD COLUMN IF NOT EXISTS source_name text;

CREATE OR REPLACE FUNCTION public.profil_pasien_lain()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT profile_id FROM public.patients WHERE profile_id IS NOT NULL
  EXCEPT SELECT profile_id FROM public.patients WHERE id IN (SELECT public.pasien_dokter())
$fn$;
REVOKE ALL ON FUNCTION public.profil_pasien_lain() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.profil_pasien_lain() TO authenticated;
DROP POLICY IF EXISTS "dokter_batas" ON public.profiles;
CREATE POLICY "dokter_batas" ON public.profiles AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT NOT public.dokter_terbatas()) OR role <> 'patient' OR id NOT IN (SELECT public.profil_pasien_lain()));
DROP FUNCTION IF EXISTS public.profil_pasien_lain(uuid);

-- Satu nilai jsonb, supaya tidak terpotong batas 1000 baris API.
CREATE OR REPLACE FUNCTION public.dokter_per_pasien()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $fn$
  SELECT coalesce(jsonb_agg(jsonb_build_array(z.p, z.d)), '[]'::jsonb) FROM (
    SELECT patient_id AS p, doctor_id::text AS d FROM public.patient_checkins
    UNION SELECT patient_id, doctor_id::text FROM public.home_care_claims
    UNION SELECT patient_id, doctor_id::text FROM public.lab_results
    UNION SELECT patient_id, details->'approval'->>'doctor_id' FROM public.certificates
  ) z WHERE z.p IS NOT NULL AND z.d IS NOT NULL
$fn$;
REVOKE ALL ON FUNCTION public.dokter_per_pasien() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dokter_per_pasien() TO authenticated;

COMMIT;

-- Pemeriksa (tidak mengubah apa pun): harus 1
SELECT count(*) AS kolom_asal FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'lab_results' AND column_name = 'source_name';
