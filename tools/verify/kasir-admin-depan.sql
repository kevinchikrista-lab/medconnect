-- Uji supabase-kasir-admin-depan.sql di database UJI (jangan di production).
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
CREATE FUNCTION t.kena(q text) RETURNS bigint LANGUAGE plpgsql AS $$ DECLARE n bigint; BEGIN EXECUTE q; GET DIAGNOSTICS n = ROW_COUNT; RETURN n; END $$;
CREATE FUNCTION t.n(q text) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER AS $$ DECLARE n bigint; BEGIN EXECUTE q INTO n; RETURN n; END $$;
-- 01 owner-dokter, 02 manager, 03 kasir, 04 dokter klinik, 05 dokter luar, 06 apotek, 07 apoteker
INSERT INTO public.profiles (id, auth_id, email, role, full_name) SELECT t.u('1'||right(n,1)), t.u(n), n, r, r FROM (VALUES ('01','owner'),('02','manager'),('03','kasir'),('04','doctor'),('05','doctor'),('06','pharmacy'),('07','apoteker')) v(n,r);
INSERT INTO public.doctors (id, profile_id, full_name) VALUES (t.u('d1'), t.u('11'), 'dr. Pemilik'), (t.u('d4'), t.u('14'), 'dr. Klinik'), (t.u('d5'), t.u('15'), 'dr. Luar');
INSERT INTO public.staff_identities (doctor_id, semua_pasien) VALUES (t.u('d4'), true);
INSERT INTO public.patients (id, full_name, phone, nik, allergies) SELECT t.u('a'||g), 'Pasien '||g, '08'||g, '610000000000000'||g, 'ALERGI' FROM generate_series(1,5) g;
INSERT INTO public.pos_items (id, kind, name, price, service_price, cost, track_stock, stock_qty) VALUES
 (t.u('b1'), 'jasa_dokter', 'Konsultasi', 50000, NULL, 0, false, 0), (t.u('b2'), 'vaksin', 'Menivax', 300000, 450000, 200000, true, 50), (t.u('b3'), 'vaksin', 'Polio IPV', 200000, NULL, 100000, true, 50);
INSERT INTO public.patient_checkins (id, patient_id, payment_type, visit_date) VALUES (t.u('c9'), t.u('a5'), 'umum', public.pos_today() - 1);
SET ROLE authenticated;

-- Kedatangan oleh kasir
SELECT t.sebagai('03');
INSERT INTO public.patient_checkins (id, patient_id, payment_type, doctor_id, visit_date, td, umroh, travel) VALUES
 (t.u('c1'), t.u('a1'), 'umum', t.u('d4'), public.pos_today(), '120/80', true, 'Travel Contoh'), (t.u('c2'), t.u('a2'), 'umum', t.u('d4'), public.pos_today(), '', true, ' Travel Contoh '),
 (t.u('c3'), t.u('a3'), 'umum', t.u('d4'), public.pos_today(), '', true, ''), (t.u('c4'), t.u('a4'), 'bpjs', t.u('d4'), public.pos_today(), '', false, NULL);
SELECT t.ya('hanya hari ini yang terlihat', (SELECT count(*) FROM public.patient_checkins) = 4);
SELECT t.tolak('mendaftarkan hari lain', format('INSERT INTO public.patient_checkins (patient_id, payment_type, visit_date) VALUES (%L, ''umum'', public.pos_today() - 1)', t.u('a4')), 'row-level security');
SELECT t.tolak('menandai selesai sendiri', format('UPDATE public.patient_checkins SET medical_record_id = %L WHERE id = %L', t.u('e1'), t.u('c1')), 'row-level security');
SELECT t.ya('TTV diubah', t.kena(format('UPDATE public.patient_checkins SET td = ''130/80'' WHERE id = %L', t.u('c1'))) = 1);
SELECT t.sebagai('06'); SELECT t.ya('apotek tidak melihat kedatangan', (SELECT count(*) FROM public.patient_checkins) = 0);
SELECT t.sebagai('07'); SELECT t.ya('apoteker tidak melihat kedatangan', (SELECT count(*) FROM public.patient_checkins) = 0);

-- Dokter memeriksa
RESET ROLE;
INSERT INTO public.medical_records (id, patient_id, doctor_id, visit_date, payment_type, diagnosis, location, visit_type) SELECT t.u('e'||g), t.u('a'||g), t.u('d4'), public.pos_today(), 'umum', 'RAHASIA', 'Klinik Pratama Kasih Anugerah Prima', 'vaccination' FROM generate_series(1,4) g;
INSERT INTO public.medical_records (id, patient_id, doctor_id, visit_date, diagnosis, location) VALUES (t.u('e5'), t.u('a5'), t.u('d5'), public.pos_today(), 'RAHASIA', 'Tempat Lain');
UPDATE public.patient_checkins SET medical_record_id = ('00000000-0000-0000-0000-0000000000e' || right(id::text, 1))::uuid WHERE visit_date = public.pos_today();
INSERT INTO public.prescriptions (patient_id, doctor_id) VALUES (t.u('a5'), t.u('d5')), (t.u('a4'), t.u('d4'));
INSERT INTO public.appointments (patient_id, doctor_id, date, time_slot, status, notes) VALUES (t.u('a4'), t.u('d1'), public.pos_today(), '09:00', 'confirmed', 'RAHASIA'), (t.u('a5'), t.u('d5'), public.pos_today(), '10:00', 'confirmed', 'x');
INSERT INTO public.vaccinations (id, patient_id, vaccine_name, dose_number, date_given) SELECT t.u('f'||g), t.u('a'||g), 'Menivax', 1, public.pos_today() FROM generate_series(1,3) g;
SET ROLE authenticated; SELECT t.sebagai('03');
SELECT t.ya('sudah diperiksa: tidak diubah dan tidak dibatalkan', t.kena('UPDATE public.patient_checkins SET td = ''1''') = 0 AND t.kena('DELETE FROM public.patient_checkins') = 0);
SELECT t.ya('layar depan: hanya klinik ini, tanpa isi medis', jsonb_array_length(d->'medical_records') = 4 AND jsonb_array_length(d->'prescriptions') = 1 AND jsonb_array_length(d->'appointments') = 1 AND d::text NOT LIKE '%RAHASIA%') FROM (SELECT public.kunjungan_depan() d) x;
SELECT t.sebagai(n), t.tolak('layar depan '||n, 'SELECT public.kunjungan_depan()', 'akses pendaftaran'), t.tolak('travel '||n, 'SELECT public.travel_daftar()', 'akses pendaftaran') FROM unnest(ARRAY['04','05','06','07']) n;

-- Data diri
SELECT t.sebagai('03');
SELECT public.depan_ubah_pasien(t.u('a1'), '{"full_name":" Budi ","phone":"0899","allergies":"x","rm_number":"9"}');
SELECT t.ya('data diri berubah, alergi dan nomor RM tidak', t.n('SELECT count(*) FROM public.patients WHERE full_name = ''Budi'' AND phone = ''0899'' AND allergies = ''ALERGI'' AND rm_number IS NULL AND nik = ''6100000000000001''') = 1);
SELECT t.tolak('NIK milik pasien lain', $$SELECT public.depan_ubah_pasien(t.u('a1'), '{"nik":"6100000000000002"}')$$, 'sudah dipakai');
SELECT t.sebagai(n), t.tolak('ubah pasien '||n, $$SELECT public.depan_ubah_pasien(t.u('a1'), '{"phone":"1"}')$$, 'tidak mengubah') FROM unnest(ARRAY['05','06','07']) n;
SELECT t.sebagai('03');
SELECT t.ya('tanggal lahir perkiraan ikut', (public.surat_daftar_pasien('{"full_name":"Baru","birth_date":"1960-07-01","birth_date_estimated":true}')->>'birth_date_estimated')::boolean);

-- Paspor
SELECT t.ya('paspor tersimpan', public.paspor_simpan(t.u('a1'), 'c 123', t.u('a1')||'/x.jpg')->>'foto_lama' IS NULL);
SELECT t.ya('foto diganti: foto lama disebut, nomor tetap', public.paspor_simpan(t.u('a1'), '', t.u('a1')||'/y.jpg')->>'foto_lama' = t.u('a1')||'/x.jpg');
SELECT t.ya('nomor dirapikan', (SELECT passport_no = 'C123' AND file_path LIKE '%y.jpg' FROM public.patient_passports));
SELECT t.tolak('berkas pasien lain', $$SELECT public.paspor_simpan(t.u('a1'), '', t.u('a2')||'/x.jpg')$$, 'tidak sesuai');
SELECT t.tolak('tulis langsung', 'DELETE FROM public.patient_passports', 'permission denied');
SELECT t.ya('berkas diunggah kasir', t.kena($$INSERT INTO storage.objects (bucket_id, name) VALUES ('paspor', 'a/1.jpg')$$) = 1);
SELECT t.sebagai(n), t.ya('paspor terlihat '||n, (SELECT count(*) FROM public.patient_passports) = 1 AND (SELECT count(*) FROM storage.objects) = 1) FROM unnest(ARRAY['01','02','04']) n;
DO $$ DECLARE n text; BEGIN FOREACH n IN ARRAY ARRAY['05','06','07','99'] LOOP PERFORM t.sebagai(n);
  PERFORM t.ya('paspor tertutup '||n, (SELECT count(*) FROM public.patient_passports) = 0 AND (SELECT count(*) FROM storage.objects) = 0);
  PERFORM t.tolak('simpan paspor '||n, 'SELECT public.paspor_simpan(t.u(''a1''), ''x'', '''')', 'tidak menyimpan');
  PERFORM t.tolak('unggah '||n, 'INSERT INTO storage.objects (bucket_id, name) VALUES (''paspor'', ''b'')', 'row-level security'); END LOOP; END $$;

-- Kasir: travel ikut ke laporan umroh
SELECT t.sebagai('03');
CREATE FUNCTION pg_temp.b(k text, s boolean DEFAULT false) RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_object('item_id', t.u(k), 'qty', 1, 'with_service', s) $$;
CREATE FUNCTION pg_temp.bayar(c text, isi jsonb, tot numeric) RETURNS jsonb LANGUAGE sql AS $$ SELECT public.kunjungan_bayar(NULL, t.u(c), jsonb_build_object('items', isi, 'payments', jsonb_build_array(jsonb_build_object('method','tunai','amount',tot)))) $$;
SELECT t.ya('daftar kasir bertanda umroh', (SELECT count(*) FILTER (WHERE (x->>'umroh')::boolean) = 3 AND count(*) FILTER (WHERE x->>'travel' = 'Travel Contoh') = 1 AND count(*) = 4 FROM jsonb_array_elements(public.kunjungan_kasir_umroh()) x));
SELECT t.ya('tiga vaksin belum ditagih', (SELECT count(*) FROM public.pos_unbilled_vaccinations(public.pos_today() - 14)) = 3);
SELECT pg_temp.bayar('c1', jsonb_build_array(pg_temp.b('b2', true), pg_temp.b('b3')), 650000);
SELECT t.ya('lunas: masuk laporan atas nama travel', t.n($$SELECT count(*) FROM public.umroh_sales WHERE travel_name = 'Travel Contoh' AND service = 'combo' AND price = 650000 AND patient_name = 'Budi' AND doctor_name = 'dr. Klinik' AND other_items = '[]'$$) = 1);
SELECT t.ya('vaksinnya tidak ditagih dua kali', (SELECT count(*) FROM public.pos_unbilled_vaccinations(public.pos_today() - 14)) = 2);
SELECT pg_temp.bayar('c3', jsonb_build_array(pg_temp.b('b2')), 300000);
SELECT pg_temp.bayar('c4', jsonb_build_array(pg_temp.b('b2')), 300000);
SELECT t.ya('tanpa travel dan pasien biasa tidak masuk laporan', t.n('SELECT count(*) FROM public.umroh_sales') = 1);
SELECT public.kunjungan_cicil(NULL, t.u('c2'), jsonb_build_object('items', jsonb_build_array(pg_temp.b('b2')), 'method', 'tunai', 'amount', 100000));
SELECT t.ya('bayar sebagian: tagihan atas nama travel', t.n($$SELECT count(*) FROM public.pos_bills WHERE travel_name = 'Travel Contoh'$$) = 1 AND t.n('SELECT count(*) FROM public.umroh_sales') = 1);
SELECT public.pos_bill_pay(jsonb_build_object('bill_ids', (SELECT jsonb_agg(id) FROM public.pos_bills), 'method', 'transfer', 'amount', 200000, 'reference', 'TRF-1'));
SELECT t.ya('dilunasi: masuk laporan satu kali', t.n('SELECT count(*) FROM public.umroh_sales') = 2);
SELECT t.ya('nama travel tidak kembar', public.travel_daftar() = '["Travel Contoh"]');
RESET ROLE; SET ROLE anon;
SELECT t.tolak('tanpa login', 'SELECT public.kunjungan_depan()', 'permission denied'); SELECT t.tolak('tanpa login paspor', 'SELECT * FROM public.patient_passports', 'permission denied');
RESET ROLE; ROLLBACK;
SELECT 'SEMUA LOLOS';
