-- =============================================
-- Function: Reset password user (dipanggil dari Manajemen User)
--
-- SECURITY DEFINER = berjalan dengan hak pemilik database, supaya bisa mengubah
-- auth.users. Karena itu pemanggilnya WAJIB diperiksa di dalam: hanya Owner
-- yang aktif. Aman diulang.
-- =============================================

CREATE OR REPLACE FUNCTION public.admin_reset_password(target_email text, new_password text)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $fn$
DECLARE
  target_user_id uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles p
                 WHERE p.auth_id = auth.uid() AND p.role = 'owner' AND coalesce(p.is_active, true)) THEN
    RETURN json_build_object('success', false, 'error', 'Hanya Owner yang boleh mengganti password akun');
  END IF;
  IF length(coalesce(new_password, '')) < 8 THEN
    RETURN json_build_object('success', false, 'error', 'Password minimal 8 karakter');
  END IF;

  SELECT id INTO target_user_id FROM auth.users WHERE lower(email) = lower(trim(target_email));
  IF target_user_id IS NULL THEN
    RETURN json_build_object('success', false, 'error', 'User tidak ditemukan');
  END IF;

  UPDATE auth.users
     SET encrypted_password = crypt(new_password, gen_salt('bf')), updated_at = now()
   WHERE id = target_user_id;
  RETURN json_build_object('success', true, 'message', 'Password berhasil diubah');
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_reset_password(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reset_password(text, text) TO authenticated;
