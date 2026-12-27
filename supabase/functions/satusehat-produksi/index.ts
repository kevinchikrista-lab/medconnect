// Persiapan SATUSEHAT Production. Tidak menyentuh data pasien sama sekali.
//
// aksi 'tes'    : login dengan kunci Production dan membaca nama kliniknya.
// aksi 'lokasi' : mendaftarkan tempat praktik klinik sekali, lalu menyimpan
//                 kode lokasinya di practice_locations.ihs_id.
//
// Hanya Owner dan Super Admin. Secrets: SATUSEHAT_PRODUKSI_CLIENT_ID,
// _CLIENT_SECRET, _ORG_ID, dan SATUSEHAT_PERANTARA_URL, _KUNCI.
// Deploy dengan verify_jwt mati: sesi dan perannya diperiksa sendiri di sini.

const env = (k: string) => (Deno.env.get(k) || '').trim();
const PERANTARA_URL = env('SATUSEHAT_PERANTARA_URL').replace(/\/+$/, '');
const PERANTARA_KUNCI = env('SATUSEHAT_PERANTARA_KUNCI');
// Sambungan 2 = tempat praktik milik pemilik dengan Organization ID sendiri;
// namanya disebut di SATUSEHAT_PRODUKSI2_TEMPAT.
const namaRapi = (s: unknown) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
const TEMPAT_KEDUA = env('SATUSEHAT_PRODUKSI2_TEMPAT');
function bacaAkun(nomor: number) {
  const awalan = nomor === 2 ? 'SATUSEHAT_PRODUKSI2' : 'SATUSEHAT_PRODUKSI';
  return { nomor, awalan, id: env(`${awalan}_CLIENT_ID`), rahasia: env(`${awalan}_CLIENT_SECRET`), org: env(`${awalan}_ORG_ID`) };
}
type Akun = ReturnType<typeof bacaAkun>;
const PRODUKSI = `${PERANTARA_URL}/produksi`;
const FHIR = `${PRODUKSI}/fhir-r4/v1`;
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

async function db(jalur: string, ubah?: unknown): Promise<Isi[]> {
  const res = await fetch(`${DB}/rest/v1/${jalur}`, {
    method: ubah ? 'PATCH' : 'GET',
    headers: { apikey: DB_KUNCI, Authorization: `Bearer ${DB_KUNCI}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: ubah ? JSON.stringify(ubah) : undefined,
  });
  const isi = await res.json().catch(() => null);
  if (!res.ok || !Array.isArray(isi)) throw new Gagal(`Database menolak (${res.status}).`);
  return isi;
}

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

async function daftarkanLokasi(minta: Isi, izin: Record<string, string>, akun: Akun) {
  // Angka kosong tidak boleh terbaca sebagai 0, yang masih jatuh di Indonesia.
  const lintang = typeof minta.lintang === 'number' ? minta.lintang : NaN, bujur = typeof minta.bujur === 'number' ? minta.bujur : NaN;
  // Batas kasar wilayah Indonesia: menangkap angka yang tertukar atau kosong.
  if (!(lintang >= -11.5 && lintang <= 6.5 && bujur >= 94.5 && bujur <= 141.5)) throw new Gagal('Titik lokasinya tidak berada di Indonesia. Periksa lagi kedua angkanya.');
  let tempat: Isi | undefined;
  if (akun.nomor === 2) {
    // Dipilih dari secret, bukan dari kiriman browser.
    tempat = (await db('practice_locations?select=id,name,address,kind,ihs_id')).find((t) => namaRapi(t.name) === namaRapi(TEMPAT_KEDUA));
    if (!tempat || tempat.kind === 'service' || /^klinik\b/.test(namaRapi(tempat.name))) throw new Gagal(`Tempat "${TEMPAT_KEDUA}" tidak ada di daftar tempat praktik MedConnect. Tulis namanya persis seperti di sana.`);
  } else {
    [tempat] = /^[0-9a-f-]{36}$/i.test(String(minta.location_id || '')) ? await db(`practice_locations?id=eq.${minta.location_id}&select=id,name,address,kind,ihs_id`) : [];
    // Tempat praktik lain (apotek, praktik mandiri) bukan bagian dari klinik ini.
    if (!tempat || tempat.kind === 'service' || !/^klinik\b/i.test(String(tempat.name || '').trim())) throw new Gagal('Yang bisa didaftarkan hanya kliniknya.');
  }
  if (tempat.ihs_id) return { nama: tempat.name, kode: tempat.ihs_id };

  const sistem = `http://sys-ids.kemkes.go.id/location/${akun.org}`;
  const ada = await panggil('Mencari lokasi', `${FHIR}/Location?identifier=${encodeURIComponent(`${sistem}|${tempat.id}`)}`, { headers: izin });
  let id = ada.entry?.[0]?.resource?.id;
  if (!id) {
    const baru = await panggil('Mendaftarkan lokasi', `${FHIR}/Location`, {
      method: 'POST',
      headers: { ...izin, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resourceType: 'Location',
        identifier: [{ system: sistem, use: 'official', value: tempat.id }],
        status: 'active',
        name: tempat.name,
        description: 'Ruang periksa rawat jalan',
        mode: 'instance',
        ...(tempat.address ? { address: { use: 'work', line: [tempat.address], country: 'ID' } } : {}),
        physicalType: { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/location-physical-type', code: 'ro', display: 'Room' }] },
        position: { longitude: bujur, latitude: lintang, altitude: 0 },
        managingOrganization: { reference: `Organization/${akun.org}` },
      }),
    });
    id = baru.id;
  }
  if (!id) throw new Gagal('Mendaftarkan lokasi: SATUSEHAT tidak mengembalikan kodenya. Tekan lagi untuk memeriksanya.');
  const [jadi] = await db(`practice_locations?id=eq.${tempat.id}`, { ihs_id: id });
  if (!jadi) throw new Gagal(`Lokasi sudah terdaftar dengan kode ${id}, tetapi belum tersimpan di MedConnect. Tekan lagi.`);
  return { nama: tempat.name, kode: id };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Gunakan POST.' }, 405);
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const TANPA_SESI = 'Sesi login tidak valid. Coba muat ulang halaman dan login lagi.';
  if (!token || !DB || !DB_KUNCI) return json({ error: TANPA_SESI }, 401);
  let akun = bacaAkun(1);
  try {
    const meRes = await fetch(`${DB}/auth/v1/user`, { headers: { apikey: DB_KUNCI, Authorization: `Bearer ${token}` } });
    if (!meRes.ok) return json({ error: TANPA_SESI }, 401);
    const me = await meRes.json();
    const [saya] = await db(`profiles?auth_id=eq.${me.id}&select=role,is_active`);
    if (!saya || saya.is_active === false || !['owner', 'superadmin'].includes(saya.role)) return json({ error: 'Hanya Owner dan Super Admin.' }, 403);

    const minta: Isi = (await req.json().catch(() => null)) || {};
    if (minta.akun === 2) akun = bacaAkun(2);
    const belum = Object.entries({
      [`${akun.awalan}_CLIENT_ID`]: akun.id, [`${akun.awalan}_CLIENT_SECRET`]: akun.rahasia, [`${akun.awalan}_ORG_ID`]: akun.org,
      ...(akun.nomor === 2 ? { SATUSEHAT_PRODUKSI2_TEMPAT: TEMPAT_KEDUA } : {}),
      SATUSEHAT_PERANTARA_URL: PERANTARA_URL.startsWith('https://') ? 'ada' : '', SATUSEHAT_PERANTARA_KUNCI: PERANTARA_KUNCI,
    }).filter(([, v]) => !v).map(([k]) => k);
    if (belum.length) return json({ error: `Belum tersimpan di Supabase: ${belum.join(', ')}.` }, 409);

    const masuk = await panggil('Login', `${PRODUKSI}/oauth2/v1/accesstoken?grant_type=client_credentials`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `client_id=${encodeURIComponent(akun.id)}&client_secret=${encodeURIComponent(akun.rahasia)}`,
    });
    const izin = { Authorization: `Bearer ${masuk.access_token}` };
    if (minta.aksi === 'lokasi') return json({ ok: true, lokasi: await daftarkanLokasi(minta, izin, akun), akun: akun.nomor });
    const klinik = await panggil('Membaca data klinik', `${FHIR}/Organization/${encodeURIComponent(akun.org)}`, { headers: izin });
    return json({ ok: true, klinik: klinik.name || 'tanpa nama', akun: akun.nomor, ...(akun.nomor === 2 ? { tempat: TEMPAT_KEDUA } : {}) });
  } catch (e) {
    let pesan = e instanceof Gagal ? e.message : 'Kesalahan tak terduga. Coba lagi.';
    for (const r of [akun.rahasia, akun.id, PERANTARA_KUNCI]) if (r) pesan = pesan.split(r).join('***');
    return json({ error: pesan }, 502);
  }
});
