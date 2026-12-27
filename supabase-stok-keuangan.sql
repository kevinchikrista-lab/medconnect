-- =============================================================================
-- STOK, TAGIHAN PER JAMAAH, PENCOCOKAN UANG, DAN PENCAIRAN CASHBACK
--
-- Isi berkas ini:
--   1. stock_openings: tabel Stok Opening yang belum pernah dibuat, sehingga
--      halamannya tidak bisa menyimpan.
--   2. Penyesuaian stok (opname) oleh selain owner menunggu persetujuan owner
--      bila nilainya di atas batas. Batas awalnya 0 = semuanya menunggu.
--   3. Stok Opening bisa diterapkan ke stok kasir (pos_items).
--   4. Tagihan per jamaah: belum bayar / sebagian / lunas, wajib bukti bayar.
--      Pelunasannya memakai pos_checkout, jadi stok, nota, jurnal, dan laporan
--      terisi dari satu tempat yang sama dengan penjualan kasir biasa.
--   5. Transfer besar dicek oleh orang yang BUKAN pencatatnya.
--   6. Tutup kas: hitungan fisik dibandingkan dengan saldo kas di jurnal.
--   7. Pencairan cashback travel tercatat, hanya oleh owner.
--
-- Jalankan sekali di Supabase SQL editor, SESUDAH supabase-pos-persetujuan.sql.
-- Aman diulang. Tidak mengubah atau menghapus data yang sudah ada.
-- =============================================================================
BEGIN;

DO $do$ BEGIN
  IF to_regclass('public.pos_discounts') IS NULL THEN
    RAISE EXCEPTION 'Jalankan supabase-pos-persetujuan.sql lebih dulu';
  END IF;
END $do$;

-- Yang mengurus tagihan dan uang. Sengaja tanpa 'pharmacy': peran itu dipakai
-- juga oleh apotek rekanan, sedangkan tagihan memuat nama jamaah.
CREATE OR REPLACE FUNCTION public.is_pos_billing()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT coalesce(public.pos_my_role() IN ('owner','superadmin','manager','kasir'), false)
$fn$;

CREATE OR REPLACE FUNCTION public.pos_my_name()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT coalesce(nullif(trim(full_name),''), email) FROM public.profiles WHERE auth_id = auth.uid() LIMIT 1
$fn$;

INSERT INTO public.pos_accounts (code, name, type, sort) VALUES
  ('2201', 'Uang Muka Tagihan Pasien', 'liability', 41),
  ('6109', 'Beban Cashback Travel', 'expense', 88),
  ('6110', 'Selisih Kas', 'expense', 89)
ON CONFLICT (code) DO NOTHING;

-- ---- 1. Stok Opening ----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stock_openings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz DEFAULT now(),
  opening_date date NOT NULL,
  filename text,
  uploaded_by uuid,
  columns jsonb,
  rows jsonb,
  name_col text,
  stock_col text,
  low_threshold int DEFAULT 10,
  item_count int DEFAULT 0,
  low_count int DEFAULT 0
);
ALTER TABLE public.stock_openings ADD COLUMN IF NOT EXISTS applied_at timestamptz;
ALTER TABLE public.stock_openings ADD COLUMN IF NOT EXISTS applied_by_name text;
CREATE INDEX IF NOT EXISTS idx_stock_openings_date ON public.stock_openings (opening_date DESC);
ALTER TABLE public.stock_openings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "superadmin_all" ON public.stock_openings;
DROP POLICY IF EXISTS "manager_all" ON public.stock_openings;
CREATE POLICY "manager_all" ON public.stock_openings
  FOR ALL TO authenticated USING (public.is_pos_manager()) WITH CHECK (public.is_pos_manager());

-- ---- 2. Angka yang diatur owner -------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pos_settings (
  key text PRIMARY KEY,
  value numeric NOT NULL CHECK (value >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.pos_settings (key, value) VALUES
  ('stock_adjust_limit', 0),        -- nilai selisih opname yang boleh tanpa owner
  ('transfer_check_min', 500000)    -- transfer DI ATAS angka ini wajib dicek
ON CONFLICT (key) DO NOTHING;
ALTER TABLE public.pos_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "pos_baca" ON public.pos_settings;
CREATE POLICY "pos_baca" ON public.pos_settings FOR SELECT TO authenticated USING (public.is_pos_cashier());
DROP POLICY IF EXISTS "pos_owner_ubah" ON public.pos_settings;
CREATE POLICY "pos_owner_ubah" ON public.pos_settings FOR UPDATE TO authenticated
  USING (public.is_pos_owner()) WITH CHECK (public.is_pos_owner());

CREATE OR REPLACE FUNCTION public.pos_setting(p_key text, p_default numeric)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT coalesce((SELECT value FROM public.pos_settings WHERE key = p_key), p_default)
$fn$;

CREATE OR REPLACE FUNCTION public.pos_set_setting(p_key text, p_value numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF NOT public.is_pos_owner() THEN RAISE EXCEPTION 'Hanya Owner yang boleh mengubah aturan ini'; END IF;
  UPDATE public.pos_settings SET value = p_value, updated_at = now() WHERE key = p_key;
  IF NOT FOUND THEN RAISE EXCEPTION 'Aturan tidak dikenal'; END IF;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

-- ---- 3. Opname dengan persetujuan -------------------------------------------------
ALTER TABLE public.pos_items ADD COLUMN IF NOT EXISTS expiry_date date;
COMMENT ON COLUMN public.pos_items.expiry_date IS 'Kedaluwarsa terdekat di antara stok yang ada.';

CREATE TABLE IF NOT EXISTS public.pos_stock_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  item_id uuid NOT NULL REFERENCES public.pos_items(id) ON DELETE CASCADE,
  item_name text NOT NULL,
  system_qty numeric(14,2) NOT NULL,     -- stok di aplikasi saat dihitung
  actual_qty numeric(14,2) NOT NULL,     -- hitungan fisik
  value numeric(14,2) NOT NULL DEFAULT 0,
  reason text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  requested_by uuid,
  requested_by_name text,
  decided_at timestamptz,
  decided_by_name text
);
-- Satu barang satu ajuan terbuka, supaya selisih yang sama tidak disetujui dua kali.
CREATE UNIQUE INDEX IF NOT EXISTS idx_pos_stock_requests_open ON public.pos_stock_requests (item_id) WHERE status = 'pending';
ALTER TABLE public.pos_stock_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "pos_baca" ON public.pos_stock_requests;
CREATE POLICY "pos_baca" ON public.pos_stock_requests FOR SELECT TO authenticated USING (public.is_pos_manager());

-- Dipakai fungsi lain saja: menggeser stok sebesar p_diff dan membukukannya.
CREATE OR REPLACE FUNCTION public.pos_stock_apply(p_item_id uuid, p_diff numeric, p_memo text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v_item public.pos_items%ROWTYPE; v_val numeric; v_journal uuid := gen_random_uuid();
BEGIN
  SELECT * INTO v_item FROM public.pos_items WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Barang tidak ditemukan'; END IF;
  v_val := round(abs(p_diff) * v_item.cost, 2);
  UPDATE public.pos_items SET stock_qty = stock_qty + p_diff, track_stock = true, updated_at = now() WHERE id = p_item_id;
  INSERT INTO public.pos_journal (id, entry_date, source, source_id, memo, created_by)
  VALUES (v_journal, public.pos_today(), 'adjust', p_item_id,
          'Opname ' || v_item.name || ': ' || v_item.stock_qty || ' -> ' || (v_item.stock_qty + p_diff) || coalesce(' (' || nullif(trim(p_memo),'') || ')', ''), auth.uid());
  IF p_diff < 0 THEN
    PERFORM public.pos_jl(v_journal, '6108', v_val, 0); PERFORM public.pos_jl(v_journal, '1301', 0, v_val);
  ELSE
    PERFORM public.pos_jl(v_journal, '1301', v_val, 0); PERFORM public.pos_jl(v_journal, '6108', 0, v_val);
  END IF;
END;
$fn$;

-- Versi terbaru fungsi ini ada di supabase-apoteker.sql.
CREATE OR REPLACE FUNCTION public.pos_stock_adjust(p_item_id uuid, p_actual numeric, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v_item public.pos_items%ROWTYPE; v_diff numeric; v_val numeric;
BEGIN
  IF NOT public.is_pos_manager() THEN RAISE EXCEPTION 'Hanya manajemen yang boleh menyesuaikan stok'; END IF;
  IF p_actual IS NULL OR p_actual < 0 THEN RAISE EXCEPTION 'Isi jumlah stok fisik'; END IF;
  SELECT * INTO v_item FROM public.pos_items WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Barang tidak ditemukan'; END IF;
  v_diff := p_actual - v_item.stock_qty;
  IF v_diff = 0 THEN RETURN jsonb_build_object('ok', true, 'diff', 0); END IF;
  v_val := round(abs(v_diff) * v_item.cost, 2);
  -- HPP yang belum diisi membuat nilainya 0; itu bukan berarti selisihnya kecil.
  IF NOT public.is_pos_owner() AND (v_item.cost <= 0 OR v_val > public.pos_setting('stock_adjust_limit', 0)) THEN
    INSERT INTO public.pos_stock_requests (item_id, item_name, system_qty, actual_qty, value, reason, requested_by, requested_by_name)
    VALUES (p_item_id, v_item.name, v_item.stock_qty, p_actual, v_val, nullif(trim(p_reason),''), auth.uid(), public.pos_my_name())
    ON CONFLICT (item_id) WHERE status = 'pending' DO UPDATE
      SET system_qty = excluded.system_qty, actual_qty = excluded.actual_qty, value = excluded.value, reason = excluded.reason,
          requested_by = excluded.requested_by, requested_by_name = excluded.requested_by_name, created_at = now();
    RETURN jsonb_build_object('ok', true, 'diff', v_diff, 'pending', true);
  END IF;
  PERFORM public.pos_stock_apply(p_item_id, v_diff, p_reason);
  UPDATE public.pos_stock_requests SET status = 'rejected', decided_at = now(), decided_by_name = public.pos_my_name()
   WHERE item_id = p_item_id AND status = 'pending';
  RETURN jsonb_build_object('ok', true, 'diff', v_diff);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.pos_stock_decide(p_ids uuid[], p_approve boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE q public.pos_stock_requests%ROWTYPE; n int := 0;
BEGIN
  IF NOT public.is_pos_owner() THEN RAISE EXCEPTION 'Hanya Owner yang boleh memutuskan penyesuaian stok'; END IF;
  FOR q IN SELECT * FROM public.pos_stock_requests WHERE id = ANY(p_ids) AND status = 'pending' ORDER BY item_id FOR UPDATE LOOP
    -- Yang diterapkan SELISIHNYA, bukan angka akhirnya: penjualan yang terjadi
    -- sejak dihitung tetap ikut mengurangi stok.
    IF p_approve THEN
      PERFORM public.pos_stock_apply(q.item_id, q.actual_qty - q.system_qty,
        concat_ws(', ', q.reason, 'dihitung ' || q.requested_by_name));
    END IF;
    UPDATE public.pos_stock_requests SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
      decided_at = now(), decided_by_name = public.pos_my_name() WHERE id = q.id;
    n := n + 1;
  END LOOP;
  RETURN jsonb_build_object('ok', true, 'count', n);
END;
$fn$;

-- Stok hanya berubah lewat fungsi. Tanpa pagar ini, manajer bisa menulis
-- stock_qty langsung lewat API dan melewati persetujuan maupun jurnalnya.
CREATE OR REPLACE FUNCTION public.guard_pos_stock()
RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF current_user NOT IN ('authenticated','anon') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF coalesce(NEW.stock_qty, 0) <> 0 THEN RAISE EXCEPTION 'Stok awal dicatat lewat pembelian atau stok awal'; END IF;
  ELSIF NEW.stock_qty IS DISTINCT FROM OLD.stock_qty THEN
    RAISE EXCEPTION 'Stok hanya berubah lewat penjualan, pembelian, atau opname';
  END IF;
  RETURN NEW;
END;
$fn$;
DROP TRIGGER IF EXISTS trg_guard_pos_stock ON public.pos_items;
CREATE TRIGGER trg_guard_pos_stock BEFORE INSERT OR UPDATE ON public.pos_items
  FOR EACH ROW EXECUTE FUNCTION public.guard_pos_stock();

-- "Stok awal dari modal" hanya untuk barang yang belum pernah bergerak. Kalau
-- tidak, ia menjadi jalan menambah stok tanpa persetujuan.
CREATE OR REPLACE FUNCTION public.guard_pos_opening_stock()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF NEW.kind = 'purchase' AND NEW.method = 'modal' AND auth.uid() IS NOT NULL AND NOT public.is_pos_owner()
     AND (EXISTS (SELECT 1 FROM public.pos_cash_entries WHERE item_id = NEW.item_id AND id <> NEW.id)
          OR EXISTS (SELECT 1 FROM public.pos_sale_items WHERE item_id = NEW.item_id)) THEN
    RAISE EXCEPTION 'Stok awal hanya untuk barang baru. Pakai Opname atau Pembelian stok.';
  END IF;
  RETURN NEW;
END;
$fn$;
DROP TRIGGER IF EXISTS trg_guard_pos_opening_stock ON public.pos_cash_entries;
CREATE TRIGGER trg_guard_pos_opening_stock BEFORE INSERT ON public.pos_cash_entries
  FOR EACH ROW EXECUTE FUNCTION public.guard_pos_opening_stock();

-- Terapkan Stok Opening ke stok kasir.
-- p_rows = [{ name, qty, cost, price, unit }]. Barang dicocokkan lewat nama.
-- Berkas itu keadaan PAGI hari opening_date, jadi penjualan dan pembelian sejak
-- tanggal itu diperhitungkan; menerapkannya siang hari tidak mengembalikan stok
-- yang sudah terjual.
CREATE OR REPLACE FUNCTION public.pos_stock_sync(p_opening_id uuid, p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  o public.stock_openings%ROWTYPE; r record; v_id uuid; v_n int; v_target numeric; v_res jsonb;
  n_new int := 0; n_same int := 0; n_adj int := 0; n_pending int := 0; v_skip text[] := '{}';
BEGIN
  IF NOT public.is_pos_manager() THEN RAISE EXCEPTION 'Hanya manajemen yang boleh menyesuaikan stok'; END IF;
  SELECT * INTO o FROM public.stock_openings WHERE id = p_opening_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Stok opening tidak ditemukan'; END IF;
  IF EXISTS (SELECT 1 FROM public.stock_openings WHERE applied_at IS NOT NULL AND opening_date > o.opening_date) THEN
    RAISE EXCEPTION 'Stok opening yang lebih baru sudah diterapkan';
  END IF;
  FOR r IN
    -- Satu nama bisa muncul beberapa baris (beda batch): dijumlahkan.
    SELECT min(trim(x->>'name')) AS name, sum(coalesce((x->>'qty')::numeric, 0)) AS qty,
           max(coalesce((x->>'cost')::numeric, 0)) AS cost, max(coalesce((x->>'price')::numeric, 0)) AS price,
           max(nullif(trim(x->>'unit'),'')) AS unit
      FROM jsonb_array_elements(p_rows) x
     WHERE coalesce(trim(x->>'name'),'') <> '' GROUP BY lower(trim(x->>'name'))
  LOOP
    SELECT count(*), (array_agg(id))[1] INTO v_n, v_id FROM public.pos_items WHERE lower(trim(name)) = lower(r.name);
    IF v_n > 1 OR r.qty < 0 THEN v_skip := v_skip || r.name; CONTINUE; END IF;
    IF v_n = 0 THEN
      INSERT INTO public.pos_items (kind, name, unit, price, cost, track_stock)
      VALUES (CASE WHEN r.name ~* 'vaksin|vaccine|vax|menveo|menactra|polio|novapol|engerix|gardasil|cervarix|hepatitis|havrix|influvac|varilrix|rotarix|rotateq|typhim|infanrix|prevenar|synflorix|verorab|\mhpv\M|\mmmr\M' THEN 'vaksin' ELSE 'obat' END, r.name, coalesce(r.unit,'pcs'), r.price, r.cost, true)
      RETURNING id INTO v_id;
      IF r.qty > 0 THEN
        PERFORM public.pos_cash_entry(jsonb_build_object('kind','purchase','item_id',v_id,'qty',r.qty,
          'amount', greatest(round(r.qty * r.cost, 2), 0.01), 'method','modal', 'description','Stok awal ' || r.name));
      END IF;
      n_new := n_new + 1;
      CONTINUE;
    END IF;
    v_target := r.qty
      - coalesce((SELECT sum(si.qty) FROM public.pos_sale_items si JOIN public.pos_sales s ON s.id = si.sale_id
                   WHERE si.item_id = v_id AND s.status <> 'void' AND s.sale_date >= o.opening_date), 0)
      + coalesce((SELECT sum(e.qty) FROM public.pos_cash_entries e
                   WHERE e.item_id = v_id AND e.kind = 'purchase' AND e.method <> 'modal' AND e.entry_date >= o.opening_date), 0);
    v_res := public.pos_stock_adjust(v_id, greatest(v_target, 0), 'Stok opening ' || o.opening_date);
    IF (v_res->>'diff')::numeric = 0 THEN n_same := n_same + 1;
    ELSIF coalesce((v_res->>'pending')::boolean, false) THEN n_pending := n_pending + 1;
    ELSE n_adj := n_adj + 1; END IF;
  END LOOP;
  UPDATE public.stock_openings SET applied_at = now(), applied_by_name = public.pos_my_name() WHERE id = p_opening_id;
  RETURN jsonb_build_object('baru', n_new, 'sama', n_same, 'disesuaikan', n_adj, 'menunggu', n_pending, 'dilewati', to_jsonb(v_skip));
END;
$fn$;

-- ---- 4. Tagihan per jamaah --------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pos_bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_no text UNIQUE NOT NULL,
  bill_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Jakarta')::date),
  created_at timestamptz NOT NULL DEFAULT now(),
  patient_id uuid,
  customer_name text NOT NULL,
  customer_phone text,
  travel_name text,                       -- sales yang merujuk; dasar cashback
  doctor_id uuid,
  vaccination_id uuid,
  items jsonb NOT NULL,                   -- [{ item_id, name, qty, price, with_service, discount_id, discount_name, discount, line_total }]
  total numeric(14,2) NOT NULL CHECK (total > 0),
  paid numeric(14,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'belum' CHECK (status IN ('belum','sebagian','lunas','batal')),
  sale_id uuid REFERENCES public.pos_sales(id),
  notes text,
  created_by uuid,
  created_by_name text,
  cancel_reason text,
  cancelled_by_name text
);
CREATE INDEX IF NOT EXISTS idx_pos_bills_open ON public.pos_bills (status, bill_date DESC);
CREATE INDEX IF NOT EXISTS idx_pos_bills_sale ON public.pos_bills (sale_id);
-- Satu suntikan tidak boleh ditagih dua kali.
CREATE UNIQUE INDEX IF NOT EXISTS idx_pos_bills_vax ON public.pos_bills (vaccination_id) WHERE vaccination_id IS NOT NULL AND status <> 'batal';

CREATE TABLE IF NOT EXISTS public.pos_bill_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  bill_id uuid NOT NULL REFERENCES public.pos_bills(id),
  batch uuid NOT NULL,                    -- satu transfer bisa melunasi serombongan
  paid_date date NOT NULL,
  method text NOT NULL CHECK (method IN ('tunai','qris','transfer','debit')),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  reference text NOT NULL,                -- no. mutasi / struk QRIS / catatan kas fisik
  applied_date date,                      -- hari uang ini masuk ke nota (atau dikembalikan)
  created_by uuid,
  created_by_name text
);
CREATE INDEX IF NOT EXISTS idx_pos_bill_payments_bill ON public.pos_bill_payments (bill_id);
CREATE INDEX IF NOT EXISTS idx_pos_bill_payments_date ON public.pos_bill_payments (paid_date);
ALTER TABLE public.pos_bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pos_bill_payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "pos_baca" ON public.pos_bills;
CREATE POLICY "pos_baca" ON public.pos_bills FOR SELECT TO authenticated USING (public.is_pos_billing());
DROP POLICY IF EXISTS "pos_baca" ON public.pos_bill_payments;
CREATE POLICY "pos_baca" ON public.pos_bill_payments FOR SELECT TO authenticated USING (public.is_pos_billing());

-- p = { travel_name, doctor_id, notes, bill_date,
--       items:  [{ item_id, qty, with_service, discount_id }],
--       jamaah: [{ name, phone, patient_id, vaccination_id }] }   -> satu tagihan per orang
CREATE OR REPLACE FUNCTION public.pos_bill_create(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  l jsonb; j jsonb; i public.pos_items%ROWTYPE; d record; v_with boolean; v_qty numeric; v_price numeric; v_disc numeric;
  v_items jsonb := '[]'; v_total numeric := 0; v_date date := coalesce(nullif(p->>'bill_date','')::date, public.pos_today());
  v_n int; v_id uuid; v_ids jsonb := '[]'; v_who text := public.pos_my_name(); v_dname text;
BEGIN
  IF NOT public.is_pos_billing() THEN RAISE EXCEPTION 'Akun ini tidak punya akses tagihan'; END IF;
  IF jsonb_typeof(p->'items') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'items') = 0 THEN RAISE EXCEPTION 'Pilih layanan yang ditagihkan'; END IF;
  IF jsonb_typeof(p->'jamaah') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'jamaah') = 0 THEN RAISE EXCEPTION 'Isi nama jamaah'; END IF;
  IF jsonb_array_length(p->'jamaah') > 200 THEN RAISE EXCEPTION 'Maksimal 200 jamaah sekali simpan'; END IF;

  FOR l IN SELECT * FROM jsonb_array_elements(p->'items') LOOP
    SELECT * INTO i FROM public.pos_items WHERE id = public.pos_uuid(l->>'item_id') AND active;
    IF NOT FOUND THEN RAISE EXCEPTION 'Layanan tidak ditemukan di katalog'; END IF;
    v_qty := coalesce(nullif(l->>'qty','')::numeric, 1);
    IF v_qty <= 0 THEN RAISE EXCEPTION 'Jumlah harus lebih dari 0'; END IF;
    v_with := coalesce((l->>'with_service')::boolean, false) AND i.service_price IS NOT NULL;
    v_price := CASE WHEN v_with THEN i.service_price ELSE i.price END;
    v_disc := 0; v_dname := NULL;
    IF public.pos_uuid(l->>'discount_id') IS NOT NULL THEN
      SELECT name, amount INTO d FROM public.pos_discounts WHERE id = public.pos_uuid(l->>'discount_id') AND item_id = i.id AND active;
      IF NOT FOUND THEN RAISE EXCEPTION 'Diskon untuk % tidak berlaku', i.name; END IF;
      v_disc := least(d.amount, v_price); v_dname := d.name;
    END IF;
    v_items := v_items || jsonb_build_object('item_id', i.id, 'name', i.name, 'qty', v_qty, 'price', v_price, 'with_service', v_with,
      'discount_id', CASE WHEN v_dname IS NOT NULL THEN l->>'discount_id' END, 'discount_name', v_dname, 'discount', round(v_disc * v_qty, 2),
      'line_total', round(v_qty * (v_price - v_disc), 2));
    v_total := v_total + round(v_qty * (v_price - v_disc), 2);
  END LOOP;
  IF v_total <= 0 THEN RAISE EXCEPTION 'Total tagihan 0. Isi dulu harga layanan ini di Katalog.'; END IF;

  FOR j IN SELECT * FROM jsonb_array_elements(p->'jamaah') LOOP
    IF coalesce(trim(j->>'name'),'') = '' THEN CONTINUE; END IF;
    -- Pencacah harian yang sama dengan nota; hanya awalannya yang berbeda.
    INSERT INTO public.pos_counters (day, n) VALUES (public.pos_today(), 1)
      ON CONFLICT (day) DO UPDATE SET n = public.pos_counters.n + 1 RETURNING n INTO v_n;
    BEGIN
      INSERT INTO public.pos_bills (bill_no, bill_date, patient_id, customer_name, customer_phone, travel_name, doctor_id, vaccination_id,
                                    items, total, notes, created_by, created_by_name)
      VALUES ('TG-' || to_char(public.pos_today(),'YYMMDD') || '-' || lpad(v_n::text, 4, '0'), v_date, public.pos_uuid(j->>'patient_id'),
              trim(j->>'name'), nullif(trim(j->>'phone'),''), nullif(trim(p->>'travel_name'),''), public.pos_uuid(p->>'doctor_id'),
              public.pos_uuid(j->>'vaccination_id'), v_items, v_total, nullif(trim(p->>'notes'),''), auth.uid(), v_who)
      RETURNING id INTO v_id;
    EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Vaksin % sudah pernah ditagih', trim(j->>'name');
    END;
    v_ids := v_ids || to_jsonb(v_id);
  END LOOP;
  IF jsonb_array_length(v_ids) = 0 THEN RAISE EXCEPTION 'Isi nama jamaah'; END IF;
  RETURN jsonb_build_object('ids', v_ids, 'count', jsonb_array_length(v_ids), 'total', v_total);
END;
$fn$;

-- Baris laporan Umroh & Haji dari tagihan yang lunas atas nama travel, supaya
-- cashback-nya mengikuti alur yang sudah ada. Pola nama vaksin sama dengan
-- CONFIG.UMROH_VACCINES di js/config.js. cashback_amount NULL = belum dihitung;
-- aplikasi mengisinya dengan rumus yang sama untuk semua baris.
ALTER TABLE public.umroh_sales ADD COLUMN IF NOT EXISTS pos_sale_id uuid;
ALTER TABLE public.umroh_sales ADD COLUMN IF NOT EXISTS cashback_payout_id uuid;

CREATE OR REPLACE FUNCTION public.pos_bill_to_umroh(p_bill uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  b public.pos_bills%ROWTYPE; s public.pos_sales%ROWTYPE; v_men boolean; v_pol boolean; v_svc text;
  c_men text := 'meningi|menivax|mencevax|menveo|menactra|acyw'; c_pol text := 'polio|\mopv\M|\mipv\M|novapol';
BEGIN
  SELECT * INTO b FROM public.pos_bills WHERE id = p_bill;
  IF b.travel_name IS NULL OR b.sale_id IS NULL THEN RETURN; END IF;
  SELECT * INTO s FROM public.pos_sales WHERE id = b.sale_id;
  SELECT coalesce(bool_or(x->>'name' ~* c_men), false), coalesce(bool_or(x->>'name' ~* c_pol), false) INTO v_men, v_pol FROM jsonb_array_elements(b.items) x;
  v_svc := CASE WHEN v_men AND v_pol THEN 'combo' WHEN v_men THEN 'meningitis' WHEN v_pol THEN 'polio' ELSE '' END;
  INSERT INTO public.umroh_sales (invoice_no, sold_date, sold_time, patient_name, doctor_name, travel_name, travel_source, service, service_label,
                                  price, items, other_items, cashback_amount, imported_at, source_file, pos_sale_id)
  VALUES (s.sale_no, s.sale_date, to_char(s.created_at AT TIME ZONE 'Asia/Jakarta', 'HH24:MI'),
          replace(b.customer_name, ',', ' '),       -- koma berarti "beberapa jemaah" di laporan itu
          coalesce((SELECT full_name FROM public.doctors WHERE id = b.doctor_id), ''), b.travel_name, b.travel_name, v_svc,
          CASE v_svc WHEN 'combo' THEN 'Combo (Meningitis + Polio)' WHEN 'meningitis' THEN 'Meningitis' WHEN 'polio' THEN 'Polio'
               ELSE (SELECT string_agg(x->>'name', ', ') FROM jsonb_array_elements(b.items) x) END,
          round(b.total)::int, (SELECT jsonb_agg(x->>'name') FROM jsonb_array_elements(b.items) x),
          (SELECT coalesce(jsonb_agg(x->>'name') FILTER (WHERE v_svc <> '' AND NOT (x->>'name' ~* c_men OR x->>'name' ~* c_pol)), '[]') FROM jsonb_array_elements(b.items) x),
          NULL, now(), 'Tagihan POS', s.id)
  ON CONFLICT (invoice_no) DO NOTHING;
END;
$fn$;

-- p = { bill_ids: [..], method, reference, amount }
-- Beberapa tagihan sekaligus = satu pembayaran melunasi semuanya (transfer dari
-- travel). Bayar sebagian hanya untuk satu tagihan.
CREATE OR REPLACE FUNCTION public.pos_bill_pay(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_ids uuid[]; b public.pos_bills%ROWTYPE; v_method text := p->>'method'; v_ref text := trim(coalesce(p->>'reference',''));
  v_amt numeric := round(coalesce(nullif(p->>'amount','')::numeric, 0), 2); v_pay numeric; v_batch uuid := gen_random_uuid();
  v_today date := public.pos_today(); v_who text := public.pos_my_name(); v_res jsonb; v_sale uuid; v_j uuid; r record;
  n int := 0; n_lunas int := 0; v_sum numeric := 0; v_sales jsonb := '[]';
BEGIN
  IF NOT public.is_pos_billing() THEN RAISE EXCEPTION 'Akun ini tidak punya akses tagihan'; END IF;
  IF v_method IS NULL OR v_method NOT IN ('tunai','qris','transfer','debit') THEN RAISE EXCEPTION 'Pilih cara bayar'; END IF;
  IF length(v_ref) < 3 THEN RAISE EXCEPTION 'Bukti bayar wajib: nomor mutasi, struk QRIS, atau nomor catatan kas'; END IF;
  SELECT array_agg(DISTINCT public.pos_uuid(x)) INTO v_ids FROM jsonb_array_elements_text(p->'bill_ids') x;
  IF v_ids IS NULL THEN RAISE EXCEPTION 'Pilih tagihannya'; END IF;
  IF v_amt > 0 AND array_length(v_ids, 1) > 1 THEN RAISE EXCEPTION 'Bayar sebagian hanya untuk satu tagihan'; END IF;
  -- Dua orang yang memasukkan bukti yang sama bersamaan harus bergantian.
  PERFORM pg_advisory_xact_lock(hashtext('bill_ref:' || lower(v_ref)));
  IF v_method <> 'tunai' AND NOT public.is_pos_owner() AND (
       EXISTS (SELECT 1 FROM public.pos_bill_payments WHERE method = v_method AND lower(reference) = lower(v_ref))
    OR EXISTS (SELECT 1 FROM public.pos_payments y JOIN public.pos_sales s ON s.id = y.sale_id
                WHERE s.status <> 'void' AND y.method = v_method AND lower(y.reference) = lower(v_ref))) THEN
    RAISE EXCEPTION 'Bukti % sudah pernah dipakai. Bila satu transfer untuk beberapa jamaah, centang semuanya lalu bayar sekaligus.', v_ref;
  END IF;

  FOR b IN SELECT * FROM public.pos_bills WHERE id = ANY(v_ids) ORDER BY bill_no FOR UPDATE LOOP
    IF b.status NOT IN ('belum','sebagian') THEN RAISE EXCEPTION 'Tagihan % sudah %', b.bill_no, b.status; END IF;
    v_pay := CASE WHEN v_amt > 0 THEN v_amt ELSE b.total - b.paid END;
    IF v_pay > b.total - b.paid THEN RAISE EXCEPTION 'Melebihi sisa tagihan %', b.bill_no; END IF;
    n := n + 1; v_sum := v_sum + v_pay;
    INSERT INTO public.pos_bill_payments (bill_id, batch, paid_date, method, amount, reference, applied_date, created_by, created_by_name)
    VALUES (b.id, v_batch, v_today, v_method, v_pay, v_ref, CASE WHEN v_pay = b.total - b.paid THEN v_today END, auth.uid(), v_who);

    IF v_pay < b.total - b.paid THEN
      -- Belum lunas: uangnya diterima, tetapi belum menjadi pendapatan.
      v_j := gen_random_uuid();
      INSERT INTO public.pos_journal (id, entry_date, source, source_id, memo, created_by)
      VALUES (v_j, v_today, 'bill_dp', b.id, 'Uang muka ' || b.bill_no, auth.uid());
      PERFORM public.pos_jl(v_j, public.pos_method_account(v_method), v_pay, 0);
      PERFORM public.pos_jl(v_j, '2201', 0, v_pay);
      UPDATE public.pos_bills SET paid = paid + v_pay, status = 'sebagian' WHERE id = b.id;
      CONTINUE;
    END IF;

    v_res := public.pos_checkout(jsonb_build_object(
      'patient_id', b.patient_id, 'customer_name', b.customer_name, 'customer_phone', b.customer_phone, 'doctor_id', b.doctor_id,
      'notes', concat_ws(' · ', b.bill_no, b.travel_name),
      'items', (SELECT jsonb_agg(jsonb_build_object('item_id', x->>'item_id', 'qty', x->'qty', 'with_service', x->'with_service', 'discount_id', x->>'discount_id')) FROM jsonb_array_elements(b.items) x),
      'payments', (SELECT jsonb_agg(jsonb_build_object('method', method, 'amount', amount, 'reference', reference) ORDER BY created_at) FROM public.pos_bill_payments WHERE bill_id = b.id)));
    v_sale := (v_res->>'id')::uuid;
    IF (v_res->>'total')::numeric <> b.total THEN
      RAISE EXCEPTION 'Harga atau diskon % berubah sejak ditagih (Rp % menjadi Rp %). Batalkan lalu buat ulang tagihannya.', b.bill_no, b.total::bigint, (v_res->>'total')::numeric::bigint;
    END IF;
    -- Nota membukukan seluruh pembayaran sebagai uang masuk hari ini, padahal
    -- uang mukanya sudah dibukukan saat diterima. Bagian itu dibalik di sini.
    IF b.paid > 0 THEN
      v_j := gen_random_uuid();
      INSERT INTO public.pos_journal (id, entry_date, source, source_id, memo, created_by)
      VALUES (v_j, v_today, 'bill_dp', b.id, 'Uang muka dipakai ' || b.bill_no, auth.uid());
      FOR r IN SELECT method, sum(amount) amt FROM public.pos_bill_payments WHERE bill_id = b.id AND applied_date IS NULL GROUP BY method LOOP
        PERFORM public.pos_jl(v_j, '2201', r.amt, 0);
        PERFORM public.pos_jl(v_j, public.pos_method_account(r.method), 0, r.amt);
      END LOOP;
      UPDATE public.pos_bill_payments SET applied_date = v_today WHERE bill_id = b.id AND applied_date IS NULL;
    END IF;
    UPDATE public.pos_bills SET paid = total, status = 'lunas', sale_id = v_sale WHERE id = b.id;
    PERFORM public.pos_bill_to_umroh(b.id);
    n_lunas := n_lunas + 1; v_sales := v_sales || to_jsonb(v_sale);
  END LOOP;
  IF n <> array_length(v_ids, 1) THEN RAISE EXCEPTION 'Ada tagihan yang tidak ditemukan'; END IF;
  RETURN jsonb_build_object('count', n, 'lunas', n_lunas, 'amount', v_sum, 'sale_ids', v_sales);
END;
$fn$;

-- Tagihan yang belum lunas. Yang sudah ada uangnya hanya owner, karena uang
-- mukanya dibukukan sebagai dikembalikan.
CREATE OR REPLACE FUNCTION public.pos_bill_cancel(p_id uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE b public.pos_bills%ROWTYPE; v_j uuid := gen_random_uuid(); r record;
BEGIN
  IF NOT public.is_pos_billing() THEN RAISE EXCEPTION 'Akun ini tidak punya akses tagihan'; END IF;
  IF coalesce(trim(p_reason),'') = '' THEN RAISE EXCEPTION 'Tulis alasan pembatalan'; END IF;
  SELECT * INTO b FROM public.pos_bills WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Tagihan tidak ditemukan'; END IF;
  IF b.status = 'lunas' THEN RAISE EXCEPTION 'Sudah lunas. Batalkan notanya di tab Transaksi.'; END IF;
  IF b.status = 'batal' THEN RAISE EXCEPTION 'Tagihan ini sudah dibatalkan'; END IF;
  IF b.paid > 0 THEN
    IF NOT public.is_pos_owner() THEN RAISE EXCEPTION 'Sudah ada pembayaran. Pembatalannya hanya oleh Owner.'; END IF;
    INSERT INTO public.pos_journal (id, entry_date, source, source_id, memo, created_by)
    VALUES (v_j, public.pos_today(), 'bill_dp', b.id, 'Uang muka dikembalikan ' || b.bill_no || ': ' || p_reason, auth.uid());
    FOR r IN SELECT method, sum(amount) amt FROM public.pos_bill_payments WHERE bill_id = b.id AND applied_date IS NULL GROUP BY method LOOP
      PERFORM public.pos_jl(v_j, '2201', r.amt, 0);
      PERFORM public.pos_jl(v_j, public.pos_method_account(r.method), 0, r.amt);
    END LOOP;
    UPDATE public.pos_bill_payments SET applied_date = public.pos_today() WHERE bill_id = b.id AND applied_date IS NULL;
  END IF;
  UPDATE public.pos_bills SET status = 'batal', cancel_reason = trim(p_reason), cancelled_by_name = public.pos_my_name() WHERE id = b.id;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

-- Nota dibatalkan -> tagihannya ikut batal dan jamaahnya keluar dari hitungan
-- cashback. Ditolak bila cashback-nya sudah terlanjur dibayar.
CREATE OR REPLACE FUNCTION public.pos_sale_voided()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF EXISTS (SELECT 1 FROM public.umroh_sales WHERE pos_sale_id = NEW.id AND cashback_paid) THEN
    RAISE EXCEPTION 'Cashback transaksi ini sudah dibayar. Batalkan dulu pencairan cashback-nya di Umroh & Haji.';
  END IF;
  DELETE FROM public.umroh_sales WHERE pos_sale_id = NEW.id;
  UPDATE public.pos_bills SET status = 'batal', cancel_reason = 'Nota dibatalkan: ' || coalesce(NEW.void_reason, '-'), cancelled_by_name = NEW.voided_by
   WHERE sale_id = NEW.id AND status = 'lunas';
  RETURN NEW;
END;
$fn$;
DROP TRIGGER IF EXISTS trg_pos_sale_voided ON public.pos_sales;
CREATE TRIGGER trg_pos_sale_voided AFTER UPDATE OF status ON public.pos_sales
  FOR EACH ROW WHEN (NEW.status = 'void' AND OLD.status <> 'void') EXECUTE FUNCTION public.pos_sale_voided();

-- Vaksin yang sudah disuntikkan tetapi belum ada tagihannya. Lewat fungsi karena
-- kasir memang tidak boleh membaca tabel vaksinasi.
-- Versi terbarunya ada di supabase-alur-kunjungan.sql.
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
   ORDER BY v.date_given DESC, pt.full_name;
END;
$fn$;

-- ---- 5. Pemeriksaan transfer besar ---------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pos_transfer_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  paid_date date NOT NULL,
  reference text NOT NULL,
  amount numeric(14,2) NOT NULL,
  ok boolean NOT NULL,
  note text,
  checked_at timestamptz NOT NULL DEFAULT now(),
  checked_by uuid,
  checked_by_name text,
  UNIQUE (paid_date, reference)
);
ALTER TABLE public.pos_transfer_checks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "pos_baca" ON public.pos_transfer_checks;
CREATE POLICY "pos_baca" ON public.pos_transfer_checks FOR SELECT TO authenticated USING (public.is_pos_manager());

-- Satu baris per bukti transfer. Transfer rombongan dijumlahkan dulu, jadi
-- Rp1.500.000 untuk tiga jamaah tetap terjaring walau per orangnya di bawah batas.
CREATE OR REPLACE FUNCTION public.pos_transfers(p_from date, p_to date)
RETURNS TABLE (paid_date date, reference text, amount numeric, names text, recorded_by text, recorder_ids uuid[],
               checked_by_name text, checked_at timestamptz, check_ok boolean, check_note text, can_check boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF NOT public.is_pos_manager() THEN RAISE EXCEPTION 'Hanya manajemen yang boleh memeriksa transfer'; END IF;
  RETURN QUERY
  WITH t AS (
    SELECT s.sale_date AS d, lower(coalesce(nullif(trim(y.reference),''), s.sale_no)) AS ref, y.amount AS amt, coalesce(s.customer_name,'Umum') AS nm,
           s.cashier_name AS who, s.cashier_auth_id AS uid
      FROM public.pos_payments y JOIN public.pos_sales s ON s.id = y.sale_id
     WHERE y.method = 'transfer' AND s.status <> 'void' AND s.sale_date BETWEEN p_from AND p_to
       AND NOT EXISTS (SELECT 1 FROM public.pos_bills b WHERE b.sale_id = s.id)
    UNION ALL
    SELECT bp.paid_date, lower(trim(bp.reference)), bp.amount, b.customer_name, bp.created_by_name, bp.created_by
      FROM public.pos_bill_payments bp JOIN public.pos_bills b ON b.id = bp.bill_id
     WHERE bp.method = 'transfer' AND b.status <> 'batal' AND bp.paid_date BETWEEN p_from AND p_to
  ), g AS (
    SELECT t.d, t.ref, sum(t.amt) AS amt, string_agg(DISTINCT t.nm, ', ') AS nms, string_agg(DISTINCT t.who, ', ') AS whos, array_agg(DISTINCT t.uid) AS uids
      FROM t GROUP BY t.d, t.ref HAVING sum(t.amt) > public.pos_setting('transfer_check_min', 500000)
  )
  -- Nominal berubah sesudah dicek -> dianggap belum dicek.
  SELECT g.d, g.ref, g.amt, g.nms, g.whos, g.uids, c.checked_by_name, c.checked_at, c.ok, c.note, NOT (auth.uid() = ANY(g.uids))
    FROM g LEFT JOIN public.pos_transfer_checks c ON c.paid_date = g.d AND c.reference = g.ref AND c.amount = g.amt
   ORDER BY (c.id IS NOT NULL), g.d DESC;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.pos_transfer_check(p_date date, p_reference text, p_ok boolean, p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE t record;
BEGIN
  SELECT * INTO t FROM public.pos_transfers(p_date, p_date) x WHERE x.reference = lower(trim(p_reference));
  IF NOT FOUND THEN RAISE EXCEPTION 'Transfer tidak ditemukan'; END IF;
  IF NOT t.can_check THEN RAISE EXCEPTION 'Yang mencatat pembayaran tidak boleh memeriksanya sendiri'; END IF;
  IF NOT p_ok AND coalesce(trim(p_note),'') = '' THEN RAISE EXCEPTION 'Tulis apa yang tidak cocok'; END IF;
  INSERT INTO public.pos_transfer_checks (paid_date, reference, amount, ok, note, checked_by, checked_by_name)
  VALUES (p_date, t.reference, t.amount, p_ok, nullif(trim(p_note),''), auth.uid(), public.pos_my_name())
  ON CONFLICT (paid_date, reference) DO UPDATE SET amount = excluded.amount, ok = excluded.ok, note = excluded.note,
    checked_at = now(), checked_by = excluded.checked_by, checked_by_name = excluded.checked_by_name;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

-- ---- 6. Tutup kas -----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pos_cash_counts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  count_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Jakarta')::date),
  expected numeric(14,2) NOT NULL,       -- saldo akun Kas Tunai di jurnal saat dihitung
  counted numeric(14,2) NOT NULL,
  diff numeric(14,2) NOT NULL,
  counted_by uuid,
  counted_by_name text,
  witness_name text NOT NULL,
  note text,
  posted_at timestamptz,                 -- owner sudah membukukan selisihnya
  posted_by_name text
);
ALTER TABLE public.pos_cash_counts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "pos_baca" ON public.pos_cash_counts;
CREATE POLICY "pos_baca" ON public.pos_cash_counts FOR SELECT TO authenticated USING (public.is_pos_billing());

CREATE OR REPLACE FUNCTION public.pos_count_cash(p_counted numeric, p_witness text, p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v_exp numeric; v_who text := public.pos_my_name();
BEGIN
  IF NOT public.is_pos_billing() THEN RAISE EXCEPTION 'Akun ini tidak punya akses tutup kas'; END IF;
  IF p_counted IS NULL OR p_counted < 0 THEN RAISE EXCEPTION 'Isi jumlah uang yang dihitung'; END IF;
  IF coalesce(trim(p_witness),'') = '' OR lower(trim(p_witness)) = lower(coalesce(v_who,'')) THEN
    RAISE EXCEPTION 'Isi nama orang kedua yang ikut menghitung';
  END IF;
  SELECT coalesce(sum(debit - credit), 0) INTO v_exp FROM public.pos_journal_lines WHERE account = '1101';
  INSERT INTO public.pos_cash_counts (expected, counted, diff, counted_by, counted_by_name, witness_name, note)
  VALUES (v_exp, p_counted, p_counted - v_exp, auth.uid(), v_who, trim(p_witness), nullif(trim(p_note),''));
  RETURN jsonb_build_object('expected', v_exp, 'diff', p_counted - v_exp);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.pos_post_cash_diff(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE c public.pos_cash_counts%ROWTYPE; v_j uuid := gen_random_uuid();
BEGIN
  IF NOT public.is_pos_owner() THEN RAISE EXCEPTION 'Hanya Owner yang boleh membukukan selisih kas'; END IF;
  SELECT * INTO c FROM public.pos_cash_counts WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR c.posted_at IS NOT NULL OR c.diff = 0 THEN RAISE EXCEPTION 'Tidak ada selisih yang perlu dibukukan'; END IF;
  -- Selisih yang belum dibukukan terbawa ke hitungan berikutnya, jadi hanya
  -- hitungan terakhir yang boleh dibukukan. Kalau tidak, ia terhitung dua kali.
  IF EXISTS (SELECT 1 FROM public.pos_cash_counts WHERE created_at > c.created_at) THEN
    RAISE EXCEPTION 'Sudah ada hitungan kas yang lebih baru. Bukukan selisih dari hitungan terakhir.';
  END IF;
  INSERT INTO public.pos_journal (id, entry_date, source, source_id, memo, created_by)
  VALUES (v_j, public.pos_today(), 'cash_diff', c.id, 'Selisih kas ' || c.count_date, auth.uid());
  PERFORM public.pos_jl(v_j, '1101', greatest(c.diff, 0), greatest(-c.diff, 0));
  PERFORM public.pos_jl(v_j, '6110', greatest(-c.diff, 0), greatest(c.diff, 0));
  UPDATE public.pos_cash_counts SET posted_at = now(), posted_by_name = public.pos_my_name() WHERE id = c.id;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

-- ---- 7. Pencairan cashback travel ----------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cashback_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_date date NOT NULL,
  travel_name text NOT NULL,
  amount bigint NOT NULL,
  method text NOT NULL CHECK (method IN ('tunai','bank')),
  reference text NOT NULL,
  rows jsonb NOT NULL,                    -- [{ invoice_no, patient_name, amount }]
  requested_by_name text,
  approved_by uuid,
  approved_by_name text,
  booked numeric(14,2) NOT NULL DEFAULT 0, -- bagian yang masuk pembukuan POS
  voided_at timestamptz,
  void_reason text
);
ALTER TABLE public.cashback_payouts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "pos_baca" ON public.cashback_payouts;
CREATE POLICY "pos_baca" ON public.cashback_payouts FOR SELECT TO authenticated USING (public.is_pos_manager());

-- Hanya jamaah yang penjualannya tercatat di POS yang cashback-nya dibukukan:
-- yang berasal dari berkas kasir lama, pendapatannya pun tidak ada di jurnal ini.
CREATE OR REPLACE FUNCTION public.cashback_pay(p_ids uuid[], p_expected bigint, p_method text, p_reference text, p_date date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  g record; v_id uuid; v_j uuid; v_n int; v_sum bigint; v_date date := coalesce(p_date, public.pos_today()); v_who text := public.pos_my_name();
  v_me uuid := (SELECT id FROM public.profiles WHERE auth_id = auth.uid() LIMIT 1);
BEGIN
  IF NOT public.is_pos_owner() THEN RAISE EXCEPTION 'Hanya Owner yang boleh mencairkan cashback'; END IF;
  IF p_method IS NULL OR p_method NOT IN ('tunai','bank') THEN RAISE EXCEPTION 'Pilih sumber dana'; END IF;
  IF coalesce(trim(p_reference),'') = '' THEN RAISE EXCEPTION 'Isi bukti bayarnya'; END IF;
  PERFORM 1 FROM public.umroh_sales WHERE id = ANY(p_ids) FOR UPDATE;
  SELECT count(*), coalesce(sum(cashback_amount), 0) INTO v_n, v_sum FROM public.umroh_sales
   WHERE id = ANY(p_ids) AND NOT coalesce(cashback_paid, false) AND coalesce(cashback_amount, 0) > 0;
  IF v_n = 0 THEN RAISE EXCEPTION 'Tidak ada cashback yang bisa dibayar pada pilihan ini'; END IF;
  -- Angkanya bisa diubah orang lain sesudah halaman owner terbuka.
  IF v_sum <> p_expected THEN RAISE EXCEPTION 'Totalnya sudah berubah menjadi Rp %. Muat ulang halaman lalu periksa lagi.', v_sum; END IF;
  IF EXISTS (SELECT 1 FROM public.umroh_sales WHERE id = ANY(p_ids) AND coalesce(cashback_amount,0) > 0 AND NOT coalesce(cashback_paid,false) AND coalesce(trim(travel_name),'') = '') THEN
    RAISE EXCEPTION 'Ada jamaah yang travelnya masih kosong';
  END IF;

  FOR g IN
    SELECT trim(travel_name) AS travel, sum(cashback_amount) AS amt, coalesce(sum(cashback_amount) FILTER (WHERE pos_sale_id IS NOT NULL), 0) AS booked,
           array_agg(id) AS ids, jsonb_agg(jsonb_build_object('invoice_no', invoice_no, 'patient_name', patient_name, 'amount', cashback_amount) ORDER BY sold_date, invoice_no) AS rows,
           (SELECT string_agg(DISTINCT coalesce(nullif(pr.full_name,''), pr.email), ', ') FROM public.profiles pr WHERE pr.id = ANY(array_agg(u.cashback_requested_by))) AS req
      FROM public.umroh_sales u
     WHERE id = ANY(p_ids) AND NOT coalesce(cashback_paid,false) AND coalesce(cashback_amount,0) > 0 GROUP BY trim(travel_name)
  LOOP
    INSERT INTO public.cashback_payouts (paid_date, travel_name, amount, method, reference, rows, requested_by_name, approved_by, approved_by_name, booked)
    VALUES (v_date, g.travel, g.amt, p_method, trim(p_reference), g.rows, g.req, auth.uid(), v_who, g.booked) RETURNING id INTO v_id;
    UPDATE public.umroh_sales SET cashback_paid = true, cashback_at = now(), cashback_by = v_me, cashback_payout_id = v_id WHERE id = ANY(g.ids);
    IF g.booked > 0 THEN
      v_j := gen_random_uuid();
      INSERT INTO public.pos_cash_entries (id, entry_date, kind, account, method, amount, description, created_by, created_by_name)
      VALUES (v_id, v_date, 'expense', '6109', p_method, g.booked, 'Cashback ' || g.travel, auth.uid(), v_who);
      INSERT INTO public.pos_journal (id, entry_date, source, source_id, memo, created_by)
      VALUES (v_j, v_date, 'cashback', v_id, 'Cashback ' || g.travel, auth.uid());
      PERFORM public.pos_jl(v_j, '6109', g.booked, 0);
      PERFORM public.pos_jl(v_j, public.pos_method_account(p_method), 0, g.booked);
    END IF;
  END LOOP;
  RETURN jsonb_build_object('count', v_n, 'amount', v_sum);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.cashback_void(p_id uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE c public.cashback_payouts%ROWTYPE; v_j uuid := gen_random_uuid(); v_date date;
BEGIN
  IF NOT public.is_pos_owner() THEN RAISE EXCEPTION 'Hanya Owner yang boleh membatalkan pencairan'; END IF;
  IF coalesce(trim(p_reason),'') = '' THEN RAISE EXCEPTION 'Tulis alasannya'; END IF;
  SELECT * INTO c FROM public.cashback_payouts WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR c.voided_at IS NOT NULL THEN RAISE EXCEPTION 'Pencairan tidak ditemukan atau sudah dibatalkan'; END IF;
  UPDATE public.cashback_payouts SET voided_at = now(), void_reason = trim(p_reason) WHERE id = p_id;
  UPDATE public.umroh_sales SET cashback_paid = false, cashback_at = NULL, cashback_by = NULL, cashback_payout_id = NULL,
         cashback_batch = '', cashback_requested_at = NULL, cashback_requested_by = NULL WHERE cashback_payout_id = p_id;
  IF c.booked > 0 THEN
    -- Dibalik pada tanggal pencairannya, bersama hilangnya baris pengeluaran di
    -- laporan harian, supaya laporan hari itu dan jurnalnya tetap sama.
    SELECT entry_date INTO v_date FROM public.pos_journal WHERE source = 'cashback' AND source_id = p_id;
    DELETE FROM public.pos_cash_entries WHERE id = p_id;
    INSERT INTO public.pos_journal (id, entry_date, source, source_id, memo, created_by)
    VALUES (v_j, v_date, 'cashback_void', p_id, 'Batal cashback ' || c.travel_name || ': ' || trim(p_reason), auth.uid());
    INSERT INTO public.pos_journal_lines (journal_id, account, debit, credit)
    SELECT v_j, l.account, l.credit, l.debit FROM public.pos_journal_lines l JOIN public.pos_journal j ON j.id = l.journal_id
     WHERE j.source = 'cashback' AND j.source_id = p_id;
  END IF;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

-- ---- 8. Izin ------------------------------------------------------------------------
-- Fungsi SECURITY DEFINER terbuka untuk PUBLIC secara bawaan, termasuk pengunjung
-- tanpa login. Ditutup dulu semuanya, lalu dibuka hanya yang dipanggil aplikasi.
REVOKE ALL ON FUNCTION public.pos_stock_apply(uuid, numeric, text), public.pos_bill_to_umroh(uuid),
  public.pos_setting(text, numeric), public.pos_my_name(), public.is_pos_billing() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_pos_billing() TO authenticated;
REVOKE ALL ON FUNCTION public.pos_set_setting(text, numeric), public.pos_stock_adjust(uuid, numeric, text), public.pos_stock_decide(uuid[], boolean),
  public.pos_stock_sync(uuid, jsonb), public.pos_bill_create(jsonb), public.pos_bill_pay(jsonb), public.pos_bill_cancel(uuid, text),
  public.pos_unbilled_vaccinations(date), public.pos_transfers(date, date), public.pos_transfer_check(date, text, boolean, text),
  public.pos_count_cash(numeric, text, text), public.pos_post_cash_diff(uuid),
  public.cashback_pay(uuid[], bigint, text, text, date), public.cashback_void(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pos_set_setting(text, numeric), public.pos_stock_adjust(uuid, numeric, text), public.pos_stock_decide(uuid[], boolean),
  public.pos_stock_sync(uuid, jsonb), public.pos_bill_create(jsonb), public.pos_bill_pay(jsonb), public.pos_bill_cancel(uuid, text),
  public.pos_unbilled_vaccinations(date), public.pos_transfers(date, date), public.pos_transfer_check(date, text, boolean, text),
  public.pos_count_cash(numeric, text, text), public.pos_post_cash_diff(uuid),
  public.cashback_pay(uuid[], bigint, text, text, date), public.cashback_void(uuid, text) TO authenticated;

COMMIT;

-- ---- Pemeriksa (tidak mengubah apa pun) ------------------------------------------------
SELECT t AS yang_diperiksa, CASE WHEN to_regclass('public.' || t) IS NOT NULL THEN 'OK' ELSE 'BELUM' END AS keadaan
  FROM unnest(ARRAY['stock_openings','pos_settings','pos_stock_requests','pos_bills','pos_bill_payments','pos_transfer_checks','pos_cash_counts','cashback_payouts']) t;
