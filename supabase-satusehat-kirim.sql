-- =============================================================================
-- CATATAN KIRIMAN REKAM MEDIS KE SATUSEHAT
--
-- Satu baris per rekam medis: sedang dikirim, terkirim, atau gagal, beserta
-- nomor kunjungannya di SATUSEHAT. record_id unik, jadi satu rekam medis tidak
-- bisa terkirim dua kali. Hanya fungsi satusehat-kirim yang menulis di sini;
-- dari aplikasi tabel ini hanya bisa dibaca.
--
-- satusehat_dokter() menyebut dokter mana yang rekam medisnya boleh dikirim
-- oleh akun yang sedang login: semua yang disambungkan untuk Owner dan Super
-- Admin, dirinya sendiri untuk dokter yang disambungkan, kosong untuk lainnya.
--
-- Jalankan sekali di Supabase SQL editor, sesudah
-- supabase-satusehat-persetujuan.sql. Aman diulang. Tidak mengubah data lain,
-- dan tidak mengirim apa pun.
-- =============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.satusehat_sends (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Tanpa CASCADE: rekam medis yang sudah terkirim tidak boleh hilang jejaknya.
  record_id    uuid NOT NULL UNIQUE,
  patient_id   uuid NOT NULL,
  status       text NOT NULL CHECK (status IN ('mengirim','terkirim','gagal')),
  encounter_id text,
  resource_ids jsonb,
  error        text,
  sent_by      uuid,
  sent_at      timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS satusehat_sends_pasien ON public.satusehat_sends (patient_id);

ALTER TABLE public.satusehat_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.satusehat_sends FROM anon, authenticated;
GRANT SELECT ON public.satusehat_sends TO authenticated;
GRANT ALL ON public.satusehat_sends TO service_role;
DROP POLICY IF EXISTS "satusehat_baca" ON public.satusehat_sends;
CREATE POLICY "satusehat_baca" ON public.satusehat_sends
  FOR SELECT TO authenticated USING (public.satusehat_boleh());

CREATE OR REPLACE FUNCTION public.satusehat_dokter()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT s.doctor_id
  FROM public.staff_identities s
  JOIN public.doctors d ON d.id = s.doctor_id
  JOIN public.profiles p ON p.auth_id = auth.uid() AND coalesce(p.is_active, true)
  WHERE s.satusehat
    AND (p.role IN ('owner','superadmin') OR (p.role = 'doctor' AND d.profile_id = p.id))
$fn$;
REVOKE ALL ON FUNCTION public.satusehat_dokter() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.satusehat_dokter() TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- ---- Pemeriksa (tidak mengubah apa pun): harus satu baris, SELECT -------------
SELECT policyname, cmd FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'satusehat_sends';
