-- =============================================================================
-- FOTO RESEP YANG MENUNGGU DICOCOKKAN (menu Resep Cepat)
--
-- Supaya foto dari HP muncul juga di web pada akun yang sama. Isinya sementara:
-- barisnya dihapus aplikasi begitu resepnya terkirim atau fotonya dihapus.
--
-- Hanya akun yang memotret yang bisa membacanya, termasuk bagi pemilik klinik
-- dan dokter lain. Aplikasi tetap jalan tanpa tabel ini; fotonya hanya ada di
-- perangkat yang memotret.
--
-- Jalankan sekali di Supabase SQL editor, sesudah supabase-rm-akses-dokter.sql.
-- Aman diulang. Tidak mengubah tabel lain.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.resep_foto (
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  id text NOT NULL CHECK (length(id) BETWEEN 8 AND 40),
  dibuat timestamptz NOT NULL DEFAULT now(),
  foto text NOT NULL CHECK (foto LIKE 'data:image/jpeg;base64,%' AND length(foto) < 6000000),
  hasil jsonb,
  galat text NOT NULL DEFAULT '',
  PRIMARY KEY (user_id, id)
);

ALTER TABLE public.resep_foto ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.resep_foto FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.resep_foto TO authenticated;

DROP POLICY IF EXISTS "foto_sendiri" ON public.resep_foto;
CREATE POLICY "foto_sendiri" ON public.resep_foto
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()) AND (public.is_doctor() OR public.is_rm_manager()))
  WITH CHECK (user_id = (SELECT auth.uid()) AND (public.is_doctor() OR public.is_rm_manager()));

NOTIFY pgrst, 'reload schema';

-- ---- Pemeriksa -------------------------------------------------------------
SELECT 'resep_foto' AS yang_diperiksa,
  CASE WHEN (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.resep_foto'::regclass)
    AND (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'resep_foto') = 1
    AND NOT has_table_privilege('anon', 'public.resep_foto', 'SELECT')
  THEN 'BERES' ELSE 'PERIKSA LAGI' END AS hasil;
