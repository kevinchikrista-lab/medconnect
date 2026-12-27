// Mencari obat di KFA (Kamus Farmasi dan Alat Kesehatan) lewat API SATUSEHAT.
// Data rujukan saja: yang dikirim hanya nama obat, tidak ada data pasien.
//
// Owner, Super Admin, dan dokter yang tersambung SATUSEHAT (satusehat_boleh()).
// Secrets sama dengan satusehat-produksi. Deploy dengan verify_jwt mati: sesi
// dan perannya diperiksa sendiri di sini.

const env = (k: string) => (Deno.env.get(k) || '').trim();
const PERANTARA_URL = env('SATUSEHAT_PERANTARA_URL').replace(/\/+$/, '');
const PERANTARA_KUNCI = env('SATUSEHAT_PERANTARA_KUNCI');
const CLIENT_ID = env('SATUSEHAT_PRODUKSI_CLIENT_ID');
const CLIENT_SECRET = env('SATUSEHAT_PRODUKSI_CLIENT_SECRET');
const PRODUKSI = `${PERANTARA_URL}/produksi`;
const DB = env('SUPABASE_URL');
const DB_KUNCI = env('SUPABASE_SERVICE_ROLE_KEY');

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

type Isi = Record<string, any>;
class Gagal extends Error {}

async function panggil(langkah: string, url: string, opsi: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Isi> {
  let res: Response, teks: string;
  try {
    res = await fetch(url, {
      ...opsi, signal: AbortSignal.timeout(30_000),
      headers: { Accept: 'application/json', 'User-Agent': 'MedConnect/1.0 (RME klinik)', 'X-Perantara-Kunci': PERANTARA_KUNCI, ...opsi.headers },
    });
    teks = await res.text();
  } catch {
    throw new Gagal(`${langkah}: tidak ada jawaban dari perantara atau SATUSEHAT. Coba lagi beberapa menit lagi.`);
  }
  let isi: Isi = {};
  try { isi = JSON.parse(teks) || {}; } catch { /* bukan JSON */ }
  if (res.ok) return isi;
  if (res.status === 404 && teks.includes('Alamat tidak dikenal')) throw new Gagal('Perantara di VPS belum mengenal jalur Production. Jalankan ulang pemasangnya di VPS.');
  if (res.status === 403 && teks.trim() === 'Ditolak') throw new Gagal('Perantara menolak kuncinya. Periksa SATUSEHAT_PERANTARA_KUNCI.');
  const dari = (Array.isArray(isi.issue) ? isi.issue : []).map((i: Isi) =>
    [i.details?.text, i.diagnostics, (i.expression || []).join(', ')].filter(Boolean).join(': ') || i.code).join(' | ');
  throw new Gagal(`${langkah} ditolak SATUSEHAT (HTTP ${res.status}): ${(dari || isi.fault?.faultstring || isi.message || 'tanpa penjelasan').slice(0, 400)}`);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Gunakan POST.' }, 405);
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const TANPA_SESI = 'Sesi login tidak valid. Coba muat ulang halaman dan login lagi.';
  if (!token || !DB || !DB_KUNCI) return json({ error: TANPA_SESI }, 401);
  try {
    // Aturannya ada di database, dipanggil dengan sesi si pemakai sendiri.
    const cek = await fetch(`${DB}/rest/v1/rpc/satusehat_boleh`, {
      method: 'POST', headers: { apikey: DB_KUNCI, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}',
    });
    if (cek.status === 401) return json({ error: TANPA_SESI }, 401);
    if (!cek.ok || (await cek.json()) !== true) return json({ error: 'Akun ini tidak disambungkan ke SATUSEHAT.' }, 403);

    const minta: Isi = (await req.json().catch(() => null)) || {};
    const kata = String(minta.kata || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (kata.length < 3) return json({ error: 'Nama obatnya terlalu pendek untuk dicari.' }, 400);
    const belum = Object.entries({
      SATUSEHAT_PRODUKSI_CLIENT_ID: CLIENT_ID, SATUSEHAT_PRODUKSI_CLIENT_SECRET: CLIENT_SECRET,
      SATUSEHAT_PERANTARA_URL: PERANTARA_URL.startsWith('https://') ? 'ada' : '', SATUSEHAT_PERANTARA_KUNCI: PERANTARA_KUNCI,
    }).filter(([, v]) => !v).map(([k]) => k);
    if (belum.length) return json({ error: `Belum tersimpan di Supabase: ${belum.join(', ')}.` }, 409);

    const masuk = await panggil('Login', `${PRODUKSI}/oauth2/v1/accesstoken?grant_type=client_credentials`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `client_id=${encodeURIComponent(CLIENT_ID)}&client_secret=${encodeURIComponent(CLIENT_SECRET)}`,
    });
    const hasil = await panggil('Mencari di KFA', `${PRODUKSI}/kfa-v2/products/all?page=1&size=100&product_type=farmasi&keyword=${encodeURIComponent(kata)}`,
      { headers: { Authorization: `Bearer ${masuk.access_token}` } });
    const awal = kata.toLowerCase().split(' ')[0];
    const diterima: Isi[] = Array.isArray(hasil.items?.data) ? hasil.items.data : [];
    const produk = diterima.map((p: Isi) => ({
      kode: String(p.kfa_code || ''), nama: String(p.name || ''), dagang: String(p.nama_dagang || ''),
      pabrik: String(p.manufacturer || ''), aktif: p.active !== false,
    }))
      // Hanya produk (93) dan produk virtual (92); yang tidak memuat kata pertama
      // dibuang, supaya daftar acak tidak pernah ditawarkan sebagai saran.
      .filter((p: Isi) => /^9[23][0-9]{6}$/.test(p.kode) && p.aktif && `${p.nama} ${p.dagang}`.toLowerCase().includes(awal));
    // Kalau kosong, sertakan apa yang sebenarnya dibalas KFA (katalog umum, bukan
    // data pasien), supaya bisa dibedakan: memang tidak ada, atau pencariannya salah.
    const info = produk.length ? undefined : {
      diterima: diterima.length, total: Number(hasil.total) || 0,
      contoh: diterima.slice(0, 3).map((p: Isi) => String(p.name || '').slice(0, 80)),
    };
    return json({ ok: true, produk, info });
  } catch (e) {
    let pesan = e instanceof Gagal ? e.message : 'Kesalahan tak terduga. Coba lagi.';
    for (const r of [CLIENT_SECRET, CLIENT_ID, PERANTARA_KUNCI]) if (r) pesan = pesan.split(r).join('***');
    return json({ error: pesan }, 502);
  }
});
