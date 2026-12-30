-- =============================================================================
-- SURAT SEHAT DISUSUN AKUN STAF MANA PUN
--
-- Kasir boleh menyusun surat sehat beserta tanda vitalnya. Surat
-- itu selalu menunggu ACC dokter. Tabel pasien dan rekam medis tidak dibuka:
-- pencarian pasien lewat fungsi yang hanya mengembalikan identitas.
-- Owner, manager, dan dokter sudah punya izinnya; akun apotek punya aturannya
-- sendiri (supabase-apotek-batas.sql).
--
-- Jalankan sesudah supabase-apotek-batas.sql. Aman dijalankan berulang kali.
-- =============================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.surat_penyusun()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT coalesce(public.pos_my_role() = 'kasir', false)
$fn$;

CREATE OR REPLACE FUNCTION public.surat_identitas(r public.patients)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = public AS $fn$
  SELECT jsonb_build_object('id', r.id, 'full_name', r.full_name, 'birth_date', r.birth_date, 'birth_date_estimated', r.birth_date_estimated,
    'gender', r.gender, 'address', r.address, 'phone', r.phone, 'rm_number', r.rm_number, 'blood_type', r.blood_type)
$fn$;

-- Minimal 3 huruf, paling banyak 10 hasil: untuk mencari orang yang datang,
-- bukan untuk menyalin daftar pasien.
CREATE OR REPLACE FUNCTION public.surat_cari_pasien(p_q text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $fn$
DECLARE q text := lower(trim(coalesce(p_q, ''))); d text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
BEGIN
  IF NOT public.surat_penyusun() THEN RAISE EXCEPTION 'Akun ini tidak menyusun surat.'; END IF;
  IF length(q) < 3 THEN RETURN '[]'::jsonb; END IF;
  RETURN coalesce((SELECT jsonb_agg(public.surat_identitas(x) ORDER BY x.full_name) FROM (
    SELECT * FROM public.patients pt
    WHERE strpos(lower(pt.full_name), q) > 0 OR ltrim(pt.rm_number, '0') = nullif(ltrim(d, '0'), '')
       OR (length(d) >= 6 AND (strpos(regexp_replace(coalesce(pt.phone, ''), '\D', '', 'g'), d) > 0 OR pt.nik = d))
    ORDER BY pt.full_name LIMIT 10) x), '[]'::jsonb);
END;
$fn$;

-- Melengkapi identitas yang masih kosong dan nomor RM. Yang sudah terisi tidak
-- ditimpa.
CREATE OR REPLACE FUNCTION public.surat_lengkapi_pasien(p_id uuid, p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE r public.patients;
BEGIN
  IF NOT public.surat_penyusun() THEN RAISE EXCEPTION 'Akun ini tidak menyusun surat.'; END IF;
  UPDATE public.patients pt SET
    birth_date = coalesce(pt.birth_date, nullif(p->>'birth_date', '')::date),
    gender = coalesce(nullif(pt.gender, ''), p->>'gender', ''),
    address = coalesce(nullif(pt.address, ''), p->>'address', ''),
    rm_number = CASE WHEN coalesce(pt.rm_number, '') = '' THEN lpad(public.get_next_doc_number('RM', 0)::text, 6, '0') ELSE pt.rm_number END
  WHERE pt.id = p_id RETURNING pt.* INTO r;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pasien tidak ditemukan.'; END IF;
  RETURN public.surat_identitas(r);
END;
$fn$;

-- Versi terbarunya ada di supabase-kasir-admin-depan.sql.
CREATE OR REPLACE FUNCTION public.surat_daftar_pasien(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v_nama text := trim(coalesce(p->>'full_name', '')); v_nik text := regexp_replace(coalesce(p->>'nik', ''), '\D', '', 'g');
  v_hp text := regexp_replace(coalesce(p->>'phone', ''), '\D', '', 'g'); v_lahir date := nullif(p->>'birth_date', '')::date; v_profil uuid; r public.patients;
BEGIN
  IF NOT public.surat_penyusun() THEN RAISE EXCEPTION 'Akun ini tidak menyusun surat.'; END IF;
  IF v_nama = '' THEN RAISE EXCEPTION 'Nama lengkap pasien wajib diisi.'; END IF;
  IF EXISTS (SELECT 1 FROM public.patients pt WHERE (length(v_nik) >= 10 AND regexp_replace(coalesce(pt.nik, ''), '\D', '', 'g') = v_nik)
       OR (lower(trim(pt.full_name)) = lower(v_nama) AND (pt.birth_date = v_lahir
           OR (length(v_hp) >= 8 AND right(regexp_replace(coalesce(pt.phone, ''), '\D', '', 'g'), 8) = right(v_hp, 8))))) THEN
    RAISE EXCEPTION 'Pasien ini sudah terdaftar. Cari namanya, lalu pilih dari daftar.';
  END IF;
  INSERT INTO public.profiles (email, role, is_active, full_name, phone)
  VALUES ('noemail-' || gen_random_uuid() || '@no-email.myprima.local', 'patient', true, v_nama, coalesce(p->>'phone', '')) RETURNING id INTO v_profil;
  INSERT INTO public.patients (profile_id, full_name, nik, birth_date, gender, phone, address, blood_type, allergies, emergency_contact, rm_number, registered_by, registered_via)
  VALUES (v_profil, v_nama, v_nik, v_lahir, coalesce(p->>'gender', ''), coalesce(p->>'phone', ''), coalesce(p->>'address', ''), '', '-', '',
          lpad(public.get_next_doc_number('RM', 0)::text, 6, '0'), public.current_profile_id(), public.pos_my_role()) RETURNING * INTO r;
  RETURN public.surat_identitas(r);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.surat_beri_tahu(p_profile uuid, p_title text, p_message text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF NOT public.surat_penyusun() THEN RAISE EXCEPTION 'Akun ini tidak menyusun surat.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.doctors WHERE profile_id = p_profile) THEN RETURN; END IF;
  INSERT INTO public.notifications (profile_id, title, message, type, is_read) VALUES (p_profile, left(p_title, 200), left(p_message, 1000), 'system', false);
END;
$fn$;

-- Hanya surat sehat susunannya sendiri, dan hanya sebagai draft menunggu ACC.
DROP POLICY IF EXISTS "penyusun_baca" ON public.certificates;
CREATE POLICY "penyusun_baca" ON public.certificates FOR SELECT TO authenticated
  USING (public.surat_penyusun() AND cert_type = 'skd' AND details->'approval'->>'created_by' = public.current_profile_id()::text);
DROP POLICY IF EXISTS "penyusun_susun" ON public.certificates;
CREATE POLICY "penyusun_susun" ON public.certificates FOR INSERT TO authenticated
  WITH CHECK (public.surat_penyusun() AND cert_type = 'skd' AND perihal = 'SEHAT' AND patient_id IS NOT NULL AND record_id IS NULL
    AND details->'approval'->>'created_by' = public.current_profile_id()::text AND details->'approval'->>'status' = 'pending');
-- Kop surat.
DROP POLICY IF EXISTS "penyusun_baca" ON public.practice_locations;
CREATE POLICY "penyusun_baca" ON public.practice_locations FOR SELECT TO authenticated USING (public.surat_penyusun());

REVOKE ALL ON FUNCTION public.surat_penyusun(), public.surat_identitas(public.patients), public.surat_cari_pasien(text), public.surat_lengkapi_pasien(uuid, jsonb),
  public.surat_daftar_pasien(jsonb), public.surat_beri_tahu(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.surat_penyusun(), public.surat_cari_pasien(text), public.surat_lengkapi_pasien(uuid, jsonb),
  public.surat_daftar_pasien(jsonb), public.surat_beri_tahu(uuid, text, text) TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- Pemeriksa (tidak mengubah apa pun): fungsi 6, kebijakan 3
SELECT (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'surat\_%') AS fungsi,
       (SELECT count(*) FROM pg_policies WHERE policyname LIKE 'penyusun\_%') AS kebijakan;
