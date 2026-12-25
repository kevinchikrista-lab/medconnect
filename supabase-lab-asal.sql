-- =============================================================================
-- 1. Asal hasil penunjang: nama klinik/lab luar. Kosong berarti dikerjakan di
--    klinik ini.
-- 2. Daftar profil bagi dokter terbatas dibuat sekali per permintaan, bukan per
--    baris (sekitar 2 detik menjadi seketika). Aksesnya tidak berubah.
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

COMMIT;

-- Pemeriksa (tidak mengubah apa pun): harus 1
SELECT count(*) AS kolom_asal FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'lab_results' AND column_name = 'source_name';
