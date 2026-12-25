-- =============================================================================
-- PERAN APOTEKER: apoteker klinik, bukan apotek rekanan (peran 'pharmacy').
-- Melihat stok dan ajuan opname, mencatat pembelian, dan menyetujui pembelian
-- yang dicatat orang lain. Semua pembelian menunggu persetujuannya, termasuk
-- yang dicatat owner. Tidak bisa berjualan, mengubah harga atau opname, dan
-- tidak bisa membaca transaksi, kas lain, atau data pasien.
--
-- is_staff() versi terbaru ada di supabase-apotek-batas.sql.
-- pos_cash_entry dan pos_stock_adjust versi terbaru ada di berkas ini: jangan
-- menjalankan ulang supabase-pos.sql atau supabase-stok-keuangan.sql sesudahnya.
--
-- Jalankan sekali di Supabase SQL editor, sesudah supabase-stok-keuangan.sql.
-- Aman diulang. Tidak mengubah data yang ada.
-- =============================================================================
BEGIN;

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('superadmin','owner','manager','doctor','patient','pharmacy','kasir','apoteker'));

-- is_staff() membuka tabel pasien, resep, dan lainnya. Apoteker tidak
-- memerlukannya untuk melihat stok.
CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE auth_id = auth.uid() AND role NOT IN ('patient','apoteker'))
$fn$;

CREATE OR REPLACE FUNCTION public.is_apoteker()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT coalesce(public.pos_my_role() = 'apoteker', false)
$fn$;
REVOKE ALL ON FUNCTION public.is_apoteker() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_apoteker() TO authenticated;

DROP POLICY IF EXISTS "apoteker_baca" ON public.pos_items;
CREATE POLICY "apoteker_baca" ON public.pos_items FOR SELECT TO authenticated USING (public.is_apoteker());
-- Tabel ini juga memuat gaji, sewa, modal, dan prive: hanya baris pembelian stok.
DROP POLICY IF EXISTS "apoteker_baca" ON public.pos_cash_entries;
CREATE POLICY "apoteker_baca" ON public.pos_cash_entries FOR SELECT TO authenticated USING (kind = 'purchase' AND public.is_apoteker());
DROP POLICY IF EXISTS "apoteker_baca" ON public.pos_stock_requests;
CREATE POLICY "apoteker_baca" ON public.pos_stock_requests FOR SELECT TO authenticated USING (public.is_apoteker());

-- ---- Pembelian menunggu persetujuan apoteker -----------------------------------
ALTER TABLE public.pos_cash_entries ADD COLUMN IF NOT EXISTS approved_by uuid;
ALTER TABLE public.pos_cash_entries ADD COLUMN IF NOT EXISTS approved_by_name text;

CREATE TABLE IF NOT EXISTS public.pos_purchase_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  entry_date date NOT NULL,
  item_id uuid NOT NULL REFERENCES public.pos_items(id) ON DELETE CASCADE,
  item_name text NOT NULL,
  unit text,
  qty numeric(14,2) NOT NULL CHECK (qty > 0),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  method text NOT NULL CHECK (method IN ('tunai','bank','hutang')),
  description text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  requested_by uuid,
  requested_by_name text,
  decided_at timestamptz,
  decided_by uuid,
  decided_by_name text,
  note text,
  entry_id uuid
);
CREATE INDEX IF NOT EXISTS idx_pos_purchase_requests ON public.pos_purchase_requests (status, created_at DESC);
ALTER TABLE public.pos_purchase_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "pos_baca" ON public.pos_purchase_requests;
CREATE POLICY "pos_baca" ON public.pos_purchase_requests FOR SELECT TO authenticated
  USING (public.is_pos_manager() OR public.is_apoteker());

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
  IF NOT public.is_pos_cashier() AND NOT (public.is_apoteker() AND v_kind = 'purchase' AND v_method <> 'modal') THEN RAISE EXCEPTION 'Akun ini tidak punya akses kasir'; END IF;
  IF v_kind NOT IN ('expense','purchase','deposit','capital','withdraw','pay_debt') THEN RAISE EXCEPTION 'Jenis catatan tidak dikenal'; END IF;
  IF v_kind IN ('purchase','pay_debt') AND NOT public.is_pos_manager() AND NOT public.is_apoteker() THEN RAISE EXCEPTION 'Hanya manajemen yang boleh mencatat ini'; END IF;
  IF v_kind IN ('capital','withdraw') AND NOT public.is_pos_owner() THEN RAISE EXCEPTION 'Hanya Owner yang boleh mencatat modal/prive'; END IF;
  IF v_kind = 'expense' AND v_method <> 'tunai' AND NOT public.is_pos_manager() THEN RAISE EXCEPTION 'Kasir hanya boleh mencatat pengeluaran dari kas tunai'; END IF;
  IF v_date <> public.pos_today() AND NOT public.is_pos_manager() AND NOT public.is_apoteker() THEN RAISE EXCEPTION 'Kasir hanya boleh mencatat untuk hari ini'; END IF;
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
    -- Pembelian baru berlaku sesudah disetujui apoteker, siapa pun yang
    -- mencatatnya. Stok awal ('modal') bukan pembelian: tidak ada uang keluar.
    IF v_method <> 'modal' AND NOT public.is_apoteker() THEN
      IF v_amt <= 0 THEN RAISE EXCEPTION 'Nominal harus lebih dari 0'; END IF;
      INSERT INTO public.pos_purchase_requests (entry_date, item_id, item_name, unit, qty, amount, method, description, requested_by, requested_by_name)
      VALUES (v_date, v_item.id, v_item.name, v_item.unit, v_qty, v_amt, v_method, v_desc, auth.uid(), public.pos_my_name())
      RETURNING id INTO v_id;
      RETURN jsonb_build_object('id', v_id, 'pending', true);
    END IF;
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
  INSERT INTO public.pos_cash_entries (id, entry_date, kind, account, method, amount, item_id, qty, unit_cost, description, created_by, created_by_name, approved_by, approved_by_name)
  VALUES (v_id, v_date, v_kind, v_acc, v_method, v_amt, v_item.id, v_qty, v_uc, v_desc, auth.uid(), v_who,
          CASE WHEN public.is_apoteker() THEN auth.uid() END, CASE WHEN public.is_apoteker() THEN v_who END);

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

CREATE OR REPLACE FUNCTION public.pos_stock_adjust(p_item_id uuid, p_actual numeric, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v_item public.pos_items%ROWTYPE; v_diff numeric; v_val numeric;
BEGIN
  IF NOT public.is_pos_manager() THEN RAISE EXCEPTION 'Hanya manajemen yang boleh menyesuaikan stok'; END IF;
  IF p_actual IS NULL OR p_actual < 0 THEN RAISE EXCEPTION 'Isi jumlah stok fisik'; END IF;
  SELECT * INTO v_item FROM public.pos_items WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Barang tidak ditemukan'; END IF;
  -- Hitungan fisik sudah memuat barang yang pembeliannya belum disetujui;
  -- kalau dibiarkan, barang itu terhitung lagi saat pembeliannya disetujui.
  IF EXISTS (SELECT 1 FROM public.pos_purchase_requests WHERE item_id = p_item_id AND status = 'pending') THEN
    RAISE EXCEPTION 'Pembelian % masih menunggu persetujuan apoteker. Selesaikan dulu, baru sesuaikan stoknya.', v_item.name;
  END IF;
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

-- Hanya apoteker, bukan owner. Pembeliannya dibukukan pada tanggal belinya,
-- atas nama pencatatnya.
CREATE OR REPLACE FUNCTION public.pos_purchase_decide(p_id uuid, p_approve boolean, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE q public.pos_purchase_requests%ROWTYPE; v_entry uuid;
BEGIN
  IF NOT public.is_apoteker() THEN RAISE EXCEPTION 'Hanya apoteker yang boleh menyetujui pembelian'; END IF;
  SELECT * INTO q FROM public.pos_purchase_requests WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR q.status <> 'pending' THEN RAISE EXCEPTION 'Pembelian ini sudah diputuskan'; END IF;
  IF p_approve IS NULL THEN RAISE EXCEPTION 'Pilih setuju atau tolak'; END IF;
  IF q.requested_by = auth.uid() THEN RAISE EXCEPTION 'Yang mencatat tidak boleh menyetujuinya sendiri'; END IF;
  IF NOT p_approve AND coalesce(trim(p_note),'') = '' THEN RAISE EXCEPTION 'Tulis alasan penolakannya'; END IF;
  IF p_approve THEN
    v_entry := (public.pos_cash_entry(jsonb_build_object('kind','purchase','item_id',q.item_id,'qty',q.qty,'amount',q.amount,
      'method',q.method,'entry_date',q.entry_date,'description',coalesce(q.description, 'Beli ' || q.item_name || ' ' || q.qty || ' ' || q.unit)))->>'id')::uuid;
    UPDATE public.pos_cash_entries SET created_by = q.requested_by, created_by_name = q.requested_by_name WHERE id = v_entry;
  END IF;
  UPDATE public.pos_purchase_requests SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END, note = nullif(trim(p_note),''),
    decided_at = now(), decided_by = auth.uid(), decided_by_name = public.pos_my_name(), entry_id = v_entry WHERE id = q.id;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;
REVOKE ALL ON FUNCTION public.pos_purchase_decide(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pos_purchase_decide(uuid, boolean, text) TO authenticated;

-- ---- Ganti email login --------------------------------------------------------
-- Dulu halaman Manajemen User hanya mengganti email di profiles. Email untuk
-- login dan "Lupa password" tetap yang lama, jadi tautannya terkirim ke sana.
CREATE OR REPLACE FUNCTION public.admin_change_email(p_profile_id uuid, p_email text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v_auth uuid; v_email text := lower(trim(coalesce(p_email,'')));
BEGIN
  IF NOT public.is_pos_owner() THEN RAISE EXCEPTION 'Hanya Owner yang boleh mengganti email akun'; END IF;
  IF v_email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' THEN RAISE EXCEPTION 'Alamat email tidak lengkap'; END IF;
  SELECT auth_id INTO v_auth FROM public.profiles WHERE id = p_profile_id;
  IF v_auth IS NULL THEN RAISE EXCEPTION 'Akun ini belum punya login'; END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = v_email AND id <> v_auth)
     OR EXISTS (SELECT 1 FROM public.profiles WHERE lower(email) = v_email AND id <> p_profile_id) THEN
    RAISE EXCEPTION 'Email ini sudah dipakai akun lain';
  END IF;
  UPDATE auth.users SET email = v_email, email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now() WHERE id = v_auth;
  UPDATE auth.identities SET identity_data = identity_data || jsonb_build_object('email', v_email), updated_at = now()
   WHERE user_id = v_auth AND provider = 'email';
  UPDATE public.profiles SET email = v_email WHERE id = p_profile_id;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;
REVOKE ALL ON FUNCTION public.admin_change_email(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_change_email(uuid, text) TO authenticated;

COMMIT;

-- Pemeriksa (tidak mengubah apa pun): harus 3
SELECT count(*) AS aturan_terpasang FROM pg_policies WHERE policyname = 'apoteker_baca';
