-- =============================================================================
-- KONFIRMASI JADWAL LEWAT TAUTAN WA (#/konfirmasi/:id)
--
-- Pengingat kontrol menyertakan tautan tempat pasien menjawab "Ya, saya
-- datang" atau meminta ganti hari, tanpa login. Berkas ini menggantikan
-- supabase-appointment-confirm.sql dan supabase-appointment-slots.sql:
-- - jadwal yang sudah lewat atau dibatalkan tidak bisa dijawab lagi;
-- - isi jawabannya diperiksa dan dibatasi panjangnya;
-- - dokter dan manajemen mendapat notifikasi begitu pasien minta ganti hari.
--
-- Aman diulang. Tidak mengubah data yang sudah ada.
-- =============================================================================
BEGIN;

ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS patient_response    text;         -- confirmed / reschedule
ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS patient_response_at timestamptz;
ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS proposed_date       date;
ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS proposed_time       text;
ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS response_note       text;

DROP FUNCTION IF EXISTS public.get_appointment_for_confirm(uuid);
CREATE FUNCTION public.get_appointment_for_confirm(p_id uuid)
RETURNS TABLE (id uuid, date date, time_slot text, type text, status text, doctor_id uuid,
  patient_name text, doctor_name text, patient_response text, proposed_date date, proposed_time text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT a.id, a.date, a.time_slot, a.type, a.status, a.doctor_id, coalesce(p.full_name, ''), coalesce(d.full_name, ''),
         a.patient_response, a.proposed_date, a.proposed_time
    FROM public.appointments a LEFT JOIN public.patients p ON p.id = a.patient_id LEFT JOIN public.doctors d ON d.id = a.doctor_id
   WHERE a.id = p_id AND a.status = 'scheduled' AND a.date >= (now() AT TIME ZONE 'Asia/Jakarta')::date
$fn$;

CREATE OR REPLACE FUNCTION public.submit_appointment_response(p_id uuid, p_response text, p_date date, p_time text, p_note text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE a public.appointments%ROWTYPE; v_hari date := (now() AT TIME ZONE 'Asia/Jakarta')::date; v_nama text; v_baru boolean;
BEGIN
  IF p_response IS NULL OR p_response NOT IN ('confirmed', 'reschedule') THEN RAISE EXCEPTION 'Pilihan tidak dikenal'; END IF;
  SELECT * INTO a FROM public.appointments WHERE id = p_id AND status = 'scheduled' AND date >= v_hari FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Jadwal ini sudah lewat atau tidak berlaku lagi'; END IF;
  IF p_response = 'reschedule' AND (p_date IS NULL OR p_date < v_hari OR p_date > v_hari + 366) THEN RAISE EXCEPTION 'Pilih tanggal mulai hari ini'; END IF;
  IF coalesce(p_time, '') <> '' AND p_time !~ '^\d{2}:\d{2}$' THEN RAISE EXCEPTION 'Jam tidak dikenal'; END IF;
  v_baru := p_response = 'reschedule' AND (a.patient_response IS DISTINCT FROM 'reschedule' OR a.proposed_date IS DISTINCT FROM p_date OR a.proposed_time IS DISTINCT FROM nullif(p_time, ''));

  UPDATE public.appointments SET patient_response = p_response, patient_response_at = now(),
         proposed_date = CASE WHEN p_response = 'reschedule' THEN p_date END,
         proposed_time = CASE WHEN p_response = 'reschedule' THEN nullif(p_time, '') END,
         response_note = nullif(left(trim(coalesce(p_note, '')), 300), '')
   WHERE id = p_id;

  -- Jawaban yang sama dikirim ulang tidak menambah notifikasi.
  IF v_baru THEN
    SELECT coalesce(full_name, 'Pasien') INTO v_nama FROM public.patients WHERE id = a.patient_id;
    INSERT INTO public.notifications (profile_id, title, message, type)
    SELECT pr.id, 'Pasien minta ganti hari', coalesce(v_nama, 'Pasien') || ' meminta pindah dari ' || to_char(a.date, 'DD-MM-YYYY') || ' ke ' || to_char(p_date, 'DD-MM-YYYY')
           || coalesce(' jam ' || nullif(p_time, ''), '') || '. Setujui di Kalender.', 'system'
      FROM public.profiles pr WHERE coalesce(pr.is_active, true)
       AND (pr.role = 'manager' OR pr.id = (SELECT profile_id FROM public.doctors WHERE id = a.doctor_id));
  END IF;
  RETURN 'ok';
END;
$fn$;

-- Jam yang sudah terisi, tanpa nama siapa pun.
CREATE OR REPLACE FUNCTION public.get_taken_slots(p_doctor_id uuid, p_date date)
RETURNS TABLE (time_slot text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT DISTINCT a.time_slot FROM public.appointments a
   WHERE a.doctor_id = p_doctor_id AND a.date = p_date AND a.time_slot IS NOT NULL AND coalesce(a.status, '') <> 'cancelled'
$fn$;

REVOKE ALL ON FUNCTION public.get_appointment_for_confirm(uuid), public.submit_appointment_response(uuid, text, date, text, text), public.get_taken_slots(uuid, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_appointment_for_confirm(uuid), public.submit_appointment_response(uuid, text, date, text, text), public.get_taken_slots(uuid, date) TO anon, authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- Pemeriksa (tidak mengubah apa pun): kolom 5, fungsi 3
SELECT (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'appointments' AND column_name IN ('patient_response','patient_response_at','proposed_date','proposed_time','response_note')) AS kolom,
       (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('get_appointment_for_confirm','submit_appointment_response','get_taken_slots')) AS fungsi;
