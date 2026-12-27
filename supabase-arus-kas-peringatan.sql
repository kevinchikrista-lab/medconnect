-- =============================================================================
-- ARUS KAS, PUSAT PERINGATAN, ASET TETAP, PINJAMAN, DAN KOREKSI CATATAN KAS
--
-- Isi berkas ini:
--   1. pos_report_cashflow: arus kas metode langsung, dihitung dari jurnal yang
--      sama dengan neraca. Kas awal + masuk - keluar selalu = kas di neraca.
--   2. Alat klinik (aset tetap) dengan penyusutan bulanan, dan pinjaman.
--   3. pos_cash_void: owner membatalkan catatan kas yang salah. Barisnya tidak
--      dihapus; jurnalnya dibalik pada tanggal yang sama.
--   4. pos_alerts: semua peringatan usaha dalam satu panggilan, disaring menurut
--      peran. Hanya membaca.
--
-- Jalankan sekali di Supabase SQL editor, SESUDAH supabase-alur-kunjungan.sql.
-- Aman diulang. Tidak mengubah atau menghapus data yang sudah ada, dan tidak
-- mengganti fungsi yang sudah ada.
-- =============================================================================
BEGIN;

DO $do$ BEGIN
  IF to_regclass('public.visit_charges') IS NULL OR to_regclass('public.pos_purchase_requests') IS NULL THEN
    RAISE EXCEPTION 'Jalankan supabase-apoteker.sql dan supabase-alur-kunjungan.sql lebih dulu';
  END IF;
END $do$;

INSERT INTO public.pos_accounts (code, name, type, sort) VALUES
  ('1501', 'Alat & Inventaris Klinik', 'asset', 35),
  ('1591', 'Akumulasi Penyusutan', 'asset', 36),        -- bersaldo minus
  ('2301', 'Pinjaman', 'liability', 45),
  ('6111', 'Beban Penyusutan Alat', 'expense', 90),
  ('6112', 'Beban Bunga Pinjaman', 'expense', 91)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.pos_settings (key, value) VALUES
  ('kas_minimum', 0),          -- kas + bank di bawah angka ini diperingatkan (0 = tidak dipakai)
  ('kas_hari_aman', 14),       -- kas harus cukup untuk pengeluaran sekian hari
  ('stok_hari_aman', 7),       -- stok diperkirakan habis dalam sekian hari
  ('hutang_hari', 30),         -- tempo hutang supplier
  ('piutang_hari', 30),        -- klaim BPJS/asuransi yang lebih lama dari ini
  ('tagihan_hari', 3),         -- tagihan pasien yang lebih lama dari ini
  ('opname_hari', 30)          -- jarak terjauh antar stok opname
ON CONFLICT (key) DO NOTHING;

-- ---- 1. Arus kas ---------------------------------------------------------------
-- Satu baris per tanggal dan kelompok; tunai/bank = kas masuk (+) atau keluar (-).
-- Setoran tunai ke bank saling meniadakan. Sumber yang belum dikenal tetap
-- muncul sebagai "Lain-lain", supaya laporannya tidak pernah selisih dari neraca.
CREATE OR REPLACE FUNCTION public.pos_cash_moves(p_from date, p_to date)
RETURNS TABLE (entry_date date, section text, label text, sort int, tunai numeric, bank numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  WITH g AS (
    SELECT j.id, j.entry_date AS d, regexp_replace(j.source, '_void$', '') AS src,
           sum(l.debit - l.credit) FILTER (WHERE l.account = '1101') AS t,
           sum(l.debit - l.credit) FILTER (WHERE l.account = '1102') AS b,
           min(l.account) FILTER (WHERE l.account LIKE '6%') AS beban
      FROM public.pos_journal j JOIN public.pos_journal_lines l ON l.journal_id = j.id
     WHERE j.entry_date BETWEEN p_from AND p_to GROUP BY j.id
  )
  SELECT g.d,
         CASE WHEN g.src = 'asset' THEN 'investasi' WHEN g.src IN ('capital','withdraw','loan','loan_pay') THEN 'pendanaan' ELSE 'operasi' END,
         CASE WHEN g.src IN ('sale','void','bill_dp') THEN 'Penerimaan dari pasien'
              WHEN g.src = 'settle' THEN 'Klaim BPJS & asuransi cair'
              WHEN g.src = 'purchase' THEN 'Pembelian obat & vaksin'
              WHEN g.src = 'pay_debt' THEN 'Bayar hutang supplier'
              WHEN g.src IN ('expense','cashback') THEN coalesce((SELECT a.name FROM public.pos_accounts a WHERE a.code = g.beban), 'Beban')
              WHEN g.src = 'cash_diff' THEN 'Selisih kas'
              WHEN g.src = 'asset' THEN 'Pembelian alat klinik'
              WHEN g.src = 'capital' THEN 'Setoran modal'
              WHEN g.src = 'withdraw' THEN 'Prive (ambil pemilik)'
              WHEN g.src = 'loan' THEN 'Pinjaman diterima'
              WHEN g.src = 'loan_pay' THEN 'Cicilan pinjaman & bunga'
              ELSE 'Lain-lain' END,
         CASE WHEN g.src IN ('sale','void','bill_dp') THEN 1 WHEN g.src = 'settle' THEN 2 WHEN g.src = 'purchase' THEN 3 WHEN g.src = 'pay_debt' THEN 4
              WHEN g.src IN ('expense','cashback') THEN 5 WHEN g.src = 'cash_diff' THEN 6 WHEN g.src = 'asset' THEN 7 WHEN g.src = 'capital' THEN 8
              WHEN g.src = 'loan' THEN 9 WHEN g.src = 'loan_pay' THEN 10 WHEN g.src = 'withdraw' THEN 11 ELSE 12 END,
         coalesce(g.t, 0), coalesce(g.b, 0)
    FROM g WHERE g.src <> 'deposit' AND (coalesce(g.t, 0) <> 0 OR coalesce(g.b, 0) <> 0)
$fn$;

CREATE OR REPLACE FUNCTION public.pos_report_cashflow(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v_awal jsonb; v_akhir jsonb; v_rows jsonb; v_bulan jsonb; v_m0 date;
BEGIN
  IF NOT public.is_pos_owner() THEN RAISE EXCEPTION 'Laporan keuangan hanya untuk Owner'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN RAISE EXCEPTION 'Tanggal awal harus sebelum tanggal akhir'; END IF;
  SELECT jsonb_build_object('tunai', coalesce(sum(l.debit - l.credit) FILTER (WHERE l.account = '1101' AND j.entry_date < p_from), 0),
                            'bank',  coalesce(sum(l.debit - l.credit) FILTER (WHERE l.account = '1102' AND j.entry_date < p_from), 0)),
         jsonb_build_object('tunai', coalesce(sum(l.debit - l.credit) FILTER (WHERE l.account = '1101'), 0),
                            'bank',  coalesce(sum(l.debit - l.credit) FILTER (WHERE l.account = '1102'), 0))
    INTO v_awal, v_akhir
    FROM public.pos_journal_lines l JOIN public.pos_journal j ON j.id = l.journal_id
   WHERE l.account IN ('1101','1102') AND j.entry_date <= p_to;

  SELECT coalesce(jsonb_agg(jsonb_build_object('section', x.section, 'label', x.label, 'amount', x.amt) ORDER BY x.s, x.label), '[]') INTO v_rows
    FROM (SELECT m.section, m.label, min(m.sort) AS s, sum(m.tunai + m.bank) AS amt FROM public.pos_cash_moves(p_from, p_to) m GROUP BY m.section, m.label) x
   WHERE x.amt <> 0;

  -- Enam bulan sampai p_to; bulan terakhir hanya sampai tanggal itu.
  v_m0 := (date_trunc('month', p_to) - interval '5 months')::date;
  WITH b AS (SELECT gs::date AS m FROM generate_series(v_m0, p_to, interval '1 month') gs),
  k AS (SELECT date_trunc('month', m.entry_date)::date AS m, m.label, sum(m.tunai + m.bank) AS amt FROM public.pos_cash_moves(v_m0, p_to) m GROUP BY 1, 2),
  p AS (SELECT date_trunc('month', j.entry_date)::date AS m, sum(l.credit - l.debit) AS laba,
               sum(l.credit - l.debit) FILTER (WHERE a.type IN ('revenue','contra_revenue')) AS omzet
          FROM public.pos_journal j JOIN public.pos_journal_lines l ON l.journal_id = j.id JOIN public.pos_accounts a ON a.code = l.account
         WHERE j.entry_date BETWEEN v_m0 AND p_to AND a.type IN ('revenue','contra_revenue','cogs','expense') GROUP BY 1),
  s AS (SELECT coalesce(sum(l.debit - l.credit), 0) AS awal FROM public.pos_journal_lines l JOIN public.pos_journal j ON j.id = l.journal_id
         WHERE l.account IN ('1101','1102') AND j.entry_date < v_m0),
  r AS (SELECT b.m, coalesce((SELECT sum(amt) FROM k WHERE k.m = b.m AND amt > 0), 0) AS masuk, coalesce(-(SELECT sum(amt) FROM k WHERE k.m = b.m AND amt < 0), 0) AS keluar,
               coalesce(p.omzet, 0) AS omzet, coalesce(p.laba, 0) AS laba FROM b LEFT JOIN p ON p.m = b.m)
  SELECT jsonb_agg(jsonb_build_object('month', to_char(r.m, 'YYYY-MM'), 'omzet', r.omzet, 'laba', r.laba, 'masuk', r.masuk, 'keluar', r.keluar,
           'saldo', (SELECT awal FROM s) + (SELECT sum(q.masuk - q.keluar) FROM r q WHERE q.m <= r.m)) ORDER BY r.m) INTO v_bulan FROM r;
  RETURN jsonb_build_object('awal', v_awal, 'akhir', v_akhir, 'rows', v_rows, 'bulan', v_bulan);
END;
$fn$;

-- ---- 2. Alat klinik dan pinjaman --------------------------------------------------
ALTER TABLE public.pos_cash_entries DROP CONSTRAINT IF EXISTS pos_cash_entries_kind_check;
ALTER TABLE public.pos_cash_entries ADD CONSTRAINT pos_cash_entries_kind_check
  CHECK (kind IN ('expense','purchase','deposit','capital','withdraw','pay_debt','asset','loan','loan_pay'));
ALTER TABLE public.pos_cash_entries ADD COLUMN IF NOT EXISTS interest numeric(14,2);
ALTER TABLE public.pos_cash_entries ADD COLUMN IF NOT EXISTS voided_at timestamptz;
ALTER TABLE public.pos_cash_entries ADD COLUMN IF NOT EXISTS void_reason text;
ALTER TABLE public.pos_cash_entries ADD COLUMN IF NOT EXISTS voided_by_name text;

CREATE TABLE IF NOT EXISTS public.pos_assets (
  id uuid PRIMARY KEY REFERENCES public.pos_cash_entries(id),
  name text NOT NULL,
  start_date date NOT NULL,
  cost numeric(14,2) NOT NULL CHECK (cost > 0),
  residual numeric(14,2) NOT NULL DEFAULT 0 CHECK (residual >= 0),
  life_months int NOT NULL CHECK (life_months BETWEEN 1 AND 600),
  voided boolean NOT NULL DEFAULT false,
  CHECK (residual < cost)
);
CREATE TABLE IF NOT EXISTS public.pos_asset_depreciation (
  asset_id uuid NOT NULL REFERENCES public.pos_assets(id),
  month date NOT NULL,
  amount numeric(14,2) NOT NULL,
  journal_id uuid NOT NULL REFERENCES public.pos_journal(id),
  PRIMARY KEY (asset_id, month)
);
ALTER TABLE public.pos_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pos_asset_depreciation ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "pos_owner_baca" ON public.pos_assets;
CREATE POLICY "pos_owner_baca" ON public.pos_assets FOR SELECT TO authenticated USING (public.is_pos_owner());
DROP POLICY IF EXISTS "pos_owner_baca" ON public.pos_asset_depreciation;
CREATE POLICY "pos_owner_baca" ON public.pos_asset_depreciation FOR SELECT TO authenticated USING (public.is_pos_owner());

-- p = { kind: asset|loan|loan_pay, entry_date, method, amount, description, life_months, residual, interest }
CREATE OR REPLACE FUNCTION public.pos_finance_entry(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_kind text := p->>'kind'; v_method text := p->>'method'; v_date date := coalesce(nullif(p->>'entry_date','')::date, public.pos_today());
  v_amt numeric := round(coalesce(nullif(p->>'amount','')::numeric, 0), 2); v_int numeric := round(coalesce(nullif(p->>'interest','')::numeric, 0), 2);
  v_desc text := nullif(trim(p->>'description'),''); v_life int := nullif(p->>'life_months','')::int; v_res numeric := round(coalesce(nullif(p->>'residual','')::numeric, 0), 2);
  v_id uuid := gen_random_uuid(); v_j uuid := gen_random_uuid(); v_src text; v_sisa numeric;
BEGIN
  IF NOT public.is_pos_owner() THEN RAISE EXCEPTION 'Hanya Owner yang boleh mencatat alat klinik dan pinjaman'; END IF;
  IF v_kind IS NULL OR v_kind NOT IN ('asset','loan','loan_pay') THEN RAISE EXCEPTION 'Jenis catatan tidak dikenal'; END IF;
  IF v_method IS NULL OR NOT (v_method IN ('tunai','bank') OR (v_kind = 'asset' AND v_method IN ('hutang','modal'))) THEN RAISE EXCEPTION 'Sumber dana tidak dikenal'; END IF;
  IF v_date > public.pos_today() THEN RAISE EXCEPTION 'Tanggal tidak boleh di masa depan'; END IF;
  IF v_amt <= 0 THEN RAISE EXCEPTION 'Nominal harus lebih dari 0'; END IF;
  v_src := public.pos_method_account(v_method);
  IF v_kind = 'asset' THEN
    v_int := 0;
    IF v_desc IS NULL THEN RAISE EXCEPTION 'Isi nama alatnya'; END IF;
    IF v_life IS NULL OR v_life NOT BETWEEN 1 AND 600 THEN RAISE EXCEPTION 'Isi umur pakai dalam bulan (1 sampai 600)'; END IF;
    IF v_res < 0 OR v_res >= v_amt THEN RAISE EXCEPTION 'Nilai sisa harus lebih kecil dari harganya'; END IF;
  ELSIF v_kind = 'loan' THEN
    v_int := 0; v_desc := coalesce(v_desc, 'Pinjaman diterima');
  ELSE
    IF v_int < 0 OR v_int > v_amt THEN RAISE EXCEPTION 'Bunga tidak boleh melebihi jumlah yang dibayar'; END IF;
    PERFORM pg_advisory_xact_lock(hashtext('pos_loan'));
    SELECT coalesce(sum(credit - debit), 0) INTO v_sisa FROM public.pos_journal_lines WHERE account = '2301';
    IF v_amt - v_int > v_sisa THEN RAISE EXCEPTION 'Pokok yang dibayar melebihi sisa pinjaman Rp %', v_sisa::bigint; END IF;
    v_desc := coalesce(v_desc, 'Cicilan pinjaman');
  END IF;

  INSERT INTO public.pos_cash_entries (id, entry_date, kind, method, amount, interest, description, created_by, created_by_name)
  VALUES (v_id, v_date, v_kind, v_method, v_amt, nullif(v_int, 0), v_desc, auth.uid(), public.pos_my_name());
  INSERT INTO public.pos_journal (id, entry_date, source, source_id, memo, created_by) VALUES (v_j, v_date, v_kind, v_id, v_desc, auth.uid());
  IF v_kind = 'asset' THEN
    PERFORM public.pos_jl(v_j, '1501', v_amt, 0); PERFORM public.pos_jl(v_j, v_src, 0, v_amt);
    INSERT INTO public.pos_assets (id, name, start_date, cost, residual, life_months) VALUES (v_id, v_desc, v_date, v_amt, v_res, v_life);
    PERFORM public.pos_run_depreciation();
  ELSIF v_kind = 'loan' THEN
    PERFORM public.pos_jl(v_j, v_src, v_amt, 0); PERFORM public.pos_jl(v_j, '2301', 0, v_amt);
  ELSE
    PERFORM public.pos_jl(v_j, '2301', v_amt - v_int, 0); PERFORM public.pos_jl(v_j, '6112', v_int, 0); PERFORM public.pos_jl(v_j, v_src, 0, v_amt);
  END IF;
  RETURN jsonb_build_object('id', v_id);
END;
$fn$;

-- Garis lurus, dibukukan di akhir tiap bulan yang sudah lewat, mulai bulan
-- pembeliannya. Dipanggil saat Owner membuka laporan; tidak pernah dobel.
CREATE OR REPLACE FUNCTION public.pos_run_depreciation()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE r record; v_j uuid; n int := 0;
BEGIN
  IF NOT public.is_pos_owner() THEN RAISE EXCEPTION 'Laporan keuangan hanya untuk Owner'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('pos_depreciation'));
  FOR r IN
    SELECT a.id, a.name, s.i, (date_trunc('month', a.start_date) + s.i * interval '1 month')::date AS m,
           CASE WHEN s.i = a.life_months - 1 THEN (a.cost - a.residual) - round((a.cost - a.residual) / a.life_months, 2) * (a.life_months - 1)
                ELSE round((a.cost - a.residual) / a.life_months, 2) END AS amt
      FROM public.pos_assets a CROSS JOIN LATERAL generate_series(0, a.life_months - 1) s(i)
     WHERE NOT a.voided AND date_trunc('month', a.start_date) + (s.i + 1) * interval '1 month' <= public.pos_today()
       AND NOT EXISTS (SELECT 1 FROM public.pos_asset_depreciation d WHERE d.asset_id = a.id AND d.month = (date_trunc('month', a.start_date) + s.i * interval '1 month')::date)
     ORDER BY 4
  LOOP
    v_j := gen_random_uuid();
    INSERT INTO public.pos_journal (id, entry_date, source, source_id, memo, created_by)
    VALUES (v_j, (r.m + interval '1 month' - interval '1 day')::date, 'depreciation', r.id, 'Penyusutan ' || r.name || ' ' || to_char(r.m, 'MM/YYYY'), auth.uid());
    PERFORM public.pos_jl(v_j, '6111', r.amt, 0); PERFORM public.pos_jl(v_j, '1591', 0, r.amt);
    INSERT INTO public.pos_asset_depreciation (asset_id, month, amount, journal_id) VALUES (r.id, r.m, r.amt, v_j);
    n := n + 1;
  END LOOP;
  RETURN jsonb_build_object('count', n);
END;
$fn$;

-- ---- 3. Koreksi ---------------------------------------------------------------
-- Dibalik pada tanggal catatannya, supaya laporan harian dan jurnal hari itu
-- tetap sama. Barisnya tetap ada, bertanda batal.
CREATE OR REPLACE FUNCTION public.pos_cash_void(p_id uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE e public.pos_cash_entries%ROWTYPE; o record; v_j uuid;
BEGIN
  IF NOT public.is_pos_owner() THEN RAISE EXCEPTION 'Hanya Owner yang boleh membatalkan catatan kas'; END IF;
  IF coalesce(trim(p_reason),'') = '' THEN RAISE EXCEPTION 'Tulis alasannya'; END IF;
  SELECT * INTO e FROM public.pos_cash_entries WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Catatan tidak ditemukan'; END IF;
  IF e.voided_at IS NOT NULL THEN RAISE EXCEPTION 'Catatan ini sudah dibatalkan'; END IF;
  IF e.kind = 'purchase' THEN RAISE EXCEPTION 'Pembelian stok diperbaiki lewat Opname di Katalog & Stok'; END IF;
  IF e.account = '6109' THEN RAISE EXCEPTION 'Cashback dibatalkan di Umroh & Haji'; END IF;
  IF e.kind = 'loan' THEN
    PERFORM pg_advisory_xact_lock(hashtext('pos_loan'));
    IF (SELECT coalesce(sum(credit - debit), 0) FROM public.pos_journal_lines WHERE account = '2301') < e.amount THEN
      RAISE EXCEPTION 'Pinjaman ini sudah dicicil. Batalkan dulu cicilannya.';
    END IF;
  END IF;
  IF e.kind = 'asset' THEN
    PERFORM pg_advisory_xact_lock(hashtext('pos_depreciation'));
    UPDATE public.pos_assets SET voided = true WHERE id = p_id;
  END IF;
  FOR o IN SELECT * FROM public.pos_journal WHERE source_id = p_id AND source IN (e.kind, 'depreciation') LOOP
    v_j := gen_random_uuid();
    INSERT INTO public.pos_journal (id, entry_date, source, source_id, memo, created_by)
    VALUES (v_j, o.entry_date, o.source || '_void', p_id, 'Batal ' || coalesce(o.memo, o.source) || ': ' || trim(p_reason), auth.uid());
    INSERT INTO public.pos_journal_lines (journal_id, account, debit, credit) SELECT v_j, account, credit, debit FROM public.pos_journal_lines WHERE journal_id = o.id;
  END LOOP;
  UPDATE public.pos_cash_entries SET voided_at = now(), void_reason = trim(p_reason), voided_by_name = public.pos_my_name() WHERE id = p_id;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

-- Persediaan di neraca bisa bergeser dari stok x HPP: barang dijual sebelum
-- pembeliannya dicatat, HPP diubah di katalog, atau nota lama dibatalkan.
CREATE OR REPLACE FUNCTION public.pos_inventory_gap()
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT round(coalesce((SELECT sum(stock_qty * cost) FROM public.pos_items WHERE track_stock), 0), 2)
       - coalesce((SELECT sum(debit - credit) FROM public.pos_journal_lines WHERE account = '1301'), 0)
$fn$;

CREATE OR REPLACE FUNCTION public.pos_inventory_revalue()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v_gap numeric; v_j uuid := gen_random_uuid();
BEGIN
  IF NOT public.is_pos_owner() THEN RAISE EXCEPTION 'Hanya Owner yang boleh menyamakan nilai persediaan'; END IF;
  -- Penjualan yang sedang berjalan tidak boleh terbaca separuh.
  LOCK TABLE public.pos_items, public.pos_journal_lines IN SHARE ROW EXCLUSIVE MODE;
  v_gap := public.pos_inventory_gap();
  IF v_gap = 0 THEN RETURN jsonb_build_object('diff', 0); END IF;
  INSERT INTO public.pos_journal (id, entry_date, source, memo, created_by) VALUES (v_j, public.pos_today(), 'revalue', 'Menyamakan nilai persediaan dengan stok x HPP', auth.uid());
  PERFORM public.pos_jl(v_j, '1301', greatest(v_gap, 0), greatest(-v_gap, 0));
  PERFORM public.pos_jl(v_j, '5101', greatest(-v_gap, 0), greatest(v_gap, 0));
  RETURN jsonb_build_object('diff', v_gap);
END;
$fn$;

-- Opname yang cocok semua tidak meninggalkan jejak di jurnal, jadi selesainya
-- dicatat sendiri.
CREATE TABLE IF NOT EXISTS public.pos_opname_done (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  done_at timestamptz NOT NULL DEFAULT now(),
  done_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Jakarta')::date),
  done_by uuid,
  done_by_name text
);
ALTER TABLE public.pos_opname_done ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "pos_baca" ON public.pos_opname_done;
CREATE POLICY "pos_baca" ON public.pos_opname_done FOR SELECT TO authenticated USING (public.is_pos_manager());
CREATE OR REPLACE FUNCTION public.pos_opname_finish()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF NOT public.is_pos_manager() THEN RAISE EXCEPTION 'Hanya manajemen yang boleh menandai opname selesai'; END IF;
  INSERT INTO public.pos_opname_done (done_by, done_by_name) VALUES (auth.uid(), public.pos_my_name());
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

-- ---- 4. Peringatan ---------------------------------------------------------------
-- level: bahaya (tangani hari ini) > awas (minggu ini) > info.
CREATE OR REPLACE FUNCTION public.pos_alert(p_key text, p_level text, p_tab text, p_title text, p_detail text, p_n bigint DEFAULT NULL, p_amount numeric DEFAULT NULL)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $fn$
  SELECT jsonb_build_object('key', p_key, 'level', p_level, 'tab', p_tab, 'title', p_title, 'detail', p_detail, 'n', p_n, 'amount', p_amount)
$fn$;
-- Lima nama pertama, sisanya disebut jumlahnya.
CREATE OR REPLACE FUNCTION public.pos_names(p text[])
RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT array_to_string(p[1:5], ', ') || CASE WHEN cardinality(p) > 5 THEN ', dan ' || (cardinality(p) - 5) || ' lainnya' ELSE '' END
$fn$;

CREATE OR REPLACE FUNCTION public.pos_alerts()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  a jsonb := '[]'; r record; v_today date := public.pos_today(); v_mgr boolean := public.is_pos_manager(); v_own boolean := public.is_pos_owner();
  v_tunai numeric; v_bank numeric; v_kas numeric; v_mulai date; v_hari int; v_keluar numeric; v_n numeric; v_tempo numeric; v_dekat numeric; v_d date;
BEGIN
  IF NOT public.is_pos_cashier() THEN RAISE EXCEPTION 'Akun ini tidak punya akses kasir'; END IF;

  -- ---- Stok (semua yang membuka kasir) ----
  FOR r IN SELECT CASE WHEN stock_qty < 0 THEN 'minus' WHEN stock_qty = 0 THEN 'habis' ELSE 'menipis' END AS k, count(*) AS n,
                  array_agg(name || CASE WHEN stock_qty = 0 THEN '' ELSE ' (' || trim_scale(stock_qty) || ' ' || unit || ')' END ORDER BY stock_qty / greatest(min_stock, 1), name) AS nm
             FROM public.pos_items WHERE active AND track_stock AND stock_qty <= min_stock GROUP BY 1 LOOP
    a := a || CASE r.k
      WHEN 'minus' THEN public.pos_alert('stok_minus', 'bahaya', 'katalog', 'Stok minus', public.pos_names(r.nm) || '. Terjual sebelum pembeliannya dicatat.', r.n)
      WHEN 'habis' THEN public.pos_alert('stok_habis', 'bahaya', 'katalog', 'Stok habis', public.pos_names(r.nm), r.n)
      ELSE public.pos_alert('stok_menipis', 'awas', 'katalog', 'Stok di bawah batas minimal', public.pos_names(r.nm), r.n) END;
  END LOOP;
  FOR r IN SELECT expiry_date < v_today AS lewat, count(*) AS n, array_agg(name || ' (' || to_char(expiry_date, 'DD/MM/YYYY') || ')' ORDER BY expiry_date, name) AS nm, sum(stock_qty * cost) AS nilai
             FROM public.pos_items WHERE active AND track_stock AND stock_qty > 0 AND expiry_date <= v_today + 90 GROUP BY 1 LOOP
    a := a || CASE WHEN r.lewat THEN public.pos_alert('kedaluwarsa', 'bahaya', 'katalog', 'Sudah kedaluwarsa, jangan dijual', public.pos_names(r.nm), r.n, CASE WHEN v_mgr THEN r.nilai END)
      ELSE public.pos_alert('hampir_kedaluwarsa', 'awas', 'katalog', 'Kedaluwarsa dalam 90 hari', public.pos_names(r.nm), r.n, CASE WHEN v_mgr THEN r.nilai END) END;
  END LOOP;

  -- ---- Uang yang belum diterima dari pasien ----
  -- Kunjungan yang sisanya sudah menjadi tagihan (bill_id) dihitung di tagihan
  -- saja. Lewat to_jsonb karena kolom itu dibuat berkas lain.
  SELECT count(*) AS n, array_agg(p.full_name || ' (' || to_char(c.visit_date, 'DD/MM') || ')' ORDER BY c.visit_date) AS nm INTO r
    FROM public.visit_charges c JOIN public.patients p ON p.id = c.patient_id WHERE c.status = 'menunggu' AND c.visit_date < v_today AND to_jsonb(c)->>'bill_id' IS NULL;
  IF r.n > 0 THEN a := a || public.pos_alert('kunjungan_belum_bayar', 'bahaya', 'kasir', 'Kunjungan hari sebelumnya belum dibayar', public.pos_names(r.nm), r.n); END IF;
  SELECT count(*) AS n, sum(total - paid) AS amt, array_agg(customer_name ORDER BY bill_date) AS nm INTO r
    FROM public.pos_bills WHERE status IN ('belum','sebagian') AND bill_date < v_today - public.pos_setting('tagihan_hari', 3)::int;
  IF r.n > 0 THEN a := a || public.pos_alert('tagihan_lama', 'awas', 'tagihan', 'Tagihan belum lunas lebih dari ' || public.pos_setting('tagihan_hari', 3)::int || ' hari', public.pos_names(r.nm), r.n, r.amt); END IF;

  IF v_mgr THEN
    -- Perkiraan habis dari penjualan 30 hari terakhir. Barang yang sudah masuk
    -- peringatan stok di atas tidak disebut dua kali.
    SELECT count(*) AS n, array_agg(q.name || ' (' || greatest(floor(q.sisa), 0) || ' hari)' ORDER BY q.sisa) AS nm INTO r FROM (
      SELECT i.name, i.stock_qty / (sum(si.qty) / greatest(least(v_today - min(s.sale_date) + 1, 30), 7)) AS sisa
        FROM public.pos_items i JOIN public.pos_sale_items si ON si.item_id = i.id JOIN public.pos_sales s ON s.id = si.sale_id
       WHERE i.active AND i.track_stock AND i.stock_qty > 0 AND i.stock_qty > i.min_stock AND s.status <> 'void' AND s.sale_date > v_today - 30
       GROUP BY i.id) q WHERE q.sisa <= public.pos_setting('stok_hari_aman', 7);
    IF r.n > 0 THEN a := a || public.pos_alert('stok_segera_habis', 'awas', 'katalog', 'Diperkirakan segera habis', public.pos_names(r.nm) || '. Dihitung dari penjualan 30 hari terakhir.', r.n); END IF;
    SELECT count(*) AS n, array_agg(name ORDER BY name) AS nm INTO r FROM public.pos_items WHERE active AND price > 0 AND cost > price;
    IF r.n > 0 THEN a := a || public.pos_alert('jual_rugi', 'awas', 'katalog', 'Harga jual di bawah harga beli', public.pos_names(r.nm), r.n); END IF;
    SELECT count(*) FILTER (WHERE min_stock = 0) AS m, count(*) FILTER (WHERE expiry_date IS NULL AND stock_qty > 0) AS e, count(*) FILTER (WHERE price = 0) AS h INTO r
      FROM public.pos_items WHERE active AND track_stock AND kind IN ('obat','vaksin');
    IF r.m + r.e + r.h > 0 THEN a := a || public.pos_alert('katalog_belum_lengkap', 'info', 'katalog', 'Data barang belum lengkap',
      concat_ws(', ', CASE WHEN r.m > 0 THEN r.m || ' tanpa batas stok minimal' END, CASE WHEN r.e > 0 THEN r.e || ' tanpa tanggal kedaluwarsa' END, CASE WHEN r.h > 0 THEN r.h || ' tanpa harga jual' END) || '. Peringatannya tidak bisa muncul sebelum diisi.'); END IF;

    -- Stok opname berkala
    IF EXISTS (SELECT 1 FROM public.pos_items WHERE active AND track_stock AND stock_qty <> 0) THEN
      SELECT greatest((SELECT max(done_date) FROM public.pos_opname_done), (SELECT max((applied_at AT TIME ZONE 'Asia/Jakarta')::date) FROM public.stock_openings)) INTO v_d;
      v_hari := v_today - coalesce(v_d, (SELECT min((created_at AT TIME ZONE 'Asia/Jakarta')::date) FROM public.pos_items WHERE track_stock));
      IF v_hari >= public.pos_setting('opname_hari', 30) THEN
        a := a || public.pos_alert('opname', 'awas', 'katalog', 'Waktunya stok opname', CASE WHEN v_d IS NULL THEN 'Belum pernah dicatat sejak stok diisi ' ELSE 'Terakhir ' END || v_hari || ' hari lalu.');
      END IF;
    END IF;
    SELECT count(*) AS n, sum(value) AS amt, array_agg(item_name ORDER BY value DESC) AS nm INTO r FROM public.pos_stock_requests WHERE status = 'pending';
    IF r.n > 0 THEN a := a || public.pos_alert('opname_menunggu', CASE WHEN v_own THEN 'awas' ELSE 'info' END, 'katalog', 'Selisih opname menunggu Owner', public.pos_names(r.nm), r.n, r.amt); END IF;
    SELECT count(*) AS n, sum(amount) AS amt, array_agg(item_name ORDER BY created_at) AS nm INTO r FROM public.pos_purchase_requests WHERE status = 'pending' AND created_at < now() - interval '1 day';
    IF r.n > 0 THEN a := a || public.pos_alert('beli_menunggu', 'awas', 'kas', 'Pembelian lebih dari sehari belum disetujui apoteker', public.pos_names(r.nm), r.n, r.amt); END IF;

    -- Uang
    SELECT count(*) AS n, sum(y.amount) AS amt, min(s.sale_date) AS d INTO r FROM public.pos_payments y JOIN public.pos_sales s ON s.id = y.sale_id
     WHERE NOT y.settled AND s.status <> 'void' AND s.sale_date < v_today - public.pos_setting('piutang_hari', 30)::int;
    IF r.n > 0 THEN a := a || public.pos_alert('piutang_lama', 'awas', 'piutang', 'Klaim BPJS/asuransi belum cair lebih dari ' || public.pos_setting('piutang_hari', 30)::int || ' hari', 'Tertua ' || to_char(r.d, 'DD/MM/YYYY'), r.n, r.amt); END IF;
    SELECT count(*) FILTER (WHERE check_ok = false) AS x, sum(amount) FILTER (WHERE check_ok = false) AS xa, count(*) FILTER (WHERE check_ok IS NULL) AS n, sum(amount) FILTER (WHERE check_ok IS NULL) AS amt
      INTO r FROM public.pos_transfers(v_today - 30, v_today);
    IF r.x > 0 THEN a := a || public.pos_alert('transfer_salah', 'bahaya', 'tagihan', 'Transfer tidak cocok dengan mutasi bank', 'Periksa uangnya sebelum layanan berikutnya.', r.x, r.xa); END IF;
    IF r.n > 0 THEN a := a || public.pos_alert('transfer_belum_dicek', 'awas', 'tagihan', 'Transfer besar belum dicek', 'Pemeriksanya bukan yang mencatat pembayaran.', r.n, r.amt); END IF;
    -- Hari yang ada uang tunainya tetapi kasnya tidak dihitung.
    SELECT count(DISTINCT j.entry_date) AS n, min(j.entry_date) AS d INTO r FROM public.pos_journal j JOIN public.pos_journal_lines l ON l.journal_id = j.id
     WHERE l.account = '1101' AND j.entry_date < v_today AND j.entry_date > coalesce((SELECT max(count_date) FROM public.pos_cash_counts), '2000-01-01');
    IF r.n > 0 THEN a := a || public.pos_alert('tutup_kas', CASE WHEN r.n > 2 THEN 'bahaya' ELSE 'awas' END, 'kas', 'Tutup kas belum dilakukan', r.n || ' hari transaksi tunai sejak ' || to_char(r.d, 'DD/MM/YYYY') || ' belum dihitung.'); END IF;
    SELECT c.diff, c.count_date, c.posted_at INTO r FROM public.pos_cash_counts c ORDER BY c.created_at DESC LIMIT 1;
    IF FOUND AND r.diff <> 0 AND r.posted_at IS NULL THEN
      a := a || public.pos_alert('selisih_kas', CASE WHEN r.diff < 0 THEN 'bahaya' ELSE 'awas' END, 'kas', CASE WHEN r.diff < 0 THEN 'Uang di laci kurang' ELSE 'Uang di laci lebih' END, 'Hitungan ' || to_char(r.count_date, 'DD/MM/YYYY') || '.', NULL, abs(r.diff));
    END IF;
    -- Hanya sesudah kasir ini benar-benar dipakai; sebelumnya vaksin ditagih di sistem lama.
    SELECT min(sale_date) INTO v_d FROM public.pos_sales;
    IF v_d IS NOT NULL THEN
      SELECT count(*) AS n, array_agg(u.patient_name || ' (' || u.vaccine || ')' ORDER BY u.date_given) AS nm INTO r FROM public.pos_unbilled_vaccinations(greatest(v_d, v_today - 14)) u WHERE u.date_given < v_today;
      IF r.n > 0 THEN a := a || public.pos_alert('vaksin_belum_ditagih', 'awas', 'tagihan', 'Vaksin sudah disuntikkan tetapi belum ditagih', public.pos_names(r.nm), r.n); END IF;
    END IF;
  END IF;

  -- ---- Keuangan (Owner) ----
  IF v_own THEN
    SELECT coalesce(sum(debit - credit) FILTER (WHERE account = '1101'), 0), coalesce(sum(debit - credit) FILTER (WHERE account = '1102'), 0) INTO v_tunai, v_bank
      FROM public.pos_journal_lines WHERE account IN ('1101','1102');
    v_kas := v_tunai + v_bank;
    SELECT min(entry_date) INTO v_mulai FROM public.pos_journal;
    IF v_tunai < 0 THEN a := a || public.pos_alert('kas_minus', 'bahaya', 'kas', 'Kas tunai minus', 'Ada uang masuk atau modal awal yang belum dicatat.', NULL, v_tunai); END IF;
    IF v_bank < 0 THEN a := a || public.pos_alert('bank_minus', 'bahaya', 'kas', 'Saldo bank minus', 'Ada uang masuk atau modal awal yang belum dicatat.', NULL, v_bank); END IF;
    IF v_mulai IS NOT NULL THEN
      v_hari := greatest(least(v_today - v_mulai + 1, 30), 7);
      -- Pengeluaran rutin: tanpa alat dan prive, yang tidak berulang tiap bulan.
      SELECT coalesce(-sum(x.amt), 0) INTO v_keluar FROM (SELECT sum(tunai + bank) AS amt FROM public.pos_cash_moves(v_today - v_hari + 1, v_today)
        WHERE section = 'operasi' OR label = 'Cicilan pinjaman & bunga' GROUP BY label) x WHERE x.amt < 0;
      v_n := CASE WHEN v_keluar > 0 THEN floor(greatest(v_kas, 0) / (v_keluar / v_hari)) END;
      IF v_kas >= 0 AND v_n < public.pos_setting('kas_hari_aman', 14) THEN
        a := a || public.pos_alert('kas_tipis', CASE WHEN v_n < public.pos_setting('kas_hari_aman', 14) / 2 THEN 'bahaya' ELSE 'awas' END, 'keuangan', 'Kas menipis',
          'Kas dan bank cukup untuk sekitar ' || v_n || ' hari pengeluaran, tanpa menghitung pemasukan baru.', NULL, v_kas);
      ELSIF v_kas >= 0 AND v_kas < public.pos_setting('kas_minimum', 0) THEN
        a := a || public.pos_alert('kas_minimum', 'awas', 'keuangan', 'Kas di bawah batas yang Anda tentukan', 'Kas dan bank digabung.', NULL, v_kas);
      END IF;
      SELECT coalesce(sum(x.amt), 0) INTO v_n FROM (SELECT tunai + bank AS amt FROM public.pos_cash_moves(v_today - 29, v_today) WHERE section = 'operasi') x;
      IF v_n < 0 AND v_today - v_mulai >= 14 THEN a := a || public.pos_alert('arus_kas_negatif', 'awas', 'keuangan', 'Operasional menghabiskan kas', 'Dalam 30 hari terakhir uang keluar lebih besar daripada uang masuk.', NULL, v_n); END IF;
      SELECT coalesce(sum(l.credit - l.debit), 0) INTO v_n FROM public.pos_journal_lines l JOIN public.pos_journal j ON j.id = l.journal_id JOIN public.pos_accounts c ON c.code = l.account
       WHERE c.type IN ('revenue','contra_revenue','cogs','expense') AND j.entry_date > v_today - 30;
      IF v_n < 0 AND v_today - v_mulai >= 14 THEN a := a || public.pos_alert('rugi', 'awas', 'keuangan', 'Rugi dalam 30 hari terakhir', 'Pendapatan lebih kecil daripada HPP dan beban.', NULL, v_n); END IF;
    END IF;

    -- Hutang supplier, yang tertua dianggap dibayar lebih dulu.
    SELECT coalesce(sum(l.debit), 0) AS bayar, coalesce(sum(l.credit) FILTER (WHERE j.entry_date <= v_today - public.pos_setting('hutang_hari', 30)::int), 0) AS lama,
           coalesce(sum(l.credit) FILTER (WHERE j.entry_date <= v_today + 7 - public.pos_setting('hutang_hari', 30)::int), 0) AS dekat, coalesce(sum(l.credit), 0) AS semua INTO r
      FROM public.pos_journal_lines l JOIN public.pos_journal j ON j.id = l.journal_id WHERE l.account = '2101';
    v_tempo := greatest(r.lama - r.bayar, 0); v_dekat := greatest(r.dekat - r.bayar, 0);
    IF v_tempo > 0 THEN a := a || public.pos_alert('hutang_tempo', 'bahaya', 'kas', 'Hutang supplier lewat ' || public.pos_setting('hutang_hari', 30)::int || ' hari', 'Bayar dulu yang tertua.', NULL, v_tempo); END IF;
    IF v_dekat > v_tempo THEN a := a || public.pos_alert('hutang_dekat', 'awas', 'kas', 'Hutang supplier jatuh tempo dalam 7 hari', '', NULL, v_dekat - v_tempo); END IF;
    IF v_dekat > 0 AND v_dekat > v_kas THEN a := a || public.pos_alert('kas_kurang_hutang', 'bahaya', 'keuangan', 'Kas tidak cukup untuk hutang yang jatuh tempo', 'Kas dan bank kurang untuk hutang sampai 7 hari ke depan.', NULL, v_dekat - greatest(v_kas, 0)); END IF;
    IF r.bayar > r.semua THEN a := a || public.pos_alert('hutang_lebih_bayar', 'awas', 'kas', 'Pembayaran hutang melebihi hutangnya', 'Ada pembelian hutang yang belum dicatat, atau pembayaran tercatat dua kali.', NULL, r.bayar - r.semua); END IF;

    SELECT count(*) AS n, sum(total) AS amt, array_agg(sale_no ORDER BY void_req_at) AS nm INTO r FROM public.pos_sales WHERE status = 'paid' AND void_req_at IS NOT NULL;
    IF r.n > 0 THEN a := a || public.pos_alert('batal_menunggu', 'awas', 'transaksi', 'Pembatalan nota menunggu keputusan Anda', public.pos_names(r.nm), r.n, r.amt); END IF;
    SELECT count(*) AS n, sum(cashback_amount) AS amt, array_agg(DISTINCT travel_name) AS nm INTO r FROM public.umroh_sales WHERE cashback_requested_at IS NOT NULL AND NOT coalesce(cashback_paid, false);
    IF r.n > 0 THEN a := a || public.pos_alert('cashback_menunggu', 'awas', '#/admin/umroh', 'Cashback travel menunggu persetujuan Anda', public.pos_names(r.nm), r.n, r.amt); END IF;
    v_n := public.pos_inventory_gap();
    IF abs(v_n) > greatest(10000, 0.01 * abs(coalesce((SELECT sum(stock_qty * cost) FROM public.pos_items WHERE track_stock), 0))) THEN
      a := a || public.pos_alert('persediaan_beda', 'awas', 'keuangan', 'Nilai persediaan di neraca tidak sama dengan stok', 'Biasanya karena barang dijual sebelum pembeliannya dicatat, atau HPP diubah di katalog. Sesudah stoknya benar, tekan Samakan.', NULL, v_n);
    END IF;
    IF EXISTS (SELECT 1 FROM public.pos_journal_lines GROUP BY journal_id HAVING sum(debit) <> sum(credit)) THEN
      a := a || public.pos_alert('jurnal_pincang', 'bahaya', 'keuangan', 'Ada jurnal yang tidak seimbang', 'Neraca tidak bisa dipercaya sebelum ini diperiksa pengembang.');
    END IF;
  END IF;

  RETURN (SELECT coalesce(jsonb_agg(x ORDER BY CASE x->>'level' WHEN 'bahaya' THEN 0 WHEN 'awas' THEN 1 ELSE 2 END, n), '[]') FROM jsonb_array_elements(a) WITH ORDINALITY e(x, n));
END;
$fn$;

-- ---- 5. Izin ------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.pos_cash_moves(date, date), public.pos_inventory_gap(), public.pos_alert(text, text, text, text, text, bigint, numeric), public.pos_names(text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pos_report_cashflow(date, date), public.pos_finance_entry(jsonb), public.pos_run_depreciation(), public.pos_cash_void(uuid, text),
  public.pos_inventory_revalue(), public.pos_opname_finish(), public.pos_alerts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pos_report_cashflow(date, date), public.pos_finance_entry(jsonb), public.pos_run_depreciation(), public.pos_cash_void(uuid, text),
  public.pos_inventory_revalue(), public.pos_opname_finish(), public.pos_alerts() TO authenticated;
REVOKE ALL ON public.pos_assets, public.pos_asset_depreciation, public.pos_opname_done FROM anon, authenticated;
GRANT SELECT ON public.pos_assets, public.pos_asset_depreciation, public.pos_opname_done TO authenticated;

COMMIT;

-- Pemeriksa (tidak mengubah apa pun): harus 7
SELECT count(*) AS fungsi_terpasang FROM pg_proc WHERE pronamespace = 'public'::regnamespace
   AND proname IN ('pos_report_cashflow','pos_finance_entry','pos_run_depreciation','pos_cash_void','pos_inventory_revalue','pos_opname_finish','pos_alerts');
