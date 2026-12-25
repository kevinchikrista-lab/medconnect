-- =============================================================================
-- HAK MENGUBAH LAYANAN & ARTIKEL
--
-- Hanya Owner dan Super Admin yang bisa menambah, mengubah, dan menghapus
-- layanan (termasuk harganya) dan artikel. Yang bisa membaca tidak berubah.
--
-- Tidak mengubah data apa pun. Aman diulang. Jalankan sesudah supabase-pos.sql
-- (memakai pos_my_role), dan lagi setiap kali supabase-rls-fase-a.sql diulang.
-- =============================================================================
BEGIN;
DO $do$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['health_services','articles'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "authenticated_all" ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS "login_baca" ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS "owner_tulis" ON public.%I', t);
    EXECUTE format('CREATE POLICY "login_baca" ON public.%I FOR SELECT TO authenticated USING (true)', t);
    EXECUTE format('CREATE POLICY "owner_tulis" ON public.%I FOR ALL TO authenticated
      USING (coalesce(public.pos_my_role() IN (''owner'',''superadmin''), false))
      WITH CHECK (coalesce(public.pos_my_role() IN (''owner'',''superadmin''), false))', t);
  END LOOP;
END $do$;
COMMIT;
