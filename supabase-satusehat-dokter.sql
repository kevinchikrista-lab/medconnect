-- =============================================================================
-- DOKTER YANG DISAMBUNGKAN KE SATUSEHAT
--
-- Keputusan pemilik klinik: hanya dokter yang ditandai di sini yang
-- kunjungannya boleh dikirim ke SATUSEHAT. Bawaannya TIDAK disambungkan, jadi
-- akun dokter baru tidak pernah ikut terkirim dengan sendirinya.
--
-- Tandanya di staff_identities, yang hanya bisa dibaca dan diubah Owner dan
-- Super Admin (aturannya dari supabase-satusehat-isian.sql).
--
-- Jalankan sekali di Supabase SQL editor, sesudah supabase-satusehat-isian.sql.
-- Aman diulang. Tidak mengubah NIK atau data lain yang sudah terisi.
-- =============================================================================
BEGIN;

ALTER TABLE public.staff_identities
  ADD COLUMN IF NOT EXISTS satusehat boolean NOT NULL DEFAULT false;

INSERT INTO public.staff_identities (doctor_id, satusehat)
SELECT id, true FROM public.doctors
WHERE id IN ('0d39a425-2c05-446c-8d9c-ca9465c92cce',  -- dr. Kevin Chikrista
             '357f6dbe-8331-4896-bec8-189526089903')  -- dr. Regina Grace
ON CONFLICT (doctor_id) DO UPDATE SET satusehat = true;

COMMIT;

-- ---- Pemeriksa (tidak mengubah apa pun): harus tepat dua dokter --------------
SELECT d.full_name FROM public.staff_identities s
JOIN public.doctors d ON d.id = s.doctor_id
WHERE s.satusehat ORDER BY 1;
