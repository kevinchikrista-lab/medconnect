-- Uji supabase-rm-hapus.sql di Postgres KOSONG milik sendiri, jangan pernah di
-- production. Siapkan dulu peran anon/authenticated dan fungsi auth.uid() yang
-- membaca app.uid. Tabel dasarnya dibuat di sini.
-- Dari akar repo: psql -d uji -f tools/verify/rm-hapus.sql   ("SEMUA LOLOS")
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
CREATE TABLE public.profiles (id uuid PRIMARY KEY, auth_id uuid, email text, role text, is_active boolean DEFAULT true, full_name text);
CREATE TABLE public.doctors (id uuid PRIMARY KEY, profile_id uuid, full_name text);
CREATE TABLE public.patients (id uuid PRIMARY KEY, full_name text);
CREATE TABLE public.medical_records (id uuid PRIMARY KEY, patient_id uuid, visit_date date);
CREATE TABLE public.patient_checkins (id uuid PRIMARY KEY, patient_id uuid, doctor_id uuid, visit_date date, payment_type text, medical_record_id uuid);
CREATE TABLE public.prescriptions (id uuid PRIMARY KEY, rx_number text, record_id uuid REFERENCES public.medical_records(id), doctor_id uuid, patient_id uuid, status text DEFAULT 'sent', approval_status text, created_at timestamptz DEFAULT now() - interval '1 day');
CREATE TABLE public.prescription_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), prescription_id uuid REFERENCES public.prescriptions(id) ON DELETE CASCADE, drug_name text);
CREATE TABLE public.certificates (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), cert_type text, cert_number text, patient_name text, doctor_name text, details jsonb, record_id uuid, issued_at timestamptz DEFAULT now());
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), profile_id uuid, title text, message text, type text, is_read boolean);
CREATE FUNCTION public.pos_my_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT role FROM public.profiles WHERE auth_id = auth.uid() AND coalesce(is_active, true) LIMIT 1 $$;
CREATE FUNCTION public.current_profile_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT id FROM public.profiles WHERE auth_id = auth.uid() $$;
CREATE FUNCTION public.current_doctor_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT d.id FROM public.doctors d JOIN public.profiles p ON p.id = d.profile_id WHERE p.auth_id = auth.uid() $$;
CREATE FUNCTION public.current_pharmacy_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT id FROM public.profiles WHERE auth_id = auth.uid() AND role = 'pharmacy' $$;
ALTER TABLE public.prescriptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY semua ON public.prescriptions TO authenticated USING (public.pos_my_role() <> 'patient');
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
\ir ../../supabase-rm-hapus.sql
\ir ../../supabase-rm-hapus.sql

BEGIN;
CREATE SCHEMA t; GRANT USAGE ON SCHEMA t TO authenticated, anon;
CREATE FUNCTION t.u(n text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-0000-0000-0000000000' || n)::uuid $$;
CREATE FUNCTION t.sebagai(n text) RETURNS void LANGUAGE sql AS $$ SELECT set_config('app.uid', t.u(n)::text, true) $$;
CREATE FUNCTION t.ya(nama text, c boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF c IS NOT TRUE THEN RAISE EXCEPTION 'GAGAL: %', nama; END IF; END $$;
CREATE FUNCTION t.tolak(nama text, q text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN BEGIN EXECUTE q; EXCEPTION WHEN raise_exception OR insufficient_privilege THEN RETURN; END; RAISE EXCEPTION 'GAGAL: % seharusnya ditolak', nama; END $$;
CREATE FUNCTION t.kena(q text) RETURNS bigint LANGUAGE plpgsql AS $$ DECLARE n bigint; BEGIN EXECUTE q; GET DIAGNOSTICS n = ROW_COUNT; RETURN n; END $$;
-- Dibaca sebagai pemilik tabel, supaya hasilnya bisa diperiksa dari akun mana pun.
CREATE FUNCTION t.n(q text) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER AS $$ DECLARE n bigint; BEGIN EXECUTE q INTO n; RETURN n; END $$;
-- 1x login, 2x profil: 1 owner, 2 dokter lain, 3 manager, 4 apotek, 5 pasien, 6 superadmin nonaktif
INSERT INTO public.profiles SELECT t.u('2'||n), t.u('1'||n), n||'@x', r, r <> 'superadmin', r FROM (VALUES (1,'owner'),(2,'doctor'),(3,'manager'),(4,'pharmacy'),(5,'patient'),(6,'superadmin')) v(n,r);
INSERT INTO public.doctors VALUES (t.u('31'), t.u('21'), 'dr. Kevin'), (t.u('32'), t.u('22'), 'dr. Lain');
INSERT INTO public.patients VALUES (t.u('40'), 'Budi');
INSERT INTO public.medical_records VALUES (t.u('50'), NULL, NULL), (t.u('51'), t.u('40'), current_date - 9);
INSERT INTO public.patient_checkins VALUES (t.u('81'), t.u('40'), t.u('32'), current_date - 5, 'bpjs', NULL), (t.u('82'), t.u('40'), t.u('32'), current_date - 9, 'umum', NULL),
 (t.u('83'), t.u('40'), t.u('32'), current_date - 6, 'umum', t.u('50')), (t.u('84'), t.u('40'), t.u('31'), current_date - 7, 'umum', NULL), (t.u('85'), t.u('40'), t.u('32'), current_date + 1, 'umum', NULL);
INSERT INTO public.prescriptions (id, rx_number, doctor_id, patient_id, record_id, approval_status) VALUES
 (t.u('61'), 'R1', t.u('31'), t.u('40'), NULL, 'approved'), (t.u('62'), 'R2', t.u('32'), t.u('40'), NULL, NULL),
 (t.u('63'), 'R3', t.u('31'), t.u('40'), t.u('50'), 'approved'), (t.u('64'), 'R4', t.u('31'), t.u('40'), NULL, 'pending');
INSERT INTO public.prescription_items (prescription_id, drug_name) SELECT id, 'obat' FROM public.prescriptions;
INSERT INTO public.certificates (cert_type, details) SELECT 'resep', jsonb_build_object('rx_id', id) FROM public.prescriptions;
INSERT INTO public.certificates (id, cert_type, cert_number, patient_name, doctor_name, details) VALUES
 (t.u('71'), 'skd', 'S1', 'Budi', 'DR.LAIN', '{"record_id":""}'), (t.u('72'), 'skd', 'S2', 'Budi', 'x', jsonb_build_object('approval', jsonb_build_object('status','approved','doctor_id', t.u('31'))));
SET ROLE authenticated;

SELECT t.sebagai(n), t.tolak('akun '||n||' menghapus langsung', format('SELECT public.rm_hapus_jalankan(''rx'', %L, '''')', t.u('61'))) FROM unnest(ARRAY['12','13','14','15','16']) n;
SELECT t.sebagai(n), t.tolak('akun '||n||' mengusulkan', format('SELECT public.rm_hapus_usul(''rx'', %L, ''x'')', t.u('61'))) FROM unnest(ARRAY['11','12','14','15','16']) n;
SELECT t.sebagai('12');
SELECT t.tolak('membaca tabelnya langsung', 'SELECT * FROM public.rm_hapus');
SELECT t.tolak('keterangan dari fungsi dalam', format('SELECT * FROM public.rm_kewajiban(''rx'', %L)', t.u('61')));
SELECT t.ya('dokter: tidak bisa hapus baris resep lewat API', t.kena('DELETE FROM public.prescriptions') = 0);
SELECT t.tolak('usul tanpa alasan', format('SELECT public.rm_hapus_usul(''rx'', %L, ''  '')', t.u('62')));
SELECT public.rm_hapus_usul('rx', t.u('62'), 'ganda');
SELECT public.rm_hapus_usul('skd', t.u('71'), 'salah');
SELECT t.tolak('usul dua kali', format('SELECT public.rm_hapus_usul(''rx'', %L, ''lagi'')', t.u('62')));
SELECT t.tolak('menyetujui usulannya sendiri', format('SELECT public.rm_hapus_jalankan(''rx'', %L, '''')', t.u('62')));
SELECT t.tolak('menolak usulan', format('SELECT public.rm_hapus_tolak(''rx'', %L)', t.u('62')));
SELECT t.ya('usul saja: resep dan obatnya masih ada', t.n('SELECT count(*) FROM public.prescriptions') = 4 AND t.n('SELECT count(*) FROM public.prescription_items') = 4);
SELECT t.sebagai('13');
SELECT public.rm_hapus_usul('rx', t.u('61'), 'dari manager');
SELECT t.ya('manager melihat semua usulan', jsonb_array_length(public.rm_hapus_daftar()) = 3);
SELECT t.sebagai('12');
SELECT t.ya('dokter hanya melihat miliknya', jsonb_array_length(public.rm_hapus_daftar()) = 2);
SELECT t.sebagai('14');
SELECT t.ya('apotek tidak melihat apa pun', public.rm_hapus_daftar() = '[]'::jsonb);

SELECT t.sebagai('11');
SELECT t.ya('owner diberi tahu', t.n(format('SELECT count(*) FROM public.notifications WHERE profile_id=%L', t.u('21'))) = 3);
SELECT t.tolak('resep yang sudah punya rekam medis', format('SELECT public.rm_hapus_jalankan(''rx'', %L, '''')', t.u('63')));
SELECT t.tolak('resep yang belum di-ACC', format('SELECT public.rm_hapus_jalankan(''rx'', %L, '''')', t.u('64')));
SELECT public.rm_hapus_tolak('rx', t.u('61'));
SELECT t.tolak('menolak dua kali', format('SELECT public.rm_hapus_tolak(''rx'', %L)', t.u('61')));
SELECT public.rm_hapus_jalankan('rx', t.u('62'), '');
SELECT t.ya('disetujui: resep, obat, dan cetakannya hilang, yang lain utuh',
  t.n('SELECT count(*) FROM public.prescriptions') = 3 AND t.n('SELECT count(*) FROM public.prescription_items') = 3 AND t.n('SELECT count(*) FROM public.certificates WHERE cert_type=''resep''') = 3);
SELECT t.ya('salinan dan alasannya tersimpan', t.n('SELECT count(*) FROM public.rm_hapus WHERE status=''dihapus'' AND alasan=''ganda'' AND jsonb_array_length(salinan->''obat'')=1 AND jsonb_array_length(salinan->''cetakan'')=1') = 1);
SELECT public.rm_hapus_jalankan('skd', t.u('71'), '');
SELECT t.ya('surat tetap ada, ditandai keluar dari daftar', t.n('SELECT count(*) FROM public.certificates WHERE cert_type=''skd''') = 2
  AND public.rm_hapus_daftar() @> jsonb_build_array(jsonb_build_object('id', t.u('71'), 'status', 'dihapus')));
SELECT t.ya('pengusul diberi tahu', t.n(format('SELECT count(*) FROM public.notifications WHERE profile_id=%L AND title=''Usulan Hapus Disetujui''', t.u('22'))) = 2
  AND t.n(format('SELECT count(*) FROM public.notifications WHERE profile_id=%L AND title=''Usulan Hapus Ditolak''', t.u('23'))) = 1);
SELECT t.sebagai('13');
SELECT public.rm_hapus_usul('rx', t.u('61'), 'usul lagi sesudah ditolak');
SELECT t.sebagai('11');
SELECT public.rm_hapus_jalankan('rx', t.u('61'), 'langsung');

-- Aplikasi menarik resep baru yang obatnya gagal tersimpan: tetap bisa.
SELECT t.sebagai('12');
INSERT INTO public.prescriptions (id, rx_number, doctor_id, patient_id, created_at) VALUES (t.u('65'), 'R5', t.u('32'), t.u('40'), now());
SELECT t.ya('resep baru tanpa obat bisa ditarik', t.kena(format('DELETE FROM public.prescriptions WHERE id=%L', t.u('65'))) = 1);
-- Pasien yang datang tanpa rekam medis.
SELECT t.tolak('kedatangan dokter lain', format('SELECT public.rm_hapus_usul(''datang'', %L, ''x'')', t.u('84')));
SELECT t.tolak('kedatangan '||n||' bukan kewajiban', format('SELECT public.rm_hapus_usul(''datang'', %L, ''x'')', t.u(n))) FROM unnest(ARRAY['82','83','85']) n;
SELECT public.rm_hapus_usul('datang', t.u('81'), 'tidak jadi diperiksa');
SELECT t.tolak('dokter menghapus kedatangan', format('SELECT public.rm_hapus_jalankan(''datang'', %L, '''')', t.u('81')));
SELECT t.sebagai('11');
SELECT public.rm_hapus_jalankan('datang', t.u('81'), '');
SELECT t.ya('kedatangan tetap ada, ditandai keluar dari daftar', t.n('SELECT count(*) FROM public.patient_checkins') = 5
  AND public.rm_hapus_daftar() @> jsonb_build_array(jsonb_build_object('id', t.u('81'), 'status', 'dihapus', 'judul', 'Kunjungan BPJS')));
RESET ROLE; SET ROLE anon;
SELECT t.tolak('tanpa login', 'SELECT public.rm_hapus_daftar()');
RESET ROLE;
SELECT 'SEMUA LOLOS' AS hasil;
ROLLBACK;
