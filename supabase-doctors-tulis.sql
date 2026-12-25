-- =============================================================================
-- HAK MENGUBAH DATA DOKTER
--
-- Hanya Owner dan Super Admin yang bisa menambah, mengubah, dan menghapus data
-- dokter. Semua akun yang login tetap bisa MEMBACA daftar dokter (dipakai
-- halaman pasien, resep, dan surat), dan halaman depan tetap menampilkan
-- dokter yang ditandai tampil.
--
-- Tidak mengubah data apa pun. Aman diulang. Tidak menunggu rilis aplikasi:
-- satu-satunya halaman yang mengubah data dokter adalah Manajemen User milik
-- Owner / Super Admin.
-- =============================================================================
BEGIN;
DROP POLICY IF EXISTS "authenticated_all" ON public.doctors;
DROP POLICY IF EXISTS "login_baca"        ON public.doctors;
DROP POLICY IF EXISTS "owner_tulis"       ON public.doctors;
CREATE POLICY "login_baca" ON public.doctors
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "owner_tulis" ON public.doctors
  FOR ALL TO authenticated
  USING      (coalesce(public.pos_my_role() IN ('owner','superadmin'), false))
  WITH CHECK (coalesce(public.pos_my_role() IN ('owner','superadmin'), false));
COMMIT;

-- Pemeriksa: harus tampil 3 baris (login_baca, owner_tulis, public_read_listed).
SELECT policyname, cmd, roles::text FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'doctors' ORDER BY 1;
