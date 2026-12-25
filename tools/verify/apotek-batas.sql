-- Uji supabase-apotek-batas.sql di database UJI (jangan di production), sebelum
-- supabase-dokter-batas.sql dijalankan di sana, yang
-- memuat tabel klinik beserta kebijakannya.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
BEGIN;
CREATE SCHEMA t; GRANT USAGE ON SCHEMA t TO authenticated;
CREATE FUNCTION t.u(n text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-0000-0000-0000000000' || n)::uuid $$;
CREATE FUNCTION t.sebagai(n text) RETURNS void LANGUAGE sql AS $$ SELECT set_config('app.uid', t.u(n)::text, true) $$;
CREATE FUNCTION t.ya(nama text, c boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF c IS NOT TRUE THEN RAISE EXCEPTION 'GAGAL: %', nama; END IF; END $$;
CREATE FUNCTION t.tolak(nama text, q text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN BEGIN EXECUTE q; EXCEPTION WHEN raise_exception OR insufficient_privilege THEN RETURN; END; RAISE EXCEPTION 'GAGAL: % seharusnya ditolak', nama; END $$;
CREATE FUNCTION t.kena(q text) RETURNS bigint LANGUAGE plpgsql AS $$ DECLARE n bigint; BEGIN EXECUTE q; GET DIAGNOSTICS n = ROW_COUNT; RETURN n; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA t TO authenticated;
-- 1x = login, 2x = profil. 1 apotek A (boleh menyusun), 2 apotek B, 3 dokter, 4 kasir, 5 manager, 6 owner, 7-9 pasien
INSERT INTO public.profiles (id, auth_id, email, role, full_name) SELECT t.u('2'||n), t.u('1'||n), 'b'||n||'@x', r, r||n FROM (VALUES
 (1,'pharmacy'),(2,'pharmacy'),(3,'doctor'),(4,'kasir'),(5,'manager'),(6,'owner'),(7,'patient'),(8,'patient'),(9,'patient')) v(n,r);
INSERT INTO public.pharmacies (id, profile_id, name, can_prescribe) VALUES (t.u('31'), t.u('21'), 'A', true), (t.u('32'), t.u('22'), 'B', false);
INSERT INTO public.doctors (id, profile_id, full_name) VALUES (t.u('33'), t.u('23'), 'Dokter');
INSERT INTO public.patients (id, profile_id, full_name, nik, phone) SELECT t.u('4'||n), t.u('2'||n), 'Pasien '||n, '217100000000000'||n, '0811000000'||n FROM generate_series(7,9) n;
INSERT INTO public.medical_records (id, patient_id) SELECT gen_random_uuid(), t.u('4'||n) FROM generate_series(7,9) n;
INSERT INTO public.prescriptions (id, rx_number, patient_id, doctor_id, pharmacy_id, status, approval_status) VALUES
 (t.u('57'),'R7',t.u('47'),t.u('33'),t.u('31'),'sent','approved'), (t.u('58'),'R8',t.u('48'),t.u('33'),t.u('32'),'sent','approved');
INSERT INTO public.prescription_items (prescription_id, drug_name) VALUES (t.u('57'),'x'), (t.u('58'),'y');
INSERT INTO public.certificates (cert_type, patient_id, details) VALUES ('resep',t.u('47'),jsonb_build_object('rx_id',t.u('57'))), ('resep',t.u('48'),jsonb_build_object('rx_id',t.u('58'))), ('skd',t.u('49'),'{"diagnosis":"z"}');
INSERT INTO storage.objects (bucket_id, name) VALUES ('lab-files', t.u('47')||'/a.pdf'), ('lab-files', t.u('48')||'/b.pdf');
SET ROLE authenticated;

SELECT t.sebagai('11');
SELECT t.ya('apotek: hanya pasien resepnya', (SELECT array_agg(full_name) = ARRAY['Pasien 7'] FROM public.patients));
SELECT t.ya('apotek: hanya resepnya', (SELECT array_agg(rx_number) = ARRAY['R7'] FROM public.prescriptions) AND (SELECT count(*) FROM public.prescription_items) = 1);
SELECT t.ya('apotek: hanya suratnya', (SELECT count(*) FROM public.certificates) = 1);
SELECT t.ya('apotek: tanpa rekam medis, berkas lab, akun lain', NOT EXISTS (SELECT 1 FROM public.medical_records) AND NOT EXISTS (SELECT 1 FROM storage.objects) AND (SELECT count(*) FROM public.profiles) = 1);
SELECT t.ya('apotek: ubah status resepnya', t.kena(format('UPDATE public.prescriptions SET status=''completed'', completed_at=now(), needs_reacc=false WHERE id=%L', t.u('57'))) = 1);
SELECT t.ya('apotek: resep apotek lain tidak tersentuh', t.kena(format('UPDATE public.prescriptions SET status=''completed'' WHERE id=%L', t.u('58'))) = 0);
SELECT t.tolak('apotek: mengubah isi resep', format('UPDATE public.prescriptions SET notes=''x'' WHERE id=%L', t.u('57')));
SELECT t.tolak('apotek: memindah resep ke pasien lain', format('UPDATE public.prescriptions SET patient_id=%L WHERE id=%L', t.u('48'), t.u('57')));
SELECT t.ya('apotek: melengkapi data pasiennya', t.kena(format('UPDATE public.patients SET allergies=''udang'' WHERE id=%L', t.u('47'))) = 1);
SELECT t.tolak('apotek: mengambil alih profil pasien', format('UPDATE public.patients SET profile_id=%L WHERE id=%L', t.u('21'), t.u('47')));
SELECT t.ya('apotek: tidak menghapus pasien', t.kena('DELETE FROM public.patients') = 0 AND t.kena('DELETE FROM public.prescriptions') = 0);
SELECT t.tolak('apotek: resep untuk pasien yang bukan urusannya', format('INSERT INTO public.prescriptions (patient_id, pharmacy_id, drafted_by_pharmacy, approval_status) VALUES (%L,%L,%L,''pending'')', t.u('49'), t.u('31'), t.u('31')));
SELECT t.tolak('apotek: resep langsung sah', format('INSERT INTO public.prescriptions (patient_id, pharmacy_id, drafted_by_pharmacy, approval_status) VALUES (%L,%L,%L,''approved'')', t.u('47'), t.u('31'), t.u('31')));
INSERT INTO public.prescriptions (id, rx_number, patient_id, pharmacy_id, drafted_by_pharmacy, approval_status, status) VALUES (t.u('59'),'R9',t.u('47'),t.u('31'),t.u('31'),'pending','sent') RETURNING id;
INSERT INTO public.prescription_items (prescription_id, drug_name) VALUES (t.u('59'),'q') RETURNING id;
SELECT t.tolak('apotek: meng-ACC sendiri', format('UPDATE public.prescriptions SET approval_status=''approved'' WHERE id=%L', t.u('59')));
SELECT t.tolak('apotek: menambah obat pada resep sah', format('INSERT INTO public.prescription_items (prescription_id, drug_name) VALUES (%L,''q'')', t.u('57')));
SELECT t.tolak('apotek: pasien ganda (NIK)', $q$SELECT public.apotek_daftar_pasien('{"full_name":"Lain","nik":"2171000000000009"}')$q$);
SELECT t.tolak('apotek: pasien ganda (nama dan HP)', $q$SELECT public.apotek_daftar_pasien('{"full_name":"pasien 8","phone":"+628110000008"}')$q$);
SELECT t.ya('apotek: mendaftarkan pasien', public.apotek_daftar_pasien('{"full_name":"Baru","phone":"0822","birth_date":""}')->>'registered_via' = 'apotek');
SELECT t.ya('apotek: pasien barunya terlihat', (SELECT count(*) FROM public.patients) = 2);
SELECT public.apotek_beri_tahu(t.u('23'),'a','b','c'), public.apotek_beri_tahu(t.u('28'),'a','b','c');
INSERT INTO public.certificates (cert_type, patient_id, details) VALUES ('skd', t.u('47'), jsonb_build_object('approval', jsonb_build_object('created_by', t.u('21'), 'status','pending'))) RETURNING id;
SELECT t.tolak('apotek: mengesahkan suratnya sendiri', 'UPDATE public.certificates SET details = jsonb_set(details, ''{approval,status}'', ''"approved"'') WHERE cert_type=''skd''');
SELECT t.sebagai('12');
SELECT t.tolak('apotek tanpa izin menyusun', format('INSERT INTO public.prescriptions (patient_id, pharmacy_id, drafted_by_pharmacy, approval_status) VALUES (%L,%L,%L,''pending'')', t.u('48'), t.u('32'), t.u('32')));
SELECT t.ya('apotek: tidak memberi dirinya izin', t.kena('UPDATE public.pharmacies SET can_prescribe = true') = 0);
SELECT t.sebagai('14');
SELECT t.ya('kasir: baca pasien saja', (SELECT count(*) FROM public.patients) = 4 AND t.kena('UPDATE public.patients SET nik=''1''') = 0 AND NOT EXISTS (SELECT 1 FROM public.certificates) AND NOT EXISTS (SELECT 1 FROM storage.objects));
SELECT t.sebagai('17');
SELECT t.ya('pasien: berkas lab sendiri saja', (SELECT count(*) FROM storage.objects) = 1 AND (SELECT count(*) FROM public.patients) = 1);
SELECT t.sebagai('19'); SELECT t.ya('pasien lain: tidak ada berkas', NOT EXISTS (SELECT 1 FROM storage.objects));
SELECT t.sebagai('13');
SELECT t.ya('dokter: tidak berubah', (SELECT count(*) FROM public.patients) = 4 AND (SELECT count(*) FROM storage.objects) = 2 AND (SELECT count(*) FROM public.certificates) = 4 AND t.kena('UPDATE public.prescriptions SET notes=''d''') = 3);
SELECT t.ya('dokter: hanya diberi tahu sekali', (SELECT count(*) FROM public.notifications) = 1);
SELECT t.sebagai('15');
SELECT t.ya('manager: tidak berubah', (SELECT count(*) FROM public.patients) = 4 AND t.kena('UPDATE public.patients SET allergies=''-''') = 4 AND (SELECT count(*) FROM public.prescriptions) = 3);
SELECT t.sebagai('16');
SELECT t.ya('owner: tidak berubah', (SELECT count(*) FROM public.patients) = 4 AND (SELECT count(*) FROM storage.objects) = 2 AND (SELECT count(*) FROM public.prescriptions) = 3);
RESET ROLE;
SELECT 'SEMUA LOLOS';
ROLLBACK;
