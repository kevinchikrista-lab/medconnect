-- Uji supabase-arus-kas-peringatan.sql di database UJI (jangan di production).
-- Siapkan databasenya seperti untuk alur-kunjungan.sql (README.md).
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
BEGIN;
CREATE SCHEMA t; GRANT USAGE ON SCHEMA t TO authenticated, anon;
CREATE FUNCTION t.u(n text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-0000-0000-0000000000' || n)::uuid $$;
CREATE FUNCTION t.sebagai(n text) RETURNS void LANGUAGE sql AS $$ SELECT set_config('app.uid', t.u(n)::text, true) $$;
CREATE FUNCTION t.ya(nama text, c boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF c IS NOT TRUE THEN RAISE EXCEPTION 'GAGAL: %', nama; END IF; END $$;
CREATE FUNCTION t.sama(nama text, a numeric, b numeric) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF a IS DISTINCT FROM b THEN RAISE EXCEPTION 'GAGAL: % -> % seharusnya %', nama, a, b; END IF; END $$;
CREATE FUNCTION t.tolak(nama text, q text, pola text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN BEGIN EXECUTE q; EXCEPTION WHEN OTHERS THEN IF SQLERRM ~* pola THEN RETURN; END IF; RAISE EXCEPTION 'GAGAL: % -> pesan lain: %', nama, SQLERRM; END;
  RAISE EXCEPTION 'GAGAL: % seharusnya ditolak', nama; END $$;
CREATE FUNCTION t.saldo(a text) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$ SELECT coalesce(sum(debit-credit),0) FROM public.pos_journal_lines WHERE account=a $$;
CREATE FUNCTION t.jalan(q text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN EXECUTE q; END $$;
CREATE FUNCTION t.ada(k text) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS (SELECT 1 FROM jsonb_array_elements(public.pos_alerts()) x WHERE x->>'key' = k) $$;
CREATE FUNCTION t.al(k text) RETURNS jsonb LANGUAGE sql AS $$ SELECT x FROM jsonb_array_elements(public.pos_alerts()) x WHERE x->>'key' = k $$;
CREATE FUNCTION t.baris(c jsonb, l text) RETURNS numeric LANGUAGE sql AS $$ SELECT coalesce((SELECT (x->>'amount')::numeric FROM jsonb_array_elements(c->'rows') x WHERE x->>'label' = l), 0) $$;
-- Arus kas harus menutup: awal + semua baris = akhir = kas di neraca.
CREATE FUNCTION t.menutup(f date, u date) RETURNS boolean LANGUAGE sql AS $$
  SELECT (c->'awal'->>'tunai')::numeric + (c->'awal'->>'bank')::numeric + coalesce((SELECT sum((x->>'amount')::numeric) FROM jsonb_array_elements(c->'rows') x),0)
       = (c->'akhir'->>'tunai')::numeric + (c->'akhir'->>'bank')::numeric
     AND (c->'akhir'->>'tunai')::numeric + (c->'akhir'->>'bank')::numeric = (SELECT sum(balance) FROM public.pos_report_balance(u) WHERE code IN ('1101','1102'))
     AND (c->'bulan'->5->>'saldo')::numeric = (c->'akhir'->>'tunai')::numeric + (c->'akhir'->>'bank')::numeric
    FROM public.pos_report_cashflow(f, u) c $$;
CREATE FUNCTION t.neraca() RETURNS boolean LANGUAGE sql AS $$
  SELECT sum(CASE WHEN type='asset' THEN balance WHEN type IN ('contra_revenue','cogs','expense') THEN balance ELSE -balance END) = 0 FROM public.pos_report_balance(public.pos_today()) $$;
-- 01 owner, 02 manager, 03 kasir, 04 dokter, 07 apoteker
INSERT INTO public.profiles (auth_id, email, role, full_name) SELECT t.u(n), n, r, r FROM (VALUES ('01','owner'),('02','manager'),('03','kasir'),('04','doctor'),('07','apoteker')) v(n,r);
INSERT INTO public.patients (id, full_name) VALUES (t.u('a1'),'Budi'),(t.u('a2'),'Siti');
SET ROLE authenticated;

-- Sistem kosong: tidak ada peringatan palsu, laporan nol
SELECT t.sebagai('01');
SELECT t.ya('sistem kosong tanpa peringatan', public.pos_alerts() = '[]');
SELECT t.ya('arus kas kosong menutup', t.menutup(public.pos_today(), public.pos_today()));

-- Izin
SELECT t.sebagai(n), t.tolak('arus kas '||n, 'SELECT public.pos_report_cashflow(current_date,current_date)', 'hanya untuk Owner'),
  t.tolak('alat '||n, 'SELECT public.pos_finance_entry(''{"kind":"asset"}'')', 'Hanya Owner'), t.tolak('batal '||n, format('SELECT public.pos_cash_void(%L,''x'')', t.u('b1')), 'Hanya Owner'),
  t.tolak('samakan '||n, 'SELECT public.pos_inventory_revalue()', 'Hanya Owner'), t.tolak('susut '||n, 'SELECT public.pos_run_depreciation()', 'hanya untuk Owner') FROM unnest(ARRAY['02','03','04','07']) n;
SELECT t.sebagai(n), t.tolak('peringatan '||n, 'SELECT public.pos_alerts()', 'akses kasir') FROM unnest(ARRAY['04','07']) n;
SELECT t.sebagai('03'); SELECT t.tolak('kasir menandai opname', 'SELECT public.pos_opname_finish()', 'manajemen');
SELECT t.tolak('fungsi dalam', 'SELECT * FROM public.pos_cash_moves(current_date,current_date)', 'permission denied');
SELECT t.tolak('tulis langsung', 'INSERT INTO public.pos_opname_done DEFAULT VALUES', 'permission denied');

-- Modal, stok, penjualan
SELECT t.sebagai('01');
SELECT public.pos_cash_entry('{"kind":"capital","method":"tunai","amount":5000000}'); SELECT public.pos_cash_entry('{"kind":"capital","method":"bank","amount":20000000}');
SELECT t.jalan(format($$INSERT INTO public.pos_items (id, kind, name, unit, price, service_price, cost, track_stock, min_stock) VALUES (%L,'vaksin','Menivax','vial',300000,450000,200000,true,5),(%L,'obat','PCT','tab',1000,NULL,500,true,10),(%L,'obat','Amox','tab',2000,NULL,3000,true,0)$$, t.u('b1'), t.u('b2'), t.u('b3')));
SELECT t.sebagai('07');
SELECT public.pos_cash_entry(jsonb_build_object('kind','purchase','item_id',t.u('b1'),'qty',20,'amount',4000000,'method','bank'));
SELECT public.pos_cash_entry(jsonb_build_object('kind','purchase','item_id',t.u('b2'),'qty',100,'amount',50000,'method','hutang'));
SELECT t.sebagai('03');
SELECT public.pos_checkout(jsonb_build_object('items', jsonb_build_array(jsonb_build_object('item_id',t.u('b1'),'qty',2,'with_service',true)), 'payments', '[{"method":"tunai","amount":500000},{"method":"transfer","amount":400000,"reference":"TRF1"}]'::jsonb));
SELECT public.pos_checkout(jsonb_build_object('items', jsonb_build_array(jsonb_build_object('item_id',t.u('b2'),'qty',95)), 'payments', '[{"method":"bpjs","amount":95000}]'::jsonb));
SELECT public.pos_cash_entry('{"kind":"expense","account":"6104","method":"tunai","amount":200000,"description":"listrik"}');
SELECT public.pos_cash_entry('{"kind":"deposit","amount":300000}');
SELECT t.sebagai('01');
CREATE TEMP TABLE c AS SELECT public.pos_report_cashflow(public.pos_today(), public.pos_today()) AS j;
SELECT t.sama('penerimaan pasien tanpa BPJS', t.baris(j,'Penerimaan dari pasien'), 900000), t.sama('pembelian tanpa yang hutang', t.baris(j,'Pembelian obat & vaksin'), -4000000),
  t.sama('beban per jenis', t.baris(j,'Beban Listrik, Air & Internet'), -200000), t.sama('modal', t.baris(j,'Setoran modal'), 25000000),
  t.sama('kas tunai: setoran bank memindahkan', (j->'akhir'->>'tunai')::numeric, 5000000+500000-200000-300000), t.sama('4 baris saja', jsonb_array_length(j->'rows'), 4) FROM c;
SELECT t.ya('menutup', t.menutup(public.pos_today(), public.pos_today()) AND t.neraca());

-- Uang muka tagihan lalu lunas: penerimaan tidak dobel
SELECT public.pos_bill_create(jsonb_build_object('items', jsonb_build_array(jsonb_build_object('item_id',t.u('b1'),'qty',1)), 'jamaah', '[{"name":"Ahmad"}]'::jsonb));
SELECT public.pos_bill_pay(jsonb_build_object('bill_ids', (SELECT jsonb_agg(id) FROM public.pos_bills), 'method','tunai','reference','kas 1','amount',100000));
SELECT public.pos_bill_pay(jsonb_build_object('bill_ids', (SELECT jsonb_agg(id) FROM public.pos_bills), 'method','qris','reference','QR1'));
SELECT t.sama('uang muka tidak dobel', t.baris(public.pos_report_cashflow(public.pos_today(), public.pos_today()),'Penerimaan dari pasien'), 1200000);
SELECT public.pos_void_sale((SELECT sale_id FROM public.pos_bills), 'batal');
SELECT t.sama('nota batal mengurangi penerimaan', t.baris(public.pos_report_cashflow(public.pos_today(), public.pos_today()),'Penerimaan dari pasien'), 900000);
SELECT t.ya('menutup sesudah batal', t.menutup(public.pos_today(), public.pos_today()) AND t.neraca());

-- Alat klinik: 12.000.000, 10 bulan, sisa 1.000.000, dibeli 3 bulan lalu -> 3 kali susut 1.100.000
SELECT t.tolak('alat tanpa umur', '  SELECT public.pos_finance_entry(''{"kind":"asset","method":"bank","amount":5,"description":"x"}'')', 'umur');
SELECT t.tolak('nilai sisa terlalu besar', 'SELECT public.pos_finance_entry(''{"kind":"asset","method":"bank","amount":5,"description":"x","life_months":5,"residual":5}'')', 'Nilai sisa');
SELECT t.tolak('tanggal depan', 'SELECT public.pos_finance_entry(jsonb_build_object(''kind'',''loan'',''method'',''bank'',''amount'',5,''entry_date'',public.pos_today()+1))', 'masa depan');
SELECT public.pos_finance_entry(jsonb_build_object('kind','asset','method','modal','amount',12000000,'description','USG','life_months',10,'residual',1000000,'entry_date',(date_trunc('month',public.pos_today()) - interval '3 months' + interval '14 days')::date));
SELECT t.sama('nilai alat', t.saldo('1501'), 12000000), t.sama('susut 3 bulan', t.saldo('1591'), -3300000), t.sama('beban susut', t.saldo('6111'), 3300000);
SELECT t.sama('tidak dobel', (public.pos_run_depreciation()->>'count')::numeric, 0);
SELECT t.sama('bulan lalu kena satu kali', (SELECT amount FROM public.pos_report_pl((date_trunc('month',public.pos_today())-interval '1 month')::date, (date_trunc('month',public.pos_today())-interval '1 day')::date) WHERE code='6111'), 1100000);
SELECT public.pos_finance_entry(jsonb_build_object('kind','asset','method','tunai','amount',1000,'description','Kursi','life_months',3,'entry_date',(date_trunc('month',public.pos_today()) - interval '8 months')::date));
SELECT t.sama('pembulatan habis tepat di bulan terakhir', (SELECT sum(amount) FROM public.pos_asset_depreciation d JOIN public.pos_assets a ON a.id=d.asset_id WHERE name='Kursi'), 1000);
SELECT t.ya('menutup dengan alat', t.menutup((public.pos_today() - interval '1 year')::date, public.pos_today()) AND t.neraca());

-- Pinjaman
SELECT public.pos_finance_entry('{"kind":"loan","method":"bank","amount":10000000,"description":"Bank Kalbar"}');
SELECT t.tolak('pokok melebihi sisa', 'SELECT public.pos_finance_entry(''{"kind":"loan_pay","method":"bank","amount":10000001}'')', 'melebihi sisa');
SELECT t.tolak('bunga melebihi bayar', 'SELECT public.pos_finance_entry(''{"kind":"loan_pay","method":"bank","amount":5,"interest":6}'')', 'Bunga');
SELECT public.pos_finance_entry('{"kind":"loan_pay","method":"bank","amount":1100000,"interest":100000}');
SELECT t.sama('sisa pinjaman', -t.saldo('2301'), 9000000), t.sama('bunga', t.saldo('6112'), 100000);

-- Koreksi
SELECT t.tolak('pinjaman yang sudah dicicil', $$SELECT public.pos_cash_void((SELECT id FROM public.pos_cash_entries WHERE kind='loan'),'x')$$, 'sudah dicicil');
SELECT t.tolak('tanpa alasan', $$SELECT public.pos_cash_void((SELECT id FROM public.pos_cash_entries WHERE kind='expense'),' ')$$, 'alasan');
SELECT t.tolak('pembelian', $$SELECT public.pos_cash_void((SELECT id FROM public.pos_cash_entries WHERE kind='purchase' LIMIT 1),'x')$$, 'Opname');
CREATE TEMP TABLE k AS SELECT t.saldo('1101') AS kas;
SELECT public.pos_cash_void((SELECT id FROM public.pos_cash_entries WHERE kind='expense'), 'salah nominal');
SELECT t.sama('uangnya kembali', t.saldo('1101') - kas, 200000), t.sama('bebannya nol', t.saldo('6104'), 0) FROM k;
SELECT t.tolak('batal dua kali', $$SELECT public.pos_cash_void((SELECT id FROM public.pos_cash_entries WHERE kind='expense'),'x')$$, 'sudah dibatalkan');
SELECT t.sama('barisnya tetap ada', (SELECT count(*) FROM public.pos_cash_entries WHERE kind='expense' AND voided_at IS NOT NULL), 1);
SELECT public.pos_cash_void((SELECT id FROM public.pos_cash_entries WHERE kind='loan_pay'), 'x'); SELECT public.pos_cash_void((SELECT id FROM public.pos_cash_entries WHERE kind='loan'), 'x');
SELECT public.pos_cash_void((SELECT id FROM public.pos_assets WHERE name='USG'), 'x');
SELECT t.sama('pinjaman nol', t.saldo('2301'), 0), t.sama('susut USG ikut dibalik', t.saldo('6111'), 1000), t.sama('alat sisa kursi', t.saldo('1501'), 1000);
SELECT t.sama('yang batal tidak disusutkan lagi', (public.pos_run_depreciation()->>'count')::numeric, 0);
SELECT t.ya('menutup sesudah koreksi', t.menutup((public.pos_today() - interval '1 year')::date, public.pos_today()) AND t.neraca());

-- Peringatan stok: Menivax 18 aman (2 terjual), PCT 5 <= 10, Amox 0
SELECT t.ya('PCT menipis', t.al('stok_menipis')->>'detail' = 'PCT (5 tab)'), t.ya('Amox habis', t.al('stok_habis')->>'detail' = 'Amox'), t.ya('jual rugi', t.al('jual_rugi')->>'detail' = 'Amox');
SELECT t.ya('belum ada peringatan kedaluwarsa', NOT t.ada('kedaluwarsa') AND NOT t.ada('hampir_kedaluwarsa'));
SELECT t.jalan($$UPDATE public.pos_items SET expiry_date = public.pos_today() - 1 WHERE name='PCT'$$), t.jalan($$UPDATE public.pos_items SET expiry_date = public.pos_today() + 90 WHERE name='Menivax'$$);
SELECT t.sama('nilai yang kedaluwarsa', (t.al('kedaluwarsa')->>'amount')::numeric, 2500), t.ya('hari ke-90 ikut', t.ada('hampir_kedaluwarsa'));
SELECT t.jalan($$UPDATE public.pos_items SET expiry_date = public.pos_today() WHERE name='PCT'$$), t.jalan($$UPDATE public.pos_items SET expiry_date = public.pos_today() + 91 WHERE name='Menivax'$$);
SELECT t.ya('hari terakhir belum lewat, hari ke-91 belum ikut', NOT t.ada('kedaluwarsa') AND t.al('hampir_kedaluwarsa')->>'n' = '1');
SELECT t.jalan($$UPDATE public.pos_items SET min_stock = 0 WHERE name='PCT'$$);
SELECT t.ya('PCT 95 terjual dalam 7 hari, sisa 5: segera habis', t.al('stok_segera_habis')->>'detail' LIKE 'PCT (0 hari)%' AND NOT t.ada('stok_menipis'));
SELECT t.jalan($$UPDATE public.pos_items SET stock_qty = -3 WHERE name='Amox'$$); SELECT t.ya('minus', t.ada('stok_minus') AND NOT t.ada('stok_habis'));
SELECT t.ya('persediaan beda tidak ribut di bawah batas', NOT t.ada('persediaan_beda'));
SELECT t.jalan($$UPDATE public.pos_items SET cost = 260000 WHERE name='Menivax'$$);
SELECT t.ya('persediaan beda', t.ada('persediaan_beda')); SELECT public.pos_inventory_revalue();
SELECT t.ya('samakan menutup selisihnya', NOT t.ada('persediaan_beda') AND t.neraca()), t.sama('ulang tidak berbuat apa-apa', (public.pos_inventory_revalue()->>'diff')::numeric, 0);

-- Peringatan uang yang belum masuk
SELECT t.jalan(format($$INSERT INTO public.visit_charges (visit_date, patient_id, items) VALUES (public.pos_today(), %L, '[]'), (public.pos_today()-9, %L, '[]')$$, t.u('a1'), t.u('a2')));
SELECT t.ya('hanya kunjungan hari sebelumnya, juga yang lebih dari 7 hari', t.al('kunjungan_belum_bayar')->>'detail' LIKE 'Siti%' AND t.al('kunjungan_belum_bayar')->>'n' = '1');
SELECT public.pos_bill_create(jsonb_build_object('bill_date', public.pos_today()-3, 'items', jsonb_build_array(jsonb_build_object('item_id',t.u('b1'),'qty',1)), 'jamaah', '[{"name":"Tiga"}]'::jsonb));
SELECT t.ya('tepat 3 hari belum', NOT t.ada('tagihan_lama')); SELECT public.pos_bill_create(jsonb_build_object('bill_date', public.pos_today()-4, 'items', jsonb_build_array(jsonb_build_object('item_id',t.u('b1'),'qty',1)), 'jamaah', '[{"name":"Empat"}]'::jsonb));
SELECT t.sama('tagihan 4 hari', (t.al('tagihan_lama')->>'amount')::numeric, 300000);
SELECT t.jalan($$UPDATE public.pos_sales SET sale_date = public.pos_today()-31 WHERE receivable > 0$$); SELECT t.sama('klaim 31 hari', (t.al('piutang_lama')->>'amount')::numeric, 95000);

-- Hutang: 50.000 mundur 24 hari -> 6 hari lagi; 31 hari -> lewat
SELECT t.jalan($$UPDATE public.pos_journal SET entry_date = public.pos_today()-24 WHERE source='purchase' AND memo LIKE '%PCT%'$$);
SELECT t.ya('hutang dekat', t.ada('hutang_dekat') AND NOT t.ada('hutang_tempo'));
SELECT t.jalan($$UPDATE public.pos_journal SET entry_date = public.pos_today()-30 WHERE source='purchase' AND memo LIKE '%PCT%'$$);
SELECT t.sama('hutang lewat', (t.al('hutang_tempo')->>'amount')::numeric, 50000); SELECT t.ya('tidak disebut dua kali', NOT t.ada('hutang_dekat'));
SELECT public.pos_cash_entry('{"kind":"pay_debt","method":"tunai","amount":50000}'); SELECT t.ya('lunas', NOT t.ada('hutang_tempo'));

-- Kas: beban besar membuat sisa kas di bawah 14 hari
SELECT t.ya('kas masih aman', NOT t.ada('kas_tipis') AND NOT t.ada('kas_minus'));
SELECT public.pos_cash_entry('{"kind":"expense","account":"6101","method":"bank","amount":15000000}');
SELECT t.ya('kas menipis', t.ada('kas_tipis')); SELECT t.ya('rugi dan arus kas negatif', t.ada('rugi') AND t.ada('arus_kas_negatif'));
SELECT public.pos_cash_entry('{"kind":"expense","account":"6101","method":"bank","amount":9000000}'); SELECT t.ya('bank minus', (t.al('bank_minus')->>'amount')::numeric < 0);

-- Opname, tutup kas, batas
SELECT t.jalan($$UPDATE public.pos_items SET created_at = now() - interval '31 days'$$); SELECT t.ya('opname', t.al('opname')->>'detail' LIKE 'Belum pernah%');
SELECT t.sebagai('02'); SELECT public.pos_opname_finish(); SELECT t.ya('opname selesai', NOT t.ada('opname'));
SELECT t.ya('tutup kas', t.ada('tutup_kas') = false OR t.al('tutup_kas')->>'tab' = 'kas');
SELECT t.jalan($$UPDATE public.pos_journal SET entry_date = public.pos_today()-1 WHERE source='sale'$$); SELECT t.ya('kemarin belum dihitung', t.ada('tutup_kas'));
SELECT public.pos_count_cash(1, 'Saksi', ''); SELECT t.ya('kurang', NOT t.ada('tutup_kas') AND t.al('selisih_kas')->>'title' = 'Uang di laci kurang');
SELECT t.tolak('manajer ubah batas', 'SELECT public.pos_set_setting(''kas_minimum'', 5)', 'Hanya Owner');
SELECT t.ya('manajer tidak melihat keuangan', NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.pos_alerts()) x WHERE x->>'key' IN ('kas_tipis','rugi','bank_minus','kas_minus','arus_kas_negatif','persediaan_beda','hutang_tempo')));
SELECT t.sebagai('03'); SELECT t.ya('kasir hanya stok dan tagihan pasien', NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.pos_alerts()) x WHERE x->>'key' NOT IN ('stok_minus','stok_habis','stok_menipis','kedaluwarsa','hampir_kedaluwarsa','kunjungan_belum_bayar','tagihan_lama')) AND t.ada('stok_minus'));
SELECT t.ya('kasir tidak melihat nilai stok', NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.pos_alerts()) x WHERE x->>'key' LIKE '%kedaluwarsa' AND x->>'amount' IS NOT NULL));
SELECT t.sebagai('01'); SELECT t.ya('yang bahaya di atas', (SELECT bool_and(ok) FROM (SELECT CASE x->>'level' WHEN 'bahaya' THEN 0 WHEN 'awas' THEN 1 ELSE 2 END >= lag(CASE x->>'level' WHEN 'bahaya' THEN 0 WHEN 'awas' THEN 1 ELSE 2 END, 1, 0) OVER (ORDER BY n) AS ok FROM jsonb_array_elements(public.pos_alerts()) WITH ORDINALITY e(x,n)) q));
SELECT t.ya('menutup di akhir', t.menutup((public.pos_today() - interval '1 year')::date, public.pos_today()) AND t.menutup(public.pos_today()-1, public.pos_today()) AND t.neraca());
RESET ROLE; ROLLBACK;
SELECT 'SEMUA LOLOS' AS hasil;
