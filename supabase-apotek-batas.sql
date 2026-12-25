-- =============================================================================
-- AKUN APOTEK REKANAN: hanya resep yang dikirim ke apoteknya sendiri.
--
-- Apotek melihat resep untuk apoteknya, pasien pada resep itu, dan pasien yang
-- didaftarkannya sendiri. Kasir hanya membaca daftar pasien. Berkas hasil lab
-- hanya untuk dokter, owner/superadmin, dan pasiennya sendiri.
--
-- Jalankan sekali di Supabase SQL editor, SESUDAH supabase-apoteker.sql dan
-- SEBELUM merge PR-nya. Aman diulang. Tidak mengubah atau menghapus data.
-- Versi terbaru is_staff() ada di berkas ini.
-- =============================================================================
BEGIN;

DO $do$ BEGIN
  IF to_regprocedure('public.is_apoteker()') IS NULL THEN
    RAISE EXCEPTION 'Jalankan supabase-apoteker.sql lebih dulu';
  END IF;
END $do$;

-- "Staf klinik": yang boleh membuka tabel pasien, pendaftaran, dan surat.
CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT coalesce(public.pos_my_role() IN ('owner','superadmin','manager','doctor'), false)
$fn$;

CREATE OR REPLACE FUNCTION public.current_pharmacy_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT ph.id FROM public.pharmacies ph JOIN public.profiles p ON p.id = ph.profile_id
   WHERE p.auth_id = auth.uid() AND p.role = 'pharmacy' AND coalesce(p.is_active, true) LIMIT 1
$fn$;

-- Pasien yang berurusan dengan apotek ini.
CREATE OR REPLACE FUNCTION public.apotek_pasien(p_patient uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT public.current_pharmacy_id() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.prescriptions r WHERE r.patient_id = p_patient
              AND (r.pharmacy_id = public.current_pharmacy_id() OR r.drafted_by_pharmacy = public.current_pharmacy_id()))
    OR EXISTS (SELECT 1 FROM public.patients pt WHERE pt.id = p_patient AND pt.registered_by = public.current_profile_id()))
$fn$;

-- ---- Resep --------------------------------------------------------------------
DROP POLICY IF EXISTS "rx_manager_pharmacy" ON public.prescriptions;
DROP POLICY IF EXISTS "rx_klinik" ON public.prescriptions;
CREATE POLICY "rx_klinik" ON public.prescriptions FOR ALL TO authenticated
  USING (public.is_rm_manager() OR public.is_doctor()) WITH CHECK (public.is_rm_manager() OR public.is_doctor());
DROP POLICY IF EXISTS "apotek_baca" ON public.prescriptions;
CREATE POLICY "apotek_baca" ON public.prescriptions FOR SELECT TO authenticated
  USING (pharmacy_id = public.current_pharmacy_id() OR drafted_by_pharmacy = public.current_pharmacy_id());
DROP POLICY IF EXISTS "apotek_ubah" ON public.prescriptions;
CREATE POLICY "apotek_ubah" ON public.prescriptions FOR UPDATE TO authenticated
  USING (pharmacy_id = public.current_pharmacy_id()) WITH CHECK (pharmacy_id = public.current_pharmacy_id());
-- Rancangan resep oleh apotek yang diberi izin; selalu menunggu ACC dokter.
DROP POLICY IF EXISTS "apotek_susun" ON public.prescriptions;
CREATE POLICY "apotek_susun" ON public.prescriptions FOR INSERT TO authenticated
  WITH CHECK (drafted_by_pharmacy = public.current_pharmacy_id() AND pharmacy_id = public.current_pharmacy_id()
              AND approval_status = 'pending' AND public.apotek_pasien(patient_id)
              AND EXISTS (SELECT 1 FROM public.pharmacies ph WHERE ph.id = public.current_pharmacy_id() AND ph.can_prescribe));
DROP POLICY IF EXISTS "apotek_batal_susun" ON public.prescriptions;
CREATE POLICY "apotek_batal_susun" ON public.prescriptions FOR DELETE TO authenticated
  USING (drafted_by_pharmacy = public.current_pharmacy_id() AND approval_status = 'pending');

-- Apotek mengubah status pelayanan, bukan isi atau persetujuan resepnya.
CREATE OR REPLACE FUNCTION public.guard_resep_apotek()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF public.current_pharmacy_id() IS NOT NULL AND
     (to_jsonb(NEW) - ARRAY['status','reject_reason','completed_at','needs_reacc','stock_deducted'])
     IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status','reject_reason','completed_at','needs_reacc','stock_deducted']) THEN
    RAISE EXCEPTION 'Apotek hanya boleh mengubah status resep';
  END IF;
  RETURN NEW;
END;
$fn$;
DROP TRIGGER IF EXISTS trg_guard_resep_apotek ON public.prescriptions;
CREATE TRIGGER trg_guard_resep_apotek BEFORE UPDATE ON public.prescriptions FOR EACH ROW EXECUTE FUNCTION public.guard_resep_apotek();

DROP POLICY IF EXISTS "apotek_baca" ON public.prescription_items;
CREATE POLICY "apotek_baca" ON public.prescription_items FOR SELECT TO authenticated
  USING (public.current_pharmacy_id() IS NOT NULL AND prescription_id IN (SELECT id FROM public.prescriptions));
DROP POLICY IF EXISTS "apotek_susun" ON public.prescription_items;
CREATE POLICY "apotek_susun" ON public.prescription_items FOR INSERT TO authenticated
  WITH CHECK (prescription_id IN (SELECT id FROM public.prescriptions
                                   WHERE drafted_by_pharmacy = public.current_pharmacy_id() AND approval_status = 'pending'));

-- ---- Pasien -------------------------------------------------------------------
DROP POLICY IF EXISTS "apotek_baca" ON public.patients;
CREATE POLICY "apotek_baca" ON public.patients FOR SELECT TO authenticated USING (public.apotek_pasien(id));
DROP POLICY IF EXISTS "apotek_ubah" ON public.patients;
CREATE POLICY "apotek_ubah" ON public.patients FOR UPDATE TO authenticated
  USING (public.apotek_pasien(id)) WITH CHECK (public.apotek_pasien(id));
DROP POLICY IF EXISTS "kasir_baca" ON public.patients;
CREATE POLICY "kasir_baca" ON public.patients FOR SELECT TO authenticated USING (coalesce(public.pos_my_role() = 'kasir', false));

-- profile_id menentukan rekam medis siapa yang terbuka untuk sebuah akun.
CREATE OR REPLACE FUNCTION public.guard_pasien_apotek()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF public.current_pharmacy_id() IS NOT NULL AND (NEW.id, NEW.profile_id, NEW.registered_by) IS DISTINCT FROM (OLD.id, OLD.profile_id, OLD.registered_by) THEN
    RAISE EXCEPTION 'Apotek tidak boleh memindahkan data pasien';
  END IF;
  RETURN NEW;
END;
$fn$;
DROP TRIGGER IF EXISTS trg_guard_pasien_apotek ON public.patients;
CREATE TRIGGER trg_guard_pasien_apotek BEFORE UPDATE ON public.patients FOR EACH ROW EXECUTE FUNCTION public.guard_pasien_apotek();

-- Pendaftaran pasien oleh apotek. Apotek tidak melihat pasien lain, jadi data
-- ganda diperiksa di sini tanpa menyebut data siapa yang cocok.
CREATE OR REPLACE FUNCTION public.apotek_daftar_pasien(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v_nama text := trim(coalesce(p->>'full_name','')); v_nik text := regexp_replace(coalesce(p->>'nik',''), '\D', '', 'g');
  v_hp text := regexp_replace(coalesce(p->>'phone',''), '\D', '', 'g'); v_profil uuid; r public.patients%ROWTYPE;
BEGIN
  IF public.current_pharmacy_id() IS NULL THEN RAISE EXCEPTION 'Hanya untuk akun apotek'; END IF;
  IF v_nama = '' THEN RAISE EXCEPTION 'Nama lengkap pasien wajib diisi.'; END IF;
  IF EXISTS (SELECT 1 FROM public.patients pt WHERE
       (length(v_nik) >= 10 AND regexp_replace(coalesce(pt.nik,''), '\D', '', 'g') = v_nik)
       OR (lower(trim(pt.full_name)) = lower(v_nama) AND length(v_hp) >= 8 AND right(regexp_replace(coalesce(pt.phone,''), '\D', '', 'g'), 8) = right(v_hp, 8))) THEN
    RAISE EXCEPTION 'Pasien ini sudah terdaftar di klinik. Minta klinik mengirim resepnya ke apotek Anda.';
  END IF;
  INSERT INTO public.profiles (email, role, is_active, full_name, phone)
  VALUES ('noemail-' || gen_random_uuid() || '@no-email.myprima.local', 'patient', true, v_nama, coalesce(p->>'phone','')) RETURNING id INTO v_profil;
  INSERT INTO public.patients (profile_id, full_name, nik, birth_date, birth_date_estimated, gender, phone, address, blood_type, allergies, emergency_contact,
                               family_name, family_phone, family_relation, rm_number, registered_by, registered_via)
  VALUES (v_profil, v_nama, coalesce(p->>'nik',''), nullif(p->>'birth_date','')::date, coalesce((p->>'birth_date_estimated')::boolean, false), coalesce(p->>'gender',''),
          coalesce(p->>'phone',''), coalesce(p->>'address',''), coalesce(p->>'blood_type',''), coalesce(nullif(p->>'allergies',''),'-'), '',
          coalesce(p->>'family_name',''), coalesce(p->>'family_phone',''), coalesce(p->>'family_relation',''), nullif(p->>'rm_number',''),
          public.current_profile_id(), 'apotek') RETURNING * INTO r;
  RETURN to_jsonb(r);
END;
$fn$;

-- ---- Surat --------------------------------------------------------------------
-- Cetakan resep miliknya, dan surat yang disusunnya sendiri (menunggu ACC).
CREATE OR REPLACE FUNCTION public.apotek_surat(p_type text, p_details jsonb)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT public.current_pharmacy_id() IS NOT NULL AND (
    (p_type = 'skd' AND p_details->'approval'->>'created_by' = public.current_profile_id()::text)
    OR (p_type = 'resep' AND EXISTS (SELECT 1 FROM public.prescriptions r WHERE r.id::text = p_details->>'rx_id' AND r.pharmacy_id = public.current_pharmacy_id())))
$fn$;
DROP POLICY IF EXISTS "apotek_baca" ON public.certificates;
CREATE POLICY "apotek_baca" ON public.certificates FOR SELECT TO authenticated USING (public.apotek_surat(cert_type, details));
DROP POLICY IF EXISTS "apotek_susun" ON public.certificates;
CREATE POLICY "apotek_susun" ON public.certificates FOR INSERT TO authenticated
  WITH CHECK (public.apotek_surat(cert_type, details) AND (cert_type = 'resep' OR (details->'approval'->>'status' = 'pending' AND public.apotek_pasien(patient_id))));
DROP POLICY IF EXISTS "apotek_batal" ON public.certificates;
CREATE POLICY "apotek_batal" ON public.certificates FOR UPDATE TO authenticated
  USING (cert_type = 'skd' AND public.apotek_surat(cert_type, details))
  WITH CHECK (cert_type = 'skd' AND public.apotek_surat(cert_type, details) AND details->'approval'->>'status' IN ('pending','cancelled'));

-- ---- Pemberitahuan ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apotek_beri_tahu(p_profile uuid, p_title text, p_message text, p_type text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF public.current_pharmacy_id() IS NULL THEN RAISE EXCEPTION 'Hanya untuk akun apotek'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.doctors WHERE profile_id = p_profile)
     AND NOT EXISTS (SELECT 1 FROM public.patients WHERE profile_id = p_profile AND public.apotek_pasien(id)) THEN RETURN; END IF;
  INSERT INTO public.notifications (profile_id, title, message, type, is_read) VALUES (p_profile, left(p_title,200), left(p_message,1000), p_type, false);
END;
$fn$;

-- ---- Yang masih dipakai halaman apotek ------------------------------------------
DROP POLICY IF EXISTS "apotek_baca" ON public.practice_locations;
CREATE POLICY "apotek_baca" ON public.practice_locations FOR SELECT TO authenticated USING (public.current_pharmacy_id() IS NOT NULL);
DROP POLICY IF EXISTS "apotek_baca" ON public.drug_kfa;
CREATE POLICY "apotek_baca" ON public.drug_kfa FOR SELECT TO authenticated USING (public.current_pharmacy_id() IS NOT NULL);
DROP POLICY IF EXISTS "apotek_sendiri" ON public.inventory;
CREATE POLICY "apotek_sendiri" ON public.inventory FOR ALL TO authenticated
  USING (pharmacy_id = public.current_pharmacy_id()) WITH CHECK (pharmacy_id = public.current_pharmacy_id());
DROP POLICY IF EXISTS "penerima_baca" ON public.tasks;
CREATE POLICY "penerima_baca" ON public.tasks FOR SELECT TO authenticated
  USING (assignee_id = public.current_profile_id() OR (kind = 'event' AND attendee_ids ? public.current_profile_id()::text));

-- ---- Berkas --------------------------------------------------------------------
DROP POLICY IF EXISTS "lab-files read" ON storage.objects;
CREATE POLICY "lab-files read" ON storage.objects FOR SELECT USING (bucket_id = 'lab-files' AND
  (public.is_doctor() OR public.is_rm_manager() OR split_part(name, '/', 1) = public.current_patient_id()::text));
DROP POLICY IF EXISTS "lab-files insert" ON storage.objects;
CREATE POLICY "lab-files insert" ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'lab-files' AND (public.is_doctor() OR public.is_rm_manager()));
DROP POLICY IF EXISTS "lab-files delete" ON storage.objects;
CREATE POLICY "lab-files delete" ON storage.objects FOR DELETE USING (bucket_id = 'lab-files' AND (public.is_doctor() OR public.is_rm_manager()));
DROP POLICY IF EXISTS "letterheads insert" ON storage.objects;
CREATE POLICY "letterheads insert" ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'letterheads' AND (public.is_doctor() OR public.is_rm_manager()));
DROP POLICY IF EXISTS "letterheads update" ON storage.objects;
CREATE POLICY "letterheads update" ON storage.objects FOR UPDATE USING (bucket_id = 'letterheads' AND (public.is_doctor() OR public.is_rm_manager()));
DROP POLICY IF EXISTS "letterheads delete" ON storage.objects;
CREATE POLICY "letterheads delete" ON storage.objects FOR DELETE USING (bucket_id = 'letterheads' AND (public.is_doctor() OR public.is_rm_manager()));

REVOKE ALL ON FUNCTION public.apotek_daftar_pasien(jsonb), public.apotek_beri_tahu(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apotek_daftar_pasien(jsonb), public.apotek_beri_tahu(uuid, text, text, text) TO authenticated;

COMMIT;

-- Pemeriksa (tidak mengubah apa pun): harus kosong
SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public' AND (qual LIKE '%pharmacy''%' OR with_check LIKE '%pharmacy''%');
