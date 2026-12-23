-- =============================================================================
-- DRAF E-RESEP (obat yang sudah ditulis dokter tetapi belum dikirim)
--
-- Satu draf per kunjungan. Dihapus begitu resepnya dikirim, atau ikut terhapus
-- bila kunjungannya dihapus.
--
-- KENAPA TABEL SENDIRI, bukan status baru di public.prescriptions: tabel itu
-- bisa dibaca apotek dan pasiennya. Draf belum menjadi resep, jadi keduanya
-- tidak boleh melihatnya.
--
-- Jalankan SESUDAH supabase-rm-akses-dokter.sql (butuh is_rm_manager dan
-- is_doctor). Jalankan sekali di Supabase SQL editor. Aman diulang. Tidak
-- menghapus apa pun. Sebelum dijalankan, draf hanya tersimpan di perangkat
-- yang menulisnya.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.prescription_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  record_id uuid NOT NULL UNIQUE REFERENCES public.medical_records(id) ON DELETE CASCADE,
  items jsonb NOT NULL DEFAULT '[]',
  notes text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.prescription_drafts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rm_manager_all" ON public.prescription_drafts;
CREATE POLICY "rm_manager_all" ON public.prescription_drafts
  FOR ALL TO authenticated
  USING (public.is_rm_manager()) WITH CHECK (public.is_rm_manager());

DROP POLICY IF EXISTS "rm_dokter_penuh" ON public.prescription_drafts;
CREATE POLICY "rm_dokter_penuh" ON public.prescription_drafts
  FOR ALL TO authenticated
  USING (public.is_doctor()) WITH CHECK (public.is_doctor());

-- Supaya API langsung mengenali tabel barunya.
NOTIFY pgrst, 'reload schema';

-- ---- Pemeriksa -------------------------------------------------------------
SELECT 'tabel' AS bagian, 'prescription_drafts' AS yang_diperiksa,
       CASE WHEN to_regclass('public.prescription_drafts') IS NOT NULL THEN 'OK' ELSE 'BELUM' END AS keadaan
UNION ALL
SELECT 'kebijakan', policyname, 'ada'
FROM pg_policies WHERE schemaname = 'public' AND tablename = 'prescription_drafts'
ORDER BY 1, 2;
