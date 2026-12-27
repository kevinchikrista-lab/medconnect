-- Uji supabase-konfirmasi-jadwal.sql di database UJI (jangan di production).
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
BEGIN;
CREATE SCHEMA t; GRANT USAGE ON SCHEMA t TO anon;
CREATE FUNCTION t.u(n text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-0000-0000-0000000000' || n)::uuid $$;
CREATE FUNCTION t.ya(nama text, c boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF c IS NOT TRUE THEN RAISE EXCEPTION 'GAGAL: %', nama; END IF; END $$;
CREATE FUNCTION t.tolak(nama text, q text, pola text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN BEGIN EXECUTE q; EXCEPTION WHEN OTHERS THEN IF SQLERRM ~* pola THEN RETURN; END IF; RAISE EXCEPTION 'GAGAL: % -> pesan lain: %', nama, SQLERRM; END;
  RAISE EXCEPTION 'GAGAL: % seharusnya ditolak', nama; END $$;
CREATE FUNCTION t.hari(n int) RETURNS date LANGUAGE sql AS $$ SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date + n $$;
CREATE FUNCTION t.n(q text) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER AS $$ DECLARE n bigint; BEGIN EXECUTE q INTO n; RETURN n; END $$;
INSERT INTO public.profiles (id, auth_id, email, role, full_name) VALUES (t.u('11'), t.u('01'), 'd', 'doctor', 'Dokter'), (t.u('12'), t.u('02'), 'm', 'manager', 'Manajer'), (t.u('13'), t.u('03'), 'k', 'kasir', 'Kasir');
INSERT INTO public.doctors (id, profile_id, full_name) VALUES (t.u('d1'), t.u('11'), 'dr. Uji');
INSERT INTO public.patients (id, full_name) VALUES (t.u('a1'), 'Budi');
INSERT INTO public.appointments (id, patient_id, doctor_id, date, time_slot, status) VALUES
 (t.u('c1'), t.u('a1'), t.u('d1'), t.hari(2), '09:00', 'scheduled'), (t.u('c2'), t.u('a1'), t.u('d1'), t.hari(-1), '09:00', 'scheduled'), (t.u('c3'), t.u('a1'), t.u('d1'), t.hari(2), '10:00', 'cancelled');
SET ROLE anon;
SELECT t.ya('terbaca lewat tautan', (SELECT patient_name FROM public.get_appointment_for_confirm(t.u('c1'))) = 'Budi');
SELECT t.ya('yang lewat dan batal tidak terbaca', (SELECT count(*) FROM public.get_appointment_for_confirm(t.u('c2'))) = 0 AND (SELECT count(*) FROM public.get_appointment_for_confirm(t.u('c3'))) = 0);
SELECT t.ya('jam batal tidak dihitung terisi', (SELECT array_agg(time_slot) FROM public.get_taken_slots(t.u('d1'), t.hari(2))) = ARRAY['09:00']);
SELECT t.ya('hadir', public.submit_appointment_response(t.u('c1'), 'confirmed', NULL, NULL, '') = 'ok');
SELECT t.tolak('jadwal lewat', $$SELECT public.submit_appointment_response(t.u('c2'), 'confirmed', NULL, NULL, '')$$, 'sudah lewat');
SELECT t.tolak('pilihan asing', $$SELECT public.submit_appointment_response(t.u('c1'), 'cancelled', NULL, NULL, '')$$, 'tidak dikenal');
SELECT t.tolak('tanggal lampau', $$SELECT public.submit_appointment_response(t.u('c1'), 'reschedule', t.hari(-3), '09:00', '')$$, 'mulai hari ini');
SELECT t.tolak('jam asing', $$SELECT public.submit_appointment_response(t.u('c1'), 'reschedule', t.hari(3), 'besok', '')$$, 'Jam');
SELECT public.submit_appointment_response(t.u('c1'), 'reschedule', t.hari(3), '11:00', repeat('x', 900)), public.submit_appointment_response(t.u('c1'), 'reschedule', t.hari(3), '11:00', 'x');
SELECT t.ya('satu kabar untuk dokter dan manajer, tidak untuk kasir', t.n('SELECT count(*) FROM public.notifications') = 2 AND t.n(format('SELECT count(*) FROM public.notifications WHERE profile_id = %L', t.u('13'))) = 0);
SELECT t.ya('jadwal aslinya belum berubah', t.n(format('SELECT count(*) FROM public.appointments WHERE id = %L AND date = t.hari(2) AND proposed_date = t.hari(3)', t.u('c1'))) = 1);
RESET ROLE; ROLLBACK;
SELECT 'SEMUA LOLOS';
