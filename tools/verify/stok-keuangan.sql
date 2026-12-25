-- Uji supabase-stok-keuangan.sql di database UJI (jangan di production).
-- Cara pakai ada di tools/verify/README.md. Berhenti di kegagalan pertama.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
BEGIN;
CREATE SCHEMA t; GRANT USAGE ON SCHEMA t TO authenticated, anon;
CREATE TABLE t.k (n text PRIMARY KEY, v text); GRANT ALL ON t.k TO authenticated;
INSERT INTO public.profiles (auth_id, email, role, full_name) VALUES
 ('00000000-0000-0000-0000-000000000001','o@x','owner','Kevin'), ('00000000-0000-0000-0000-000000000002','a@x','manager','Anis'),
 ('00000000-0000-0000-0000-000000000003','f@x','manager','Fitri'), ('00000000-0000-0000-0000-000000000004','k@x','kasir','Syifa'),
 ('00000000-0000-0000-0000-000000000005','p@x','pharmacy','Rekanan');
CREATE FUNCTION t.sebagai(n int) RETURNS void LANGUAGE sql AS $$ SELECT set_config('app.uid', '00000000-0000-0000-0000-00000000000' || n, true) $$;
CREATE FUNCTION t.ya(nama text, c boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF c IS NOT TRUE THEN RAISE EXCEPTION 'GAGAL: %', nama; END IF; END $$;
CREATE FUNCTION t.tolak(nama text, q text, pola text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE q; EXCEPTION WHEN OTHERS THEN
    IF SQLERRM ~* pola THEN RETURN; END IF; RAISE EXCEPTION 'GAGAL: % -> pesan lain: %', nama, SQLERRM; END;
  RAISE EXCEPTION 'GAGAL: % seharusnya ditolak', nama;
END $$;
CREATE FUNCTION t.saldo(a text) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$ SELECT coalesce(sum(debit-credit),0) FROM public.pos_journal_lines WHERE account=a $$;
CREATE FUNCTION t.seimbang() RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT NOT EXISTS (SELECT 1 FROM public.pos_journal_lines GROUP BY journal_id HAVING sum(debit)<>sum(credit)) $$;
CREATE FUNCTION t.v(x text) RETURNS text LANGUAGE sql AS $$ SELECT v FROM t.k WHERE n=x $$;
CREATE FUNCTION t.stok(x text) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$ SELECT stock_qty FROM public.pos_items WHERE name=x $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA t TO authenticated, anon;
INSERT INTO public.doctors(id, full_name) VALUES ('00000000-0000-0000-0000-0000000000d1','Regina');
INSERT INTO public.patients(id, full_name, phone) VALUES ('00000000-0000-0000-0000-0000000000e1','Pasien Satu','081');
INSERT INTO public.vaccinations(id, patient_id, vaccine_name, dose_number, date_given, administered_by, approval_status)
 VALUES ('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000e1','Influenza',1,public.pos_today(),'00000000-0000-0000-0000-0000000000d1','approved');
SET ROLE authenticated;

-- Stok Opening -> stok kasir
SELECT t.sebagai(2);
INSERT INTO public.stock_openings(opening_date, filename, rows) VALUES (public.pos_today(),'a.xlsx','[]');
INSERT INTO t.k SELECT 'so', id FROM public.stock_openings;
INSERT INTO t.k SELECT 'r1', public.pos_stock_sync(t.v('so')::uuid, '[{"name":"Menivax","qty":60,"cost":200000,"price":350000,"unit":"vial"},{"name":"menivax ","qty":40,"cost":200000,"price":350000},{"name":"Polio Novapol","qty":50,"cost":100000,"price":150000},{"name":"PCT","qty":10,"cost":0,"price":1000}]');
SELECT t.ya('3 barang baru, batch dijumlahkan', (t.v('r1')::jsonb->>'baru')::int=3 AND t.stok('Menivax')=100);
SELECT t.ya('persediaan dibukukan', t.saldo('1301')=20000000+5000000+0.01 AND t.seimbang());
SELECT t.ya('terapkan ulang tidak menggandakan', (public.pos_stock_sync(t.v('so')::uuid, '[{"name":"Menivax","qty":100}]')->>'sama')::int=1);
SELECT t.sebagai(4);
SELECT t.ya('kasir tidak melihat stok opening', (SELECT count(*) FROM public.stock_openings)=0);
SELECT t.tolak('kasir terapkan', format('SELECT public.pos_stock_sync(%L,''[]'')', t.v('so')), 'manajemen');

-- Opname
SELECT t.sebagai(2);
INSERT INTO t.k SELECT 'men', id FROM public.pos_items WHERE name='Menivax';
INSERT INTO t.k SELECT 'pol', id FROM public.pos_items WHERE name='Polio Novapol';
INSERT INTO t.k SELECT 'pct', id FROM public.pos_items WHERE name='PCT';
SELECT t.tolak('ubah stok langsung', format('UPDATE public.pos_items SET stock_qty=5 WHERE id=%L', t.v('men')), 'hanya berubah lewat');
SELECT t.tolak('isi stok saat insert', 'INSERT INTO public.pos_items(name,stock_qty) VALUES (''x'',5)', 'Stok awal');
UPDATE public.pos_items SET service_price = price + 150000 WHERE id = t.v('men')::uuid;
SELECT t.tolak('stok awal untuk barang lama', format('SELECT public.pos_cash_entry(''{"kind":"purchase","method":"modal","item_id":"%s","qty":5,"amount":5}'')', t.v('men')), 'barang baru');
SELECT t.ya('opname manajer menunggu', (public.pos_stock_adjust(t.v('men')::uuid, 97, 'pecah')->>'pending')::boolean AND t.stok('Menivax')=100);
SELECT t.ya('HPP kosong tetap menunggu', (public.pos_stock_adjust(t.v('pct')::uuid, 9, '')->>'pending')::boolean);
SELECT t.tolak('manajer lain menyetujui', 'SELECT public.pos_stock_decide(ARRAY(SELECT id FROM public.pos_stock_requests), true)', 'Hanya Owner');
SELECT t.tolak('manajer ubah batas', 'SELECT public.pos_set_setting(''stock_adjust_limit'', 1e9)', 'Hanya Owner');

-- Diskon travel dan tagihan rombongan: (500.000 - 150.000) + 150.000 = 500.000
SELECT t.sebagai(1);
INSERT INTO public.pos_discounts(name, item_id, amount) VALUES ('Al-Barokah', t.v('men')::uuid, 150000);
INSERT INTO t.k SELECT 'disc', id FROM public.pos_discounts;
SELECT t.sebagai(5);
SELECT t.tolak('apotek buat tagihan', 'SELECT public.pos_bill_create(''{}'')', 'tidak punya akses');
SELECT t.sebagai(4);
INSERT INTO t.k SELECT 'b', public.pos_bill_create(format('{"travel_name":"Al-Barokah","doctor_id":"00000000-0000-0000-0000-0000000000d1","items":[{"item_id":"%s","qty":1,"with_service":true,"discount_id":"%s"},{"item_id":"%s","qty":1}],"jamaah":[{"name":"A, Bin X"},{"name":"B"},{"name":"C"},{"name":" "}]}', t.v('men'), t.v('disc'), t.v('pol'))::jsonb);
SELECT t.ya('3 tagihan @500.000', (t.v('b')::jsonb->>'count')::int=3 AND (t.v('b')::jsonb->>'total')::numeric=500000);
SELECT t.ya('belum lunas = belum pendapatan', t.saldo('4102')=0 AND t.saldo('1102')=0);
SELECT t.tolak('tanpa bukti', format('SELECT public.pos_bill_pay(''{"bill_ids":%s,"method":"tunai"}'')', t.v('b')::jsonb->'ids'), 'Bukti bayar wajib');
-- Uang muka C 200.000 tunai
SELECT t.ya('uang muka', (public.pos_bill_pay(jsonb_build_object('bill_ids', jsonb_build_array(t.v('b')::jsonb->'ids'->2), 'method','tunai','reference','KAS-1','amount',200000))->>'lunas')::int=0);
SELECT t.ya('status sebagian', (SELECT status='sebagian' AND paid=200000 FROM public.pos_bills WHERE id=(t.v('b')::jsonb->'ids'->>2)::uuid));
SELECT t.ya('uang muka = kewajiban', t.saldo('2201')=-200000 AND t.saldo('1101')=200000 AND t.saldo('4102')=0);
SELECT t.tolak('kelebihan bayar', format('SELECT public.pos_bill_pay(''{"bill_ids":["%s"],"method":"tunai","reference":"KAS-9","amount":400000}'')', t.v('b')::jsonb->'ids'->>2), 'Melebihi');
SELECT t.tolak('kasir batalkan yang sudah ada uangnya', format('SELECT public.pos_bill_cancel(%L,''x'')', t.v('b')::jsonb->'ids'->>2), 'Owner');
-- Satu transfer 1.300.000 melunasi tiga orang
SELECT t.ya('pelunasan rombongan', (public.pos_bill_pay(jsonb_build_object('bill_ids', t.v('b')::jsonb->'ids','method','transfer','reference','BCA 778'))->>'lunas')::int=3);
SELECT t.ya('semua lunas dan bernota', (SELECT bool_and(status='lunas' AND paid=total AND sale_id IS NOT NULL) FROM public.pos_bills));
SELECT t.ya('uang tepat: bank 1.300.000, kas 200.000, uang muka 0', t.saldo('1102')=1300000 AND t.saldo('1101')=200000 AND t.saldo('2201')=0);
SELECT t.ya('pendapatan bersih 1.500.000', -(t.saldo('4102')+t.saldo('4103')+t.saldo('4901'))=1500000 AND t.seimbang());
SELECT t.ya('stok turun 3', t.stok('Menivax')=97 AND t.stok('Polio Novapol')=47);
SELECT t.tolak('bayar dua kali', format('SELECT public.pos_bill_pay(''{"bill_ids":%s,"method":"tunai","reference":"KAS-2"}'')', t.v('b')::jsonb->'ids'), 'sudah lunas');
SELECT public.pos_bill_create(format('{"items":[{"item_id":"%s"}],"jamaah":[{"name":"D"}]}', t.v('pol'))::jsonb);
SELECT t.tolak('bukti dipakai ulang', format('SELECT public.pos_bill_pay(''{"bill_ids":["%s"],"method":"transfer","reference":"bca 778"}'')', (SELECT id FROM public.pos_bills WHERE customer_name='D')), 'sudah pernah dipakai');
SELECT t.ya('kasir tidak melihat cashback', (SELECT count(*) FROM public.umroh_sales)=0);
SELECT t.tolak('kasir tulis tagihan langsung', 'INSERT INTO public.pos_bills(bill_no,customer_name,items,total,status) VALUES (''x'',''x'',''[]'',1,''lunas'')', 'row-level');
UPDATE public.pos_bills SET status='batal'; -- tanpa kebijakan UPDATE: 0 baris
SELECT t.ya('kasir tidak bisa ubah tagihan langsung', NOT EXISTS (SELECT 1 FROM public.pos_bills WHERE status='batal'));

-- Vaksin belum ditagih
SELECT t.ya('ada 1 suntikan belum ditagih', (SELECT count(*) FROM public.pos_unbilled_vaccinations(public.pos_today()-7))=1);
SELECT public.pos_bill_create(format('{"items":[{"item_id":"%s"}],"jamaah":[{"name":"Pasien Satu","vaccination_id":"00000000-0000-0000-0000-0000000000f1"}]}', t.v('pol'))::jsonb);
SELECT t.ya('sudah ditagih, hilang dari daftar', (SELECT count(*) FROM public.pos_unbilled_vaccinations(public.pos_today()-7))=0);
SELECT t.tolak('tagih dua kali', format('SELECT public.pos_bill_create(''{"items":[{"item_id":"%s"}],"jamaah":[{"name":"Pasien Satu","vaccination_id":"00000000-0000-0000-0000-0000000000f1"}]}'')', t.v('pol')), 'sudah pernah ditagih');

-- Opname disetujui sesudah ada penjualan: selisih -3 diterapkan pada 97
SELECT t.sebagai(1);
SELECT public.pos_stock_decide(ARRAY(SELECT id FROM public.pos_stock_requests WHERE item_name='Menivax'), true);
SELECT t.ya('selisih, bukan angka akhir', t.stok('Menivax')=94 AND t.saldo('6108')=600000);
SELECT t.ya('stok opening siang hari memperhitungkan penjualan', (public.pos_stock_sync(t.v('so')::uuid, '[{"name":"Polio Novapol","qty":50}]')->>'sama')::int=1);
SELECT public.pos_set_setting('stock_adjust_limit', 100000);
SELECT t.sebagai(3);
SELECT t.ya('di bawah batas langsung', NOT (public.pos_stock_adjust(t.v('pol')::uuid, 46, 'pecah') ? 'pending') AND t.stok('Polio Novapol')=46);

-- Pemeriksaan transfer
SELECT t.ya('transfer rombongan terjaring', (SELECT amount=1300000 AND checked_at IS NULL FROM public.pos_transfers(public.pos_today(), public.pos_today())));
SELECT public.pos_transfer_check(public.pos_today(), 'BCA 778', true, '');
SELECT t.ya('tercatat pemeriksanya', (SELECT checked_by_name='Fitri' FROM public.pos_transfers(public.pos_today(), public.pos_today())));
SELECT public.pos_bill_pay(jsonb_build_object('bill_ids',(SELECT jsonb_agg(id) FROM public.pos_bills WHERE customer_name='D'),'method','transfer','reference','BCA 1'));
SELECT t.ya('150.000 tidak perlu dicek', (SELECT count(*) FROM public.pos_transfers(public.pos_today(), public.pos_today()))=1);
SELECT public.pos_bill_create(format('{"items":[{"item_id":"%s","qty":4}],"jamaah":[{"name":"E"}]}', t.v('pol'))::jsonb);
SELECT public.pos_bill_pay(jsonb_build_object('bill_ids',(SELECT jsonb_agg(id) FROM public.pos_bills WHERE customer_name='E'),'method','transfer','reference','BCA 2'));
SELECT t.tolak('periksa catatan sendiri', 'SELECT public.pos_transfer_check(public.pos_today(),''BCA 2'',true,'''')', 'tidak boleh memeriksanya sendiri');

-- Tutup kas
SELECT t.sebagai(4);
SELECT t.tolak('hitung sendirian', 'SELECT public.pos_count_cash(1,''syifa'','''')', 'orang kedua');
SELECT t.ya('selisih kas -5.000', (public.pos_count_cash(195000,'Tansilin','')->>'diff')::numeric=-5000);
SELECT t.tolak('kasir bukukan selisih', 'SELECT public.pos_post_cash_diff((SELECT id FROM public.pos_cash_counts))', 'Hanya Owner');
SELECT t.sebagai(1);
SELECT public.pos_post_cash_diff((SELECT id FROM public.pos_cash_counts));
SELECT t.ya('kas = fisik', t.saldo('1101')=195000 AND t.saldo('6110')=5000);

-- Cashback
SELECT t.ya('3 jamaah masuk laporan umroh sebagai combo', (SELECT count(*)=3 AND bool_and(service='combo' AND price=500000 AND cashback_amount IS NULL AND doctor_name='Regina') AND bool_or(patient_name='A  Bin X') FROM public.umroh_sales));
UPDATE public.umroh_sales SET cashback_amount=50000;
INSERT INTO public.umroh_sales(invoice_no, patient_name, travel_name, cashback_amount) VALUES ('PJ1','Lama','Al-Barokah',50000);
SELECT t.sebagai(2);
SELECT t.tolak('manajer mencairkan', 'SELECT public.cashback_pay(ARRAY(SELECT id FROM public.umroh_sales),200000,''bank'',''x'')', 'Hanya Owner');
SELECT t.tolak('manajer tandai langsung', 'UPDATE public.umroh_sales SET cashback_paid=true', 'Hanya Owner');
SELECT t.sebagai(1);
SELECT t.tolak('total berubah', 'SELECT public.cashback_pay(ARRAY(SELECT id FROM public.umroh_sales),1,''bank'',''x'')', 'sudah berubah');
SELECT public.cashback_pay(ARRAY(SELECT id FROM public.umroh_sales),200000,'bank','TRF 9');
SELECT t.ya('pencairan tercatat; hanya penjualan POS yang dibukukan', (SELECT count(*)=1 AND bool_and(amount=200000 AND booked=150000 AND jsonb_array_length(rows)=4) FROM public.cashback_payouts) AND t.saldo('6109')=150000);
SELECT t.tolak('bayar dua kali', 'SELECT public.cashback_pay(ARRAY(SELECT id FROM public.umroh_sales),200000,''bank'',''x'')', 'Tidak ada cashback');
SELECT t.tolak('batalkan nota yang cashback-nya sudah dibayar', format('SELECT public.pos_void_sale(%L,''salah'')', (SELECT sale_id FROM public.pos_bills WHERE customer_name='C')), 'sudah dibayar');
SELECT public.cashback_void((SELECT id FROM public.cashback_payouts), 'salah travel');
SELECT t.ya('pencairan dibatalkan bersih', t.saldo('6109')=0 AND NOT EXISTS (SELECT 1 FROM public.umroh_sales WHERE cashback_paid) AND NOT EXISTS (SELECT 1 FROM public.pos_cash_entries WHERE account='6109'));

-- Nota C dibatalkan: 200.000 tunai + 300.000 transfer kembali
SELECT public.pos_void_sale((SELECT sale_id FROM public.pos_bills WHERE customer_name='C'),'batal berangkat');
SELECT t.ya('tagihan ikut batal, keluar dari cashback', (SELECT status='batal' FROM public.pos_bills WHERE customer_name='C') AND (SELECT count(*) FROM public.umroh_sales)=3);
SELECT t.ya('uang keluar benar', t.saldo('1101')=-5000 AND t.saldo('2201')=0 AND t.seimbang());

-- Uang muka lalu batal
SELECT public.pos_bill_pay(jsonb_build_object('bill_ids',(SELECT jsonb_agg(id) FROM public.pos_bills WHERE customer_name='Pasien Satu'),'method','qris','reference','QR-1','amount',50000));
SELECT public.pos_bill_cancel((SELECT id FROM public.pos_bills WHERE customer_name='Pasien Satu'),'tidak jadi');
SELECT t.ya('uang muka kembali', t.saldo('2201')=0 AND t.seimbang());
-- Harga naik sesudah ditagih
SELECT public.pos_bill_create(format('{"items":[{"item_id":"%s"}],"jamaah":[{"name":"F"}]}', t.v('pol'))::jsonb);
UPDATE public.pos_items SET price=100000 WHERE id=t.v('pol')::uuid;
SELECT t.tolak('harga berubah', 'SELECT public.pos_bill_pay(jsonb_build_object(''bill_ids'',(SELECT jsonb_agg(id) FROM public.pos_bills WHERE customer_name=''F''),''method'',''tunai'',''reference'',''KAS-7''))', 'berubah sejak ditagih|melebihi|kurang');
RESET ROLE; SET ROLE anon; SELECT set_config('app.uid','',true);
SELECT t.tolak('tanpa login', 'SELECT public.cashback_void(gen_random_uuid(),''x'')', 'permission denied');
RESET ROLE;
SELECT 'SEMUA LOLOS' AS hasil;
ROLLBACK;
