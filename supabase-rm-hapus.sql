-- =============================================================================
-- HAPUS KEWAJIBAN REKAM MEDIS
--
-- Hanya Owner yang bisa menghapus. Dokter, manager, dan Super Admin hanya bisa
-- MENGUSULKAN; Owner menyetujui (langsung terhapus) atau menolak.
--
-- RESEP  : resepnya sendiri ikut terhapus permanen beserta obat dan catatan
--          cetaknya, jadi juga hilang dari apotek. Stok apotek tidak berubah.
-- SURAT  : hanya keluar dari daftar kewajiban. Suratnya sudah dipegang orang
--          dan QR-nya harus tetap bisa diperiksa.
-- DATANG : pasien yang didaftarkan datang tetapi belum punya rekam medis. Hanya
--          keluar dari daftar; catatan kedatangannya tetap ada.
--
-- Setiap penghapusan meninggalkan salinan (rm_hapus.salinan) yang tidak bisa
-- dibaca dari aplikasi, hanya dari dashboard Supabase.
--
-- Jalankan sekali di Supabase SQL editor, SEBELUM merge PR-nya. Aman diulang.
-- Menjalankan file ini tidak menghapus resep atau surat apa pun.
-- =============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.rm_hapus (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind         text NOT NULL CHECK (kind IN ('rx','skd','datang')),
  ref_id       uuid NOT NULL,
  status       text NOT NULL CHECK (status IN ('usul','ditolak','dihapus')),
  alasan       text NOT NULL DEFAULT '',
  diusul_oleh  uuid,
  diusul_nama  text NOT NULL DEFAULT '',
  diusul_pada  timestamptz,
  diputus_oleh uuid,
  diputus_pada timestamptz,
  salinan      jsonb,
  UNIQUE (kind, ref_id)
);
ALTER TABLE public.rm_hapus DROP CONSTRAINT IF EXISTS rm_hapus_kind_check;
ALTER TABLE public.rm_hapus ADD CONSTRAINT rm_hapus_kind_check CHECK (kind IN ('rx','skd','datang'));
-- Tanpa kebijakan dan tanpa hak: satu-satunya jalan adalah fungsi di bawah.
ALTER TABLE public.rm_hapus ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rm_hapus FROM PUBLIC, anon, authenticated;

-- Kewajiban yang masih terbuka, dengan dokter penanggung jawabnya. Aturannya
-- sama dengan rmDebtsForDoctor() di js/store.js.
CREATE OR REPLACE FUNCTION public.rm_kewajiban(p_kind text, p_id uuid)
RETURNS TABLE (dokter_id uuid, dokter text, pasien text, judul text, tanggal date, status_resep text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT r.doctor_id, coalesce(d.full_name, ''), coalesce(p.full_name, 'Pasien'), 'Resep ' || coalesce(r.rx_number, ''),
         (r.created_at AT TIME ZONE 'Asia/Jakarta')::date, coalesce(r.status, '')
  FROM public.prescriptions r
  LEFT JOIN public.doctors d ON d.id = r.doctor_id
  LEFT JOIN public.patients p ON p.id = r.patient_id
  WHERE p_kind = 'rx' AND r.id = p_id AND r.record_id IS NULL
    AND coalesce(r.status, '') <> 'cancelled' AND coalesce(r.approval_status, 'approved') = 'approved'
  UNION ALL
  SELECT d.id, coalesce(d.full_name, c.doctor_name, ''), coalesce(c.patient_name, 'Pasien'), 'Surat ' || coalesce(c.cert_number, ''),
         (c.issued_at AT TIME ZONE 'Asia/Jakarta')::date, ''
  FROM public.certificates c
  LEFT JOIN LATERAL (
    SELECT x.id, x.full_name FROM public.doctors x
    WHERE CASE WHEN coalesce(c.details->'approval'->>'doctor_id', '') <> '' THEN x.id::text = c.details->'approval'->>'doctor_id'
               ELSE trim(regexp_replace(lower(x.full_name), '[^a-z0-9]+', ' ', 'g')) = trim(regexp_replace(lower(coalesce(c.doctor_name, '')), '[^a-z0-9]+', ' ', 'g')) END
    LIMIT 1) d ON true
  WHERE p_kind = 'skd' AND c.id = p_id AND c.cert_type = 'skd' AND c.record_id IS NULL
    AND coalesce(c.details->>'record_id', '') = '' AND coalesce(c.details->'approval'->>'status', 'approved') = 'approved'
  UNION ALL
  SELECT k.doctor_id, coalesce(d.full_name, ''), coalesce(p.full_name, 'Pasien'),
         'Kunjungan ' || CASE WHEN k.payment_type = 'bpjs' THEN 'BPJS' ELSE 'Umum' END, k.visit_date, ''
  FROM public.patient_checkins k
  LEFT JOIN public.doctors d ON d.id = k.doctor_id
  LEFT JOIN public.patients p ON p.id = k.patient_id
  WHERE p_kind = 'datang' AND k.id = p_id AND k.doctor_id IS NOT NULL AND k.medical_record_id IS NULL
    AND k.visit_date < (now() AT TIME ZONE 'Asia/Jakarta')::date
    AND NOT EXISTS (SELECT 1 FROM public.medical_records m WHERE m.patient_id = k.patient_id AND m.visit_date = k.visit_date)
$fn$;
REVOKE ALL ON FUNCTION public.rm_kewajiban(text, uuid) FROM PUBLIC, anon, authenticated;

-- Dokter: hanya kewajibannya sendiri. Manager dan Super Admin: semua.
CREATE OR REPLACE FUNCTION public.rm_hapus_usul(p_kind text, p_id uuid, p_alasan text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v_peran text := coalesce(public.pos_my_role(), ''); k record; v_nama text; v_alasan text := left(trim(coalesce(p_alasan, '')), 300);
BEGIN
  IF v_peran NOT IN ('doctor','manager','superadmin') THEN RAISE EXCEPTION 'Akun ini tidak bisa mengusulkan penghapusan.'; END IF;
  IF v_alasan = '' THEN RAISE EXCEPTION 'Alasan wajib diisi.'; END IF;
  SELECT * INTO k FROM public.rm_kewajiban(p_kind, p_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Kewajiban ini sudah tidak ada. Muat ulang halamannya.'; END IF;
  IF v_peran = 'doctor' AND k.dokter_id IS DISTINCT FROM public.current_doctor_id() THEN
    RAISE EXCEPTION 'Dokter hanya bisa mengusulkan kewajibannya sendiri.';
  END IF;
  SELECT coalesce(d.full_name, nullif(p.full_name, ''), p.email) INTO v_nama
  FROM public.profiles p LEFT JOIN public.doctors d ON d.profile_id = p.id WHERE p.id = public.current_profile_id();

  INSERT INTO public.rm_hapus (kind, ref_id, status, alasan, diusul_oleh, diusul_nama, diusul_pada)
  VALUES (p_kind, p_id, 'usul', v_alasan, public.current_profile_id(), coalesce(v_nama, ''), now())
  ON CONFLICT (kind, ref_id) DO UPDATE SET status = 'usul', alasan = EXCLUDED.alasan, diusul_oleh = EXCLUDED.diusul_oleh,
    diusul_nama = EXCLUDED.diusul_nama, diusul_pada = now(), diputus_oleh = NULL, diputus_pada = NULL
  WHERE public.rm_hapus.status = 'ditolak';
  IF NOT FOUND THEN RAISE EXCEPTION 'Sudah pernah diusulkan atau dihapus.'; END IF;

  INSERT INTO public.notifications (profile_id, title, message, type, is_read)
  SELECT id, 'Usulan Hapus Kewajiban RM', coalesce(v_nama, 'Staf') || ' mengusulkan hapus ' || k.judul || ' (' || k.pasien || '). Alasan: ' || v_alasan, 'system', false
  FROM public.profiles WHERE role = 'owner' AND coalesce(is_active, true);
  RETURN jsonb_build_object('ok', true);
END $fn$;

-- Dipakai untuk menghapus langsung maupun menyetujui usulan.
CREATE OR REPLACE FUNCTION public.rm_hapus_jalankan(p_kind text, p_id uuid, p_alasan text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE k record; v_salinan jsonb; v_pengusul uuid;
BEGIN
  IF coalesce(public.pos_my_role(), '') <> 'owner' THEN RAISE EXCEPTION 'Hanya pemilik klinik yang bisa menghapus.'; END IF;
  -- Dikunci dulu: rekam medis yang baru saja ditautkan tidak boleh kehilangan resepnya.
  IF p_kind = 'rx' THEN PERFORM 1 FROM public.prescriptions WHERE id = p_id FOR UPDATE;
  ELSIF p_kind = 'datang' THEN PERFORM 1 FROM public.patient_checkins WHERE id = p_id FOR UPDATE;
  ELSE PERFORM 1 FROM public.certificates WHERE id = p_id FOR UPDATE; END IF;
  SELECT * INTO k FROM public.rm_kewajiban(p_kind, p_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Kewajiban ini sudah tidak ada atau sudah punya rekam medis. Muat ulang halamannya.'; END IF;

  IF p_kind = 'rx' THEN
    SELECT jsonb_build_object('resep', to_jsonb(r),
      'obat', (SELECT coalesce(jsonb_agg(to_jsonb(i)), '[]'::jsonb) FROM public.prescription_items i WHERE i.prescription_id = r.id),
      'cetakan', (SELECT coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) FROM public.certificates c WHERE c.cert_type = 'resep' AND c.details->>'rx_id' = r.id::text))
    INTO v_salinan FROM public.prescriptions r WHERE r.id = p_id;
  END IF;

  INSERT INTO public.rm_hapus AS h (kind, ref_id, status, alasan, diputus_oleh, diputus_pada, salinan)
  VALUES (p_kind, p_id, 'dihapus', left(trim(coalesce(p_alasan, '')), 300), public.current_profile_id(), now(), v_salinan)
  ON CONFLICT (kind, ref_id) DO UPDATE SET status = 'dihapus', diputus_oleh = EXCLUDED.diputus_oleh, diputus_pada = now(), salinan = EXCLUDED.salinan,
    alasan = coalesce(nullif(EXCLUDED.alasan, ''), h.alasan)
  RETURNING diusul_oleh INTO v_pengusul;

  IF p_kind = 'rx' THEN
    DELETE FROM public.certificates WHERE cert_type = 'resep' AND details->>'rx_id' = p_id::text;
    DELETE FROM public.prescriptions WHERE id = p_id;
  END IF;
  IF v_pengusul IS NOT NULL THEN
    INSERT INTO public.notifications (profile_id, title, message, type, is_read)
    VALUES (v_pengusul, 'Usulan Hapus Disetujui', k.judul || ' (' || k.pasien || ') sudah dihapus dari Kewajiban RM.', 'system', false);
  END IF;
  RETURN jsonb_build_object('ok', true);
END $fn$;

CREATE OR REPLACE FUNCTION public.rm_hapus_tolak(p_kind text, p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE h public.rm_hapus%ROWTYPE;
BEGIN
  IF coalesce(public.pos_my_role(), '') <> 'owner' THEN RAISE EXCEPTION 'Hanya pemilik klinik yang bisa memutuskan usulan.'; END IF;
  UPDATE public.rm_hapus SET status = 'ditolak', diputus_oleh = public.current_profile_id(), diputus_pada = now()
  WHERE kind = p_kind AND ref_id = p_id AND status = 'usul' RETURNING * INTO h;
  IF NOT FOUND THEN RAISE EXCEPTION 'Usulan ini sudah diputuskan.'; END IF;
  INSERT INTO public.notifications (profile_id, title, message, type, is_read)
  SELECT h.diusul_oleh, 'Usulan Hapus Ditolak', coalesce((SELECT judul || ' (' || pasien || ')' FROM public.rm_kewajiban(p_kind, p_id)), 'Kewajiban RM') || ' tetap ada di Kewajiban RM.', 'system', false
  WHERE h.diusul_oleh IS NOT NULL;
  RETURN jsonb_build_object('ok', true);
END $fn$;

-- Untuk layar: usulan yang masih terbuka beserta keterangannya, dan surat yang
-- sudah dikeluarkan dari daftar. Dokter hanya menerima miliknya.
CREATE OR REPLACE FUNCTION public.rm_hapus_daftar()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT coalesce(jsonb_agg(jsonb_build_object('kind', h.kind, 'id', h.ref_id, 'status', h.status, 'alasan', h.alasan, 'oleh', h.diusul_nama,
           'dokter', k.dokter, 'pasien', k.pasien, 'judul', k.judul, 'tanggal', k.tanggal, 'status_resep', k.status_resep) ORDER BY h.diusul_pada), '[]'::jsonb)
  FROM public.rm_hapus h CROSS JOIN LATERAL public.rm_kewajiban(h.kind, h.ref_id) k
  WHERE coalesce(public.pos_my_role(), '') IN ('owner','superadmin','manager')
     OR (coalesce(public.pos_my_role(), '') = 'doctor' AND k.dokter_id = public.current_doctor_id())
$fn$;

REVOKE ALL ON FUNCTION public.rm_hapus_usul(text, uuid, text), public.rm_hapus_jalankan(text, uuid, text),
  public.rm_hapus_tolak(text, uuid), public.rm_hapus_daftar() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rm_hapus_usul(text, uuid, text), public.rm_hapus_jalankan(text, uuid, text),
  public.rm_hapus_tolak(text, uuid), public.rm_hapus_daftar() TO authenticated;

-- Aturan yang sama untuk baris resepnya. Yang tetap boleh selain Owner: apotek membatalkan
-- susunannya sendiri, dan aplikasi menarik resep yang baru dibuat tetapi
-- obatnya gagal tersimpan.
CREATE OR REPLACE FUNCTION public.resep_boleh_hapus(p_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT coalesce(public.pos_my_role() = 'owner', false) OR public.current_pharmacy_id() IS NOT NULL
      OR EXISTS (SELECT 1 FROM public.prescriptions r WHERE r.id = p_id AND r.created_at > now() - interval '10 minutes'
                 AND NOT EXISTS (SELECT 1 FROM public.prescription_items i WHERE i.prescription_id = r.id))
$fn$;
REVOKE ALL ON FUNCTION public.resep_boleh_hapus(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resep_boleh_hapus(uuid) TO authenticated;
DROP POLICY IF EXISTS "hapus_khusus_owner" ON public.prescriptions;
CREATE POLICY "hapus_khusus_owner" ON public.prescriptions AS RESTRICTIVE FOR DELETE TO authenticated
  USING (public.resep_boleh_hapus(id));

COMMIT;
NOTIFY pgrst, 'reload schema';

-- ---- Pemeriksa (tidak mengubah apa pun): harus 4 fungsi dan 1 kebijakan ------
SELECT (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'rm\_hapus\_%') AS fungsi,
       (SELECT count(*) FROM pg_policies WHERE tablename = 'prescriptions' AND policyname = 'hapus_khusus_owner') AS kebijakan;
