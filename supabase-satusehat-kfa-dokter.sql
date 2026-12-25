-- Dokter yang tersambung SATUSEHAT boleh memilih kode KFA obat, bukan hanya
-- Owner: yang tahu obat mana yang dimaksud adalah dokter peresepnya.
-- Menghapus tetap hanya Owner/Super Admin. Data yang ada tidak diubah.
-- Jalankan sesudah supabase-satusehat-persetujuan.sql (satusehat_boleh()).
BEGIN;

DROP POLICY IF EXISTS "dokter_tambah" ON public.drug_kfa;
CREATE POLICY "dokter_tambah" ON public.drug_kfa
  FOR INSERT TO authenticated WITH CHECK (public.satusehat_boleh());

DROP POLICY IF EXISTS "dokter_ubah" ON public.drug_kfa;
CREATE POLICY "dokter_ubah" ON public.drug_kfa
  FOR UPDATE TO authenticated
  USING (public.satusehat_boleh()) WITH CHECK (public.satusehat_boleh());

COMMIT;
