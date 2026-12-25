-- Uji supabase-dokter-batas.sql di database UJI (jangan di production) yang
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
-- 1x = login, 2x = profil. 1 dr. Grace (melihat semua), 2 dokter lain, 3 owner, 4 manager, 5-9 pasien
INSERT INTO public.profiles (id, auth_id, email, role, full_name) SELECT t.u('2'||n), t.u('1'||n), 'c'||n||'@x', r, r||n FROM (VALUES
 (1,'doctor'),(2,'doctor'),(3,'owner'),(4,'manager'),(5,'patient'),(6,'patient'),(7,'patient'),(8,'patient'),(9,'patient')) v(n,r);
INSERT INTO public.doctors (id, profile_id, full_name) VALUES ('357f6dbe-8331-4896-bec8-189526089903', t.u('21'), 'Grace'), (t.u('32'), t.u('22'), 'Lain'), (t.u('33'), t.u('23'), 'Kevin');
INSERT INTO public.patients (id, profile_id, full_name, nik, phone) SELECT t.u('4'||n), t.u('2'||n), 'Pasien '||n, '217100000000000'||n, '0811000000'||n FROM generate_series(5,9) n;
-- Pasien 5: rekam medis dari Kevin DAN dokter lain. 6: hanya Kevin. 7: dijadwalkan ke dokter lain.
INSERT INTO public.medical_records (patient_id, doctor_id) VALUES (t.u('45'), t.u('33')), (t.u('45'), t.u('32')), (t.u('46'), t.u('33'));
INSERT INTO public.appointments (patient_id, doctor_id, patient_name) VALUES (t.u('47'), t.u('32'), '7'), (t.u('48'), t.u('33'), '8'), (NULL, t.u('32'), 'Tamu A'), (NULL, t.u('33'), 'Tamu B');
INSERT INTO public.prescriptions (id, rx_number, patient_id, doctor_id) VALUES (t.u('55'), 'a', t.u('45'), t.u('33')), (t.u('56'), 'b', t.u('46'), t.u('33'));
INSERT INTO public.prescription_items (prescription_id, drug_name) VALUES (t.u('55'), 'x'), (t.u('56'), 'y');
INSERT INTO public.consultations (id, patient_id, doctor_id) VALUES (t.u('66'), t.u('46'), t.u('33'));
INSERT INTO public.consultation_messages (consultation_id, message) VALUES (t.u('66'), 'rahasia');
INSERT INTO public.notifications (profile_id, title) VALUES (t.u('22'), 'saya'), (t.u('23'), 'orang lain');
INSERT INTO public.leads (full_name) VALUES ('Prospek');
INSERT INTO storage.objects (bucket_id, name) VALUES ('lab-files', t.u('45')||'/a.pdf'), ('lab-files', t.u('46')||'/b.pdf'), ('letterheads', 'kop.png');
SET ROLE authenticated;

SELECT t.sebagai('12');
SELECT t.ya('dokter lain: hanya pasiennya', (SELECT array_agg(full_name ORDER BY 1) = ARRAY['Pasien 5','Pasien 7'] FROM public.patients));
SELECT t.ya('dokter lain: riwayat pasiennya lengkap', (SELECT count(*) FROM public.medical_records) = 2 AND (SELECT count(*) FROM public.prescriptions) = 1 AND (SELECT count(*) FROM public.prescription_items) = 1);
SELECT t.ya('dokter lain: jadwal sendiri dan tamunya', (SELECT count(*) FROM public.appointments) = 2);
SELECT t.ya('dokter lain: tidak ada chat, prospek, pemberitahuan orang lain', NOT EXISTS (SELECT 1 FROM public.consultation_messages) AND NOT EXISTS (SELECT 1 FROM public.leads) AND (SELECT count(*) FROM public.notifications) = 1);
SELECT t.ya('dokter lain: profil staf dan pasiennya saja', (SELECT count(*) FROM public.profiles WHERE role='patient') = 2 AND (SELECT count(*) FROM public.profiles WHERE role<>'patient') = 4);
SELECT t.ya('dokter lain: tidak mengubah profil staf lain', t.kena(format('UPDATE public.profiles SET phone=''1'' WHERE id=%L', t.u('23'))) = 0 AND t.kena(format('UPDATE public.profiles SET phone=''1'' WHERE id=%L', t.u('22'))) = 1);
SELECT t.ya('dokter lain: berkas lab pasiennya saja', (SELECT count(*) FROM storage.objects WHERE bucket_id='lab-files') = 1);
SELECT t.tolak('dokter lain: mengaku lewat rekam medis', format('INSERT INTO public.medical_records (patient_id, doctor_id) VALUES (%L,%L)', t.u('46'), t.u('32')));
SELECT t.tolak('dokter lain: mengaku lewat jadwal', format('INSERT INTO public.appointments (patient_id, doctor_id) VALUES (%L,%L)', t.u('46'), t.u('32')));
SELECT t.tolak('dokter lain: mengaku lewat vaksin', format('INSERT INTO public.vaccinations (patient_id, administered_by) VALUES (%L,%L)', t.u('46'), t.u('32')));
SELECT t.tolak('dokter lain: mengaku lewat kedatangan', format('INSERT INTO public.patient_checkins (patient_id, doctor_id) VALUES (%L,%L)', t.u('46'), t.u('32')));
SELECT t.ya('dokter lain: tidak memberi tanda sendiri', t.kena('UPDATE public.staff_identities SET semua_pasien = true') = 0);
SELECT t.tolak('dokter lain: tidak menambah tanda sendiri', format('INSERT INTO public.staff_identities (doctor_id, semua_pasien) VALUES (%L, true)', t.u('32')));
INSERT INTO public.medical_records (patient_id, doctor_id) VALUES (t.u('47'), t.u('32')) RETURNING id;
SELECT t.ya('ganda dikenali', public.pasien_sudah_terdaftar('x', '2171000000000006', '') AND public.pasien_sudah_terdaftar('pasien 8', '', '+628110000008') AND NOT public.pasien_sudah_terdaftar('pasien 8', '', ''));
INSERT INTO public.profiles (id, email, role) VALUES (t.u('71'), 'baru@x', 'patient') RETURNING id;
INSERT INTO public.patients (id, profile_id, full_name, registered_by) VALUES (t.u('72'), t.u('71'), 'Baru', t.u('22')) RETURNING id;
INSERT INTO public.medical_records (patient_id, doctor_id) VALUES (t.u('72'), t.u('32')) RETURNING id;
INSERT INTO public.notifications (profile_id, title) VALUES (t.u('23'), 'dari dokter');
SELECT t.ya('dokter lain: pasien baru terlihat', (SELECT count(*) FROM public.patients) = 3);
SELECT t.sebagai('11');
SELECT t.ya('dr. Grace: semua', (SELECT count(*) FROM public.patients) = 6 AND (SELECT count(*) FROM public.medical_records) = 5 AND (SELECT count(*) FROM public.appointments) = 4 AND (SELECT count(*) FROM public.leads) = 1 AND NOT public.dokter_terbatas());
SELECT t.sebagai('13');
SELECT t.ya('owner: semua', (SELECT count(*) FROM public.patients) = 6 AND (SELECT count(*) FROM public.medical_records) = 5 AND (SELECT count(*) FROM public.notifications) = 3);
SELECT t.sebagai('14');
SELECT t.ya('manager: semua', (SELECT count(*) FROM public.patients) = 6 AND (SELECT count(*) FROM public.medical_records) = 5 AND NOT public.pasien_sudah_terdaftar('x', '2171000000000006', ''));
SELECT t.sebagai('15');
SELECT t.ya('pasien: datanya sendiri', (SELECT count(*) FROM public.patients) = 1 AND (SELECT count(*) FROM public.medical_records) = 2);
RESET ROLE;
SELECT 'SEMUA LOLOS';
ROLLBACK;
