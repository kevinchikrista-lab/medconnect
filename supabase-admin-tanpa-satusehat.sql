-- =============================================================================
-- SATUSEHAT HANYA UNTUK PEMILIK DAN DOKTER YANG DISAMBUNGKAN
--
-- Peran 'superadmin' sekarang dipakai Admin klinik (dulu akun teknis). Semua
-- menu admin terbuka untuknya, kecuali SATUSEHAT: NIK tenaga kesehatan, kode
-- KFA, persetujuan pasien, dan kiriman.
--
-- Jalankan sekali, SEBELUM akun dipindah ke 'superadmin', dan sesudah
-- supabase-satusehat-*.sql. Aman diulang. Tidak mengubah data apa pun.
-- Jangan menjalankan ulang supabase-satusehat-isian/persetujuan/kirim.sql
-- sesudah ini tanpa menjalankan berkas ini lagi.
-- =============================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.satusehat_boleh()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.auth_id = auth.uid() AND coalesce(p.is_active, true)
      AND (p.role = 'owner'
           OR (p.role = 'doctor' AND EXISTS (
                 SELECT 1 FROM public.doctors d
                 JOIN public.staff_identities s ON s.doctor_id = d.id
                 WHERE d.profile_id = p.id AND s.satusehat))))
$fn$;

CREATE OR REPLACE FUNCTION public.satusehat_dokter()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT s.doctor_id
  FROM public.staff_identities s
  JOIN public.doctors d ON d.id = s.doctor_id
  JOIN public.profiles p ON p.auth_id = auth.uid() AND coalesce(p.is_active, true)
  WHERE s.satusehat
    AND (p.role = 'owner' OR (p.role = 'doctor' AND d.profile_id = p.id))
$fn$;

ALTER POLICY "owner_all" ON public.staff_identities
  USING (public.is_pos_owner()) WITH CHECK (public.is_pos_owner());
ALTER POLICY "owner_all" ON public.drug_kfa
  USING (public.is_pos_owner()) WITH CHECK (public.is_pos_owner());

COMMIT;

-- Pemeriksa: keduanya harus 0.
SELECT 'fungsi SATUSEHAT yang masih membuka superadmin' AS yang_diperiksa, count(*) AS hasil
  FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('satusehat_boleh','satusehat_dokter') AND prosrc LIKE '%superadmin%'
UNION ALL
SELECT 'kebijakan yang masih membuka superadmin', count(*) FROM pg_policies
 WHERE schemaname = 'public' AND tablename IN ('staff_identities','drug_kfa') AND qual LIKE '%superadmin%';
