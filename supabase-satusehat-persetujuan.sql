-- =============================================================================
-- PERSETUJUAN PASIEN UNTUK SATUSEHAT
--
-- SOP Penggunaan SATUSEHAT bagi Fasyankes meminta kotak centang di rekam medis
-- bahwa pasien sudah menandatangani form persetujuan, beserta nama staf yang
-- menyaksikannya. Lembar kertasnya tetap disimpan klinik; ini catatannya.
--
-- Tiap perubahan menjadi BARIS BARU dan tidak bisa diubah atau dihapus lewat
-- aplikasi, jadi selalu terlihat siapa mencatat apa dan kapan. Baris terakhir
-- adalah keadaan yang berlaku. Nama saksi dan waktunya diisi database dari akun
-- yang sedang login, bukan dari kiriman browser.
--
-- Hanya Owner, Super Admin, dan dokter yang disambungkan ke SATUSEHAT
-- (staff_identities.satusehat) yang bisa membaca dan mencatatnya.
--
-- Jalankan sekali di Supabase SQL editor, sesudah supabase-satusehat-dokter.sql.
-- Aman diulang. Tidak mengubah atau menghapus data yang sudah ada.
-- =============================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.satusehat_boleh()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.auth_id = auth.uid() AND coalesce(p.is_active, true)
      AND (p.role IN ('owner','superadmin')
           OR (p.role = 'doctor' AND EXISTS (
                 SELECT 1 FROM public.doctors d
                 JOIN public.staff_identities s ON s.doctor_id = d.id
                 WHERE d.profile_id = p.id AND s.satusehat))))
$fn$;
REVOKE ALL ON FUNCTION public.satusehat_boleh() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.satusehat_boleh() TO authenticated;

CREATE TABLE IF NOT EXISTS public.satusehat_consents (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id   uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  agreed       boolean NOT NULL,
  signed_by    text NOT NULL DEFAULT 'pasien' CHECK (signed_by IN ('pasien','wali')),
  witness_id   uuid,
  witness_name text NOT NULL DEFAULT '',
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS satusehat_consents_pasien ON public.satusehat_consents (patient_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.satusehat_consent_saksi()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  SELECT p.id, coalesce(d.full_name, p.full_name, '') INTO NEW.witness_id, NEW.witness_name
  FROM public.profiles p LEFT JOIN public.doctors d ON d.profile_id = p.id
  WHERE p.auth_id = auth.uid() LIMIT 1;
  NEW.witness_name := coalesce(NEW.witness_name, '');
  NEW.created_at := clock_timestamp();
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.satusehat_consent_saksi() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_satusehat_consent_saksi ON public.satusehat_consents;
CREATE TRIGGER trg_satusehat_consent_saksi BEFORE INSERT ON public.satusehat_consents
  FOR EACH ROW EXECUTE FUNCTION public.satusehat_consent_saksi();

ALTER TABLE public.satusehat_consents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.satusehat_consents FROM anon, authenticated;
GRANT SELECT, INSERT ON public.satusehat_consents TO authenticated;

DROP POLICY IF EXISTS "satusehat_baca" ON public.satusehat_consents;
CREATE POLICY "satusehat_baca" ON public.satusehat_consents
  FOR SELECT TO authenticated USING (public.satusehat_boleh());
DROP POLICY IF EXISTS "satusehat_catat" ON public.satusehat_consents;
CREATE POLICY "satusehat_catat" ON public.satusehat_consents
  FOR INSERT TO authenticated WITH CHECK (public.satusehat_boleh());

COMMIT;
NOTIFY pgrst, 'reload schema';

-- ---- Pemeriksa (tidak mengubah apa pun): harus dua baris ---------------------
SELECT policyname, cmd FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'satusehat_consents' ORDER BY 1;
