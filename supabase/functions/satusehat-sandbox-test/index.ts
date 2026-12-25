// Tes koneksi ke SATUSEHAT Sandbox -- BUKAN pengiriman data pasien.
//
// Cuma membuktikan tiga hal: client_id & client_secret yang tersimpan di
// Supabase itu benar, prosesnya bisa login (dapat access_token), dan
// tokennya bisa dipakai membaca kembali data Organization milik klinik
// sendiri di SATUSEHAT. Tidak ada data pasien yang disentuh sama sekali --
// ini murni "apakah pintunya bisa dibuka", bukan "kirim isinya".
//
// client_id/client_secret TIDAK PERNAH melewati browser. Yang dipanggil dari
// MedConnect cuma nama fungsi ini; kredensialnya dibaca di sini, dari
// Supabase Secrets (Project Settings -> Edge Functions -> Secrets), dan
// tidak pernah dikembalikan ke pemanggil dalam bentuk apa pun.
//
// Deploy: Supabase Dashboard -> Edge Functions -> buat fungsi baru bernama
// "satusehat-sandbox-test" -> tempel isi berkas ini -> Deploy.
// Secrets yang wajib diisi (Project Settings -> Edge Functions -> Secrets):
//   SATUSEHAT_SANDBOX_CLIENT_ID
//   SATUSEHAT_SANDBOX_CLIENT_SECRET
//   SATUSEHAT_SANDBOX_ORG_ID
// (SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY sudah otomatis tersedia di tiap
// Edge Function -- tidak perlu diisi manual.)

// SATUSEHAT menolak koneksi dari luar Indonesia, sedangkan Supabase ada di
// Singapura. Kalau dua secret ini diisi, permintaan lewat perantara di
// Indonesia (server/perantara-satusehat); kalau kosong, langsung.
//   SATUSEHAT_PERANTARA_URL    mis. https://satusehat.myprima.id
//   SATUSEHAT_PERANTARA_KUNCI
const PERANTARA_URL = (Deno.env.get('SATUSEHAT_PERANTARA_URL') || '').trim().replace(/\/+$/, '');
const PERANTARA_KUNCI = (Deno.env.get('SATUSEHAT_PERANTARA_KUNCI') || '').trim();
const LEWAT_PERANTARA = PERANTARA_URL.startsWith('https://') && !!PERANTARA_KUNCI;
const SANDBOX = LEWAT_PERANTARA ? `${PERANTARA_URL}/sandbox` : 'https://api-satusehat-stg.dto.kemkes.go.id';
const HEADER_PERANTARA: Record<string, string> = LEWAT_PERANTARA ? { 'X-Perantara-Kunci': PERANTARA_KUNCI } : {};
const SANDBOX_OAUTH_URL = `${SANDBOX}/oauth2/v1/accesstoken?grant_type=client_credentials`;
const SANDBOX_FHIR_BASE = `${SANDBOX}/fhir-r4/v1`;

// Aplikasi menyebut dirinya apa adanya; tanpa ini yang terkirim nama bawaan Deno.
const UA = 'MedConnect/1.0 (RME klinik)';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });

  // Siapa yang memanggil ini. Supabase sudah menolak token yang tidak valid
  // sebelum kode ini jalan (verify_jwt bawaan) -- di sini diperiksa lagi
  // perannya: cuma pemilik klinik / Super Admin yang boleh memicu tes ini,
  // supaya kredensialnya tidak bisa dipakai iseng dari akun lain.
  const authHeader = req.headers.get('Authorization') || '';
  const userToken = authHeader.replace(/^Bearer\s+/i, '');
  const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
  const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!userToken || !SUPABASE_URL || !SERVICE_ROLE) {
    return json({ error: 'Sesi login tidak valid. Coba muat ulang halaman dan login lagi.' }, 401);
  }

  try {
    const meRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SERVICE_ROLE, Authorization: `Bearer ${userToken}` },
    });
    if (!meRes.ok) return json({ error: 'Sesi login tidak valid. Coba muat ulang halaman dan login lagi.' }, 401);
    const me = await meRes.json();

    const profRes = await fetch(
      `${SUPABASE_URL}/rest/v1/profiles?auth_id=eq.${me.id}&select=role`,
      { headers: { apikey: SERVICE_ROLE, Authorization: `Bearer ${SERVICE_ROLE}` } }
    );
    const prof = await profRes.json().catch(() => []);
    const role = Array.isArray(prof) && prof[0] ? prof[0].role : null;
    if (role !== 'owner' && role !== 'superadmin') {
      return json({ error: 'Hanya pemilik klinik / Super Admin yang boleh menjalankan tes ini.' }, 403);
    }
  } catch (e) {
    return json({ error: 'Tidak bisa memeriksa sesi login: ' + (e instanceof Error ? e.message : String(e)) }, 500);
  }

  // Spasi atau baris baru yang ikut tersalin dibuang: SATUSEHAT menganggapnya
  // bagian dari kuncinya dan menolak.
  const clientId = (Deno.env.get('SATUSEHAT_SANDBOX_CLIENT_ID') || '').trim();
  const clientSecret = (Deno.env.get('SATUSEHAT_SANDBOX_CLIENT_SECRET') || '').trim();
  const orgId = (Deno.env.get('SATUSEHAT_SANDBOX_ORG_ID') || '').trim();
  if (!clientId || !clientSecret || !orgId) {
    return json({
      error: 'Kredensial SATUSEHAT Sandbox belum diatur di Supabase. '
        + 'Buka Project Settings -> Edge Functions -> Secrets, lalu isi '
        + 'SATUSEHAT_SANDBOX_CLIENT_ID, SATUSEHAT_SANDBOX_CLIENT_SECRET, dan SATUSEHAT_SANDBOX_ORG_ID.',
    }, 400);
  }

  // Langkah 1: login ke SATUSEHAT, minta access_token.
  let accessToken = '';
  try {
    const tokenRes = await fetch(SANDBOX_OAUTH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', 'User-Agent': UA, ...HEADER_PERANTARA },
      body: `client_id=${encodeURIComponent(clientId)}&client_secret=${encodeURIComponent(clientSecret)}`,
    });
    const teks = await tokenRes.text();
    let tokenBody: Record<string, any> = {};
    try { tokenBody = JSON.parse(teks) || {}; } catch { /* bukan JSON, mis. halaman blokir */ }
    if (!tokenRes.ok || !tokenBody.access_token) {
      // Jawaban aslinya ikut ditampilkan: kunci salah, terlalu sering mencoba,
      // dan server yang memblokir butuh tindakan yang berbeda. Kuncinya
      // disamarkan kalau-kalau SATUSEHAT menyebutnya kembali.
      const alasan = [tokenBody.issue?.[0]?.details?.text, tokenBody.issue?.[0]?.diagnostics, tokenBody.fault?.faultstring,
        tokenBody.error_description, tokenBody.ErrorCode, tokenBody.Error, tokenBody.error, tokenBody.message]
        .find((x) => typeof x === 'string' && x) || teks.replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() || 'jawaban kosong';
      const aman = String(alasan).split(clientSecret).join('***').split(clientId).join('***').slice(0, 200);
      const saran = tokenRes.status === 429 ? 'Terlalu sering mencoba. Tunggu beberapa menit lalu coba lagi.'
        : tokenRes.status >= 500 ? 'Server SATUSEHAT sedang bermasalah. Coba lagi nanti.'
        : tokenRes.status === 403 && !Object.keys(tokenBody).length ? (LEWAT_PERANTARA ? 'Ditolak perantara atau SATUSEHAT; periksa SATUSEHAT_PERANTARA_KUNCI.' : 'Koneksinya yang ditolak, bukan kuncinya: Supabase ada di luar Indonesia dan perantaranya belum diatur.')
        : clientId === clientSecret ? 'Client ID dan Client Secret di Supabase isinya sama; salah satunya keliru tersalin.'
        : 'Kemungkinan kuncinya keliru, atau yang tersimpan adalah kunci Production, bukan Sandbox.';
      return json({ error: `Login ke SATUSEHAT Sandbox gagal. ${saran} Jawaban SATUSEHAT: HTTP ${tokenRes.status}, ${aman}.` }, 502);
    }
    accessToken = tokenBody.access_token;
  } catch (e) {
    return json({ error: 'Tidak bisa menghubungi SATUSEHAT: ' + (e instanceof Error ? e.message : String(e)) }, 502);
  }

  // Langkah 2: pakai token itu untuk membaca kembali data Organization milik
  // klinik sendiri. Ini yang membuktikan tokennya benar-benar bisa dipakai,
  // bukan cuma "berhasil login" -- dan tidak menyentuh data pasien sama sekali.
  try {
    const orgRes = await fetch(`${SANDBOX_FHIR_BASE}/Organization/${encodeURIComponent(orgId)}`, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json', 'User-Agent': UA, ...HEADER_PERANTARA },
    });
    const orgBody = await orgRes.json().catch(() => ({}));
    if (!orgRes.ok) {
      return json({
        error: `Login ke SATUSEHAT berhasil, tapi Organization ID "${orgId}" tidak ditemukan/ditolak.`,
        detail: orgBody.issue?.[0]?.diagnostics || `HTTP ${orgRes.status}`,
      }, 502);
    }
    return json({
      ok: true,
      pesan: 'Terhubung ke SATUSEHAT Sandbox.',
      organisasi: { id: orgId, nama: orgBody.name || '(tanpa nama)' },
    });
  } catch (e) {
    return json({ error: 'Login berhasil, tapi gagal membaca data Organization: ' + (e instanceof Error ? e.message : String(e)) }, 502);
  }
});
