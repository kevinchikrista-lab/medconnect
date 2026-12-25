// Mengirim SATU kunjungan contoh ke SATUSEHAT Sandbox -- BUKAN data pasien klinik.
//
// Pasien, dokter, diagnosis, dan obatnya data uji dari dokumentasi Kemenkes dan
// ditulis tetap di bawah (CONTOH). Fungsi ini tidak membaca tabel pasien, rekam
// medis, atau resep, dan mengabaikan apa pun yang dikirim browser. Tujuannya
// membuktikan bentuk datanya diterima SATUSEHAT sebelum data asli dipikirkan.
//
// Alurnya: login -> cari pasien & dokter contoh lewat NIK -> siapkan lokasi uji
// -> kirim kunjungan, diagnosis, obat, dan resep dalam satu Bundle -> baca
// kembali kunjungannya. Bundle bersifat "semua atau tidak sama sekali", jadi
// penolakan satu bagian tidak meninggalkan kunjungan setengah jadi.
//
// Secrets: sama dengan satusehat-sandbox-test, dan SATUSEHAT_PERANTARA_* wajib
// karena SATUSEHAT menolak koneksi dari luar Indonesia.
// Deploy dengan verify_jwt mati: sesi dan perannya diperiksa sendiri di sini.

const PERANTARA_URL = (Deno.env.get('SATUSEHAT_PERANTARA_URL') || '').trim().replace(/\/+$/, '');
const PERANTARA_KUNCI = (Deno.env.get('SATUSEHAT_PERANTARA_KUNCI') || '').trim();
// Alamatnya selalu /sandbox: fungsi ini tidak boleh bisa menulis ke Production.
const SANDBOX = `${PERANTARA_URL}/sandbox`;
const FHIR = `${SANDBOX}/fhir-r4/v1`;
const HEADER_DASAR = { Accept: 'application/json', 'User-Agent': 'MedConnect/1.0 (RME klinik)', 'X-Perantara-Kunci': PERANTARA_KUNCI };

// Sumber: satusehat.kemkes.go.id/platform/docs (katalog Patient & Practitioner
// Sandbox, serta contoh resource Medication).
const CONTOH = {
  nikPasien: '9271060312000001',
  nikDokter: '7209061211900001',
  diagnosis: { kode: 'A15.0', nama: 'Tuberculosis of lung, confirmed by sputum microscopy with or without culture' },
  obat: {
    kfa: '93001019',
    nama: 'Obat Anti Tuberculosis / Rifampicin 150 mg / Isoniazid 75 mg / Pyrazinamide 400 mg / Ethambutol 275 mg Kaplet Salut Selaput (KIMIA FARMA)',
    aturan: '4 tablet, 1 kali sehari', dosis: 4, frekuensi: 1, jumlah: 28,
  },
};

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

class Gagal extends Error {}

type Isi = Record<string, any>;
type Acuan = { id: string; nama: string };

// SATUSEHAT meminta waktu dalam UTC dengan akhiran +00:00, tanpa milidetik.
const waktu = (d: Date) => d.toISOString().replace(/\.\d+Z$/, '+00:00');
const kode = (system: string, code: string, display: string) => ({ coding: [{ system, code, display }] });

function susunBundle(k: {
  orgId: string; nomor: string; pasien: Acuan; dokter: Acuan; lokasi: Acuan;
  datang: Date; mulai: Date; selesai: Date;
  diagnosis: { kode: string; nama: string };
  obat: typeof CONTOH.obat;
}) {
  const nomorResmi = (jenis: string, value: string) => ({ system: `http://sys-ids.kemkes.go.id/${jenis}/${k.orgId}`, use: 'official', value });
  const [uKunjungan, uDiagnosis, uObat, uResep] = Array.from({ length: 4 }, () => `urn:uuid:${crypto.randomUUID()}`);
  const pasien = { reference: `Patient/${k.pasien.id}`, display: k.pasien.nama };
  const dokter = { reference: `Practitioner/${k.dokter.id}`, display: k.dokter.nama };
  const rawatJalan = { system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode', code: 'AMB', display: 'ambulatory' };
  const [datang, mulai, selesai] = [k.datang, k.mulai, k.selesai].map(waktu);
  const satuan = { unit: 'TAB', system: 'http://terminology.hl7.org/CodeSystem/v3-orderableDrugForm', code: 'TAB' };

  const kunjungan = {
    resourceType: 'Encounter',
    identifier: [nomorResmi('encounter', k.nomor)],
    status: 'finished',
    class: rawatJalan,
    classHistory: [{ class: rawatJalan, period: { start: datang, end: selesai } }],
    subject: pasien,
    participant: [{
      type: [kode('http://terminology.hl7.org/CodeSystem/v3-ParticipationType', 'ATND', 'attender')],
      individual: dokter,
    }],
    period: { start: datang, end: selesai },
    location: [{ location: { reference: `Location/${k.lokasi.id}`, display: k.lokasi.nama }, period: { start: datang, end: selesai } }],
    diagnosis: [{
      condition: { reference: uDiagnosis, display: k.diagnosis.nama },
      use: kode('http://terminology.hl7.org/CodeSystem/diagnosis-role', 'DD', 'Discharge diagnosis'),
      rank: 1,
    }],
    statusHistory: [
      { status: 'arrived', period: { start: datang, end: mulai } },
      { status: 'in-progress', period: { start: mulai, end: selesai } },
      { status: 'finished', period: { start: selesai, end: selesai } },
    ],
    serviceProvider: { reference: `Organization/${k.orgId}` },
  };

  const diagnosis = {
    resourceType: 'Condition',
    clinicalStatus: kode('http://terminology.hl7.org/CodeSystem/condition-clinical', 'active', 'Active'),
    category: [kode('http://terminology.hl7.org/CodeSystem/condition-category', 'encounter-diagnosis', 'Encounter Diagnosis')],
    code: kode('http://hl7.org/fhir/sid/icd-10', k.diagnosis.kode, k.diagnosis.nama),
    subject: pasien,
    encounter: { reference: uKunjungan },
    onsetDateTime: datang,
    recordedDate: selesai,
  };

  const obat = {
    resourceType: 'Medication',
    meta: { profile: ['https://fhir.kemkes.go.id/r4/StructureDefinition/Medication'] },
    identifier: [nomorResmi('medication', `${k.nomor}-1`)],
    code: kode('http://sys-ids.kemkes.go.id/kfa', k.obat.kfa, k.obat.nama),
    status: 'active',
    extension: [{
      url: 'https://fhir.kemkes.go.id/r4/StructureDefinition/MedicationType',
      valueCodeableConcept: kode('http://terminology.kemkes.go.id/CodeSystem/medication-type', 'NC', 'Non-compound'),
    }],
  };

  const resep = {
    resourceType: 'MedicationRequest',
    identifier: [nomorResmi('prescription', k.nomor), nomorResmi('prescription-item', `${k.nomor}-1`)],
    status: 'completed',
    intent: 'order',
    category: [kode('http://terminology.hl7.org/CodeSystem/medicationrequest-category', 'outpatient', 'Outpatient')],
    priority: 'routine',
    medicationReference: { reference: uObat, display: k.obat.nama },
    subject: pasien,
    encounter: { reference: uKunjungan },
    authoredOn: selesai,
    requester: dokter,
    dosageInstruction: [{
      sequence: 1,
      text: k.obat.aturan,
      timing: { repeat: { frequency: k.obat.frekuensi, period: 1, periodUnit: 'd' } },
      route: kode('http://www.whocc.no/atc', 'O', 'Oral'),
      doseAndRate: [{ doseQuantity: { value: k.obat.dosis, ...satuan } }],
    }],
    dispenseRequest: { quantity: { value: k.obat.jumlah, ...satuan }, performer: { reference: `Organization/${k.orgId}` } },
    substitution: { allowedBoolean: false },
  };

  const entri = (fullUrl: string, resource: Isi) => ({ fullUrl, resource, request: { method: 'POST', url: resource.resourceType } });
  return {
    resourceType: 'Bundle',
    type: 'transaction',
    entry: [entri(uKunjungan, kunjungan), entri(uDiagnosis, diagnosis), entri(uObat, obat), entri(uResep, resep)],
  };
}

// Alasan penolakan dari SATUSEHAT, termasuk nama kolomnya bila disebut.
function alasan(isi: Isi, teks: string): string {
  const dari = (Array.isArray(isi.issue) ? isi.issue : []).map((i: Isi) => {
    const pesan = [i.details?.text, i.diagnostics].filter(Boolean).join(': ');
    const letak = (i.expression || i.location || []).join(', ');
    return [pesan || i.code, letak && `[${letak}]`].filter(Boolean).join(' ');
  }).filter(Boolean).join(' | ');
  const lain = [isi.fault?.faultstring, isi.message, isi.error].find((x) => typeof x === 'string' && x);
  return (dari || lain || teks.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() || 'jawaban kosong').slice(0, 600);
}

async function panggil(langkah: string, url: string, opsi: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Isi> {
  let res: Response;
  try {
    res = await fetch(url, { ...opsi, headers: { ...HEADER_DASAR, ...opsi.headers } });
  } catch (e) {
    throw new Gagal(`${langkah}: perantara tidak bisa dihubungi (${e instanceof Error ? e.message : String(e)}).`);
  }
  const teks = await res.text();
  let isi: Isi = {};
  try { isi = JSON.parse(teks) || {}; } catch { /* bukan JSON */ }
  if (!res.ok) throw new Gagal(`${langkah} ditolak (HTTP ${res.status}): ${alasan(isi, teks)}`);
  return isi;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Gunakan POST.' }, 405);

  // Hanya pemilik klinik / Super Admin.
  const userToken = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
  const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const TANPA_SESI = 'Sesi login tidak valid. Coba muat ulang halaman dan login lagi.';
  if (!userToken || !SUPABASE_URL || !SERVICE_ROLE) return json({ error: TANPA_SESI }, 401);
  try {
    const meRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SERVICE_ROLE, Authorization: `Bearer ${userToken}` } });
    if (!meRes.ok) return json({ error: TANPA_SESI }, 401);
    const me = await meRes.json();
    const profRes = await fetch(`${SUPABASE_URL}/rest/v1/profiles?auth_id=eq.${me.id}&select=role,is_active`,
      { headers: { apikey: SERVICE_ROLE, Authorization: `Bearer ${SERVICE_ROLE}` } });
    const prof = (await profRes.json().catch(() => []))?.[0];
    if (!prof || prof.is_active === false || !['owner', 'superadmin'].includes(prof.role)) {
      return json({ error: 'Hanya pemilik klinik / Super Admin yang boleh mengirim kunjungan contoh.' }, 403);
    }
  } catch {
    return json({ error: 'Tidak bisa memeriksa sesi login. Coba lagi.' }, 500);
  }

  const clientId = (Deno.env.get('SATUSEHAT_SANDBOX_CLIENT_ID') || '').trim();
  const clientSecret = (Deno.env.get('SATUSEHAT_SANDBOX_CLIENT_SECRET') || '').trim();
  const orgId = (Deno.env.get('SATUSEHAT_SANDBOX_ORG_ID') || '').trim();
  if (!clientId || !clientSecret || !orgId || !PERANTARA_URL.startsWith('https://') || !PERANTARA_KUNCI) {
    return json({ error: 'Kunci Sandbox atau perantara belum lengkap di Supabase. Jalankan Tes Koneksi dulu.' }, 400);
  }

  try {
    const masuk = await panggil('Login', `${SANDBOX}/oauth2/v1/accesstoken?grant_type=client_credentials`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `client_id=${encodeURIComponent(clientId)}&client_secret=${encodeURIComponent(clientSecret)}`,
    });
    if (!masuk.access_token) throw new Gagal('Login: SATUSEHAT tidak memberikan token.');
    const izin = { Authorization: `Bearer ${masuk.access_token}` };
    const kirim = (langkah: string, url: string, isi: Isi) =>
      panggil(langkah, url, { method: 'POST', headers: { ...izin, 'Content-Type': 'application/json' }, body: JSON.stringify(isi) });

    const cariNik = async (jenis: 'Patient' | 'Practitioner', sebutan: string, nik: string): Promise<Acuan> => {
      const hasil = await panggil(`Mencari ${sebutan}`, `${FHIR}/${jenis}?identifier=${encodeURIComponent('https://fhir.kemkes.go.id/id/nik|' + nik)}`, { headers: izin });
      const r = hasil.entry?.[0]?.resource;
      if (!r?.id) throw new Gagal(`Mencari ${sebutan}: NIK uji tidak ditemukan di Sandbox.`);
      return { id: r.id, nama: r.name?.[0]?.text || sebutan };
    };
    const pasien = await cariNik('Patient', 'pasien contoh', CONTOH.nikPasien);
    const dokter = await cariNik('Practitioner', 'dokter contoh', CONTOH.nikDokter);

    // Lokasi uji dibuat sekali lalu dipakai lagi.
    const sistemLokasi = `http://sys-ids.kemkes.go.id/location/${orgId}`;
    const KODE_LOKASI = 'MEDCONNECT-UJI';
    const NAMA_LOKASI = 'Ruang Uji MedConnect';
    const ada = await panggil('Mencari lokasi uji', `${FHIR}/Location?identifier=${encodeURIComponent(`${sistemLokasi}|${KODE_LOKASI}`)}`, { headers: izin });
    let lokasiId = ada.entry?.[0]?.resource?.id;
    if (!lokasiId) {
      const baru = await kirim('Membuat lokasi uji', `${FHIR}/Location`, {
        resourceType: 'Location',
        identifier: [{ system: sistemLokasi, use: 'official', value: KODE_LOKASI }],
        status: 'active',
        name: NAMA_LOKASI,
        description: 'Lokasi untuk uji coba pengiriman data dari MedConnect',
        mode: 'instance',
        physicalType: kode('http://terminology.hl7.org/CodeSystem/location-physical-type', 'ro', 'Room'),
        // Titik contoh di Jakarta, bukan alamat klinik.
        position: { longitude: 106.8324, latitude: -6.2312, altitude: 0 },
        managingOrganization: { reference: `Organization/${orgId}` },
      });
      lokasiId = baru.id;
      if (!lokasiId) throw new Gagal('Membuat lokasi uji: SATUSEHAT tidak mengembalikan kodenya.');
    }

    const kini = Date.now();
    const menitLalu = (m: number) => new Date(kini - m * 60000);
    const jawaban = await kirim('Mengirim kunjungan', FHIR, susunBundle({
      orgId,
      nomor: `UJI-${kini}`,
      pasien, dokter, lokasi: { id: lokasiId, nama: NAMA_LOKASI },
      datang: menitLalu(40), mulai: menitLalu(30), selesai: menitLalu(10),
      diagnosis: CONTOH.diagnosis, obat: CONTOH.obat,
    }));

    const nomor: Record<string, string> = {};
    for (const e of jawaban.entry || []) {
      const r = e.response || {};
      const [, jenis, id] = String(r.location || '').match(/(Encounter|Condition|MedicationRequest|Medication)\/([^/]+)/) || [];
      const j = r.resourceType || jenis;
      if (j) nomor[j] = r.resourceID || id;
    }
    const kurang = ['Encounter', 'Condition', 'Medication', 'MedicationRequest'].filter((j) => !nomor[j]);
    if (kurang.length) throw new Gagal(`Mengirim kunjungan: SATUSEHAT menjawab, tetapi tanpa nomor untuk ${kurang.join(', ')}.`);

    // Bukti bahwa datanya benar-benar tersimpan, bukan sekadar diterima.
    const simpan = await panggil('Membaca kembali kunjungan', `${FHIR}/Encounter/${encodeURIComponent(nomor.Encounter)}`, { headers: izin });
    if (simpan.id !== nomor.Encounter) throw new Gagal('Membaca kembali kunjungan: isinya tidak cocok dengan yang dikirim.');

    return json({ ok: true, pasien: pasien.nama, dokter: dokter.nama, nomor });
  } catch (e) {
    const pesan = e instanceof Gagal ? e.message : 'Kesalahan tak terduga: ' + (e instanceof Error ? e.message : String(e));
    const aman = [clientSecret, clientId, PERANTARA_KUNCI].reduce((s, r) => s.split(r).join('***'), pesan);
    return json({ error: aman }, 502);
  }
});
