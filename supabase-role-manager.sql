-- =============================================================================
-- ROLE MANAGER + PAGAR HAK AKSES
--
-- Menambah peran 'manager' (operasional klinik, tanpa kelola user), dan
-- menegakkan Hak Akses di server, bukan hanya di halaman web.
--
-- Jalankan sekali di Supabase SQL editor, SEBELUM kode aplikasinya dirilis dan
-- sesudah supabase-pos.sql. Aman diulang. Tidak mengubah data apa pun, dan
-- tidak memindahkan peran siapa pun: itu dilakukan owner dari halaman Hak
-- Akses sesudah kodenya rilis. (Kalau dipindah lebih dulu, aplikasi versi lama
-- belum mengenal 'manager' dan orangnya tidak bisa masuk.)
-- =============================================================================
BEGIN;

-- ---- 1. Peran baru -----------------------------------------------------------
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('superadmin', 'owner', 'manager', 'doctor', 'patient', 'pharmacy', 'kasir'));

CREATE OR REPLACE FUNCTION public.is_manager()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT coalesce(public.pos_my_role() = 'manager', false)
$fn$;

CREATE OR REPLACE FUNCTION public.is_pos_manager()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT coalesce(public.pos_my_role() IN ('owner','superadmin','manager'), false)
$fn$;

CREATE OR REPLACE FUNCTION public.is_pos_cashier()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT coalesce(public.pos_my_role() IN ('owner','superadmin','manager','pharmacy','kasir'), false)
$fn$;

-- ---- 2. Akun staf hanya diatur owner -------------------------------------------
-- Dulu pagar ini memakai is_pos_manager(). Kalau dibiarkan, menambahkan
-- 'manager' ke fungsi itu sekaligus memberi manager kuasa mengangkat dirinya
-- jadi owner.
CREATE OR REPLACE FUNCTION public.guard_profile_role()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  -- Owner terakhir tidak boleh hilang, siapa pun yang mengubahnya dari aplikasi.
  IF auth.uid() IS NOT NULL AND TG_OP IN ('UPDATE','DELETE')
     AND OLD.role = 'owner' AND coalesce(OLD.is_active, true) THEN
    IF (TG_OP = 'DELETE' OR NEW.role <> 'owner' OR NOT coalesce(NEW.is_active, true))
       AND NOT EXISTS (SELECT 1 FROM public.profiles
                       WHERE role = 'owner' AND coalesce(is_active, true) AND id <> OLD.id) THEN
      RAISE EXCEPTION 'Minimal harus ada satu akun Owner yang aktif';
    END IF;
  END IF;

  -- SQL editor, service role, dan pendaftaran pasien tanpa login (yang sudah
  -- dibatasi kebijakan anon_register) lewat; begitu juga owner.
  IF auth.uid() IS NULL OR public.is_pos_owner() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Hanya Owner yang boleh menghapus akun';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.role <> 'patient' THEN RAISE EXCEPTION 'Hanya Owner yang boleh membuat akun staf'; END IF;
    RETURN NEW;
  END IF;
  -- Dibandingkan lewat jsonb supaya kolom yang belum ada di database ini
  -- (mis. can_notes) tidak menggagalkan penyimpanan.
  IF (to_jsonb(NEW) -> 'role')      IS DISTINCT FROM (to_jsonb(OLD) -> 'role')
  OR (to_jsonb(NEW) -> 'email')     IS DISTINCT FROM (to_jsonb(OLD) -> 'email')
  OR (to_jsonb(NEW) -> 'is_active') IS DISTINCT FROM (to_jsonb(OLD) -> 'is_active')
  OR (to_jsonb(NEW) -> 'auth_id')   IS DISTINCT FROM (to_jsonb(OLD) -> 'auth_id')
  OR (to_jsonb(NEW) -> 'can_notes') IS DISTINCT FROM (to_jsonb(OLD) -> 'can_notes') THEN
    RAISE EXCEPTION 'Hanya Owner yang boleh mengubah peran, email, status, atau izin akun';
  END IF;
  RETURN NEW;
END;
$fn$;
DROP TRIGGER IF EXISTS trg_guard_profile_role ON public.profiles;
CREATE TRIGGER trg_guard_profile_role BEFORE INSERT OR UPDATE OR DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_role();

-- ---- 3. Data operasional untuk manager -----------------------------------------
-- Tabel-tabel ini sebelumnya hanya terbuka untuk owner/superadmin (atau
-- dokter). Kebijakan RLS bersifat menambah, jadi kebijakan yang sudah ada tidak
-- disentuh sama sekali.
--
-- Rekam medis dan resep: BACA saja, karena Kunjungan Hari Ini, Jadwal, dan
-- Rekap menghitung darinya. Hasil lab tidak dibuka.
DO $do$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('medical_records',    'SELECT'),
      ('prescriptions',      'SELECT'),
      ('vaccinations',       'SELECT'),
      ('vaccinations',       'INSERT'),
      ('vaccinations',       'UPDATE'),
      ('patient_checkins',   'ALL'),
      ('stock_openings',     'ALL'),
      ('vax_plan_reminders', 'ALL'),
      ('umroh_sales',        'ALL')
    ) AS v(tabel, aksi)
  LOOP
    IF to_regclass('public.' || r.tabel) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'manager_' || lower(r.aksi), r.tabel);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR %s TO authenticated %s %s',
      'manager_' || lower(r.aksi), r.tabel, r.aksi,
      CASE WHEN r.aksi <> 'INSERT' THEN 'USING (public.is_manager())' ELSE '' END,
      CASE WHEN r.aksi <> 'SELECT' THEN 'WITH CHECK (public.is_manager())' ELSE '' END);
  END LOOP;
END $do$;

-- Tugas: sama seperti Super Admin, tugas pribadi orang lain tetap tertutup.
DROP POLICY IF EXISTS "manager_all" ON public.tasks;
CREATE POLICY "manager_all" ON public.tasks
  FOR ALL TO authenticated
  USING (public.is_manager() AND (coalesce(is_private, false) = false
         OR created_by IN (SELECT p.id FROM public.profiles p WHERE p.auth_id = auth.uid())))
  WITH CHECK (public.is_manager() AND (coalesce(is_private, false) = false
         OR created_by IN (SELECT p.id FROM public.profiles p WHERE p.auth_id = auth.uid())));

-- ---- 4. Cashback: mencairkan hanya owner ----------------------------------------
-- Manager boleh mengisi dan mengajukan; tanda "sudah dibayar" hanya dari owner.
-- Dulu ini hanya dibatasi di halaman web.
CREATE OR REPLACE FUNCTION public.guard_cashback_paid()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF auth.uid() IS NULL OR public.is_pos_owner() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF coalesce(NEW.cashback_paid, false) THEN RAISE EXCEPTION 'Hanya Owner yang boleh menandai cashback sudah dibayar'; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF coalesce(OLD.cashback_paid, false) THEN RAISE EXCEPTION 'Cashback yang sudah dibayar hanya bisa dihapus Owner'; END IF;
    RETURN OLD;
  END IF;
  IF coalesce(NEW.cashback_paid, false) <> coalesce(OLD.cashback_paid, false) THEN
    RAISE EXCEPTION 'Hanya Owner yang boleh mengubah status pembayaran cashback';
  END IF;
  IF coalesce(OLD.cashback_paid, false) AND NEW.cashback_amount IS DISTINCT FROM OLD.cashback_amount THEN
    RAISE EXCEPTION 'Nominal cashback yang sudah dibayar hanya bisa diubah Owner';
  END IF;
  RETURN NEW;
END;
$fn$;
DROP TRIGGER IF EXISTS trg_guard_cashback_paid ON public.umroh_sales;
CREATE TRIGGER trg_guard_cashback_paid BEFORE INSERT OR UPDATE OR DELETE ON public.umroh_sales
  FOR EACH ROW EXECUTE FUNCTION public.guard_cashback_paid();

COMMIT;

-- ---- Pemeriksa (tidak mengubah apa pun) ------------------------------------------
SELECT 'peran manager diizinkan' AS yang_diperiksa,
       (SELECT pg_get_constraintdef(oid) LIKE '%manager%' FROM pg_constraint
         WHERE conname = 'profiles_role_check' AND conrelid = 'public.profiles'::regclass)::text AS hasil
UNION ALL SELECT 'pagar akun terpasang',
       EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_guard_profile_role')::text
UNION ALL SELECT 'jumlah kebijakan manager',
       (SELECT count(*)::text FROM pg_policies WHERE schemaname = 'public' AND policyname LIKE 'manager\_%')
UNION ALL SELECT 'owner aktif', (SELECT count(*)::text FROM public.profiles WHERE role = 'owner' AND coalesce(is_active, true))
UNION ALL SELECT 'superadmin', (SELECT count(*)::text FROM public.profiles WHERE role = 'superadmin');
