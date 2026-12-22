-- =============================================================================
-- RIWAYAT PENYAKIT PASIEN (darah tinggi, kencing manis, asma, dst.)
--
-- Satu baris per pasien: melekat pada ORANGNYA, bukan pada kunjungannya, jadi
-- yang ditulis dokter hari ini langsung terlihat lagi di kunjungan berikutnya.
--
-- KENAPA TABEL SENDIRI, bukan kolom di public.patients: tabel patients bisa
-- dibaca akun APOTEK. Riwayat penyakit adalah isi rekam medis, dan
-- supabase-rm-akses-dokter.sql sudah menetapkan apotek tidak membacanya.
-- Alergi obat tetap di patients.allergies, karena apotek memang memerlukannya.
--
-- Jalankan SESUDAH supabase-rm-akses-dokter.sql (butuh is_rm_manager dan
-- is_doctor). Jalankan sekali di Supabase SQL editor. Aman diulang. Tidak
-- menghapus apa pun.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.patient_histories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL UNIQUE REFERENCES public.patients(id) ON DELETE CASCADE,
  conditions text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.patient_histories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rm_manager_all" ON public.patient_histories;
CREATE POLICY "rm_manager_all" ON public.patient_histories
  FOR ALL TO authenticated
  USING (public.is_rm_manager()) WITH CHECK (public.is_rm_manager());

DROP POLICY IF EXISTS "rm_dokter_penuh" ON public.patient_histories;
CREATE POLICY "rm_dokter_penuh" ON public.patient_histories
  FOR ALL TO authenticated
  USING (public.is_doctor()) WITH CHECK (public.is_doctor());

-- Supaya API langsung mengenali tabel barunya.
NOTIFY pgrst, 'reload schema';

-- ---- Pemeriksa -------------------------------------------------------------
SELECT 'tabel' AS bagian, 'patient_histories' AS yang_diperiksa,
       CASE WHEN to_regclass('public.patient_histories') IS NOT NULL THEN 'OK' ELSE 'BELUM' END AS keadaan
UNION ALL
SELECT 'kebijakan', policyname, 'ada'
FROM pg_policies WHERE schemaname = 'public' AND tablename = 'patient_histories'
ORDER BY 1, 2;
