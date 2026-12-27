-- Uji supabase-alur-kunjungan.sql di database UJI (jangan di production).
-- Siapkan databasenya seperti untuk stok-keuangan.sql (README.md), dengan tabel
-- staff_identities, patient_checkins, medical_records, dan prescriptions.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
BEGIN;
CREATE SCHEMA t; GRANT USAGE ON SCHEMA t TO authenticated, anon;
CREATE FUNCTION t.u(n text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-0000-0000-0000000000' || n)::uuid $$;
CREATE FUNCTION t.sebagai(n text) RETURNS void LANGUAGE sql AS $$ SELECT set_config('app.uid', t.u(n)::text, true) $$;
CREATE FUNCTION t.ya(nama text, c boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF c IS NOT TRUE THEN RAISE EXCEPTION 'GAGAL: %', nama; END IF; END $$;
CREATE FUNCTION t.tolak(nama text, q text, pola text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN BEGIN EXECUTE q; EXCEPTION WHEN OTHERS THEN IF SQLERRM ~* pola THEN RETURN; END IF; RAISE EXCEPTION 'GAGAL: % -> pesan lain: %', nama, SQLERRM; END;
  RAISE EXCEPTION 'GAGAL: % seharusnya ditolak', nama; END $$;
CREATE FUNCTION t.c(p uuid) RETURNS public.visit_charges LANGUAGE sql SECURITY DEFINER AS $$ SELECT * FROM public.visit_charges WHERE patient_id = p ORDER BY created_at DESC, updated_at DESC LIMIT 1 $$;
CREATE FUNCTION t.n(q text) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER AS $$ DECLARE n bigint; BEGIN EXECUTE q INTO n; RETURN n; END $$;
-- 01 owner-dokter, 02 manager, 03 kasir, 04 dokter klinik, 05 dokter luar, 06 apotek
INSERT INTO public.profiles (id, auth_id, email, role, full_name) SELECT t.u('1'||right(n,1)), t.u(n), n, r, r FROM (VALUES ('01','owner'),('02','manager'),('03','kasir'),('04','doctor'),('05','doctor'),('06','pharmacy')) v(n,r);
INSERT INTO public.doctors (id, profile_id, full_name) VALUES (t.u('d1'), t.u('11'), 'dr. Pemilik'), (t.u('d4'), t.u('14'), 'dr. Klinik'), (t.u('d5'), t.u('15'), 'dr. Luar');
INSERT INTO public.staff_identities (doctor_id, semua_pasien) VALUES (t.u('d4'), true);
INSERT INTO public.patients (id, full_name, phone) VALUES (t.u('a1'), 'Budi', '081'), (t.u('a2'), 'Siti', '082'), (t.u('a3'), 'Tono', '083'), (t.u('a4'), 'Rina', '084');
INSERT INTO public.pos_items (id, kind, name, price, service_price, cost, track_stock, stock_qty) VALUES
 (t.u('b1'), 'jasa_dokter', 'Konsultasi', 50000, NULL, 0, false, 0), (t.u('b2'), 'vaksin', 'Menivax', 300000, 450000, 200000, true, 10), (t.u('b3'), 'obat', 'Paracetamol 500 mg', 500, NULL, 200, true, 100);
INSERT INTO public.patient_checkins (id, patient_id, payment_type, doctor_id, visit_date) VALUES
 (t.u('c1'), t.u('a1'), 'umum', t.u('d4'), public.pos_today()), (t.u('c2'), t.u('a2'), 'bpjs', NULL, public.pos_today());
SET ROLE authenticated;

-- Status diperiksa
SELECT t.sebagai('05'); SELECT public.kunjungan_mulai(t.u('c1')); SELECT public.kunjungan_mulai(t.u('c2'));
SELECT t.ya('dokter lain tidak menandai mulai', t.n('SELECT count(*) FROM public.patient_checkins WHERE started_at IS NOT NULL') = 0);
SELECT t.sebagai('04'); SELECT public.kunjungan_mulai(t.u('c1')); SELECT public.kunjungan_mulai(t.u('c2'));
SELECT t.ya('dokter tujuan dan yang belum ditentukan ditandai', t.n('SELECT count(*) FROM public.patient_checkins WHERE started_at IS NOT NULL') = 2);

-- Katalog dan izin
SELECT t.ya('katalog tanpa harga modal', jsonb_array_length(public.kunjungan_katalog()) = 3 AND public.kunjungan_katalog()::text NOT LIKE '%cost%');
SELECT t.sebagai(n), t.tolak('katalog '||n, 'SELECT public.kunjungan_katalog()', 'hanya untuk dokter'), t.tolak('simpan '||n, 'SELECT public.kunjungan_tagihan_simpan(''{}'')', 'hanya untuk dokter') FROM unnest(ARRAY['02','03','05','06']) n;
SELECT t.sebagai(n), t.tolak('daftar kasir '||n, 'SELECT public.kunjungan_kasir()', 'akses kasir'), t.tolak('bayar '||n, format('SELECT public.kunjungan_bayar(%L,NULL,''{}'')', t.u('c1')), 'akses kasir') FROM unnest(ARRAY['04','05','06']) n;

-- Dokter mengisi tagihan
RESET ROLE;
INSERT INTO public.medical_records (id, patient_id, doctor_id, visit_date, payment_type, diagnosis) VALUES
 (t.u('e1'), t.u('a1'), t.u('d4'), public.pos_today(), 'umum', 'RAHASIA'), (t.u('e2'), t.u('a2'), t.u('d4'), public.pos_today(), 'bpjs', 'RAHASIA'), (t.u('e5'), t.u('a2'), t.u('d5'), public.pos_today(), NULL, 'x');
UPDATE public.patient_checkins SET medical_record_id = CASE id WHEN t.u('c1') THEN t.u('e1') ELSE t.u('e2') END;
INSERT INTO public.vaccinations (id, patient_id, vaccine_name, dose_number, date_given) VALUES (t.u('f1'), t.u('a1'), 'Menivax', 1, public.pos_today());
SET ROLE authenticated; SELECT t.sebagai('04');
CREATE FUNCTION pg_temp.isi(p text, rm text, isi jsonb, id uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$ SELECT public.kunjungan_tagihan_simpan(jsonb_build_object('id', id, 'patient_id', t.u(p), 'medical_record_id', CASE WHEN rm <> '' THEN t.u(rm) END, 'items', isi)) $$;
CREATE FUNCTION pg_temp.b(k text, q int, s boolean DEFAULT false) RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_object('item_id', t.u(k), 'qty', q, 'with_service', s) $$;
SELECT t.ya('kosong tidak membuat tagihan', pg_temp.isi('a1','e1','[]')->>'id' IS NULL);
SELECT t.tolak('rekam medis dokter lain', $$SELECT pg_temp.isi('a2','e5',jsonb_build_array(pg_temp.b('b1',1)))$$, 'tidak ditemukan');
SELECT t.tolak('tanpa rekam medis dan resep', $$SELECT pg_temp.isi('a3','',jsonb_build_array(pg_temp.b('b1',1)))$$, 'Simpan dulu');
SELECT t.ya('tersimpan', pg_temp.isi('a1','e1',jsonb_build_array(pg_temp.b('b1',1),pg_temp.b('b2',1,true)))->>'status' = 'menunggu');
SELECT t.tolak('tagihan kedua untuk kunjungan yang sama', $$SELECT pg_temp.isi('a1','e1',jsonb_build_array(pg_temp.b('b1',1)))$$, 'sudah punya tagihan');
SELECT t.tolak('tulis langsung', 'UPDATE public.visit_charges SET status = ''lunas''', 'permission denied');
SELECT t.sebagai('05'); SELECT t.ya('dokter luar tidak melihat tagihannya', (SELECT count(*) FROM public.visit_charges) = 0);

-- Kasir
SELECT t.sebagai('03');
SELECT t.ya('kasir tidak membaca tabelnya', (SELECT count(*) FROM public.visit_charges) = 0);
SELECT t.ya('daftar: Budi dengan 2 item, Siti tanpa tagihan', (SELECT count(*) = 2 AND bool_or(x->>'full_name' = 'Budi' AND jsonb_array_length(x->'items') = 2 AND (x->'items'->1->>'price')::numeric = 450000)
  AND bool_or(x->>'full_name' = 'Siti' AND x->>'id' IS NULL AND x->>'payment_type' = 'bpjs') FROM jsonb_array_elements(public.kunjungan_kasir()) x));
SELECT t.ya('diagnosis tidak ikut', public.kunjungan_kasir()::text NOT LIKE '%RAHASIA%');
SELECT t.ya('vaksinnya tidak ditawarkan lagi di Tagihan', (SELECT count(*) FROM public.pos_unbilled_vaccinations(public.pos_today()-1)) = 0);
CREATE FUNCTION pg_temp.bayar(i uuid, k uuid, isi jsonb, rp int) RETURNS jsonb LANGUAGE sql AS $$ SELECT public.kunjungan_bayar(i, k, jsonb_build_object('patient_id', t.u('a4'), 'customer_name', 'Orang lain', 'items', isi, 'payments', jsonb_build_array(jsonb_build_object('method','tunai','amount',rp)))) $$;
SELECT t.tolak('uang kurang', $$SELECT pg_temp.bayar((t.c(t.u('a1'))).id, NULL, jsonb_build_array(pg_temp.b('b1',1),pg_temp.b('b2',1,true)), 100)$$, 'kurang');
SELECT t.ya('gagal bayar tidak mengubah status', (t.c(t.u('a1'))).status = 'menunggu');
SELECT pg_temp.bayar((t.c(t.u('a1'))).id, NULL, jsonb_build_array(pg_temp.b('b1',1),pg_temp.b('b2',1,true)), 500000);
SELECT t.ya('lunas, sesuai isian dokter', (t.c(t.u('a1'))).status = 'lunas' AND NOT (t.c(t.u('a1'))).changed_by_cashier);
SELECT t.ya('notanya atas nama pasien dan dokter kunjungan', t.n(format('SELECT count(*) FROM public.pos_sales WHERE patient_id=%L AND doctor_id=%L AND customer_name=''Budi'' AND total=500000', t.u('a1'), t.u('d4'))) = 1);
SELECT t.tolak('bayar dua kali', $$SELECT pg_temp.bayar((t.c(t.u('a1'))).id, NULL, jsonb_build_array(pg_temp.b('b1',1)), 50000)$$, 'sudah dibayar');
SELECT pg_temp.bayar(NULL, t.u('c2'), jsonb_build_array(pg_temp.b('b1',1)), 50000);
SELECT t.ya('tanpa tagihan dokter: lunas dan tercatat isian kasir', (t.c(t.u('a2'))).status = 'lunas' AND (t.c(t.u('a2'))).changed_by_cashier);
SELECT t.ya('daftar kosong sesudah semua lunas', public.kunjungan_kasir() = '[]');
SELECT t.sebagai('04'); SELECT t.ya('dokter tidak mengubah yang lunas', pg_temp.isi('a1','e1','[]',(t.c(t.u('a1'))).id)->>'status' = 'lunas');

-- Pembatalan nota mengembalikan kunjungannya
SELECT t.sebagai('01'); SELECT public.pos_void_sale((t.c(t.u('a1'))).sale_id, 'salah'); SELECT public.pos_void_sale((t.c(t.u('a2'))).sale_id, 'salah');
SELECT t.ya('kembali menunggu', (t.c(t.u('a1'))).status = 'menunggu' AND (t.c(t.u('a1'))).sale_id IS NULL AND (t.c(t.u('a2'))).status = 'batal');
SELECT t.sebagai('03'); SELECT t.tolak('kasir menutup', 'SELECT public.kunjungan_tagihan_tutup((t.c(t.u(''a1''))).id, ''x'')', 'manajemen');
SELECT t.sebagai('02'); SELECT t.tolak('tanpa alasan', 'SELECT public.kunjungan_tagihan_tutup((t.c(t.u(''a1''))).id, '' '')', 'alasan');
SELECT public.kunjungan_tagihan_tutup((t.c(t.u('a1'))).id, 'digratiskan'); SELECT t.ya('ditutup', (t.c(t.u('a1'))).status = 'batal');

-- Resep Cepat: tagihan dulu, rekam medis menyusul
RESET ROLE; INSERT INTO public.prescriptions (patient_id, doctor_id) VALUES (t.u('a3'), t.u('d1')); SET ROLE authenticated; SELECT t.sebagai('01');
SELECT t.ya('dari resep', pg_temp.isi('a3','',jsonb_build_array(pg_temp.b('b3',10)))->>'status' = 'menunggu');
RESET ROLE; INSERT INTO public.medical_records (id, patient_id, doctor_id, visit_date) VALUES (t.u('e3'), t.u('a3'), t.u('d1'), public.pos_today()); SET ROLE authenticated;
SELECT pg_temp.isi('a3','e3',jsonb_build_array(pg_temp.b('b3',12)),(t.c(t.u('a3'))).id);
SELECT t.ya('tersambung ke rekam medis, isi diperbarui', (t.c(t.u('a3'))).medical_record_id = t.u('e3') AND ((t.c(t.u('a3'))).items->0->>'qty')::int = 12);
SELECT pg_temp.isi('a3','e3','[]',(t.c(t.u('a3'))).id); SELECT t.ya('dikosongkan = ditutup', (t.c(t.u('a3'))).status = 'batal');
-- ---- Tagihan lama, bayar sebagian, bayar ulang, tanpa biaya ----
RESET ROLE;
CREATE FUNCTION t.baris(q text) RETURNS jsonb LANGUAGE sql AS $$ SELECT coalesce(jsonb_agg(x), '[]') FROM jsonb_array_elements(public.kunjungan_kasir()) x WHERE x->>'full_name' = q $$;
INSERT INTO public.patients (id, full_name, phone) VALUES (t.u('a5'), 'Lama', '085'), (t.u('a6'), 'Cicil', '086'), (t.u('a7'), 'Tanpa Daftar', '087'), (t.u('a8'), 'Peserta', '088'), (t.u('a9'), 'Luar', '089');
INSERT INTO public.medical_records (id, patient_id, doctor_id, visit_date, payment_type, location, visit_type) VALUES
 (t.u('15'), t.u('a5'), t.u('d4'), public.pos_today()-40, 'umum', 'Klinik Pratama Kasih Anugerah Prima', 'consultation'),
 (t.u('16'), t.u('a6'), t.u('d4'), public.pos_today(), 'umum', 'Klinik Pratama Kasih Anugerah Prima', 'consultation'),
 (t.u('17'), t.u('a7'), t.u('d4'), public.pos_today(), 'umum', 'Klinik Pratama Kasih Anugerah Prima', 'consultation'),
 (t.u('18'), t.u('a8'), t.u('d4'), public.pos_today(), 'bpjs', 'Klinik Pratama Kasih Anugerah Prima', 'consultation'),
 (t.u('19'), t.u('a9'), t.u('d4'), public.pos_today(), 'umum', 'Home Care', 'consultation');
INSERT INTO public.visit_charges (id, visit_date, patient_id, doctor_id, medical_record_id, payment_type, items) VALUES
 (t.u('25'), public.pos_today()-40, t.u('a5'), t.u('d4'), t.u('15'), 'umum', jsonb_build_array(pg_temp.b('b1',1))),
 (t.u('26'), public.pos_today(), t.u('a6'), t.u('d4'), t.u('16'), 'umum', jsonb_build_array(pg_temp.b('b1',1),pg_temp.b('b3',10)));
SET ROLE authenticated; SELECT t.sebagai('03');
SELECT t.ya('tagihan 40 hari lalu tetap di daftar', jsonb_array_length(t.baris('Lama')) = 1);
SELECT t.ya('kunjungan klinik tanpa pendaftaran ikut ditanyakan', t.baris('Tanpa Daftar')->0->>'record_id' = t.u('17')::text AND t.baris('Tanpa Daftar')->0->>'id' IS NULL);
SELECT t.ya('yang di luar klinik tidak', t.baris('Luar') = '[]');
-- Tanda bayar yang sama = nota yang sama
CREATE FUNCTION pg_temp.p(isi jsonb, rp int, ref uuid, rm uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_object('client_ref', ref, 'record_id', rm, 'items', isi, 'payments', jsonb_build_array(jsonb_build_object('method','tunai','amount',rp))) $$;
SELECT t.ya('kiriman ulang memberi nota yang sama', (public.kunjungan_bayar(t.u('25'), NULL, pg_temp.p(jsonb_build_array(pg_temp.b('b1',1)), 50000, t.u('71')))->>'id')
  = (public.kunjungan_bayar(t.u('25'), NULL, pg_temp.p(jsonb_build_array(pg_temp.b('b1',1)), 50000, t.u('71')))->>'id'));
SELECT t.ya('hanya satu nota', t.n(format('SELECT count(*) FROM public.pos_sales WHERE patient_id = %L', t.u('a5'))) = 1);
SELECT t.ya('penjualan biasa juga', (public.pos_bayar(pg_temp.p(jsonb_build_array(pg_temp.b('b3',1)), 500, t.u('72')))->>'id') = (public.pos_bayar(pg_temp.p(jsonb_build_array(pg_temp.b('b3',1)), 500, t.u('72')))->>'id'));
SELECT t.sebagai('02'); SELECT t.tolak('tanda milik kasir lain', $$SELECT public.pos_bayar(pg_temp.p(jsonb_build_array(pg_temp.b('b3',1)), 500, t.u('72')))$$, 'sudah tercatat');
-- Bayar sebagian
SELECT t.sebagai('03');
CREATE FUNCTION pg_temp.cicil(rp int, ref text DEFAULT NULL, m text DEFAULT 'tunai') RETURNS jsonb LANGUAGE sql AS $$ SELECT public.kunjungan_cicil(t.u('26'), NULL, jsonb_build_object('items', jsonb_build_array(pg_temp.b('b1',1),pg_temp.b('b3',10)), 'method', m, 'amount', rp, 'reference', ref)) $$;
SELECT t.tolak('tanpa uang muka oleh kasir', 'SELECT pg_temp.cicil(0)', 'manajemen');
SELECT t.tolak('uang sudah cukup', 'SELECT pg_temp.cicil(55000)', 'sudah cukup');
SELECT t.tolak('transfer tanpa bukti', $$SELECT pg_temp.cicil(20000, '', 'transfer')$$, 'bukti');
SELECT t.ya('gagal = tidak ada tagihan tersisa', t.n(format('SELECT count(*) FROM public.pos_bills WHERE patient_id = %L', t.u('a6'))) = 0);
SELECT t.ya('sisa 35.000', (pg_temp.cicil(20000)->>'sisa')::numeric = 35000);
SELECT t.ya('keluar dari daftar kasir', t.baris('Cicil') = '[]' AND (t.c(t.u('a6'))).status = 'menunggu' AND (t.c(t.u('a6'))).bill_id IS NOT NULL);
SELECT t.tolak('dibayar penuh sesudah dicicil', $$SELECT public.kunjungan_bayar(t.u('26'), NULL, pg_temp.p(jsonb_build_array(pg_temp.b('b1',1)), 50000, t.u('73')))$$, 'tab Tagihan');
SELECT t.tolak('dicicil dua kali', 'SELECT pg_temp.cicil(20000)', 'tab Tagihan');
SELECT t.sebagai('02'); SELECT t.tolak('ditutup sesudah dicicil', $$SELECT public.kunjungan_tagihan_tutup(t.u('26'), 'x')$$, 'dibayar sebagian');
SELECT t.sebagai('04'); SELECT t.ya('dokter tidak mengubah yang dicicil', pg_temp.isi('a6','16','[]',t.u('26'))->>'status' = 'dicicil');
SELECT t.sebagai('03'); SELECT public.pos_bill_pay(jsonb_build_object('bill_ids', jsonb_build_array((t.c(t.u('a6'))).bill_id), 'method','tunai','amount',35000,'reference','lunas'));
SELECT t.ya('pelunasan membuat kunjungan lunas', (t.c(t.u('a6'))).status = 'lunas' AND (t.c(t.u('a6'))).sale_id IS NOT NULL);
SELECT t.sebagai('01'); SELECT public.pos_void_sale((t.c(t.u('a6'))).sale_id, 'salah');
SELECT 'sesudah nota cicilan dibatalkan', (t.c(t.u('a6'))).status, (t.c(t.u('a6'))).bill_id IS NULL, (SELECT status FROM public.pos_bills WHERE patient_id = t.u('a6'));
-- Tanpa biaya
SELECT t.sebagai('03');
SELECT t.tolak('kasir menutup kunjungan umum', $$SELECT public.kunjungan_tanpa_biaya(t.u('17'), 'x')$$, 'manajemen');
SELECT public.kunjungan_tanpa_biaya(t.u('18'), 'Ditanggung BPJS'); SELECT t.ya('BPJS tidak ditanyakan lagi', t.baris('Peserta') = '[]');
SELECT public.kunjungan_bayar(NULL, NULL, pg_temp.p(jsonb_build_array(pg_temp.b('b1',1)), 50000, t.u('74'), t.u('17')));
SELECT t.ya('tanpa pendaftaran terbayar', (t.c(t.u('a7'))).status = 'lunas' AND t.baris('Tanpa Daftar') = '[]');
SELECT t.sebagai('04'); SELECT t.tolak('dokter mencicil', 'SELECT pg_temp.cicil(1)', 'akses kasir'), t.tolak('fungsi dalam', $$SELECT public.kunjungan_kunci(t.u('26'), NULL, NULL)$$, 'permission denied');
RESET ROLE; SET ROLE anon; SELECT t.tolak('tanpa login', 'SELECT public.kunjungan_kasir()', 'permission denied');
RESET ROLE; ROLLBACK;
SELECT 'SEMUA LOLOS';
