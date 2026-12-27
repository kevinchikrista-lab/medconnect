-- Uji supabase-surat-staf.sql di Postgres KOSONG milik sendiri, jangan pernah di
-- production. Siapkan dulu peran anon/authenticated dan fungsi auth.uid() yang
-- membaca app.uid. Dari akar repo: psql -d uji -f tools/verify/surat-staf.sql
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
CREATE TABLE public.profiles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), auth_id uuid, email text, role text, is_active boolean DEFAULT true, full_name text, phone text);
CREATE TABLE public.doctors (id uuid PRIMARY KEY, profile_id uuid, full_name text);
CREATE TABLE public.patients (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), profile_id uuid, full_name text, nik text, birth_date date, birth_date_estimated boolean DEFAULT false, gender text, phone text, address text, blood_type text, allergies text, emergency_contact text, rm_number text, registered_by uuid, registered_via text);
CREATE TABLE public.medical_records (id uuid PRIMARY KEY);
CREATE TABLE public.certificates (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), cert_type text, perihal text, cert_number text, patient_id uuid, record_id uuid, details jsonb);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), profile_id uuid, title text, message text, type text, is_read boolean);
CREATE TABLE public.practice_locations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text);
CREATE SEQUENCE public.sq; GRANT USAGE ON SEQUENCE public.sq TO authenticated;
CREATE FUNCTION public.get_next_doc_number(p_series text, p_year int) RETURNS int LANGUAGE sql AS $$ SELECT nextval('public.sq')::int $$;
CREATE FUNCTION public.pos_my_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT role FROM public.profiles WHERE auth_id = auth.uid() AND coalesce(is_active, true) LIMIT 1 $$;
CREATE FUNCTION public.current_profile_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT id FROM public.profiles WHERE auth_id = auth.uid() $$;
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['patients','medical_records','certificates','notifications','practice_locations','profiles'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('CREATE POLICY staff_all ON public.%I TO authenticated USING (coalesce(public.pos_my_role() IN (''owner'',''manager'',''doctor''), false))', t); END LOOP; END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
\ir ../../supabase-surat-staf.sql
\ir ../../supabase-surat-staf.sql

BEGIN;
CREATE SCHEMA t; GRANT USAGE ON SCHEMA t TO authenticated, anon;
CREATE FUNCTION t.u(n text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-0000-0000-0000000000' || n)::uuid $$;
CREATE FUNCTION t.sebagai(n text) RETURNS void LANGUAGE sql AS $$ SELECT set_config('app.uid', t.u(n)::text, true) $$;
CREATE FUNCTION t.ya(nama text, c boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF c IS NOT TRUE THEN RAISE EXCEPTION 'GAGAL: %', nama; END IF; END $$;
CREATE FUNCTION t.tolak(nama text, q text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN BEGIN EXECUTE q; EXCEPTION WHEN raise_exception OR insufficient_privilege THEN RETURN; END; RAISE EXCEPTION 'GAGAL: % seharusnya ditolak', nama; END $$;
CREATE FUNCTION t.kena(q text) RETURNS bigint LANGUAGE plpgsql AS $$ DECLARE n bigint; BEGIN EXECUTE q; GET DIAGNOSTICS n = ROW_COUNT; RETURN n; END $$;
CREATE FUNCTION t.n(q text) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER AS $$ DECLARE n bigint; BEGIN EXECUTE q INTO n; RETURN n; END $$;
CREATE FUNCTION t.surat(oleh text, st text DEFAULT 'pending', hal text DEFAULT 'SEHAT', rec uuid DEFAULT NULL) RETURNS text LANGUAGE sql AS $$
  SELECT format('INSERT INTO public.certificates (cert_type, perihal, patient_id, record_id, details) VALUES (''skd'', %L, %L, %L, %L)', hal, t.u('40'), rec, jsonb_build_object('approval', jsonb_build_object('status', st, 'created_by', t.u(oleh)))) $$;
-- 1 kasir, 2 apoteker, 3 kasir lain, 4 pasien, 5 apotek, 6 dokter, 7 kasir nonaktif
INSERT INTO public.profiles (id, auth_id, role, is_active) SELECT t.u('2'||n), t.u('1'||n), r, n <> 7 FROM (VALUES (1,'kasir'),(2,'apoteker'),(3,'kasir'),(4,'patient'),(5,'pharmacy'),(6,'doctor'),(7,'kasir')) v(n,r);
INSERT INTO public.doctors VALUES (t.u('31'), t.u('26'), 'dr. A');
INSERT INTO public.patients (id, full_name, birth_date, gender, phone, address, allergies, rm_number) VALUES (t.u('40'), 'Budi Santoso', '1990-01-01', '', '0812-3456-7890', 'Alamat lama', 'RAHASIA', NULL);
INSERT INTO public.patients (full_name, rm_number) SELECT 'Orang ' || g, lpad((500+g)::text, 6, '0') FROM generate_series(1, 30) g;
SET ROLE authenticated;

SELECT t.sebagai(n), t.tolak('akun '||n||' mencari', 'SELECT public.surat_cari_pasien(''budi'')'), t.tolak('akun '||n||' menyusun', t.surat('2'||right(n,1))) FROM unnest(ARRAY['14','15','17']) n;
SELECT t.sebagai('11');
SELECT t.ya('dua huruf: tidak ada hasil', public.surat_cari_pasien('bu') = '[]');
SELECT t.ya('nama, HP, dan nomor RM ditemukan', jsonb_array_length(public.surat_cari_pasien('BUDI')) = 1 AND jsonb_array_length(public.surat_cari_pasien('34567890')) = 1 AND jsonb_array_length(public.surat_cari_pasien('000505')) = 1);
SELECT t.ya('paling banyak 10, dan persen tidak berarti semua', jsonb_array_length(public.surat_cari_pasien('orang')) = 10 AND public.surat_cari_pasien('%%%') = '[]');
SELECT t.ya('hanya identitas', public.surat_cari_pasien('budi')::text NOT LIKE '%RAHASIA%');
SELECT public.surat_lengkapi_pasien(t.u('40'), '{"birth_date":"2000-02-02","gender":"Laki-laki","address":"Baru"}');
SELECT t.ya('yang kosong terisi, yang ada tidak ditimpa', t.n('SELECT count(*) FROM public.patients WHERE full_name=''Budi Santoso'' AND birth_date=''1990-01-01'' AND gender=''Laki-laki'' AND address=''Alamat lama'' AND length(rm_number)=6') = 1);
SELECT t.tolak('daftar ganda', $$SELECT public.surat_daftar_pasien('{"full_name":"budi santoso","birth_date":"1990-01-01"}')$$);
SELECT t.ya('pasien baru dapat nomor RM', length(public.surat_daftar_pasien('{"full_name":"Pasien Baru","birth_date":"1999-01-01","gender":"Perempuan"}')->>'rm_number') = 6);
SELECT t.ya('draft surat sehat diterima', t.kena(t.surat('21')) = 1);
SELECT t.tolak('surat yang langsung sah', t.surat('21', 'approved'));
SELECT t.tolak('surat sakit', t.surat('21', 'pending', 'SAKIT'));
SELECT t.tolak('atas nama akun lain', t.surat('22'));
SELECT t.tolak('langsung tertaut ke rekam medis', t.surat('21', 'pending', 'SEHAT', t.u('50')));
SELECT t.ya('tidak bisa meng-ACC atau menghapus', t.kena('UPDATE public.certificates SET cert_number=''x''') = 0 AND t.kena('DELETE FROM public.certificates') = 0);
SELECT t.ya('tabel pasien dan rekam medis tetap tertutup', (SELECT count(*) FROM public.patients) = 0 AND (SELECT count(*) FROM public.medical_records) = 0);
SELECT public.surat_beri_tahu(t.u('26'), 'a', 'b'); SELECT public.surat_beri_tahu(t.u('24'), 'a', 'b');
SELECT t.ya('hanya dokter yang bisa diberi tahu', t.n('SELECT count(*) FROM public.notifications') = 1);
SELECT t.sebagai('13'); SELECT t.ya('kasir lain tidak melihat suratnya', (SELECT count(*) FROM public.certificates) = 0);
SELECT t.sebagai('12'); SELECT t.ya('apoteker juga bisa', t.kena(t.surat('22')) = 1); SELECT t.ya('apoteker melihat suratnya sendiri saja', (SELECT count(*) FROM public.certificates) = 1);
RESET ROLE; SET ROLE anon;
SELECT t.tolak('tanpa login', 'SELECT public.surat_cari_pasien(''budi'')');
RESET ROLE; ROLLBACK;
SELECT 'SEMUA LOLOS';
