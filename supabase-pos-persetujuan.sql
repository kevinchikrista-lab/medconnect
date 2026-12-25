-- =============================================================================
-- POS: DISKON DIATUR OWNER, PEMBATALAN DISETUJUI OWNER
--
-- - Diskon hanya dari daftar pos_discounts yang diisi Owner. Selama daftar itu
--   kosong, tidak ada yang bisa memberi diskon kecuali Owner.
-- - Harga katalog berlaku untuk semua kecuali Owner; item manual hanya
--   manajemen.
-- - QRIS, transfer, dan debit wajib disertai bukti bayar.
-- - Staf mengajukan pembatalan; stok dan jurnal baru berubah setelah Owner
--   menyetujui.
--
-- Jalankan sesudah supabase-pos.sql dan supabase-role-manager.sql. Aman
-- diulang. Tidak mengubah transaksi yang sudah ada. pos_checkout dan
-- pos_void_sale di berkas ini menggantikan versi di supabase-pos.sql.
-- =============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.pos_discounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  name text NOT NULL,                                                  -- mis. "Travel Al-Barokah"
  item_id uuid REFERENCES public.pos_items(id) ON DELETE CASCADE,      -- kosong = diskon nota
  amount numeric(14,2) NOT NULL CHECK (amount > 0),                    -- rupiah per satuan (atau per nota)
  active boolean NOT NULL DEFAULT true
);
ALTER TABLE public.pos_discounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pos_discounts FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pos_discounts TO authenticated;
DROP POLICY IF EXISTS "pos_baca" ON public.pos_discounts;
CREATE POLICY "pos_baca" ON public.pos_discounts FOR SELECT TO authenticated USING (public.is_pos_cashier());
DROP POLICY IF EXISTS "pos_owner_atur" ON public.pos_discounts;
CREATE POLICY "pos_owner_atur" ON public.pos_discounts FOR ALL TO authenticated
  USING (public.is_pos_owner()) WITH CHECK (public.is_pos_owner());

-- Nama diskon disalin ke transaksi supaya tetap terbaca walau daftarnya berubah.
ALTER TABLE public.pos_sales      ADD COLUMN IF NOT EXISTS discount_name text;
ALTER TABLE public.pos_sale_items ADD COLUMN IF NOT EXISTS discount_name text;
ALTER TABLE public.pos_sales      ADD COLUMN IF NOT EXISTS void_req_at timestamptz;
ALTER TABLE public.pos_sales      ADD COLUMN IF NOT EXISTS void_req_reason text;
ALTER TABLE public.pos_sales      ADD COLUMN IF NOT EXISTS void_req_by text;
ALTER TABLE public.pos_sales      ADD COLUMN IF NOT EXISTS void_req_profile uuid;

-- ---- Penjualan ---------------------------------------------------------------
-- Sama dengan supabase-pos.sql, ditambah discount_id pada baris dan nota.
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
  v_owner boolean := public.is_pos_owner();
  v_rule public.pos_discounts%ROWTYPE; v_did uuid; v_dname text; v_catalog numeric;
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
    v_item_id := public.pos_uuid(v_line->>'item_id');

    IF v_item_id IS NOT NULL THEN
      SELECT * INTO v_item FROM public.pos_items WHERE id = v_item_id FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Barang tidak ditemukan di katalog'; END IF;
      v_kind := v_item.kind; v_name := v_item.name; v_unit := v_item.unit; v_cost := coalesce(v_item.cost, 0);
      IF v_with AND v_item.service_price IS NULL THEN v_with := false; END IF;
      v_base := v_item.price;
      v_catalog := CASE WHEN v_with THEN v_item.service_price ELSE v_item.price END;
      v_price := coalesce(nullif(v_line->>'price','')::numeric, v_catalog);
      -- Mengubah harga di kasir sama saja dengan memberi diskon.
      IF v_price <> v_catalog AND NOT v_owner THEN
        RAISE EXCEPTION 'Harga % di katalog Rp %. Muat ulang halaman; hanya Owner yang boleh menjual dengan harga lain.',
          v_name, replace(to_char(v_catalog, 'FM999,999,999,990'), ',', '.');
      END IF;
      IF v_item.track_stock THEN
        UPDATE public.pos_items SET stock_qty = stock_qty - v_qty, updated_at = now() WHERE id = v_item_id;
      END IF;
    ELSE
      -- Harga item manual diketik sendiri, jadi tidak untuk kasir.
      IF NOT public.is_pos_manager() THEN
        RAISE EXCEPTION 'Item di luar katalog hanya bisa dijual oleh manajemen. Minta barangnya ditambahkan ke katalog.';
      END IF;
      v_kind := coalesce(nullif(v_line->>'kind',''), 'lainnya');
      IF v_kind NOT IN ('obat','vaksin','tindakan','jasa_dokter','admin','lainnya') THEN v_kind := 'lainnya'; END IF;
      v_name := coalesce(nullif(trim(v_line->>'name'),''), 'Item lain');
      v_unit := 'x'; v_cost := 0; v_with := false;
      v_price := coalesce(nullif(v_line->>'price','')::numeric, 0); v_base := v_price;
    END IF;
    IF v_price < 0 THEN RAISE EXCEPTION 'Harga % tidak boleh negatif', v_name; END IF;

    v_lg := round(v_qty * v_price, 2);
    -- Diskon baris: dari daftar Owner, atau angka bebas bila Owner sendiri.
    v_disc := 0; v_dname := NULL; v_did := public.pos_uuid(v_line->>'discount_id');
    IF v_did IS NOT NULL THEN
      SELECT * INTO v_rule FROM public.pos_discounts WHERE id = v_did AND active AND item_id = v_item_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'Diskon untuk % tidak berlaku lagi. Muat ulang halaman.', v_name; END IF;
      v_disc := round(v_rule.amount * v_qty, 2); v_dname := v_rule.name;
    ELSE
      v_disc := greatest(coalesce(nullif(v_line->>'discount','')::numeric, 0), 0);
      IF v_disc > 0 AND NOT v_owner THEN RAISE EXCEPTION 'Diskon hanya bisa dipilih dari daftar yang diatur Owner'; END IF;
    END IF;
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

    INSERT INTO public.pos_sale_items (sale_id, item_id, kind, name, unit, qty, price, base_price, with_service, cost, discount, discount_name, line_total)
    VALUES (v_sale, v_item_id, v_kind, v_name, v_unit, v_qty, v_price, v_base, v_with, v_cost, v_disc, v_dname, v_lg - v_disc);
  END LOOP;

  -- Diskon nota, dengan aturan yang sama.
  v_dname := NULL; v_did := public.pos_uuid(p->>'discount_id');
  IF v_did IS NOT NULL THEN
    SELECT * INTO v_rule FROM public.pos_discounts WHERE id = v_did AND active AND item_id IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Diskon nota tidak berlaku lagi. Muat ulang halaman.'; END IF;
    v_sdisc := v_rule.amount; v_dname := v_rule.name;
  ELSE
    v_sdisc := greatest(coalesce(nullif(p->>'discount','')::numeric, 0), 0);
    IF v_sdisc > 0 AND NOT v_owner THEN RAISE EXCEPTION 'Diskon hanya bisa dipilih dari daftar yang diatur Owner'; END IF;
  END IF;
  v_sdisc := least(v_sdisc, v_gross - v_ldisc);
  v_total := v_gross - v_ldisc - v_sdisc;

  IF jsonb_typeof(p->'payments') = 'array' THEN
    FOR v_pay IN SELECT * FROM jsonb_array_elements(p->'payments') LOOP
      v_method := v_pay->>'method';
      v_amt := round(coalesce(nullif(v_pay->>'amount','')::numeric, 0), 2);
      IF v_amt <= 0 THEN CONTINUE; END IF;
      IF v_method NOT IN ('tunai','qris','transfer','debit','bpjs','asuransi') THEN
        RAISE EXCEPTION 'Metode bayar tidak dikenal: %', v_method;
      END IF;
      IF v_method IN ('qris','transfer','debit') AND coalesce(trim(v_pay->>'reference'),'') = '' THEN
        RAISE EXCEPTION 'Isi bukti bayar % (nomor mutasi atau nomor struk)', upper(v_method);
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
     SET gross = v_gross, discount = v_ldisc + v_sdisc, discount_name = v_dname, total = v_total, paid = v_paid,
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

-- ---- Pembatalan (Owner) ------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pos_void_sale(p_id uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  s public.pos_sales%ROWTYPE; v_journal uuid := gen_random_uuid(); v_who text;
BEGIN
  IF NOT public.is_pos_owner() THEN
    RAISE EXCEPTION 'Pembatalan harus disetujui Owner. Ajukan pembatalan dari detail transaksi.';
  END IF;
  SELECT * INTO s FROM public.pos_sales WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Transaksi tidak ditemukan'; END IF;
  IF s.status = 'void' THEN RAISE EXCEPTION 'Transaksi ini sudah dibatalkan'; END IF;
  p_reason := coalesce(nullif(trim(p_reason),''), s.void_req_reason);
  IF coalesce(trim(p_reason),'') = '' THEN RAISE EXCEPTION 'Tulis alasan pembatalan'; END IF;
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
  IF s.void_req_profile IS NOT NULL THEN
    INSERT INTO public.notifications (profile_id, title, message, type)
    VALUES (s.void_req_profile, 'Pembatalan disetujui', 'Transaksi ' || s.sale_no || ' sudah dibatalkan oleh Owner.', 'system');
  END IF;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

-- ---- Pengajuan pembatalan ----------------------------------------------------
CREATE OR REPLACE FUNCTION public.pos_request_void(p_id uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE s public.pos_sales%ROWTYPE; v_me uuid; v_who text;
BEGIN
  IF NOT public.is_pos_cashier() THEN RAISE EXCEPTION 'Akun ini tidak punya akses kasir'; END IF;
  IF coalesce(trim(p_reason),'') = '' THEN RAISE EXCEPTION 'Tulis alasan pembatalan'; END IF;
  SELECT * INTO s FROM public.pos_sales WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Transaksi tidak ditemukan'; END IF;
  IF s.status = 'void' THEN RAISE EXCEPTION 'Transaksi ini sudah dibatalkan'; END IF;
  IF s.void_req_at IS NOT NULL THEN RAISE EXCEPTION 'Pembatalan transaksi ini sudah diajukan'; END IF;
  SELECT id, coalesce(nullif(full_name,''), email) INTO v_me, v_who FROM public.profiles WHERE auth_id = auth.uid() LIMIT 1;
  UPDATE public.pos_sales SET void_req_at = now(), void_req_reason = trim(p_reason), void_req_by = v_who, void_req_profile = v_me WHERE id = p_id;
  INSERT INTO public.notifications (profile_id, title, message, type)
  SELECT id, 'Pembatalan menunggu persetujuan', v_who || ' mengajukan pembatalan ' || s.sale_no || '. Buka POS, tab Transaksi.', 'system'
    FROM public.profiles WHERE role = 'owner' AND coalesce(is_active, true);
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.pos_reject_void(p_id uuid, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE s public.pos_sales%ROWTYPE;
BEGIN
  IF NOT public.is_pos_owner() THEN RAISE EXCEPTION 'Hanya Owner yang boleh menolak pengajuan'; END IF;
  SELECT * INTO s FROM public.pos_sales WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR s.status = 'void' OR s.void_req_at IS NULL THEN RAISE EXCEPTION 'Tidak ada pengajuan untuk transaksi ini'; END IF;
  UPDATE public.pos_sales SET void_req_at = NULL, void_req_reason = NULL, void_req_by = NULL, void_req_profile = NULL WHERE id = p_id;
  IF s.void_req_profile IS NOT NULL THEN
    INSERT INTO public.notifications (profile_id, title, message, type)
    VALUES (s.void_req_profile, 'Pembatalan ditolak', 'Transaksi ' || s.sale_no || ' tetap berlaku.' || coalesce(' Catatan: ' || nullif(trim(p_note),''), ''), 'system');
  END IF;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

REVOKE ALL ON FUNCTION public.pos_checkout(jsonb), public.pos_void_sale(uuid, text),
  public.pos_request_void(uuid, text), public.pos_reject_void(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pos_checkout(jsonb), public.pos_void_sale(uuid, text),
  public.pos_request_void(uuid, text), public.pos_reject_void(uuid, text) TO authenticated;

COMMIT;
