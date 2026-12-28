-- =============================================================================
-- LIHAT TAMPILAN AKUN (tombol "Lihat Tampilan" di Hak Akses & Manajemen User)
--
-- Owner bisa melihat aplikasi persis seperti yang dilihat akun lain, tanpa
-- password akun itu dan tanpa bisa mengubah apa pun. Data dibaca dengan aturan
-- akses (RLS) akun yang dilihat, bukan akun owner, supaya yang tampil benar.
--
-- PAGARNYA ADA DI SINI:
--   * hanya owner aktif yang bisa memakainya, dan bukan untuk melihat owner lain;
--   * transaksinya dijadikan hanya-baca SEBELUM identitasnya diganti, jadi
--     fungsi apa pun yang mencoba menulis ditolak Postgres sendiri;
--   * identitasnya hanya berlaku untuk satu permintaan itu;
--   * tugas dan catatan yang ditandai pribadi milik akun itu tidak ikut terbaca.
--
-- Tidak mengubah tabel, data, atau aturan akses yang sudah ada.
-- Jalankan sekali di Supabase SQL editor. Aman diulang.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.lihat_sebagai_mulai(p_akun uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE v public.profiles%ROWTYPE;
BEGIN
  IF NOT public.is_pos_owner() THEN
    RAISE EXCEPTION 'Hanya Owner yang boleh melihat tampilan akun lain' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v FROM public.profiles WHERE id = p_akun;
  IF v.id IS NULL OR v.auth_id IS NULL OR NOT coalesce(v.is_active, true) THEN
    RAISE EXCEPTION 'Akun ini tidak aktif atau belum punya login';
  END IF;
  IF v.role = 'owner' THEN
    RAISE EXCEPTION 'Tampilan akun Owner lain tidak bisa dilihat' USING ERRCODE = '42501';
  END IF;
  -- Sesudah ini tidak bisa dikembalikan ke baca-tulis dalam transaksi yang sama.
  PERFORM set_config('transaction_read_only', 'on', true);
  PERFORM set_config('request.jwt.claim.sub', v.auth_id::text, true);
  PERFORM set_config('request.jwt.claims',
    (coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
      || jsonb_build_object('sub', v.auth_id, 'email', v.email))::text, true);
END;
$fn$;

-- Membaca satu tabel. p_isi: { kolom: [..] | null, saring: [[kolom, op, nilai]..],
-- urut: "kolom.desc,.." , batas: n, sertakan: [{ tabel, kolom }] }.
-- `sertakan` = tabel yang terhubung lewat satu foreign key, seperti di PostgREST.
CREATE OR REPLACE FUNCTION public.lihat_sebagai_baca(p_akun uuid, p_tabel text, p_isi jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE
  v_rel regclass := to_regclass('public.' || quote_ident(p_tabel));
  v_anak regclass; v_fk record; r jsonb; v_kol text; v_op text;
  v_isi text; v_saring text := 'true'; v_urut text; v_baris text; v_hasil jsonb;
BEGIN
  PERFORM public.lihat_sebagai_mulai(p_akun);
  IF v_rel IS NULL THEN RAISE EXCEPTION 'Tabel % tidak ada', p_tabel USING ERRCODE = '42P01'; END IF;

  IF jsonb_typeof(p_isi->'kolom') = 'array' THEN
    SELECT 'jsonb_build_object(' || string_agg(format('%L, t.%I', k, k), ', ') || ')'
      INTO v_isi FROM jsonb_array_elements_text(p_isi->'kolom') k;
  END IF;
  v_isi := coalesce(v_isi, 'to_jsonb(t)');

  FOR r IN SELECT * FROM jsonb_array_elements(coalesce(p_isi->'sertakan', '[]')) LOOP
    v_anak := to_regclass('public.' || quote_ident(r->>'tabel'));
    SELECT c.conrelid = v_anak AS banyak, a.attname AS dari, b.attname AS ke INTO v_fk
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
      JOIN pg_attribute b ON b.attrelid = c.confrelid AND b.attnum = c.confkey[1]
     WHERE c.contype = 'f' AND cardinality(c.conkey) = 1
       AND ((c.conrelid = v_anak AND c.confrelid = v_rel) OR (c.conrelid = v_rel AND c.confrelid = v_anak))
     LIMIT 1;
    IF v_fk.dari IS NULL THEN RAISE EXCEPTION 'Tabel % tidak terhubung ke %', r->>'tabel', p_tabel; END IF;
    IF jsonb_typeof(r->'kolom') = 'array' THEN
      SELECT 'jsonb_build_object(' || string_agg(format('%L, s.%I', k, k), ', ') || ')'
        INTO v_baris FROM jsonb_array_elements_text(r->'kolom') k;
    ELSE v_baris := 'to_jsonb(s)';
    END IF;
    v_isi := v_isi || format(' || jsonb_build_object(%L, (SELECT %s FROM %s s WHERE s.%I = t.%I))',
      r->>'tabel',
      CASE WHEN v_fk.banyak THEN 'coalesce(jsonb_agg(' || v_baris || '), ''[]'')' ELSE v_baris END,
      v_anak,
      CASE WHEN v_fk.banyak THEN v_fk.dari ELSE v_fk.ke END,
      CASE WHEN v_fk.banyak THEN v_fk.ke ELSE v_fk.dari END);
  END LOOP;

  FOR r IN SELECT * FROM jsonb_array_elements(coalesce(p_isi->'saring', '[]')) LOOP
    v_op := CASE r->>1 WHEN 'eq' THEN '=' WHEN 'neq' THEN '<>' WHEN 'gte' THEN '>='
                       WHEN 'lte' THEN '<=' WHEN 'gt' THEN '>' WHEN 'lt' THEN '<' WHEN 'ilike' THEN 'ILIKE' END;
    IF v_op IS NULL THEN RAISE EXCEPTION 'Saringan % tidak dikenal', r->>1; END IF;
    v_saring := v_saring || format(' AND t.%I %s %L', r->>0, v_op,
      CASE WHEN r->>1 = 'ilike' THEN replace(r->>2, '*', '%') ELSE r->>2 END);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = v_rel AND attname = 'is_private' AND NOT attisdropped) THEN
    v_saring := v_saring || ' AND NOT coalesce(t.is_private, false)';
  END IF;

  SELECT string_agg(format('t.%I %s', split_part(o, '.', 1),
           CASE WHEN split_part(o, '.', 2) = 'desc' THEN 'DESC' ELSE 'ASC' END), ', ' ORDER BY n)
    INTO v_urut FROM unnest(string_to_array(nullif(p_isi->>'urut', ''), ',')) WITH ORDINALITY u(o, n);

  EXECUTE format('SELECT coalesce(jsonb_agg(q.isi ORDER BY q.n), ''[]'') FROM (SELECT %s AS isi, row_number() OVER (%s) AS n FROM %s t WHERE %s ORDER BY 2 LIMIT %s) q',
    v_isi, coalesce('ORDER BY ' || v_urut, ''), v_rel, v_saring, coalesce(((p_isi->>'batas')::int)::text, 'ALL'))
    INTO v_hasil;
  RETURN v_hasil;
END;
$fn$;

-- Memanggil fungsi yang biasa dipakai aplikasi, sebagai akun yang dilihat.
-- Hak jalannya hak akun masuk biasa; yang menulis ditolak karena hanya-baca.
CREATE OR REPLACE FUNCTION public.lihat_sebagai_fungsi(p_akun uuid, p_nama text, p_args jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $fn$
DECLARE v_f record; v_panggil text; v_kolom text; v_hasil jsonb;
BEGIN
  PERFORM public.lihat_sebagai_mulai(p_akun);
  SELECT p.oid::regproc AS nama, p.proretset AS banyak, p.prorettype = 'void'::regtype AS kosong, a.nama AS anama, a.tipe AS atipe
    INTO v_f
    FROM pg_proc p
    CROSS JOIN LATERAL (
      SELECT coalesce(array_agg(u.n ORDER BY u.i), '{}') AS nama, coalesce(array_agg(format_type(u.t, NULL) ORDER BY u.i), '{}') AS tipe
      FROM unnest(p.proargnames, coalesce(p.proallargtypes, p.proargtypes::oid[]), p.proargmodes) WITH ORDINALITY u(n, t, m, i)
      WHERE u.n IS NOT NULL AND (u.m IS NULL OR u.m IN ('i', 'b'))) a
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
     AND p.proname = p_nama AND p_nama NOT LIKE 'lihat\_sebagai%'
     AND NOT EXISTS (SELECT 1 FROM jsonb_object_keys(p_args) k WHERE k <> ALL (a.nama))
     AND (SELECT count(*) FROM jsonb_object_keys(p_args)) >= p.pronargs - p.pronargdefaults
   ORDER BY p.pronargs LIMIT 1;
  IF v_f.nama IS NULL THEN RAISE EXCEPTION 'Fungsi % tidak ada', p_nama USING ERRCODE = '42883'; END IF;

  SELECT string_agg(format('%I := r.%I', n, n), ', '), string_agg(format('%I %s', n, t), ', ')
    INTO v_panggil, v_kolom
    FROM unnest(v_f.anama, v_f.atipe) u(n, t) WHERE p_args ? n;
  EXECUTE format('SELECT %s FROM %s %s(%s) x',
      CASE WHEN v_f.kosong THEN 'NULL::jsonb' WHEN v_f.banyak THEN 'coalesce(jsonb_agg(to_jsonb(x)), ''[]'')' ELSE 'to_jsonb(x)' END,
      CASE WHEN v_kolom IS NULL THEN '' ELSE 'jsonb_to_record($1) AS r(' || v_kolom || '), LATERAL' END,
      v_f.nama, coalesce(v_panggil, ''))
    INTO v_hasil USING p_args;
  RETURN v_hasil;
END;
$fn$;

REVOKE ALL ON FUNCTION public.lihat_sebagai_mulai(uuid), public.lihat_sebagai_baca(uuid, text, jsonb), public.lihat_sebagai_fungsi(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lihat_sebagai_mulai(uuid), public.lihat_sebagai_baca(uuid, text, jsonb), public.lihat_sebagai_fungsi(uuid, text, jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ---- Pemeriksa: harus 3 baris, semuanya bisa_anon = false ------------------
SELECT proname, has_function_privilege('anon', oid, 'EXECUTE') AS bisa_anon
FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'lihat\_sebagai%' ORDER BY 1;
