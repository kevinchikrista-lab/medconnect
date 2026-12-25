-- =============================================================================
-- DOKTER HANYA MELIHAT PASIENNYA SENDIRI, kecuali yang diberi tanda
-- staff_identities.semua_pasien (dr. Regina Grace). Owner, superadmin, dan
-- manager tidak terpengaruh.
--
-- "Pasiennya sendiri": pernah diperiksa, divaksin, diberi resep, dijadwalkan,
-- berkonsultasi, atau didaftarkan oleh dokter itu.
--
-- Kebijakannya RESTRICTIVE: ditambahkan di atas aturan yang sudah ada, jadi
-- aturan lama tidak diubah. Dokter baru otomatis terbatas.
--
-- Jalankan sekali di Supabase SQL editor, sesudah supabase-apotek-batas.sql dan
-- supabase-satusehat-dokter.sql. Aman diulang. Tidak mengubah data pasien.
-- =============================================================================
BEGIN;

-- Hanya Owner dan superadmin yang bisa mengubah tabel ini.
ALTER TABLE public.staff_identities ADD COLUMN IF NOT EXISTS semua_pasien boolean NOT NULL DEFAULT false;
UPDATE public.staff_identities SET semua_pasien = true WHERE doctor_id = '357f6dbe-8331-4896-bec8-189526089903';

CREATE OR REPLACE FUNCTION public.dokter_terbatas()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT public.is_doctor() AND NOT EXISTS (
    SELECT 1 FROM public.staff_identities s WHERE s.doctor_id = public.current_doctor_id() AND s.semua_pasien)
$fn$;

CREATE OR REPLACE FUNCTION public.pasien_dokter()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  WITH d AS (SELECT public.current_doctor_id() AS id)
  SELECT x.patient_id FROM public.medical_records x, d WHERE x.doctor_id = d.id
  UNION SELECT x.patient_id FROM public.vaccinations x, d WHERE d.id IN (x.administered_by, x.approval_doctor_id)
  UNION SELECT x.patient_id FROM public.prescriptions x, d WHERE d.id IN (x.doctor_id, x.approval_doctor_id)
  UNION SELECT x.patient_id FROM public.appointments x, d WHERE x.doctor_id = d.id
  UNION SELECT x.patient_id FROM public.consultations x, d WHERE x.doctor_id = d.id
  UNION SELECT x.patient_id FROM public.patient_checkins x, d WHERE x.doctor_id = d.id
  UNION SELECT x.patient_id FROM public.home_care_claims x, d WHERE x.doctor_id = d.id
  UNION SELECT x.patient_id FROM public.lab_results x, d WHERE x.doctor_id = d.id
  UNION SELECT x.patient_id FROM public.certificates x, d WHERE x.details->'approval'->>'doctor_id' = d.id::text
  UNION SELECT x.id FROM public.patients x WHERE x.registered_by = public.current_profile_id()
$fn$;
REVOKE ALL ON FUNCTION public.dokter_terbatas(), public.pasien_dokter() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dokter_terbatas(), public.pasien_dokter() TO authenticated;

DO $do$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['medical_records','vaccinations','lab_results','patient_histories','prescriptions','consultations',
                           'patient_checkins','certificates','home_care_claims','bookings','vax_plan_reminders'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "dokter_batas" ON public.%I', t);
    EXECUTE format('CREATE POLICY "dokter_batas" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
      USING ((SELECT NOT public.dokter_terbatas()) OR patient_id IN (SELECT public.pasien_dokter()))', t);
  END LOOP;
END $do$;

-- Jadwal tanpa pasien terdaftar (tamu) tetap terlihat oleh dokter tujuannya.
DROP POLICY IF EXISTS "dokter_batas" ON public.appointments;
CREATE POLICY "dokter_batas" ON public.appointments AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT NOT public.dokter_terbatas()) OR patient_id IN (SELECT public.pasien_dokter())
         OR (patient_id IS NULL AND doctor_id = (SELECT public.current_doctor_id())));

DROP POLICY IF EXISTS "dokter_batas" ON public.patients;
CREATE POLICY "dokter_batas" ON public.patients AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT NOT public.dokter_terbatas()) OR id IN (SELECT public.pasien_dokter())
         OR registered_by = (SELECT public.current_profile_id()));

DROP POLICY IF EXISTS "dokter_batas" ON public.prescription_items;
CREATE POLICY "dokter_batas" ON public.prescription_items AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT NOT public.dokter_terbatas()) OR prescription_id IN (SELECT id FROM public.prescriptions));
DROP POLICY IF EXISTS "dokter_batas" ON public.consultation_messages;
CREATE POLICY "dokter_batas" ON public.consultation_messages AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT NOT public.dokter_terbatas()) OR consultation_id IN (SELECT id FROM public.consultations));
DROP POLICY IF EXISTS "dokter_batas" ON public.home_care_claim_items;
CREATE POLICY "dokter_batas" ON public.home_care_claim_items AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT NOT public.dokter_terbatas()) OR claim_id IN (SELECT id FROM public.home_care_claims));

-- Profil pasien lain memuat nama dan nomor HP. Profil yang belum terhubung ke
-- pasien harus terlihat, karena pendaftaran membuat profil lebih dulu.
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
DROP POLICY IF EXISTS "dokter_batas_ubah" ON public.profiles;
CREATE POLICY "dokter_batas_ubah" ON public.profiles AS RESTRICTIVE FOR UPDATE TO authenticated
  USING ((SELECT NOT public.dokter_terbatas()) OR role = 'patient' OR id = (SELECT public.current_profile_id()));

DROP POLICY IF EXISTS "dokter_batas" ON public.leads;
CREATE POLICY "dokter_batas" ON public.leads AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT NOT public.dokter_terbatas()) OR (SELECT public.current_profile_id()) IN (pic_profile_id, created_by));

-- Pemberitahuan untuk orang lain sering menyebut nama pasien. Mengirimnya
-- tetap boleh.
DROP POLICY IF EXISTS "dokter_batas" ON public.notifications;
CREATE POLICY "dokter_batas" ON public.notifications AS RESTRICTIVE FOR SELECT TO authenticated
  USING ((SELECT NOT public.dokter_terbatas()) OR profile_id = (SELECT public.current_profile_id()));

DROP POLICY IF EXISTS "lab-files dokter_batas" ON storage.objects;
CREATE POLICY "lab-files dokter_batas" ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
  USING (bucket_id <> 'lab-files' OR (SELECT NOT public.dokter_terbatas())
         OR split_part(name, '/', 1) IN (SELECT public.pasien_dokter()::text));

-- Dokter terbatas tidak melihat pasien lain, jadi data ganda diperiksa di sini.
-- Jawabannya hanya ya atau tidak.
CREATE OR REPLACE FUNCTION public.pasien_sudah_terdaftar(p_nama text, p_nik text, p_hp text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  WITH q AS (SELECT lower(trim(coalesce(p_nama,''))) nama, regexp_replace(coalesce(p_nik,''), '\D', '', 'g') nik, regexp_replace(coalesce(p_hp,''), '\D', '', 'g') hp)
  SELECT public.dokter_terbatas() AND EXISTS (SELECT 1 FROM public.patients pt, q WHERE
       (length(q.nik) >= 10 AND regexp_replace(coalesce(pt.nik,''), '\D', '', 'g') = q.nik)
       OR (lower(trim(pt.full_name)) = q.nama AND length(q.hp) >= 8 AND right(regexp_replace(coalesce(pt.phone,''), '\D', '', 'g'), 8) = right(q.hp, 8)))
$fn$;
REVOKE ALL ON FUNCTION public.pasien_sudah_terdaftar(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pasien_sudah_terdaftar(text, text, text) TO authenticated;

COMMIT;

-- Pemeriksa (tidak mengubah apa pun): dokter yang melihat semua pasien
SELECT d.full_name FROM public.staff_identities s JOIN public.doctors d ON d.id = s.doctor_id WHERE s.semua_pasien;
