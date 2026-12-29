-- Foto resep hanya bisa dibuka akun pemotretnya. Database kosong dengan peran
-- anon/authenticated, auth.users, auth.uid(), dan tabel profiles; lalu
-- supabase-resep-foto.sql. Semuanya dibatalkan di akhir.
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO auth.users(id) VALUES ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2'), ('00000000-0000-0000-0000-0000000000a3'), ('00000000-0000-0000-0000-0000000000a4');
INSERT INTO public.profiles(auth_id, role) VALUES ('00000000-0000-0000-0000-0000000000a1', 'doctor'), ('00000000-0000-0000-0000-0000000000a2', 'doctor'), ('00000000-0000-0000-0000-0000000000a3', 'owner'), ('00000000-0000-0000-0000-0000000000a4', 'kasir');
CREATE FUNCTION pg_temp.jadi(n text) RETURNS void LANGUAGE sql AS $$ SELECT set_config('app.uid', '00000000-0000-0000-0000-0000000000' || n, true) $$;
SET LOCAL ROLE authenticated;
SELECT pg_temp.jadi('a1');
INSERT INTO public.resep_foto(id, foto) VALUES ('foto-uji-1', 'data:image/jpeg;base64,AAAA');
DO $$ DECLARE n int; BEGIN
  UPDATE public.resep_foto SET hasil = '{"nama":"x"}'; GET DIAGNOSTICS n = ROW_COUNT;
  ASSERT n = 1, 'pemilik bisa mengubah';
  BEGIN INSERT INTO public.resep_foto(user_id, id, foto) VALUES ('00000000-0000-0000-0000-0000000000a2', 'foto-titip', 'data:image/jpeg;base64,AAAA'); ASSERT false, 'menitipkan ke akun lain';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.resep_foto(id, foto) VALUES ('foto-html1', 'data:text/html,x'); ASSERT false, 'bukan foto';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- Dokter lain dan pemilik klinik tidak melihat maupun menghapusnya.
  PERFORM pg_temp.jadi('a2'); ASSERT (SELECT count(*) FROM public.resep_foto) = 0, 'dokter lain melihat';
  DELETE FROM public.resep_foto; GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'dokter lain menghapus';
  PERFORM pg_temp.jadi('a3'); ASSERT (SELECT count(*) FROM public.resep_foto) = 0, 'pemilik melihat';
  PERFORM pg_temp.jadi('a4');
  BEGIN INSERT INTO public.resep_foto(id, foto) VALUES ('foto-kasir', 'data:image/jpeg;base64,AAAA'); ASSERT false, 'kasir menyimpan';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM pg_temp.jadi('a1'); DELETE FROM public.resep_foto WHERE id = 'foto-uji-1'; GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 1, 'pemilik menghapus';
END $$;
SET LOCAL ROLE anon;
DO $$ BEGIN BEGIN PERFORM 1 FROM public.resep_foto; ASSERT false, 'anon membaca'; EXCEPTION WHEN insufficient_privilege THEN NULL; END; END $$;
SELECT 'SEMUA LOLOS' AS hasil;
ROLLBACK;
