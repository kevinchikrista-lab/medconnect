-- Akun apotek hanya menerima resep: tidak bisa membuka POS maupun membaca
-- katalog, transaksi, dan pembayarannya. Semua izin POS lewat fungsi ini.
-- Jalankan sekali di Supabase SQL editor. Aman diulang; tidak mengubah data.
CREATE OR REPLACE FUNCTION public.is_pos_cashier()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT coalesce(public.pos_my_role() IN ('owner','superadmin','manager','kasir'), false)
$fn$;
