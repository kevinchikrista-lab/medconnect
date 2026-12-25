-- =============================================================================
-- POS KASIR (myprima.id/poscashier) + PEMBUKUAN OTOMATIS
--
-- Isi berkas ini:
--   1. Peran baru 'kasir' di tabel profiles, plus pagar supaya akun non-
--      manajemen tidak bisa menaikkan perannya sendiri.
--   2. Katalog barang & jasa kasir (obat, vaksin, tindakan, jasa dokter,
--      administrasi, lainnya), dengan harga "jual saja" dan harga "termasuk
--      tindakan dokter".
--   3. Transaksi penjualan, rincian, dan pembayarannya (tunai, QRIS,
--      transfer, debit, BPJS, asuransi; boleh dipecah).
--   4. Jurnal berpasangan (double-entry) yang DITULIS OTOMATIS oleh server
--      setiap ada penjualan, pembatalan, pengeluaran, pembelian stok, setoran
--      modal, dan pencairan klaim. Neraca dan laba rugi tinggal menjumlahkan
--      jurnal ini, jadi selalu seimbang.
--
-- Hak akses:
--   kasir / apotek  : kasir, riwayat transaksi, laporan harian, catat
--                     pengeluaran kas kecil, setor tunai ke bank.
--   superadmin      : (manajemen) + katalog & harga, pembelian stok, bayar
--                     hutang supplier, pencairan klaim BPJS/asuransi,
--                     pembatalan transaksi hari mana pun.
--   owner           : + neraca, laba rugi, jurnal, setoran modal & prive.
--
-- Semua penulisan transaksi lewat fungsi (RPC) SECURITY DEFINER, bukan tulis
-- langsung ke tabel -- supaya penjualan, stok, dan jurnalnya tidak mungkin
-- tersimpan sebagian.
--
-- Jalankan sekali di Supabase SQL editor (sesudah supabase-superadmin-staff.sql).
-- Aman diulang. Tidak menghapus data apa pun.
-- Kalau diulang sesudah peran 'manager' ada, jalankan lagi
-- supabase-role-manager.sql setelahnya (berkas itu menimpa daftar peran,
-- is_pos_manager, is_pos_cashier, dan pagar akun di bawah).
-- =============================================================================

-- ---- 1. Peran 'kasir' ------------------------------------------------------
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS full_name text;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('superadmin', 'owner', 'doctor', 'patient', 'pharmacy', 'kasir'));

CREATE OR REPLACE FUNCTION public.pos_my_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT role FROM public.profiles WHERE auth_id = auth.uid() AND coalesce(is_active, true) LIMIT 1
$fn$;

CREATE OR REPLACE FUNCTION public.is_pos_cashier()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT coalesce(public.pos_my_role() IN ('owner','superadmin','pharmacy','kasir'), false)
$fn$;

CREATE OR REPLACE FUNCTION public.is_pos_manager()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT coalesce(public.pos_my_role() IN ('owner','superadmin'), false)
$fn$;

CREATE OR REPLACE FUNCTION public.is_pos_owner()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT coalesce(public.pos_my_role() = 'owner', false)
$fn$;

-- Pagar peran. Tanpa ini, akun staf mana pun (termasuk kasir) bisa mengubah
-- kolom role miliknya sendiri lewat kebijakan "staff_all" di profiles dan
-- naik jadi owner. Hanya owner/superadmin yang boleh memberi atau mengubah
-- peran staf. Pendaftaran pasien (role 'patient') tetap bebas.
CREATE OR REPLACE FUNCTION public.guard_profile_role()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;          -- SQL editor / service role
  IF public.is_pos_manager() THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' AND NEW.role <> 'patient' THEN
    RAISE EXCEPTION 'Hanya Owner/Super Admin yang boleh membuat akun staf';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION 'Hanya Owner/Super Admin yang boleh mengubah peran akun';
  END IF;
  RETURN NEW;
END;
$fn$;
DROP TRIGGER IF EXISTS trg_guard_profile_role ON public.profiles;
CREATE TRIGGER trg_guard_profile_role BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_role();

-- ---- 2. Bagan akun -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pos_accounts (
  code text PRIMARY KEY,
  name text NOT NULL,
  type text NOT NULL CHECK (type IN ('asset','liability','equity','revenue','contra_revenue','cogs','expense')),
  sort int NOT NULL DEFAULT 0
);

INSERT INTO public.pos_accounts (code, name, type, sort) VALUES
  ('1101', 'Kas Tunai', 'asset', 10),
  ('1102', 'Bank (Transfer / QRIS / Debit)', 'asset', 11),
  ('1201', 'Piutang BPJS', 'asset', 20),
  ('1202', 'Piutang Asuransi', 'asset', 21),
  ('1301', 'Persediaan Obat & Vaksin', 'asset', 30),
  ('2101', 'Hutang Usaha (Supplier)', 'liability', 40),
  ('3101', 'Modal Pemilik', 'equity', 50),
  ('3301', 'Prive (Penarikan Pemilik)', 'equity', 52),
  ('4101', 'Penjualan Obat', 'revenue', 60),
  ('4102', 'Penjualan Vaksin', 'revenue', 61),
  ('4103', 'Pendapatan Jasa Medis & Tindakan', 'revenue', 62),
  ('4104', 'Pendapatan Administrasi', 'revenue', 63),
  ('4105', 'Pendapatan Lain-lain', 'revenue', 64),
  ('4901', 'Diskon Penjualan', 'contra_revenue', 69),
  ('5101', 'Harga Pokok Penjualan (HPP)', 'cogs', 70),
  ('6101', 'Beban Gaji & Honor Staf', 'expense', 80),
  ('6102', 'Beban Jasa Dokter', 'expense', 81),
  ('6103', 'Beban Sewa', 'expense', 82),
  ('6104', 'Beban Listrik, Air & Internet', 'expense', 83),
  ('6105', 'Beban BMHP & Perlengkapan', 'expense', 84),
  ('6106', 'Beban Pemasaran', 'expense', 85),
  ('6107', 'Selisih Klaim BPJS / Asuransi', 'expense', 86),
  ('6108', 'Selisih Stok Opname', 'expense', 87),
  ('6199', 'Beban Lain-lain', 'expense', 99)
ON CONFLICT (code) DO NOTHING;

-- ---- 3. Katalog --------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pos_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL DEFAULT 'obat'
    CHECK (kind IN ('obat','vaksin','tindakan','jasa_dokter','admin','lainnya')),
  name text NOT NULL,
  sku text,
  unit text NOT NULL DEFAULT 'pcs',
  price numeric(14,2) NOT NULL DEFAULT 0,          -- harga jual (barang saja)
  service_price numeric(14,2),                     -- harga bila termasuk tindakan dokter; kosong = tidak ada opsi
  cost numeric(14,2) NOT NULL DEFAULT 0,           -- HPP per satuan (rata-rata tertimbang dari pembelian)
  track_stock boolean NOT NULL DEFAULT false,
  stock_qty numeric(14,2) NOT NULL DEFAULT 0,      -- diubah hanya lewat penjualan, pembelian, dan opname
  min_stock numeric(14,2) NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true
);
CREATE INDEX IF NOT EXISTS idx_pos_items_name ON public.pos_items (lower(name));
COMMENT ON COLUMN public.pos_items.service_price IS
  'Harga bila barang ini sekaligus disuntikkan/dikerjakan dokter (mis. vaksin meningitis + tindakan). Selisihnya dari price dibukukan sebagai Pendapatan Jasa Medis.';

-- ---- 4. Transaksi ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pos_counters (day date PRIMARY KEY, n int NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS public.pos_sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_no text UNIQUE NOT NULL,
  sale_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Jakarta')::date),
  created_at timestamptz NOT NULL DEFAULT now(),
  patient_id uuid,
  customer_name text,
  customer_phone text,
  doctor_id uuid,
  cashier_auth_id uuid,
  cashier_name text,
  gross numeric(14,2) NOT NULL DEFAULT 0,          -- jumlah qty x harga sebelum diskon
  discount numeric(14,2) NOT NULL DEFAULT 0,       -- diskon baris + diskon nota
  total numeric(14,2) NOT NULL DEFAULT 0,
  paid numeric(14,2) NOT NULL DEFAULT 0,
  change_amount numeric(14,2) NOT NULL DEFAULT 0,
  receivable numeric(14,2) NOT NULL DEFAULT 0,     -- bagian yang ditanggung BPJS/asuransi
  cogs numeric(14,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'paid' CHECK (status IN ('paid','void')),
  void_reason text,
  voided_at timestamptz,
  voided_by text,
  notes text
);
CREATE INDEX IF NOT EXISTS idx_pos_sales_date ON public.pos_sales (sale_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pos_sales_patient ON public.pos_sales (patient_id);

CREATE TABLE IF NOT EXISTS public.pos_sale_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id uuid NOT NULL REFERENCES public.pos_sales(id) ON DELETE CASCADE,
  item_id uuid REFERENCES public.pos_items(id) ON DELETE SET NULL,
  kind text NOT NULL,
  name text NOT NULL,
  unit text,
  qty numeric(14,2) NOT NULL,
  price numeric(14,2) NOT NULL,
  base_price numeric(14,2) NOT NULL,               -- harga barangnya saja (tanpa tindakan)
  with_service boolean NOT NULL DEFAULT false,
  cost numeric(14,2) NOT NULL DEFAULT 0,
  discount numeric(14,2) NOT NULL DEFAULT 0,
  line_total numeric(14,2) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pos_sale_items_sale ON public.pos_sale_items (sale_id);

CREATE TABLE IF NOT EXISTS public.pos_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id uuid NOT NULL REFERENCES public.pos_sales(id) ON DELETE CASCADE,
  method text NOT NULL CHECK (method IN ('tunai','qris','transfer','debit','bpjs','asuransi')),
  amount numeric(14,2) NOT NULL,
  reference text,                                  -- no. referensi / no. SEP / no. polis
  insurer text,                                    -- nama asuransi
  settled boolean NOT NULL DEFAULT true,           -- false = piutang BPJS/asuransi belum cair
  settled_at date,
  settled_amount numeric(14,2)
);
CREATE INDEX IF NOT EXISTS idx_pos_payments_sale ON public.pos_payments (sale_id);
CREATE INDEX IF NOT EXISTS idx_pos_payments_open ON public.pos_payments (settled) WHERE NOT settled;

-- Pengeluaran, pembelian stok, setoran, modal, prive.
CREATE TABLE IF NOT EXISTS public.pos_cash_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  entry_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Jakarta')::date),
  kind text NOT NULL CHECK (kind IN ('expense','purchase','deposit','capital','withdraw','pay_debt')),
  account text REFERENCES public.pos_accounts(code),
  method text NOT NULL CHECK (method IN ('tunai','bank','hutang','modal')),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  item_id uuid REFERENCES public.pos_items(id) ON DELETE SET NULL,
  qty numeric(14,2),
  unit_cost numeric(14,2),
  description text,
  created_by uuid,
  created_by_name text
);
CREATE INDEX IF NOT EXISTS idx_pos_cash_entries_date ON public.pos_cash_entries (entry_date DESC);

-- ---- 5. Jurnal ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pos_journal (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  entry_date date NOT NULL,
  source text NOT NULL,       -- sale | void | expense | purchase | deposit | capital | withdraw | pay_debt | settle
  source_id uuid,
  memo text,
  created_by uuid
);
CREATE INDEX IF NOT EXISTS idx_pos_journal_date ON public.pos_journal (entry_date);
CREATE INDEX IF NOT EXISTS idx_pos_journal_source ON public.pos_journal (source, source_id);

CREATE TABLE IF NOT EXISTS public.pos_journal_lines (
  id bigserial PRIMARY KEY,
  journal_id uuid NOT NULL REFERENCES public.pos_journal(id) ON DELETE CASCADE,
  account text NOT NULL REFERENCES public.pos_accounts(code),
  debit numeric(14,2) NOT NULL DEFAULT 0,
  credit numeric(14,2) NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_pos_journal_lines_journal ON public.pos_journal_lines (journal_id);
CREATE INDEX IF NOT EXISTS idx_pos_journal_lines_account ON public.pos_journal_lines (account);

-- ---- 6. Penolong -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pos_today()
RETURNS date LANGUAGE sql STABLE AS $fn$ SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date $fn$;

CREATE OR REPLACE FUNCTION public.pos_uuid(t text)
RETURNS uuid LANGUAGE sql IMMUTABLE AS $fn$
  SELECT CASE WHEN t ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN t::uuid END
$fn$;

CREATE OR REPLACE FUNCTION public.pos_revenue_account(p_kind text)
RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT CASE p_kind
    WHEN 'obat' THEN '4101' WHEN 'vaksin' THEN '4102'
    WHEN 'tindakan' THEN '4103' WHEN 'jasa_dokter' THEN '4103'
    WHEN 'admin' THEN '4104' ELSE '4105' END
$fn$;

CREATE OR REPLACE FUNCTION public.pos_method_account(p_method text)
RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT CASE p_method
    WHEN 'tunai' THEN '1101' WHEN 'qris' THEN '1102' WHEN 'transfer' THEN '1102'
    WHEN 'debit' THEN '1102' WHEN 'bank' THEN '1102'
    WHEN 'bpjs' THEN '1201' WHEN 'asuransi' THEN '1202'
    WHEN 'hutang' THEN '2101' WHEN 'modal' THEN '3101' END
$fn$;

CREATE OR REPLACE FUNCTION public.pos_jl(p_journal uuid, p_account text, p_debit numeric, p_credit numeric)
RETURNS void LANGUAGE sql AS $fn$
  INSERT INTO public.pos_journal_lines (journal_id, account, debit, credit)
  SELECT p_journal, p_account, round(coalesce(p_debit,0),2), round(coalesce(p_credit,0),2)
  WHERE round(coalesce(p_debit,0),2) <> 0 OR round(coalesce(p_credit,0),2) <> 0
$fn$;

-- ---- 7. Penjualan ------------------------------------------------------------
-- pos_checkout dan pos_void_sale yang BERLAKU ada di supabase-pos-persetujuan.sql.
-- Kalau berkas ini dijalankan ulang, jalankan juga supabase-role-manager.sql dan
-- supabase-pos-persetujuan.sql sesudahnya.
-- p = { patient_id, customer_name, customer_phone, doctor_id, discount, notes,
--       items:    [{ item_id, qty, price, with_service, discount } | { name, kind, qty, price, discount }],
--       payments: [{ method, amount, reference, insurer }] }
CREATE OR REPLACE FUNCTION public.pos_checkout(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_today date := public.pos_today();
  v_sale uuid := gen_random_uuid();
  v_journal uuid := gen_random_uuid();
  v_n int; v_no text;
  v_line jsonb; v_pay jsonb; v_item public.pos_items%ROWTYPE;
  v_item_id uuid; v_kind text; v_name text; v_unit text; v_with boolean;
  v_qty numeric; v_price numeric; v_base numeric; v_cost numeric; v_disc numeric; v_lg numeric;
  v_gross numeric := 0; v_ldisc numeric := 0; v_sdisc numeric; v_total numeric;
  v_paid numeric := 0; v_cash numeric := 0; v_recv numeric := 0; v_change numeric; v_hpp numeric := 0;
  v_rev jsonb := '{}'::jsonb; v_acc text; v_amt numeric; v_method text;
  v_debits jsonb := '{}'::jsonb;
  v_cashier text;
  r record;
BEGIN
  IF NOT public.is_pos_cashier() THEN RAISE EXCEPTION 'Akun ini tidak punya akses kasir'; END IF;
  IF jsonb_typeof(p->'items') <> 'array' OR jsonb_array_length(p->'items') = 0 THEN
    RAISE EXCEPTION 'Keranjang masih kosong';
  END IF;

  SELECT coalesce(nullif(full_name,''), email) INTO v_cashier FROM public.profiles WHERE auth_id = auth.uid() LIMIT 1;

  INSERT INTO public.pos_counters (day, n) VALUES (v_today, 1)
    ON CONFLICT (day) DO UPDATE SET n = public.pos_counters.n + 1 RETURNING n INTO v_n;
  v_no := 'INV-' || to_char(v_today, 'YYMMDD') || '-' || lpad(v_n::text, 4, '0');

  INSERT INTO public.pos_sales (id, sale_no, sale_date, patient_id, customer_name, customer_phone, doctor_id,
                                cashier_auth_id, cashier_name, notes)
  VALUES (v_sale, v_no, v_today, public.pos_uuid(p->>'patient_id'), nullif(trim(p->>'customer_name'),''),
          nullif(trim(p->>'customer_phone'),''), public.pos_uuid(p->>'doctor_id'), auth.uid(), v_cashier,
          nullif(trim(p->>'notes'),''));

  FOR v_line IN SELECT * FROM jsonb_array_elements(p->'items') LOOP
    v_qty := coalesce(nullif(v_line->>'qty','')::numeric, 0);
    IF v_qty <= 0 THEN RAISE EXCEPTION 'Jumlah tiap barang harus lebih dari 0'; END IF;
    v_with := coalesce((v_line->>'with_service')::boolean, false);
    v_disc := greatest(coalesce(nullif(v_line->>'discount','')::numeric, 0), 0);
    v_item_id := public.pos_uuid(v_line->>'item_id');

    IF v_item_id IS NOT NULL THEN
      SELECT * INTO v_item FROM public.pos_items WHERE id = v_item_id FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Barang tidak ditemukan di katalog'; END IF;
      v_kind := v_item.kind; v_name := v_item.name; v_unit := v_item.unit; v_cost := coalesce(v_item.cost, 0);
      IF v_with AND v_item.service_price IS NULL THEN v_with := false; END IF;
      v_base := v_item.price;
      v_price := coalesce(nullif(v_line->>'price','')::numeric,
                          CASE WHEN v_with THEN v_item.service_price ELSE v_item.price END);
      IF v_item.track_stock THEN
        UPDATE public.pos_items SET stock_qty = stock_qty - v_qty, updated_at = now() WHERE id = v_item_id;
      END IF;
    ELSE
      v_kind := coalesce(nullif(v_line->>'kind',''), 'lainnya');
      IF v_kind NOT IN ('obat','vaksin','tindakan','jasa_dokter','admin','lainnya') THEN v_kind := 'lainnya'; END IF;
      v_name := coalesce(nullif(trim(v_line->>'name'),''), 'Item lain');
      v_unit := 'x'; v_cost := 0; v_with := false;
      v_price := coalesce(nullif(v_line->>'price','')::numeric, 0); v_base := v_price;
    END IF;
    IF v_price < 0 THEN RAISE EXCEPTION 'Harga % tidak boleh negatif', v_name; END IF;

    v_lg := round(v_qty * v_price, 2);
    v_disc := least(v_disc, v_lg);
    v_gross := v_gross + v_lg; v_ldisc := v_ldisc + v_disc;
    v_hpp := v_hpp + round(v_qty * v_cost, 2);

    -- Pendapatan: bagian barang ke akun jenisnya, bagian tindakan ke Jasa Medis.
    IF v_with AND v_price > v_base THEN
      v_acc := public.pos_revenue_account(v_kind);
      v_rev := jsonb_set(v_rev, ARRAY[v_acc], to_jsonb(coalesce((v_rev->>v_acc)::numeric,0) + round(v_qty*v_base,2)));
      v_rev := jsonb_set(v_rev, ARRAY['4103'], to_jsonb(coalesce((v_rev->>'4103')::numeric,0) + v_lg - round(v_qty*v_base,2)));
    ELSE
      v_acc := public.pos_revenue_account(v_kind);
      v_rev := jsonb_set(v_rev, ARRAY[v_acc], to_jsonb(coalesce((v_rev->>v_acc)::numeric,0) + v_lg));
    END IF;

    INSERT INTO public.pos_sale_items (sale_id, item_id, kind, name, unit, qty, price, base_price, with_service, cost, discount, line_total)
    VALUES (v_sale, v_item_id, v_kind, v_name, v_unit, v_qty, v_price, v_base, v_with, v_cost, v_disc, v_lg - v_disc);
  END LOOP;

  v_sdisc := least(greatest(coalesce(nullif(p->>'discount','')::numeric, 0), 0), v_gross - v_ldisc);
  v_total := v_gross - v_ldisc - v_sdisc;

  IF jsonb_typeof(p->'payments') = 'array' THEN
    FOR v_pay IN SELECT * FROM jsonb_array_elements(p->'payments') LOOP
      v_method := v_pay->>'method';
      v_amt := round(coalesce(nullif(v_pay->>'amount','')::numeric, 0), 2);
      IF v_amt <= 0 THEN CONTINUE; END IF;
      IF v_method NOT IN ('tunai','qris','transfer','debit','bpjs','asuransi') THEN
        RAISE EXCEPTION 'Metode bayar tidak dikenal: %', v_method;
      END IF;
      v_paid := v_paid + v_amt;
      IF v_method = 'tunai' THEN v_cash := v_cash + v_amt; END IF;
      IF v_method IN ('bpjs','asuransi') THEN v_recv := v_recv + v_amt; END IF;
      INSERT INTO public.pos_payments (sale_id, method, amount, reference, insurer, settled)
      VALUES (v_sale, v_method, v_amt, nullif(trim(v_pay->>'reference'),''), nullif(trim(v_pay->>'insurer'),''),
              v_method NOT IN ('bpjs','asuransi'));
      v_acc := public.pos_method_account(v_method);
      v_debits := jsonb_set(v_debits, ARRAY[v_acc], to_jsonb(coalesce((v_debits->>v_acc)::numeric,0) + v_amt));
    END LOOP;
  END IF;

  IF v_paid < v_total THEN
    RAISE EXCEPTION 'Pembayaran kurang Rp %', to_char(v_total - v_paid, 'FM999G999G999G990');
  END IF;
  v_change := v_paid - v_total;
  IF v_change > v_cash THEN
    RAISE EXCEPTION 'Pembayaran non-tunai melebihi total. Kembalian hanya bisa dari uang tunai.';
  END IF;
  IF v_change > 0 THEN
    v_debits := jsonb_set(v_debits, ARRAY['1101'], to_jsonb((v_debits->>'1101')::numeric - v_change));
  END IF;

  UPDATE public.pos_sales
     SET gross = v_gross, discount = v_ldisc + v_sdisc, total = v_total, paid = v_paid,
         change_amount = v_change, receivable = v_recv, cogs = v_hpp
   WHERE id = v_sale;

  -- Jurnal otomatis.
  INSERT INTO public.pos_journal (id, entry_date, source, source_id, memo, created_by)
  VALUES (v_journal, v_today, 'sale', v_sale, 'Penjualan ' || v_no, auth.uid());
  FOR r IN SELECT key, value::numeric AS amt FROM jsonb_each_text(v_debits) LOOP
    PERFORM public.pos_jl(v_journal, r.key, r.amt, 0);
  END LOOP;
  PERFORM public.pos_jl(v_journal, '4901', v_ldisc + v_sdisc, 0);
  FOR r IN SELECT key, value::numeric AS amt FROM jsonb_each_text(v_rev) LOOP
    PERFORM public.pos_jl(v_journal, r.key, 0, r.amt);
  END LOOP;
  PERFORM public.pos_jl(v_journal, '5101', v_hpp, 0);
  PERFORM public.pos_jl(v_journal, '1301', 0, v_hpp);

  RETURN jsonb_build_object('id', v_sale, 'sale_no', v_no, 'total', v_total, 'paid', v_paid, 'change', v_change);
END;
$fn$;

-- ---- 8. Pembatalan -----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pos_void_sale(p_id uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  s public.pos_sales%ROWTYPE; v_journal uuid := gen_random_uuid(); v_who text;
BEGIN
  SELECT * INTO s FROM public.pos_sales WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Transaksi tidak ditemukan'; END IF;
  IF s.status = 'void' THEN RAISE EXCEPTION 'Transaksi ini sudah dibatalkan'; END IF;
  IF coalesce(trim(p_reason),'') = '' THEN RAISE EXCEPTION 'Tulis alasan pembatalan'; END IF;
  -- Kasir hanya boleh membatalkan transaksinya sendiri pada hari yang sama.
  IF NOT (public.is_pos_manager()
          OR (public.is_pos_cashier() AND s.sale_date = public.pos_today() AND s.cashier_auth_id = auth.uid())) THEN
    RAISE EXCEPTION 'Pembatalan transaksi hari sebelumnya atau milik kasir lain hanya bisa oleh manajemen';
  END IF;
  IF EXISTS (SELECT 1 FROM public.pos_payments WHERE sale_id = p_id AND method IN ('bpjs','asuransi') AND settled) THEN
    RAISE EXCEPTION 'Klaim transaksi ini sudah dicairkan, tidak bisa dibatalkan';
  END IF;

  UPDATE public.pos_items i SET stock_qty = i.stock_qty + x.qty, updated_at = now()
    FROM (SELECT item_id, sum(qty) qty FROM public.pos_sale_items WHERE sale_id = p_id AND item_id IS NOT NULL GROUP BY item_id) x
   WHERE i.id = x.item_id AND i.track_stock;

  SELECT coalesce(nullif(full_name,''), email) INTO v_who FROM public.profiles WHERE auth_id = auth.uid() LIMIT 1;

  INSERT INTO public.pos_journal (id, entry_date, source, source_id, memo, created_by)
  VALUES (v_journal, public.pos_today(), 'void', p_id, 'Batal ' || s.sale_no || ': ' || p_reason, auth.uid());
  INSERT INTO public.pos_journal_lines (journal_id, account, debit, credit)
  SELECT v_journal, l.account, l.credit, l.debit
    FROM public.pos_journal_lines l JOIN public.pos_journal j ON j.id = l.journal_id
   WHERE j.source = 'sale' AND j.source_id = p_id;

  UPDATE public.pos_sales SET status = 'void', void_reason = p_reason, voided_at = now(), voided_by = v_who WHERE id = p_id;
  UPDATE public.pos_payments SET settled = true WHERE sale_id = p_id AND NOT settled;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

-- ---- 9. Kas keluar/masuk non-penjualan --------------------------------------
-- p = { kind, entry_date, account, method, amount, item_id, qty, unit_cost, description }
-- Versi terbaru fungsi ini ada di supabase-apoteker.sql.
CREATE OR REPLACE FUNCTION public.pos_cash_entry(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_kind text := p->>'kind';
  v_method text := coalesce(nullif(p->>'method',''), 'tunai');
  v_date date := coalesce(nullif(p->>'entry_date','')::date, public.pos_today());
  v_amt numeric := round(coalesce(nullif(p->>'amount','')::numeric, 0), 2);
  v_acc text := nullif(p->>'account','');
  v_item public.pos_items%ROWTYPE; v_qty numeric; v_uc numeric;
  v_id uuid := gen_random_uuid(); v_journal uuid := gen_random_uuid();
  v_desc text := nullif(trim(p->>'description'),''); v_who text; v_src text;
BEGIN
  IF NOT public.is_pos_cashier() THEN RAISE EXCEPTION 'Akun ini tidak punya akses kasir'; END IF;
  IF v_kind NOT IN ('expense','purchase','deposit','capital','withdraw','pay_debt') THEN RAISE EXCEPTION 'Jenis catatan tidak dikenal'; END IF;
  IF v_kind IN ('purchase','pay_debt') AND NOT public.is_pos_manager() THEN RAISE EXCEPTION 'Hanya manajemen yang boleh mencatat ini'; END IF;
  IF v_kind IN ('capital','withdraw') AND NOT public.is_pos_owner() THEN RAISE EXCEPTION 'Hanya Owner yang boleh mencatat modal/prive'; END IF;
  IF v_kind = 'expense' AND v_method <> 'tunai' AND NOT public.is_pos_manager() THEN RAISE EXCEPTION 'Kasir hanya boleh mencatat pengeluaran dari kas tunai'; END IF;
  IF v_date <> public.pos_today() AND NOT public.is_pos_manager() THEN RAISE EXCEPTION 'Kasir hanya boleh mencatat untuk hari ini'; END IF;
  IF v_method NOT IN ('tunai','bank','hutang','modal') THEN RAISE EXCEPTION 'Sumber dana tidak dikenal'; END IF;
  IF v_method = 'hutang' AND v_kind NOT IN ('expense','purchase') THEN RAISE EXCEPTION 'Hutang hanya untuk pengeluaran/pembelian'; END IF;
  IF v_method = 'modal' AND v_kind <> 'purchase' THEN RAISE EXCEPTION 'Sumber "modal" hanya untuk stok awal'; END IF;

  IF v_kind = 'purchase' THEN
    SELECT * INTO v_item FROM public.pos_items WHERE id = public.pos_uuid(p->>'item_id') FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Pilih barang yang dibeli'; END IF;
    v_qty := coalesce(nullif(p->>'qty','')::numeric, 0);
    IF v_qty <= 0 THEN RAISE EXCEPTION 'Jumlah beli harus lebih dari 0'; END IF;
    IF v_amt <= 0 THEN v_amt := round(v_qty * coalesce(nullif(p->>'unit_cost','')::numeric,0), 2); END IF;
    v_uc := v_amt / v_qty;
    -- HPP rata-rata tertimbang.
    UPDATE public.pos_items
       SET cost = CASE WHEN stock_qty > 0 THEN round((stock_qty*cost + v_amt) / (stock_qty + v_qty), 2) ELSE round(v_uc, 2) END,
           stock_qty = stock_qty + v_qty, track_stock = true, updated_at = now()
     WHERE id = v_item.id;
    v_desc := coalesce(v_desc, 'Beli ' || v_item.name || ' ' || v_qty || ' ' || v_item.unit);
  END IF;
  IF v_amt <= 0 THEN RAISE EXCEPTION 'Nominal harus lebih dari 0'; END IF;

  IF v_kind = 'expense' THEN
    IF v_acc IS NULL OR NOT EXISTS (SELECT 1 FROM public.pos_accounts WHERE code = v_acc AND type = 'expense') THEN
      RAISE EXCEPTION 'Pilih jenis beban';
    END IF;
  ELSE v_acc := NULL;
  END IF;

  SELECT coalesce(nullif(full_name,''), email) INTO v_who FROM public.profiles WHERE auth_id = auth.uid() LIMIT 1;
  INSERT INTO public.pos_cash_entries (id, entry_date, kind, account, method, amount, item_id, qty, unit_cost, description, created_by, created_by_name)
  VALUES (v_id, v_date, v_kind, v_acc, v_method, v_amt, v_item.id, v_qty, v_uc, v_desc, auth.uid(), v_who);

  INSERT INTO public.pos_journal (id, entry_date, source, source_id, memo, created_by)
  VALUES (v_journal, v_date, v_kind, v_id, v_desc, auth.uid());
  v_src := public.pos_method_account(v_method);
  IF v_kind = 'expense' THEN
    PERFORM public.pos_jl(v_journal, v_acc, v_amt, 0);   PERFORM public.pos_jl(v_journal, v_src, 0, v_amt);
  ELSIF v_kind = 'purchase' THEN
    PERFORM public.pos_jl(v_journal, '1301', v_amt, 0);  PERFORM public.pos_jl(v_journal, v_src, 0, v_amt);
  ELSIF v_kind = 'deposit' THEN                           -- setor tunai ke bank
    PERFORM public.pos_jl(v_journal, '1102', v_amt, 0);  PERFORM public.pos_jl(v_journal, '1101', 0, v_amt);
  ELSIF v_kind = 'capital' THEN
    PERFORM public.pos_jl(v_journal, v_src, v_amt, 0);   PERFORM public.pos_jl(v_journal, '3101', 0, v_amt);
  ELSIF v_kind = 'withdraw' THEN
    PERFORM public.pos_jl(v_journal, '3301', v_amt, 0);  PERFORM public.pos_jl(v_journal, v_src, 0, v_amt);
  ELSIF v_kind = 'pay_debt' THEN
    PERFORM public.pos_jl(v_journal, '2101', v_amt, 0);  PERFORM public.pos_jl(v_journal, v_src, 0, v_amt);
  END IF;
  RETURN jsonb_build_object('id', v_id);
END;
$fn$;

-- ---- 9b. Stok opname / penyesuaian ----------------------------------------
-- Menyamakan stok di aplikasi dengan hitungan fisik. Selisihnya x HPP
-- dibukukan ke Selisih Stok Opname, jadi nilai persediaan di neraca ikut benar.
CREATE OR REPLACE FUNCTION public.pos_stock_adjust(p_item_id uuid, p_actual numeric, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_item public.pos_items%ROWTYPE; v_diff numeric; v_val numeric; v_journal uuid := gen_random_uuid();
BEGIN
  IF NOT public.is_pos_manager() THEN RAISE EXCEPTION 'Hanya manajemen yang boleh menyesuaikan stok'; END IF;
  IF p_actual IS NULL OR p_actual < 0 THEN RAISE EXCEPTION 'Isi jumlah stok fisik'; END IF;
  SELECT * INTO v_item FROM public.pos_items WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Barang tidak ditemukan'; END IF;
  v_diff := p_actual - v_item.stock_qty;
  IF v_diff = 0 THEN RETURN jsonb_build_object('ok', true, 'diff', 0); END IF;
  v_val := round(abs(v_diff) * v_item.cost, 2);
  UPDATE public.pos_items SET stock_qty = p_actual, track_stock = true, updated_at = now() WHERE id = p_item_id;
  INSERT INTO public.pos_journal (id, entry_date, source, source_id, memo, created_by)
  VALUES (v_journal, public.pos_today(), 'adjust', p_item_id,
          'Opname ' || v_item.name || ': ' || v_item.stock_qty || ' -> ' || p_actual || coalesce(' (' || nullif(trim(p_reason),'') || ')', ''), auth.uid());
  IF v_diff < 0 THEN
    PERFORM public.pos_jl(v_journal, '6108', v_val, 0); PERFORM public.pos_jl(v_journal, '1301', 0, v_val);
  ELSE
    PERFORM public.pos_jl(v_journal, '1301', v_val, 0); PERFORM public.pos_jl(v_journal, '6108', 0, v_val);
  END IF;
  RETURN jsonb_build_object('ok', true, 'diff', v_diff);
END;
$fn$;

-- ---- 10. Pencairan klaim BPJS / asuransi ------------------------------------
CREATE OR REPLACE FUNCTION public.pos_settle_receivable(p_payment_id uuid, p_received numeric, p_method text DEFAULT 'bank', p_date date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  pay public.pos_payments%ROWTYPE; s public.pos_sales%ROWTYPE;
  v_journal uuid := gen_random_uuid(); v_date date := coalesce(p_date, public.pos_today());
  v_recv numeric := round(coalesce(p_received, 0), 2);
BEGIN
  IF NOT public.is_pos_manager() THEN RAISE EXCEPTION 'Hanya manajemen yang boleh mencairkan klaim'; END IF;
  SELECT * INTO pay FROM public.pos_payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND OR pay.method NOT IN ('bpjs','asuransi') THEN RAISE EXCEPTION 'Piutang tidak ditemukan'; END IF;
  IF pay.settled THEN RAISE EXCEPTION 'Piutang ini sudah dicairkan'; END IF;
  SELECT * INTO s FROM public.pos_sales WHERE id = pay.sale_id;
  IF s.status = 'void' THEN RAISE EXCEPTION 'Transaksinya sudah dibatalkan'; END IF;
  IF v_recv < 0 THEN RAISE EXCEPTION 'Nominal cair tidak boleh negatif'; END IF;
  IF p_method NOT IN ('bank','tunai') THEN RAISE EXCEPTION 'Dana cair masuk ke bank atau tunai'; END IF;

  INSERT INTO public.pos_journal (id, entry_date, source, source_id, memo, created_by)
  VALUES (v_journal, v_date, 'settle', pay.id, 'Pencairan ' || upper(pay.method) || ' ' || s.sale_no, auth.uid());
  PERFORM public.pos_jl(v_journal, public.pos_method_account(p_method), v_recv, 0);
  IF v_recv < pay.amount THEN PERFORM public.pos_jl(v_journal, '6107', pay.amount - v_recv, 0); END IF;
  IF v_recv > pay.amount THEN PERFORM public.pos_jl(v_journal, '4105', 0, v_recv - pay.amount); END IF;
  PERFORM public.pos_jl(v_journal, public.pos_method_account(pay.method), 0, pay.amount);

  UPDATE public.pos_payments SET settled = true, settled_at = v_date, settled_amount = v_recv WHERE id = pay.id;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

-- ---- 11. Laporan keuangan (Owner) -------------------------------------------
-- Laba rugi periode: amount positif = menambah laba untuk pendapatan,
-- positif = beban untuk HPP/beban/diskon.
CREATE OR REPLACE FUNCTION public.pos_report_pl(p_from date, p_to date)
RETURNS TABLE (code text, name text, type text, amount numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF NOT public.is_pos_owner() THEN RAISE EXCEPTION 'Laporan keuangan hanya untuk Owner'; END IF;
  RETURN QUERY
  SELECT a.code, a.name, a.type,
         coalesce(sum(CASE WHEN a.type = 'revenue' THEN l.credit - l.debit ELSE l.debit - l.credit END), 0)::numeric
    FROM public.pos_accounts a
    LEFT JOIN (public.pos_journal_lines l JOIN public.pos_journal j ON j.id = l.journal_id AND j.entry_date BETWEEN p_from AND p_to)
      ON l.account = a.code
   WHERE a.type IN ('revenue','contra_revenue','cogs','expense')
   GROUP BY a.code, a.name, a.type, a.sort
   ORDER BY a.sort;
END;
$fn$;

-- Neraca per tanggal: saldo kumulatif tiap akun sampai tanggal itu.
-- balance positif = sisi normal akunnya (debit untuk aset/beban, kredit untuk
-- kewajiban/ekuitas/pendapatan). Laba berjalan dihitung di aplikasi dari akun
-- pendapatan dan beban, sehingga Aset = Kewajiban + Ekuitas.
CREATE OR REPLACE FUNCTION public.pos_report_balance(p_as_of date)
RETURNS TABLE (code text, name text, type text, balance numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF NOT public.is_pos_owner() THEN RAISE EXCEPTION 'Laporan keuangan hanya untuk Owner'; END IF;
  RETURN QUERY
  SELECT a.code, a.name, a.type,
         coalesce(sum(CASE WHEN a.type IN ('asset','contra_revenue','cogs','expense')
                           THEN l.debit - l.credit ELSE l.credit - l.debit END), 0)::numeric
    FROM public.pos_accounts a
    LEFT JOIN (public.pos_journal_lines l JOIN public.pos_journal j ON j.id = l.journal_id AND j.entry_date <= p_as_of)
      ON l.account = a.code
   GROUP BY a.code, a.name, a.type, a.sort
   ORDER BY a.sort;
END;
$fn$;

-- ---- 12. RLS ----------------------------------------------------------------
ALTER TABLE public.pos_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pos_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pos_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pos_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pos_sale_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pos_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pos_cash_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pos_journal ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pos_journal_lines ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pos_baca" ON public.pos_accounts;
CREATE POLICY "pos_baca" ON public.pos_accounts FOR SELECT TO authenticated USING (public.is_pos_cashier());

DROP POLICY IF EXISTS "pos_baca" ON public.pos_items;
CREATE POLICY "pos_baca" ON public.pos_items FOR SELECT TO authenticated USING (public.is_pos_cashier());
DROP POLICY IF EXISTS "pos_kelola" ON public.pos_items;
CREATE POLICY "pos_kelola" ON public.pos_items FOR INSERT TO authenticated WITH CHECK (public.is_pos_manager());
DROP POLICY IF EXISTS "pos_ubah" ON public.pos_items;
CREATE POLICY "pos_ubah" ON public.pos_items FOR UPDATE TO authenticated USING (public.is_pos_manager()) WITH CHECK (public.is_pos_manager());

DROP POLICY IF EXISTS "pos_baca" ON public.pos_sales;
CREATE POLICY "pos_baca" ON public.pos_sales FOR SELECT TO authenticated USING (public.is_pos_cashier());
DROP POLICY IF EXISTS "pos_baca" ON public.pos_sale_items;
CREATE POLICY "pos_baca" ON public.pos_sale_items FOR SELECT TO authenticated USING (public.is_pos_cashier());
DROP POLICY IF EXISTS "pos_baca" ON public.pos_payments;
CREATE POLICY "pos_baca" ON public.pos_payments FOR SELECT TO authenticated USING (public.is_pos_cashier());
DROP POLICY IF EXISTS "pos_baca" ON public.pos_cash_entries;
CREATE POLICY "pos_baca" ON public.pos_cash_entries FOR SELECT TO authenticated USING (public.is_pos_cashier());

DROP POLICY IF EXISTS "pos_owner_baca" ON public.pos_journal;
CREATE POLICY "pos_owner_baca" ON public.pos_journal FOR SELECT TO authenticated USING (public.is_pos_owner());
DROP POLICY IF EXISTS "pos_owner_baca" ON public.pos_journal_lines;
CREATE POLICY "pos_owner_baca" ON public.pos_journal_lines FOR SELECT TO authenticated USING (public.is_pos_owner());
-- pos_counters: tanpa kebijakan = tertutup; hanya disentuh pos_checkout.

REVOKE ALL ON FUNCTION public.pos_jl(uuid, text, numeric, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_checkout(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pos_void_sale(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pos_cash_entry(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pos_stock_adjust(uuid, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pos_settle_receivable(uuid, numeric, text, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pos_report_pl(date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pos_report_balance(date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pos_my_role() TO authenticated;

-- ---- Pemeriksa --------------------------------------------------------------
SELECT 'tabel' AS bagian, t AS yang_diperiksa,
       CASE WHEN to_regclass('public.' || t) IS NOT NULL THEN 'OK' ELSE 'BELUM' END AS keadaan
  FROM unnest(ARRAY['pos_accounts','pos_items','pos_sales','pos_sale_items','pos_payments','pos_cash_entries','pos_journal','pos_journal_lines']) t
UNION ALL
SELECT 'fungsi', f, CASE WHEN EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname=f) THEN 'OK' ELSE 'BELUM' END
  FROM unnest(ARRAY['pos_checkout','pos_void_sale','pos_cash_entry','pos_settle_receivable','pos_stock_adjust','pos_report_pl','pos_report_balance']) f
UNION ALL
SELECT 'peran', 'kasir di profiles_role_check',
       CASE WHEN pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname='profiles_role_check')) LIKE '%kasir%' THEN 'OK' ELSE 'BELUM' END
ORDER BY 1, 2;
