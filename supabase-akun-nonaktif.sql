-- =============================================================================
-- AKUN NONAKTIF BENAR-BENAR TERTUTUP
--
-- Tombol Nonaktifkan mengisi profiles.is_active = false. Berkas ini membuat
-- login akun itu ikut diblokir dan semua perangkatnya dikeluarkan, lalu dibuka
-- lagi saat akunnya diaktifkan. Perangkat yang sedang terbuka kehilangan akses
-- paling lambat saat tokennya habis (bawaan Supabase: 1 jam).
--
-- Tidak mengubah akun mana pun saat dijalankan. Aman diulang.
-- Jalankan sesudah supabase-role-manager.sql.
-- =============================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.sync_login_aktif()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF NEW.auth_id IS NULL
     OR coalesce(NEW.is_active, true) = coalesce(OLD.is_active, true) THEN RETURN NULL; END IF;
  IF coalesce(NEW.is_active, true) THEN
    UPDATE auth.users SET banned_until = NULL WHERE id = NEW.auth_id;
  ELSE
    UPDATE auth.users SET banned_until = now() + interval '100 years' WHERE id = NEW.auth_id;
    DELETE FROM auth.sessions WHERE user_id = NEW.auth_id;
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.sync_login_aktif() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sync_login_aktif ON public.profiles;
CREATE TRIGGER trg_sync_login_aktif AFTER UPDATE OF is_active ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.sync_login_aktif();

COMMIT;
