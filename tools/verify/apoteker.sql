-- Uji supabase-apoteker.sql dan supabase-apotek-tanpa-pos.sql di database UJI
-- (jangan di production). Cara pakai sama dengan stok-keuangan.sql.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
BEGIN;
CREATE SCHEMA t; GRANT USAGE ON SCHEMA t TO authenticated;
CREATE FUNCTION t.sebagai(n int) RETURNS void LANGUAGE sql AS $$ SELECT set_config('app.uid', '00000000-0000-0000-0000-0000000000a' || n, true) $$;
CREATE FUNCTION t.ya(nama text, c boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF c IS NOT TRUE THEN RAISE EXCEPTION 'GAGAL: %', nama; END IF; END $$;
CREATE FUNCTION t.tolak(nama text, q text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE q; EXCEPTION WHEN raise_exception OR insufficient_privilege THEN RETURN; END;
  RAISE EXCEPTION 'GAGAL: % seharusnya ditolak', nama;
END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA t TO authenticated;
INSERT INTO public.profiles (auth_id, email, role, full_name) VALUES
 ('00000000-0000-0000-0000-0000000000a1','uo@x','owner','Uji Owner'), ('00000000-0000-0000-0000-0000000000a2','ua@x','apoteker','Uji Apoteker'),
 ('00000000-0000-0000-0000-0000000000a3','up@x','pharmacy','Uji Rekanan'), ('00000000-0000-0000-0000-0000000000a4','um@x','manager','Uji Manager');
CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz, updated_at timestamptz);
CREATE TABLE IF NOT EXISTS auth.identities (user_id uuid, provider text, identity_data jsonb, updated_at timestamptz);
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a2','ua@x'), ('00000000-0000-0000-0000-0000000000a4','um@x');
INSERT INTO auth.identities (user_id, provider, identity_data) VALUES ('00000000-0000-0000-0000-0000000000a2','email','{"email":"ua@x","sub":"s"}');
CREATE FUNCTION t.obat() RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$ SELECT id FROM public.pos_items WHERE name='Uji Obat' $$;
CREATE FUNCTION t.stok() RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$ SELECT stock_qty FROM public.pos_items WHERE name='Uji Obat' $$;
CREATE FUNCTION t.saldo(a text) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$ SELECT coalesce(sum(debit-credit),0) FROM public.pos_journal_lines WHERE account=a $$;
CREATE FUNCTION t.ajuan(n numeric) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$ SELECT id FROM public.pos_purchase_requests WHERE amount=n $$;
CREATE FUNCTION t.beli(m text, q numeric, n numeric) RETURNS jsonb LANGUAGE sql AS $$ SELECT public.pos_cash_entry(jsonb_build_object('kind','purchase','method',m,'item_id',t.obat(),'qty',q,'amount',n,'entry_date',public.pos_today()-1)) $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA t TO authenticated;
CREATE TABLE t.awal AS SELECT t.saldo('1101') kas, t.saldo('1301') stok; GRANT SELECT ON t.awal TO authenticated;
SET ROLE authenticated;

SELECT t.sebagai(1);
INSERT INTO public.pos_items (kind, name, price, cost, track_stock) VALUES ('obat', 'Uji Obat', 1000, 500, true);
SELECT t.ya('pembelian owner pun menunggu', (t.beli('tunai',10,5000)->>'pending')::boolean AND t.stok()=0);
SELECT t.tolak('owner menyetujui', format('SELECT public.pos_purchase_decide(%L,true)', t.ajuan(5000)));
SELECT t.tolak('opname saat pembelian menunggu', 'SELECT public.pos_stock_adjust(t.obat(), 10, '''')');
SELECT t.sebagai(4);
SELECT t.ya('pembelian manager menunggu', (t.beli('bank',4,2400)->>'pending')::boolean);
SELECT t.tolak('manager menyetujui', format('SELECT public.pos_purchase_decide(%L,true)', t.ajuan(5000)));
SELECT t.ya('uang dan stok belum bergerak', (SELECT kas=t.saldo('1101') AND stok=t.saldo('1301') FROM t.awal));
WITH u AS (UPDATE public.pos_purchase_requests SET status='approved' RETURNING 1) SELECT t.ya('ajuan tidak bisa diubah langsung', (SELECT count(*) FROM u)=0);
SELECT t.sebagai(3);
SELECT t.tolak('apotek rekanan menyetujui', format('SELECT public.pos_purchase_decide(%L,true)', t.ajuan(5000)));
SELECT t.ya('apotek rekanan tidak melihat ajuan', NOT EXISTS (SELECT 1 FROM public.pos_purchase_requests));
SELECT t.sebagai(2);
SELECT t.ya('apoteker menyetujui', (public.pos_purchase_decide(t.ajuan(5000), true)->>'ok')::boolean AND t.stok()=10);
SELECT t.ya('dibukukan sekali, atas nama pencatat', (SELECT t.saldo('1301')-stok=5000 AND t.saldo('1101')-kas=-5000 FROM t.awal)
  AND (SELECT created_by_name='Uji Owner' AND approved_by_name='Uji Apoteker' AND entry_date=public.pos_today()-1 FROM public.pos_cash_entries WHERE amount=5000));
SELECT t.tolak('disetujui dua kali', format('SELECT public.pos_purchase_decide(%L,true)', t.ajuan(5000)));
SELECT t.tolak('tolak tanpa alasan', format('SELECT public.pos_purchase_decide(%L,false)', t.ajuan(2400)));
SELECT t.ya('apoteker menolak', (public.pos_purchase_decide(t.ajuan(2400), false, 'salah harga')->>'ok')::boolean AND t.stok()=10);
SELECT t.sebagai(1);
SELECT public.pos_cash_entry('{"kind":"expense","method":"tunai","account":"6101","amount":777,"description":"gaji uji"}');
SELECT public.pos_checkout(jsonb_build_object('items', jsonb_build_array(jsonb_build_object('item_id',(SELECT id FROM public.pos_items WHERE name='Uji Obat'),'qty',1)),'payments','[{"method":"tunai","amount":1000}]'::jsonb));
SELECT t.sebagai(4);
SELECT public.pos_stock_adjust((SELECT id FROM public.pos_items WHERE name='Uji Obat'), 8, 'uji');

SELECT t.sebagai(2);
SELECT t.ya('apoteker melihat stok', (SELECT stock_qty FROM public.pos_items WHERE name='Uji Obat') = 9);
SELECT t.ya('apoteker melihat pembelian', (SELECT count(*) FROM public.pos_cash_entries WHERE amount=5000) = 1);
SELECT t.ya('apoteker melihat ajuan opname', (SELECT count(*) FROM public.pos_stock_requests WHERE item_name='Uji Obat') = 1);
SELECT t.ya('gaji dan kas lain tidak terlihat', NOT EXISTS (SELECT 1 FROM public.pos_cash_entries WHERE kind <> 'purchase'));
SELECT t.ya('transaksi, tagihan, jurnal tidak terlihat', NOT EXISTS (SELECT 1 FROM public.pos_sales) AND NOT EXISTS (SELECT 1 FROM public.pos_payments)
  AND NOT EXISTS (SELECT 1 FROM public.pos_bills) AND NOT EXISTS (SELECT 1 FROM public.pos_journal));
SELECT t.ya('bukan staf (data pasien)', NOT public.is_staff());
SELECT t.tolak('apoteker berjualan', 'SELECT public.pos_checkout(''{"items":[],"payments":[]}'')');
SELECT t.ya('pembelian apoteker langsung berlaku dan ditandai', (t.beli('hutang',1,600)->>'pending') IS NULL AND t.stok()=10);
SELECT t.ya('pembelian sendiri ditandai', (SELECT approved_by=created_by FROM public.pos_cash_entries WHERE amount=600));
SELECT t.tolak('apoteker mencatat pengeluaran', 'SELECT public.pos_cash_entry(''{"kind":"expense","account":"6101","amount":1}'')');
SELECT t.tolak('apoteker membayar hutang', 'SELECT public.pos_cash_entry(''{"kind":"pay_debt","amount":1}'')');
SELECT t.tolak('apoteker stok awal', 'SELECT t.beli(''modal'',5,5)');
SELECT t.tolak('apoteker ganti email', 'SELECT public.admin_change_email(gen_random_uuid(), ''a@b.co'')');
SELECT t.tolak('apoteker opname', 'SELECT public.pos_stock_adjust(gen_random_uuid(), 1, '''')');
SELECT t.tolak('apoteker tambah barang', 'INSERT INTO public.pos_items (name) VALUES (''x'')');
WITH u AS (UPDATE public.pos_items SET price = 1 RETURNING 1) SELECT t.ya('apoteker tidak bisa mengubah harga', (SELECT count(*) FROM u) = 0);

SELECT t.sebagai(3);
SELECT t.ya('apotek rekanan tidak melihat apa pun di POS', NOT EXISTS (SELECT 1 FROM public.pos_items) AND NOT EXISTS (SELECT 1 FROM public.pos_sales)
  AND NOT EXISTS (SELECT 1 FROM public.pos_cash_entries) AND NOT EXISTS (SELECT 1 FROM public.pos_stock_requests));
SELECT t.tolak('apotek rekanan berjualan', 'SELECT public.pos_checkout(''{"items":[],"payments":[]}'')');
SELECT t.sebagai(4);
SELECT t.ya('manager tetap melihat semuanya', EXISTS (SELECT 1 FROM public.pos_sales) AND public.is_staff());
SELECT t.tolak('manager ganti email', 'SELECT public.admin_change_email((SELECT id FROM public.profiles WHERE email=''ua@x''), ''maria@b.co'')');
SELECT t.sebagai(1);
SELECT t.tolak('email milik akun lain', 'SELECT public.admin_change_email((SELECT id FROM public.profiles WHERE email=''ua@x''), ''UM@x'')');
SELECT public.admin_change_email((SELECT id FROM public.profiles WHERE email='ua@x'), ' Baru@B.co ');
SELECT t.tolak('email ganda', 'SELECT public.admin_change_email((SELECT id FROM public.profiles WHERE email=''um@x''), ''baru@b.co'')');
RESET ROLE;
SELECT t.ya('email login ikut berganti', (SELECT u.email='baru@b.co' AND i.identity_data->>'email'='baru@b.co' AND i.identity_data->>'sub'='s' FROM auth.users u JOIN auth.identities i ON i.user_id=u.id WHERE u.id='00000000-0000-0000-0000-0000000000a2'));
SELECT t.ya('jurnal seimbang', NOT EXISTS (SELECT 1 FROM public.pos_journal_lines GROUP BY journal_id HAVING sum(debit)<>sum(credit)));
SELECT 'SEMUA LOLOS' AS hasil;
ROLLBACK;
