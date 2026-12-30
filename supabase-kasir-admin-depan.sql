-- =============================================================================
-- KASIR SEKALIGUS ADMIN DEPAN, DAN PASIEN UMROH
--
-- - Akun kasir mendaftarkan kedatangan dan TTV hari itu serta membetulkan data
--   diri pasien. Rekam medis, resep, dan diagnosis tetap tertutup: status
--   kunjungan datang dari kunjungan_depan() yang tidak memuat isinya.
-- - Kedatangan bisa ditandai umroh/haji beserta travelnya. Travel itu ikut ke
--   tagihan dan laporan Umroh & Haji saat pasiennya membayar.
-- - Foto paspor disimpan di bucket privat "paspor".
--
-- Jalankan sesudah supabase-alur-kunjungan.sql dan supabase-surat-staf.sql.
-- Aman diulang. Tidak mengubah data yang sudah ada.
-- surat_daftar_pasien dan pos_unbilled_vaccinations di berkas ini menggantikan
-- versi di supabase-surat-staf.sql dan supabase-alur-kunjungan.sql.
-- =============================================================================
BEGIN;

ALTER TABLE public.patient_checkins ADD COLUMN IF NOT EXISTS umroh boolean NOT NULL DEFAULT false;
ALTER TABLE public.patient_checkins ADD COLUMN IF NOT EXISTS travel text;

CREATE OR REPLACE FUNCTION public.is_kasir()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT coalesce(public.pos_my_role() = 'kasir', false)
$fn$;

-- Paspor adalah dokumen identitas: petugas klinik dan dokter klinik saja.
-- Dokter di tempat lain, apotek, dan apoteker tidak.
CREATE OR REPLACE FUNCTION public.is_petugas_paspor()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT public.is_pos_cashier() OR public.is_dokter_klinik()
$fn$;

-- ---- Kedatangan --------------------------------------------------------------
-- Hanya hari itu, dan yang sudah diperiksa tidak diubah lagi.
DROP POLICY IF EXISTS "kasir_baca" ON public.patient_checkins;
CREATE POLICY "kasir_baca" ON public.patient_checkins FOR SELECT TO authenticated
  USING (public.is_kasir() AND visit_date = public.pos_today());
DROP POLICY IF EXISTS "kasir_daftar" ON public.patient_checkins;
CREATE POLICY "kasir_daftar" ON public.patient_checkins FOR INSERT TO authenticated
  WITH CHECK (public.is_kasir() AND visit_date = public.pos_today() AND medical_record_id IS NULL);
DROP POLICY IF EXISTS "kasir_ubah" ON public.patient_checkins;
CREATE POLICY "kasir_ubah" ON public.patient_checkins FOR UPDATE TO authenticated
  USING (public.is_kasir() AND visit_date = public.pos_today() AND medical_record_id IS NULL)
  WITH CHECK (public.is_kasir() AND visit_date = public.pos_today() AND medical_record_id IS NULL);
DROP POLICY IF EXISTS "kasir_batal" ON public.patient_checkins;
CREATE POLICY "kasir_batal" ON public.patient_checkins FOR DELETE TO authenticated
  USING (public.is_kasir() AND visit_date = public.pos_today() AND medical_record_id IS NULL);

-- Yang dibutuhkan layar depan untuk menyusun status hari ini, tanpa keluhan,
-- diagnosis, atau obat. Hanya dokter yang berpraktik di klinik.
CREATE OR REPLACE FUNCTION public.kunjungan_depan()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $fn$
DECLARE h date := public.pos_today(); v_dok uuid[];
BEGIN
  IF NOT public.is_pos_cashier() THEN RAISE EXCEPTION 'Akun ini tidak punya akses pendaftaran'; END IF;
  SELECT array_agg(d.id) INTO v_dok FROM public.doctors d LEFT JOIN public.profiles p ON p.id = d.profile_id
   WHERE p.role = 'owner' OR EXISTS (SELECT 1 FROM public.staff_identities s WHERE s.doctor_id = d.id AND s.semua_pasien);
  RETURN jsonb_build_object(
    'medical_records', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'patient_id', m.patient_id, 'doctor_id', m.doctor_id, 'visit_date', m.visit_date,
        'location', m.location, 'payment_type', m.payment_type, 'created_at', m.created_at)), '[]'::jsonb)
      FROM public.medical_records m WHERE m.visit_date = h
       AND (m.location ~* 'kasih anugerah prima' OR EXISTS (SELECT 1 FROM public.patient_checkins k WHERE k.medical_record_id = m.id))),
    'prescriptions', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'patient_id', x.patient_id, 'doctor_id', x.doctor_id, 'record_id', x.record_id,
        'status', x.status, 'approval_status', x.approval_status, 'created_at', x.created_at)), '[]'::jsonb)
      FROM public.prescriptions x WHERE x.record_id IS NULL AND x.doctor_id = ANY(v_dok) AND (x.created_at AT TIME ZONE 'Asia/Jakarta')::date = h),
    'appointments', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'patient_id', a.patient_id, 'doctor_id', a.doctor_id, 'date', a.date,
        'time_slot', a.time_slot, 'status', a.status, 'queue_number', a.queue_number)), '[]'::jsonb)
      FROM public.appointments a WHERE a.date = h AND a.patient_id IS NOT NULL AND a.doctor_id = ANY(v_dok)),
    'visit_charges', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'patient_id', c.patient_id, 'doctor_id', c.doctor_id, 'visit_date', c.visit_date,
        'medical_record_id', c.medical_record_id, 'status', c.status, 'bill_id', c.bill_id, 'created_at', c.created_at)), '[]'::jsonb)
      FROM public.visit_charges c WHERE c.visit_date = h));
END;
$fn$;

-- ---- Data diri pasien --------------------------------------------------------
-- Alergi, golongan darah, dan kontak keluarga tidak ikut: itu isian dokter.
CREATE OR REPLACE FUNCTION public.depan_ubah_pasien(p_id uuid, p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE r public.patients; v_nik text := regexp_replace(coalesce(p->>'nik', ''), '\D', '', 'g');
BEGIN
  IF NOT public.is_kasir() THEN RAISE EXCEPTION 'Akun ini tidak mengubah data pasien dari sini.'; END IF;
  IF p ? 'full_name' AND trim(coalesce(p->>'full_name', '')) = '' THEN RAISE EXCEPTION 'Nama lengkap wajib diisi.'; END IF;
  IF length(v_nik) >= 10 AND EXISTS (SELECT 1 FROM public.patients x WHERE x.id <> p_id AND regexp_replace(coalesce(x.nik, ''), '\D', '', 'g') = v_nik) THEN
    RAISE EXCEPTION 'NIK ini sudah dipakai pasien lain.';
  END IF;
  UPDATE public.patients pt SET
    full_name = CASE WHEN p ? 'full_name' THEN trim(p->>'full_name') ELSE pt.full_name END,
    nik = CASE WHEN p ? 'nik' THEN trim(coalesce(p->>'nik', '')) ELSE pt.nik END,
    birth_date = CASE WHEN p ? 'birth_date' THEN nullif(p->>'birth_date', '')::date ELSE pt.birth_date END,
    birth_date_estimated = CASE WHEN p ? 'birth_date_estimated' THEN coalesce((p->>'birth_date_estimated')::boolean, false) ELSE pt.birth_date_estimated END,
    gender = CASE WHEN p ? 'gender' THEN coalesce(p->>'gender', '') ELSE pt.gender END,
    phone = CASE WHEN p ? 'phone' THEN trim(coalesce(p->>'phone', '')) ELSE pt.phone END,
    address = CASE WHEN p ? 'address' THEN trim(coalesce(p->>'address', '')) ELSE pt.address END,
    bpjs_number = CASE WHEN p ? 'bpjs_number' THEN nullif(trim(coalesce(p->>'bpjs_number', '')), '') ELSE pt.bpjs_number END
  WHERE pt.id = p_id RETURNING pt.* INTO r;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pasien tidak ditemukan.'; END IF;
  RETURN jsonb_build_object('id', r.id);
END;
$fn$;

-- Sama dengan supabase-surat-staf.sql, ditambah tanda tanggal lahir perkiraan.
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
  INSERT INTO public.patients (profile_id, full_name, nik, birth_date, birth_date_estimated, gender, phone, address, blood_type, allergies, emergency_contact, rm_number, registered_by, registered_via)
  VALUES (v_profil, v_nama, v_nik, v_lahir, v_lahir IS NOT NULL AND coalesce((p->>'birth_date_estimated')::boolean, false), coalesce(p->>'gender', ''), coalesce(p->>'phone', ''), coalesce(p->>'address', ''), '', '-', '',
          lpad(public.get_next_doc_number('RM', 0)::text, 6, '0'), public.current_profile_id(), public.pos_my_role()) RETURNING * INTO r;
  RETURN public.surat_identitas(r);
END;
$fn$;

-- ---- Paspor ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.patient_passports (
  patient_id uuid PRIMARY KEY REFERENCES public.patients(id) ON DELETE CASCADE,
  passport_no text,
  file_path text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by_name text
);
ALTER TABLE public.patient_passports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.patient_passports FROM anon, authenticated;
GRANT SELECT ON public.patient_passports TO authenticated;
DROP POLICY IF EXISTS "paspor_baca" ON public.patient_passports;
CREATE POLICY "paspor_baca" ON public.patient_passports FOR SELECT TO authenticated USING (public.is_petugas_paspor());

-- Yang dikosongkan tidak menghapus isi lama. Mengembalikan foto lama yang
-- sudah tergantikan, supaya aplikasi menghapus berkasnya.
CREATE OR REPLACE FUNCTION public.paspor_simpan(p_patient uuid, p_no text, p_path text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v_lama text; v_no text := nullif(upper(regexp_replace(coalesce(p_no, ''), '\s', '', 'g')), ''); v_path text := nullif(trim(coalesce(p_path, '')), '');
BEGIN
  IF NOT public.is_petugas_paspor() THEN RAISE EXCEPTION 'Akun ini tidak menyimpan paspor'; END IF;
  IF v_path IS NOT NULL AND split_part(v_path, '/', 1) <> p_patient::text THEN RAISE EXCEPTION 'Berkas paspor tidak sesuai pasiennya'; END IF;
  SELECT file_path INTO v_lama FROM public.patient_passports WHERE patient_id = p_patient FOR UPDATE;
  INSERT INTO public.patient_passports AS t (patient_id, passport_no, file_path, updated_by_name) VALUES (p_patient, v_no, v_path, public.pos_my_name())
  ON CONFLICT (patient_id) DO UPDATE SET passport_no = coalesce(EXCLUDED.passport_no, t.passport_no), file_path = coalesce(EXCLUDED.file_path, t.file_path),
    updated_at = now(), updated_by_name = EXCLUDED.updated_by_name;
  RETURN jsonb_build_object('ok', true, 'foto_lama', CASE WHEN v_path IS NOT NULL AND v_lama IS DISTINCT FROM v_path THEN v_lama END);
END;
$fn$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('paspor', 'paspor', false, 5242880, ARRAY['image/jpeg']) ON CONFLICT (id) DO UPDATE SET public = false;
DROP POLICY IF EXISTS "paspor read" ON storage.objects;
CREATE POLICY "paspor read" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'paspor' AND public.is_petugas_paspor());
DROP POLICY IF EXISTS "paspor insert" ON storage.objects;
CREATE POLICY "paspor insert" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'paspor' AND public.is_petugas_paspor());
DROP POLICY IF EXISTS "paspor update" ON storage.objects;
CREATE POLICY "paspor update" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'paspor' AND public.is_petugas_paspor()) WITH CHECK (bucket_id = 'paspor' AND public.is_petugas_paspor());
DROP POLICY IF EXISTS "paspor delete" ON storage.objects;
CREATE POLICY "paspor delete" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'paspor' AND public.is_petugas_paspor());

-- ---- Travel ------------------------------------------------------------------
-- Nama yang pernah dipakai, supaya satu travel tidak tertulis berbeda-beda.
CREATE OR REPLACE FUNCTION public.travel_daftar()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF NOT public.is_pos_cashier() THEN RAISE EXCEPTION 'Akun ini tidak punya akses pendaftaran'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(n ORDER BY n), '[]'::jsonb) FROM (SELECT min(trim(x)) AS n FROM (
      SELECT travel_name AS x FROM public.umroh_sales UNION ALL SELECT travel_name FROM public.pos_bills
      UNION ALL SELECT travel FROM public.patient_checkins) s WHERE coalesce(trim(x), '') <> '' GROUP BY lower(trim(x))) z);
END;
$fn$;

-- Kedatangan umroh milik sebuah kunjungan.
CREATE OR REPLACE FUNCTION public.kunjungan_umroh(p_record uuid, p_patient uuid, p_date date)
RETURNS public.patient_checkins LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT k FROM public.patient_checkins k
   WHERE k.umroh AND k.patient_id = p_patient AND (k.medical_record_id = p_record OR (k.visit_date = p_date AND (p_record IS NULL OR k.medical_record_id IS NULL)))
   ORDER BY (k.medical_record_id IS NOT DISTINCT FROM p_record) DESC, k.created_at DESC LIMIT 1
$fn$;

-- Daftar kasir, ditambah tanda umroh dan travelnya.
CREATE OR REPLACE FUNCTION public.kunjungan_kasir_umroh()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT coalesce(jsonb_agg(e.x || jsonb_build_object('umroh', u.id IS NOT NULL, 'travel', u.travel) ORDER BY e.n), '[]'::jsonb)
    FROM jsonb_array_elements(public.kunjungan_kasir()) WITH ORDINALITY AS e(x, n)
    LEFT JOIN LATERAL public.kunjungan_umroh((e.x->>'record_id')::uuid, (e.x->>'patient_id')::uuid, (e.x->>'visit_date')::date) u ON true
$fn$;

-- Dibayar sebagian: travelnya ikut ke tagihan, dan laporan Umroh & Haji dibuat
-- saat tagihan itu lunas (pos_bill_to_umroh). Dibayar penuh di kasir: barisnya
-- dibuat di sini dengan aturan yang sama.
CREATE OR REPLACE FUNCTION public.visit_charge_umroh()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  k public.patient_checkins; s public.pos_sales%ROWTYPE; v_men boolean; v_pol boolean; v_vak boolean; v_svc text; v_nama jsonb; v_lain jsonb;
  c_men text := 'meningi|menivax|mencevax|menveo|menactra|acyw'; c_pol text := 'polio|\mopv\M|\mipv\M|novapol';
BEGIN
  k := public.kunjungan_umroh(NEW.medical_record_id, NEW.patient_id, NEW.visit_date);
  IF k.id IS NULL OR coalesce(trim(k.travel), '') = '' THEN RETURN NEW; END IF;
  IF NEW.bill_id IS NOT NULL THEN
    IF OLD.bill_id IS DISTINCT FROM NEW.bill_id THEN UPDATE public.pos_bills SET travel_name = trim(k.travel) WHERE id = NEW.bill_id AND travel_name IS NULL; END IF;
    RETURN NEW;
  END IF;
  IF NEW.status <> 'lunas' OR OLD.status = 'lunas' OR NEW.sale_id IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO s FROM public.pos_sales WHERE id = NEW.sale_id;
  SELECT coalesce(bool_or(name ~* c_men), false), coalesce(bool_or(name ~* c_pol), false), coalesce(bool_or(kind = 'vaksin'), false), jsonb_agg(name),
         coalesce(jsonb_agg(name) FILTER (WHERE NOT (name ~* c_men OR name ~* c_pol)), '[]'::jsonb)
    INTO v_men, v_pol, v_vak, v_nama, v_lain FROM public.pos_sale_items WHERE sale_id = s.id;
  IF NOT (v_men OR v_pol OR v_vak) THEN RETURN NEW; END IF;
  v_svc := CASE WHEN v_men AND v_pol THEN 'combo' WHEN v_men THEN 'meningitis' WHEN v_pol THEN 'polio' ELSE '' END;
  INSERT INTO public.umroh_sales (invoice_no, sold_date, sold_time, patient_name, doctor_name, travel_name, travel_source, service, service_label,
                                  price, items, other_items, cashback_amount, imported_at, source_file, pos_sale_id)
  VALUES (s.sale_no, s.sale_date, to_char(s.created_at AT TIME ZONE 'Asia/Jakarta', 'HH24:MI'), replace(s.customer_name, ',', ' '),
          coalesce((SELECT full_name FROM public.doctors WHERE id = NEW.doctor_id), ''), trim(k.travel), trim(k.travel), v_svc,
          CASE v_svc WHEN 'combo' THEN 'Combo (Meningitis + Polio)' WHEN 'meningitis' THEN 'Meningitis' WHEN 'polio' THEN 'Polio'
               ELSE (SELECT string_agg(x, ', ') FROM jsonb_array_elements_text(v_nama) x) END,
          round(s.total)::int, v_nama, CASE WHEN v_svc = '' THEN '[]'::jsonb ELSE v_lain END, NULL, now(), 'Kunjungan POS', s.id)
  ON CONFLICT (invoice_no) DO NOTHING;
  RETURN NEW;
END;
$fn$;
DROP TRIGGER IF EXISTS trg_visit_charge_umroh ON public.visit_charges;
CREATE TRIGGER trg_visit_charge_umroh AFTER UPDATE OF status, bill_id ON public.visit_charges
  FOR EACH ROW EXECUTE FUNCTION public.visit_charge_umroh();

-- Sama dengan supabase-alur-kunjungan.sql, tetapi vaksin yang sudah dibayar
-- langsung di kasir hari itu juga tidak ditawarkan lagi di tab Tagihan.
CREATE OR REPLACE FUNCTION public.pos_unbilled_vaccinations(p_from date)
RETURNS TABLE (vaccination_id uuid, patient_id uuid, patient_name text, phone text, vaccine text, dose int, date_given date, doctor_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF NOT public.is_pos_billing() THEN RAISE EXCEPTION 'Akun ini tidak punya akses tagihan'; END IF;
  RETURN QUERY
  SELECT v.id, v.patient_id, pt.full_name, pt.phone, trim(v.vaccine_name), v.dose_number, v.date_given,
         (SELECT d.id FROM public.doctors d WHERE d.id = v.administered_by)
    FROM public.vaccinations v JOIN public.patients pt ON pt.id = v.patient_id
   WHERE v.date_given BETWEEN greatest(p_from, public.pos_today() - 31) AND public.pos_today()
     AND coalesce(v.approval_status, 'approved') = 'approved'
     AND coalesce(v.vax_source, '') NOT IN ('luar', 'external')
     AND NOT EXISTS (SELECT 1 FROM public.pos_bills b WHERE b.vaccination_id = v.id AND b.status <> 'batal')
     AND NOT EXISTS (SELECT 1 FROM public.visit_charges c, jsonb_array_elements(c.items) l JOIN public.pos_items i ON i.id = (l->>'item_id')::uuid
                      WHERE c.patient_id = v.patient_id AND c.visit_date = v.date_given AND c.status <> 'batal' AND i.kind = 'vaksin')
     AND NOT EXISTS (SELECT 1 FROM public.visit_charges c JOIN public.pos_sales s ON s.id = c.sale_id JOIN public.pos_sale_items l ON l.sale_id = s.id
                      WHERE c.patient_id = v.patient_id AND c.visit_date = v.date_given AND s.status = 'paid' AND l.kind = 'vaksin')
   ORDER BY v.date_given DESC, pt.full_name;
END;
$fn$;

REVOKE ALL ON FUNCTION public.is_kasir(), public.is_petugas_paspor(), public.kunjungan_depan(), public.depan_ubah_pasien(uuid, jsonb), public.surat_daftar_pasien(jsonb),
  public.paspor_simpan(uuid, text, text), public.travel_daftar(), public.kunjungan_umroh(uuid, uuid, date), public.kunjungan_kasir_umroh(), public.visit_charge_umroh()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_kasir(), public.is_petugas_paspor(), public.kunjungan_depan(), public.depan_ubah_pasien(uuid, jsonb), public.surat_daftar_pasien(jsonb),
  public.paspor_simpan(uuid, text, text), public.travel_daftar(), public.kunjungan_kasir_umroh() TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- Pemeriksa (tidak mengubah apa pun): kolom 2, fungsi 6, kebijakan 9
SELECT (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'patient_checkins' AND column_name IN ('umroh','travel')) AS kolom,
       (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('kunjungan_depan','depan_ubah_pasien','paspor_simpan','travel_daftar','kunjungan_kasir_umroh','visit_charge_umroh')) AS fungsi,
       (SELECT count(*) FROM pg_policies WHERE (tablename = 'patient_checkins' AND policyname LIKE 'kasir\_%') OR policyname LIKE 'paspor%') AS kebijakan;
