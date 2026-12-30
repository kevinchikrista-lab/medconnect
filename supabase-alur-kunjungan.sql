-- =============================================================================
-- ALUR KUNJUNGAN KLINIK: PENDAFTARAN, DOKTER, SAMPAI KASIR
--
-- - Kedatangan mencatat berat/tinggi badan dan kapan dokter mulai memeriksa.
-- - Dokter klinik memilih yang ditagih dari katalog POS (visit_charges).
-- - Kasir melihat daftar yang menunggu pembayaran TANPA diagnosis atau isi
--   rekam medis, lalu membayarnya lewat pos_checkout yang sudah ada.
-- - Yang belum dibayar tetap di daftar kasir sampai lunas atau ditutup, setua
--   apa pun. Kunjungan tanpa tagihan ikut ditanyakan sampai 7 hari.
-- - Boleh dibayar sebagian: sisanya menjadi tagihan (pos_bills) di tab Tagihan.
-- - Satu pembayaran yang terkirim dua kali (jaringan putus) tetap satu nota.
--
-- Jalankan sesudah supabase-stok-keuangan.sql, supabase-dokter-batas.sql, dan
-- supabase-role-manager.sql. Aman diulang. Tidak mengubah data yang sudah ada.
-- pos_unbilled_vaccinations di berkas ini menggantikan versi di
-- supabase-stok-keuangan.sql.
-- =============================================================================
BEGIN;

ALTER TABLE public.patient_checkins ADD COLUMN IF NOT EXISTS bb text;
ALTER TABLE public.patient_checkins ADD COLUMN IF NOT EXISTS tb text;
ALTER TABLE public.patient_checkins ADD COLUMN IF NOT EXISTS started_at timestamptz;   -- dokter membuka formulir pemeriksaan

CREATE TABLE IF NOT EXISTS public.visit_charges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  visit_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Jakarta')::date),
  patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  doctor_id uuid,
  medical_record_id uuid,                 -- kosong: Resep Cepat, rekam medisnya menyusul
  payment_type text,                      -- bpjs / umum, disalin dari kedatangan
  items jsonb NOT NULL DEFAULT '[]',      -- [{ item_id, qty, with_service }]; harga selalu dari katalog
  status text NOT NULL DEFAULT 'menunggu' CHECK (status IN ('menunggu','lunas','batal')),
  sale_id uuid REFERENCES public.pos_sales(id),
  changed_by_cashier boolean NOT NULL DEFAULT false,   -- yang dibayar berbeda dari yang dipilih dokter
  cancel_reason text,
  cancelled_by_name text
);
ALTER TABLE public.visit_charges ADD COLUMN IF NOT EXISTS bill_id uuid REFERENCES public.pos_bills(id);  -- dibayar sebagian: sisanya di tab Tagihan
CREATE INDEX IF NOT EXISTS idx_visit_charges_bill ON public.visit_charges (bill_id) WHERE bill_id IS NOT NULL;
-- Tanda dari layar kasir untuk satu kali pembayaran.
ALTER TABLE public.pos_sales ADD COLUMN IF NOT EXISTS client_ref uuid;
CREATE UNIQUE INDEX IF NOT EXISTS idx_pos_sales_client_ref ON public.pos_sales (client_ref) WHERE client_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_visit_charges_date ON public.visit_charges (visit_date DESC, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_visit_charges_record ON public.visit_charges (medical_record_id)
  WHERE medical_record_id IS NOT NULL AND status <> 'batal';
CREATE INDEX IF NOT EXISTS idx_visit_charges_sale ON public.visit_charges (sale_id);

-- Dokter yang berpraktik di klinik ini: pemilik, dan dokter yang ditandai
-- melihat semua pasien. Dokter di tempat lain tidak melihat harga klinik.
CREATE OR REPLACE FUNCTION public.is_dokter_klinik()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT coalesce(public.current_doctor_id() IS NOT NULL AND (public.pos_my_role() = 'owner' OR (public.pos_my_role() = 'doctor'
    AND EXISTS (SELECT 1 FROM public.staff_identities s WHERE s.doctor_id = public.current_doctor_id() AND s.semua_pasien))), false)
$fn$;

-- Baca saja; semua perubahan lewat fungsi di bawah. Kasir tidak membaca
-- tabelnya langsung.
ALTER TABLE public.visit_charges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.visit_charges FROM anon, authenticated;
GRANT SELECT ON public.visit_charges TO authenticated;
DROP POLICY IF EXISTS "tagihan_baca" ON public.visit_charges;
CREATE POLICY "tagihan_baca" ON public.visit_charges FOR SELECT TO authenticated
  USING (public.is_pos_manager() OR doctor_id = public.current_doctor_id());

-- ---- Dokter ------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.kunjungan_mulai(p_checkin uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  UPDATE public.patient_checkins SET started_at = now()
   WHERE id = p_checkin AND started_at IS NULL AND medical_record_id IS NULL AND public.current_doctor_id() IS NOT NULL
     AND (doctor_id = public.current_doctor_id() OR (doctor_id IS NULL AND public.is_dokter_klinik()));
END;
$fn$;

-- Harga jual saja; harga modal tidak ikut.
CREATE OR REPLACE FUNCTION public.kunjungan_katalog()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF NOT public.is_dokter_klinik() THEN RAISE EXCEPTION 'Tagihan klinik hanya untuk dokter yang berpraktik di klinik'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'name', name, 'kind', kind, 'unit', unit, 'price', price, 'service_price', service_price) ORDER BY name)
    FROM public.pos_items WHERE active), '[]'::jsonb);
END;
$fn$;

-- p = { id, patient_id, medical_record_id, items: [{ item_id, qty, with_service }] }
-- Tanpa id = tagihan baru. items kosong = tidak ada yang ditagih.
CREATE OR REPLACE FUNCTION public.kunjungan_tagihan_simpan(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  c public.visit_charges%ROWTYPE; l jsonb; i public.pos_items%ROWTYPE; v_qty numeric; v_items jsonb := '[]';
  v_doc uuid := public.current_doctor_id(); v_pasien uuid := public.pos_uuid(p->>'patient_id');
  v_rm uuid := public.pos_uuid(p->>'medical_record_id'); v_bayar text; v_tgl date := public.pos_today();
BEGIN
  IF NOT public.is_dokter_klinik() THEN RAISE EXCEPTION 'Tagihan klinik hanya untuk dokter yang berpraktik di klinik'; END IF;
  FOR l IN SELECT * FROM jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) LOOP
    SELECT * INTO i FROM public.pos_items WHERE id = public.pos_uuid(l->>'item_id') AND active;
    IF NOT FOUND THEN RAISE EXCEPTION 'Ada layanan yang sudah tidak dijual. Muat ulang halaman.'; END IF;
    v_qty := coalesce(nullif(l->>'qty', '')::numeric, 1);
    IF v_qty <= 0 THEN RAISE EXCEPTION 'Jumlah % harus lebih dari 0', i.name; END IF;
    v_items := v_items || jsonb_build_object('item_id', i.id, 'qty', v_qty, 'with_service', coalesce((l->>'with_service')::boolean, false) AND i.service_price IS NOT NULL);
  END LOOP;

  IF v_rm IS NOT NULL THEN
    SELECT payment_type, visit_date INTO v_bayar, v_tgl FROM public.medical_records WHERE id = v_rm AND doctor_id = v_doc AND patient_id = v_pasien;
    IF NOT FOUND THEN RAISE EXCEPTION 'Rekam medis kunjungan ini tidak ditemukan'; END IF;
  END IF;

  IF public.pos_uuid(p->>'id') IS NOT NULL THEN
    SELECT * INTO c FROM public.visit_charges WHERE id = public.pos_uuid(p->>'id') AND doctor_id = v_doc FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Tagihan tidak ditemukan'; END IF;
    IF c.medical_record_id IS NULL AND v_rm IS NOT NULL AND c.patient_id = v_pasien THEN
      UPDATE public.visit_charges SET medical_record_id = v_rm WHERE id = c.id;
    END IF;
    -- Yang sudah dibayar tidak berubah lagi dari sini.
    IF c.status <> 'menunggu' THEN RETURN jsonb_build_object('id', c.id, 'status', c.status); END IF;
    IF c.bill_id IS NOT NULL THEN RETURN jsonb_build_object('id', c.id, 'status', 'dicicil'); END IF;
    UPDATE public.visit_charges SET items = v_items, updated_at = now(),
      status = CASE WHEN jsonb_array_length(v_items) = 0 THEN 'batal' ELSE 'menunggu' END,
      cancel_reason = CASE WHEN jsonb_array_length(v_items) = 0 THEN 'Dikosongkan dokter' END
     WHERE id = c.id RETURNING * INTO c;
    RETURN jsonb_build_object('id', c.id, 'status', c.status);
  END IF;

  IF jsonb_array_length(v_items) = 0 THEN RETURN jsonb_build_object('id', NULL, 'status', NULL); END IF;
  IF v_rm IS NULL AND NOT EXISTS (SELECT 1 FROM public.prescriptions x WHERE x.patient_id = v_pasien AND x.doctor_id = v_doc
       AND (x.created_at AT TIME ZONE 'Asia/Jakarta')::date = v_tgl) THEN
    RAISE EXCEPTION 'Simpan dulu rekam medis atau resepnya';
  END IF;
  IF v_bayar IS NULL THEN
    SELECT payment_type INTO v_bayar FROM public.patient_checkins WHERE patient_id = v_pasien AND visit_date = v_tgl ORDER BY created_at DESC LIMIT 1;
  END IF;
  BEGIN
    INSERT INTO public.visit_charges (visit_date, patient_id, doctor_id, medical_record_id, payment_type, items)
    VALUES (v_tgl, v_pasien, v_doc, v_rm, v_bayar, v_items) RETURNING * INTO c;
  EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Kunjungan ini sudah punya tagihan. Muat ulang halaman.';
  END;
  RETURN jsonb_build_object('id', c.id, 'status', c.status);
END;
$fn$;

-- ---- Kasir -------------------------------------------------------------------
-- 1. Tagihan dokter yang belum dibayar, setua apa pun.
-- 2. Kunjungan yang selesai diperiksa di klinik tanpa tagihan (id kosong),
--    sampai 7 hari; yang BPJS hanya hari itu. Vaksinasi tanpa pendaftaran
--    tidak ikut karena sudah ditanyakan di tab Tagihan.
-- Tidak memuat diagnosis.
CREATE OR REPLACE FUNCTION public.kunjungan_kasir()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF NOT public.is_pos_cashier() THEN RAISE EXCEPTION 'Akun ini tidak punya akses kasir'; END IF;
  RETURN coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.waktu) FROM (
    SELECT c.id, NULL::uuid AS checkin_id, c.medical_record_id AS record_id, c.updated_at AS waktu, c.visit_date, c.patient_id, pt.full_name, pt.rm_number, pt.phone,
           c.doctor_id, d.full_name AS doctor_name, c.payment_type,
           (SELECT coalesce(jsonb_agg(jsonb_build_object('item_id', l->>'item_id', 'qty', (l->>'qty')::numeric, 'with_service', (l->>'with_service')::boolean, 'name', i.name,
              'price', CASE WHEN (l->>'with_service')::boolean AND i.service_price IS NOT NULL THEN i.service_price ELSE i.price END, 'active', coalesce(i.active, false)) ORDER BY n), '[]'::jsonb)
              FROM jsonb_array_elements(c.items) WITH ORDINALITY AS e(l, n) LEFT JOIN public.pos_items i ON i.id = (l->>'item_id')::uuid) AS items
      FROM public.visit_charges c JOIN public.patients pt ON pt.id = c.patient_id LEFT JOIN public.doctors d ON d.id = c.doctor_id
     WHERE c.status = 'menunggu' AND c.bill_id IS NULL
    UNION ALL
    SELECT NULL, k.id, m.id, m.created_at, m.visit_date, m.patient_id, pt.full_name, pt.rm_number, pt.phone, m.doctor_id, d.full_name, coalesce(k.payment_type, m.payment_type), '[]'::jsonb
      FROM public.medical_records m JOIN public.patients pt ON pt.id = m.patient_id LEFT JOIN public.doctors d ON d.id = m.doctor_id
      LEFT JOIN LATERAL (SELECT q.id, q.payment_type FROM public.patient_checkins q WHERE q.medical_record_id = m.id ORDER BY q.created_at DESC LIMIT 1) k ON true
     WHERE m.visit_date <= public.pos_today()
       -- Kunjungan sebelum kasir dipakai (28 Des 2026) tidak ditanyakan lagi.
       AND (m.visit_date = public.pos_today() OR (m.visit_date >= greatest(public.pos_today() - 7, date '2026-12-28') AND coalesce(k.payment_type, m.payment_type, '') <> 'bpjs'))
       AND (k.id IS NOT NULL OR (m.location ~* 'kasih anugerah prima' AND coalesce(m.visit_type, '') <> 'vaccination'))
       AND NOT EXISTS (SELECT 1 FROM public.visit_charges c WHERE c.medical_record_id = m.id AND (c.status <> 'batal' OR c.cancelled_by_name IS NOT NULL))
       AND NOT EXISTS (SELECT 1 FROM public.visit_charges c WHERE c.medical_record_id IS NULL AND c.patient_id = m.patient_id AND c.visit_date = m.visit_date AND c.status <> 'batal')
       -- Sudah dibayar langsung di kasir atau ditagih di tab Tagihan.
       AND NOT EXISTS (SELECT 1 FROM public.pos_sales s WHERE s.patient_id = m.patient_id AND s.sale_date = m.visit_date AND s.created_at >= m.created_at AND s.status = 'paid')
       AND NOT EXISTS (SELECT 1 FROM public.pos_bills b WHERE b.patient_id = m.patient_id AND b.bill_date = m.visit_date AND b.status <> 'batal')
  ) x), '[]'::jsonb);
END;
$fn$;

-- Tagihan yang akan dibayar, terkunci. Untuk kunjungan tanpa tagihan dokter,
-- barisnya dibuat di sini dari kedatangan atau rekam medisnya.
CREATE OR REPLACE FUNCTION public.kunjungan_kunci(p_id uuid, p_checkin uuid, p_record uuid)
RETURNS public.visit_charges LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE c public.visit_charges%ROWTYPE;
BEGIN
  IF NOT public.is_pos_cashier() THEN RAISE EXCEPTION 'Akun ini tidak punya akses kasir'; END IF;
  IF p_id IS NOT NULL THEN
    SELECT * INTO c FROM public.visit_charges WHERE id = p_id FOR UPDATE;
  ELSE
    BEGIN
      INSERT INTO public.visit_charges (visit_date, patient_id, doctor_id, medical_record_id, payment_type)
      SELECT m.visit_date, m.patient_id, m.doctor_id, m.id, coalesce(k.payment_type, m.payment_type)
        FROM public.medical_records m LEFT JOIN public.patient_checkins k ON k.medical_record_id = m.id
       WHERE CASE WHEN p_checkin IS NOT NULL THEN k.id = p_checkin ELSE m.id = p_record END
       LIMIT 1
      RETURNING * INTO c;
    EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Dokter baru saja mengisi tagihan kunjungan ini. Pilih lagi pasiennya dari daftar.';
    END;
  END IF;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Kunjungan tidak ditemukan'; END IF;
  IF c.status = 'lunas' THEN RAISE EXCEPTION 'Kunjungan ini sudah dibayar'; END IF;
  IF c.status = 'batal' THEN RAISE EXCEPTION 'Tagihan ini sudah ditutup. Muat ulang daftarnya.'; END IF;
  IF c.bill_id IS NOT NULL THEN RAISE EXCEPTION 'Kunjungan ini sudah dibayar sebagian. Sisanya ada di tab Tagihan.'; END IF;
  RETURN c;
END;
$fn$;

-- Yang dibayar berbeda dari yang dipilih dokter?
CREATE OR REPLACE FUNCTION public.kunjungan_beda(p_a jsonb, p_b jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $fn$
  WITH a AS (SELECT x->>'item_id' AS i, coalesce((x->>'with_service')::boolean, false) AS s, sum((x->>'qty')::numeric) AS q FROM jsonb_array_elements(p_a) x GROUP BY 1, 2),
       b AS (SELECT x->>'item_id' AS i, coalesce((x->>'with_service')::boolean, false) AS s, sum((x->>'qty')::numeric) AS q FROM jsonb_array_elements(p_b) x GROUP BY 1, 2)
  SELECT EXISTS ((TABLE a EXCEPT TABLE b) UNION ALL (TABLE b EXCEPT TABLE a))
$fn$;

-- Pembayaran di kasir. p sama dengan pos_checkout, ditambah client_ref: tanda
-- dari layar kasir. Tanda yang sama = pembayaran yang sama, jadi jawabannya
-- nota yang sudah ada, bukan nota kedua.
CREATE OR REPLACE FUNCTION public.pos_bayar(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v_ref uuid := public.pos_uuid(p->>'client_ref'); s public.pos_sales%ROWTYPE; v_res jsonb;
BEGIN
  IF NOT public.is_pos_cashier() THEN RAISE EXCEPTION 'Akun ini tidak punya akses kasir'; END IF;
  IF v_ref IS NULL THEN RETURN public.pos_checkout(p); END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('pos_bayar:' || v_ref, 0));
  SELECT * INTO s FROM public.pos_sales WHERE client_ref = v_ref;
  IF FOUND THEN
    IF s.cashier_auth_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Pembayaran ini sudah tercatat'; END IF;
    RETURN jsonb_build_object('id', s.id, 'sale_no', s.sale_no, 'total', s.total, 'paid', s.paid, 'change', s.change_amount, 'sudah', true);
  END IF;
  v_res := public.pos_checkout(p);
  UPDATE public.pos_sales SET client_ref = v_ref WHERE id = (v_res->>'id')::uuid;
  RETURN v_res;
END;
$fn$;

-- p sama dengan pos_bayar, ditambah record_id untuk kunjungan yang tidak
-- didaftarkan. Nota dan status Lunas tersimpan bersama, atau tidak sama
-- sekali. Pasien dan dokternya diambil dari kunjungan.
CREATE OR REPLACE FUNCTION public.kunjungan_bayar(p_id uuid, p_checkin uuid, p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE c public.visit_charges%ROWTYPE; v_res jsonb; v_ref uuid := public.pos_uuid(p->>'client_ref');
BEGIN
  IF NOT public.is_pos_cashier() THEN RAISE EXCEPTION 'Akun ini tidak punya akses kasir'; END IF;
  -- Dikirim ulang karena jawabannya tidak sampai: pos_bayar memberi nota yang
  -- sama. Ditunggu dulu bila kiriman pertamanya masih berjalan.
  IF v_ref IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('pos_bayar:' || v_ref, 0));
    IF EXISTS (SELECT 1 FROM public.pos_sales WHERE client_ref = v_ref) THEN RETURN public.pos_bayar(p); END IF;
  END IF;
  c := public.kunjungan_kunci(p_id, p_checkin, public.pos_uuid(p->>'record_id'));
  v_res := public.pos_bayar(p || jsonb_build_object('patient_id', c.patient_id, 'doctor_id', c.doctor_id,
    'customer_name', (SELECT full_name FROM public.patients WHERE id = c.patient_id)));
  UPDATE public.visit_charges SET status = 'lunas', sale_id = (v_res->>'id')::uuid, changed_by_cashier = public.kunjungan_beda(c.items, p->'items'), updated_at = now() WHERE id = c.id;
  RETURN v_res;
END;
$fn$;

-- Dibayar sebagian: jadi tagihan atas nama pasien dengan uang muka, dan
-- sisanya dilunasi di tab Tagihan. p = { record_id, items, customer_phone,
-- method, amount, reference }. Tanpa uang muka hanya oleh manajemen.
CREATE OR REPLACE FUNCTION public.kunjungan_cicil(p_id uuid, p_checkin uuid, p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  c public.visit_charges%ROWTYPE; v_bill jsonb; v_id uuid; v_total numeric; v_no text;
  v_amt numeric := round(coalesce(nullif(p->>'amount', '')::numeric, 0), 2);
BEGIN
  IF NOT public.is_pos_cashier() THEN RAISE EXCEPTION 'Akun ini tidak punya akses kasir'; END IF;
  IF v_amt < 0 THEN RAISE EXCEPTION 'Nominal tidak boleh minus'; END IF;
  IF v_amt = 0 AND NOT public.is_pos_manager() THEN RAISE EXCEPTION 'Bayar nanti tanpa uang muka hanya oleh manajemen'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) x WHERE public.pos_uuid(x->>'item_id') IS NULL) THEN
    RAISE EXCEPTION 'Item di luar katalog tidak bisa dibayar sebagian';
  END IF;
  c := public.kunjungan_kunci(p_id, p_checkin, public.pos_uuid(p->>'record_id'));
  v_bill := public.pos_bill_create(jsonb_build_object('doctor_id', c.doctor_id, 'notes', 'Kunjungan ' || to_char(c.visit_date, 'DD-MM-YYYY'), 'items', p->'items',
    'jamaah', jsonb_build_array(jsonb_build_object('name', (SELECT full_name FROM public.patients WHERE id = c.patient_id), 'phone', p->>'customer_phone', 'patient_id', c.patient_id))));
  v_id := (v_bill->'ids'->>0)::uuid; v_total := (v_bill->>'total')::numeric;
  IF v_amt >= v_total THEN RAISE EXCEPTION 'Uangnya sudah cukup. Pakai tombol Bayar.'; END IF;
  SELECT bill_no INTO v_no FROM public.pos_bills WHERE id = v_id;
  -- Dihubungkan dulu: pelunasannya memindahkan status kunjungan lewat trigger.
  UPDATE public.visit_charges SET bill_id = v_id, changed_by_cashier = public.kunjungan_beda(c.items, p->'items'), updated_at = now() WHERE id = c.id;
  IF v_amt > 0 THEN
    PERFORM public.pos_bill_pay(jsonb_build_object('bill_ids', jsonb_build_array(v_id), 'method', p->>'method', 'amount', v_amt,
      'reference', CASE WHEN p->>'method' = 'tunai' THEN coalesce(nullif(trim(p->>'reference'), ''), 'Tunai kasir ' || v_no) ELSE p->>'reference' END));
  END IF;
  RETURN jsonb_build_object('bill_id', v_id, 'bill_no', v_no, 'total', v_total, 'paid', v_amt, 'sisa', v_total - v_amt);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.visit_charge_bill()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF NEW.status = 'lunas' THEN
    UPDATE public.visit_charges SET status = 'lunas', sale_id = NEW.sale_id, updated_at = now() WHERE bill_id = NEW.id AND status = 'menunggu';
  ELSIF NEW.status = 'batal' THEN
    -- Kembali ke daftar kasir.
    UPDATE public.visit_charges SET bill_id = NULL, sale_id = NULL, changed_by_cashier = false, updated_at = now(),
      status = CASE WHEN jsonb_array_length(items) = 0 THEN 'batal' ELSE 'menunggu' END WHERE bill_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$fn$;
DROP TRIGGER IF EXISTS trg_visit_charge_bill ON public.pos_bills;
CREATE TRIGGER trg_visit_charge_bill AFTER UPDATE OF status ON public.pos_bills
  FOR EACH ROW WHEN (NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('lunas','batal')) EXECUTE FUNCTION public.visit_charge_bill();

-- Kunjungan yang memang tidak ada biayanya, supaya tidak ditanyakan lagi.
-- BPJS boleh oleh kasir; yang lain hanya manajemen.
CREATE OR REPLACE FUNCTION public.kunjungan_tanpa_biaya(p_record uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE c public.visit_charges%ROWTYPE;
BEGIN
  IF coalesce(trim(p_reason), '') = '' THEN RAISE EXCEPTION 'Tulis alasannya'; END IF;
  c := public.kunjungan_kunci(NULL, NULL, p_record);
  IF coalesce(c.payment_type, '') <> 'bpjs' AND NOT public.is_pos_manager() THEN RAISE EXCEPTION 'Menutup kunjungan umum tanpa biaya hanya oleh manajemen'; END IF;
  UPDATE public.visit_charges SET status = 'batal', cancel_reason = trim(p_reason), cancelled_by_name = public.pos_my_name(), updated_at = now() WHERE id = c.id;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

-- Pasien pulang tanpa membayar, atau tagihannya digratiskan.
CREATE OR REPLACE FUNCTION public.kunjungan_tagihan_tutup(p_id uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF NOT public.is_pos_manager() THEN RAISE EXCEPTION 'Menutup tagihan hanya oleh manajemen'; END IF;
  IF coalesce(trim(p_reason), '') = '' THEN RAISE EXCEPTION 'Tulis alasannya'; END IF;
  UPDATE public.visit_charges SET status = 'batal', cancel_reason = trim(p_reason), cancelled_by_name = public.pos_my_name(), updated_at = now()
   WHERE id = p_id AND status = 'menunggu' AND bill_id IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Tagihan ini sudah dibayar, dibayar sebagian, atau ditutup'; END IF;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

-- Nota dibatalkan: kunjungannya kembali menunggu pembayaran.
CREATE OR REPLACE FUNCTION public.visit_charge_voided()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  UPDATE public.visit_charges SET sale_id = NULL, changed_by_cashier = false, updated_at = now(),
    status = CASE WHEN jsonb_array_length(items) = 0 THEN 'batal' ELSE 'menunggu' END
   WHERE sale_id = NEW.id AND status = 'lunas';
  RETURN NEW;
END;
$fn$;
DROP TRIGGER IF EXISTS trg_visit_charge_voided ON public.pos_sales;
CREATE TRIGGER trg_visit_charge_voided AFTER UPDATE OF status ON public.pos_sales
  FOR EACH ROW WHEN (NEW.status = 'void' AND OLD.status <> 'void') EXECUTE FUNCTION public.visit_charge_voided();

-- Sama dengan supabase-stok-keuangan.sql, tetapi vaksin yang sudah masuk
-- tagihan kunjungan tidak ditawarkan lagi di tab Tagihan.
-- Versi terbarunya ada di supabase-kasir-admin-depan.sql.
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
   ORDER BY v.date_given DESC, pt.full_name;
END;
$fn$;

REVOKE ALL ON FUNCTION public.is_dokter_klinik(), public.kunjungan_mulai(uuid), public.kunjungan_katalog(), public.kunjungan_tagihan_simpan(jsonb),
  public.kunjungan_kasir(), public.kunjungan_bayar(uuid, uuid, jsonb), public.kunjungan_tagihan_tutup(uuid, text), public.visit_charge_voided(),
  public.kunjungan_kunci(uuid, uuid, uuid), public.kunjungan_beda(jsonb, jsonb), public.kunjungan_cicil(uuid, uuid, jsonb), public.kunjungan_tanpa_biaya(uuid, text),
  public.pos_bayar(jsonb), public.visit_charge_bill() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_dokter_klinik(), public.kunjungan_mulai(uuid), public.kunjungan_katalog(), public.kunjungan_tagihan_simpan(jsonb),
  public.kunjungan_kasir(), public.kunjungan_bayar(uuid, uuid, jsonb), public.kunjungan_tagihan_tutup(uuid, text),
  public.kunjungan_cicil(uuid, uuid, jsonb), public.kunjungan_tanpa_biaya(uuid, text), public.pos_bayar(jsonb) TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- Pemeriksa (tidak mengubah apa pun): kolom 3, fungsi 11
SELECT (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'patient_checkins' AND column_name IN ('bb','tb','started_at')) AS kolom,
       (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND (proname LIKE 'kunjungan\_%' OR proname = 'is_dokter_klinik')) AS fungsi;
