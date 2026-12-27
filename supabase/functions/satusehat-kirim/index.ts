// Mengirim SATU rekam medis asli ke SATUSEHAT Production, atas perintah dokter.
//
// aksi 'periksa' : menyebut apa yang akan dikirim dan apa yang masih kurang.
//                  Tidak menghubungi SATUSEHAT sama sekali.
// aksi 'kirim'   : memeriksa ulang semuanya, lalu mengirim.
//
// Pengiriman MATI sampai secret SATUSEHAT_PRODUKSI_AKTIF berisi "ya". Data
// pasien asli tidak pernah dikirim ke Sandbox; untuk uji coba ada fungsi
// satusehat-kirim-contoh yang hanya memakai data uji Kemenkes.
//
// Semua syarat diperiksa di sini, bukan di browser: dokternya disambungkan,
// pasiennya setuju, NIK-nya ada dan cocok namanya, diagnosisnya berkode.
//
// Secrets: SATUSEHAT_PRODUKSI_CLIENT_ID, _CLIENT_SECRET, _ORG_ID, _AKTIF, dan
// SATUSEHAT_PERANTARA_URL, _KUNCI. Tempat kedua: SATUSEHAT_PRODUKSI2_CLIENT_ID,
// _CLIENT_SECRET, _ORG_ID, _TEMPAT, _AKTIF. SQL: supabase-satusehat-kirim.sql.
// Deploy dengan verify_jwt mati: sesi dan perannya diperiksa sendiri di sini.

const env = (k: string) => (Deno.env.get(k) || '').trim();
const PERANTARA_URL = env('SATUSEHAT_PERANTARA_URL').replace(/\/+$/, '');
const PERANTARA_KUNCI = env('SATUSEHAT_PERANTARA_KUNCI');
// Sambungan SATUSEHAT: klinik, dan (opsional) satu tempat praktik milik pemilik
// yang punya Organization ID sendiri. Tempat kedua disebut namanya persis
// seperti di MedConnect lewat SATUSEHAT_PRODUKSI2_TEMPAT, dan hanya menerima
// kunjungan dokter pemilik. Tiap sambungan punya sakelar AKTIF sendiri.
const namaRapi = (s: unknown) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
const TEMPAT_KEDUA = namaRapi(env('SATUSEHAT_PRODUKSI2_TEMPAT'));
function bacaAkun(awalan: string) {
  const id = env(`${awalan}_CLIENT_ID`), rahasia = env(`${awalan}_CLIENT_SECRET`), org = env(`${awalan}_ORG_ID`);
  const aktif = env(`${awalan}_AKTIF`).toLowerCase() === 'ya'
    && PERANTARA_URL.startsWith('https://') && !!PERANTARA_KUNCI && !!id && !!rahasia && !!org;
  return { id, rahasia, org, aktif };
}
type Akun = ReturnType<typeof bacaAkun>;
const KLINIK = bacaAkun('SATUSEHAT_PRODUKSI');
const KEDUA = bacaAkun('SATUSEHAT_PRODUKSI2');
const PRODUKSI = `${PERANTARA_URL}/produksi`;
const FHIR = `${PRODUKSI}/fhir-r4/v1`;
const HEADER_DASAR = { Accept: 'application/json', 'User-Agent': 'MedConnect/1.0 (RME klinik)', 'X-Perantara-Kunci': PERANTARA_KUNCI };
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
// Pesan yang boleh dibaca pemakai. pasti = SATUSEHAT menolak, jadi yakin tidak
// ada yang tersimpan di sana.
class Gagal extends Error {
  pasti: boolean;
  constructor(pesan: string, pasti = true) { super(pesan); this.pasti = pasti; }
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const nikSah = (n: unknown) => /^[0-9]{16}$/.test(String(n || '').trim());

async function db(jalur: string, opsi: { method?: string; body?: unknown } = {}): Promise<Isi[]> {
  const res = await fetch(`${DB}/rest/v1/${jalur}`, {
    method: opsi.method || 'GET',
    headers: { apikey: DB_KUNCI, Authorization: `Bearer ${DB_KUNCI}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: opsi.body === undefined ? undefined : JSON.stringify(opsi.body),
  });
  const isi = await res.json().catch(() => null);
  if (!res.ok || !Array.isArray(isi)) {
    const g = new Gagal(`Database menolak (${res.status}).`);
    (g as Isi).status = res.status;
    throw g;
  }
  return isi;
}

// ---- Menyusun isi kunjungan dari rekam medis --------------------------------

function pisahKode(teks: unknown) {
  const m = /^([A-TV-Z][0-9]{2}(?:\.[0-9]{1,2})?)\s*[-–—:]?\s*(.*)$/i.exec(String(teks || '').trim());
  return m ? { kode: m[1].toUpperCase(), nama: m[2].trim() } : null;
}

// "3 x 1" = 3 kali sehari, 1 satuan tiap kali. Bentuk lain dikirim sebagai teks.
const SATUAN: Record<string, string> = { tablet: 'TAB', kapsul: 'CAP' };
// Sama dengan namaKunci() di js/nama-obat.js: resep ditulis "Lameson" dengan
// "8 mg" di kolom Dosis, jadi kode KFA disimpan per nama + dosis.
function kunciObat(nama: string, dosis: unknown) {
  const n = String(nama || '').replace(/\s+/g, ' ').trim();
  const d = String(dosis || '').toLowerCase().replace(/\s+/g, '').replace(/,/g, '.');
  return !n || !/\d/.test(d) || /\d\s*(mg|mcg|µg|gram|g|iu|ml|%)(?![a-z])/i.test(n) ? n : `${n} ${d}`;
}

function aturanPakai(o: Isi) {
  const teks = [o.frequency, o.time, o.duration, o.instructions].filter(Boolean).join(', ') || 'Sesuai petunjuk dokter';
  const m = /^(\d+)\s*x\s*(\d+)$/i.exec(String(o.frequency || '').trim());
  const code = SATUAN[String(o.unit || '').trim().toLowerCase()];
  const satuan = code && { unit: code, system: 'http://terminology.hl7.org/CodeSystem/v3-orderableDrugForm', code };
  return {
    dosis: {
      sequence: 1, text: teks,
      ...(m ? { timing: { repeat: { frequency: Number(m[1]), period: 1, periodUnit: 'd' } } } : {}),
      ...(m && satuan ? { doseAndRate: [{ doseQuantity: { value: Number(m[2]), ...satuan } }] } : {}),
    },
    jumlah: satuan && Number(o.quantity) > 0 ? { value: Number(o.quantity), ...satuan } : null,
  };
}

// ---- Vaksin (salinan js/vaksin-satusehat.js) --------------------------------

const KELOMPOK: Record<string, string[]> = { hepb: ['VG45', 'HepB'], flu: ['VG88', 'FLU'], hpv: ['VG137', 'HPV'], var: ['VG21', 'VARICELLA'] };

function produkVaksin(v: Isi, lahir: unknown) {
  const s = `${v.vaccine_name || ''} ${v.vaccine_brand || ''}`.toLowerCase();
  const p = (label: string, cari: string, cvx: string, cvxNama: string, jenis: string, duga = '') => ({ label, cari, cvx, cvxNama, grup: KELOMPOK[jenis][0], grupNama: KELOMPOK[jenis][1], duga });
  if (/twinrix|a\s*&\s*b/.test(s)) return null; // gabungan A+B: kodenya belum dipastikan
  if (/nusagard/.test(s)) return p('NusaGard', 'NusaGard', '62', 'HPV, quadrivalent', 'hpv');
  if (/cervarix/.test(s)) return p('Cervarix', 'Cervarix', '118', 'HPV, bivalent', 'hpv');
  if (/gardasil|hpv/.test(s)) {
    if (/gardasil[\s-]*9|hpv[\s-]*9/.test(s)) return p('Gardasil 9', 'Gardasil', '165', 'HPV9', 'hpv');
    return /gardasil/.test(s) ? p('Gardasil', 'Gardasil', '62', 'HPV, quadrivalent', 'hpv') : null;
  }
  if (/vaxigri|fluarix|influvac|flubio|influenza/.test(s)) {
    const merek = (/vaxigri/.test(s) && 'Vaxigrip') || (/fluarix/.test(s) && 'Fluarix') || (/influvac/.test(s) && 'Influvac') || (/flubio/.test(s) && 'Flubio');
    if (!merek) return null;
    if (/tetra|quad/.test(s)) return p(`${merek} Tetra`, merek, '150', 'Influenza, split virus, quadrivalent, injectable, preservative free', 'flu');
    if (/triv|tiv/.test(s)) return p(`${merek} Trivalent`, merek, '140', 'Influenza, split virus, trivalent, injectable, preservative free', 'flu');
    return null;
  }
  if (/varivax|varicella|varisela/.test(s)) return p('Varivax', 'Varivax', '21', 'varicella', 'var');
  if (/engerix|vecon|hep[a-z]*\s*-?\s*b\b/.test(s)) {
    const merek = /vecon/.test(s) ? 'Vecon' : /engerix/.test(s) ? 'Engerix' : '';
    if (!merek) return null;
    let dewasa = /(?<!\d)20(?!\d)|adult|dewasa/.test(s) ? true : /(?<!\d)10(?!\d)|anak|pedia/.test(s) ? false : null;
    let duga = '';
    if (dewasa === null) {
      const umur = lahir ? (new Date(v.date_given).getTime() - new Date(String(lahir)).getTime()) / (365.25 * 86400000) : NaN;
      if (!(umur >= 0)) return null;
      dewasa = umur >= 20;
      duga = `Kekuatan ${merek} tidak tertulis, dianggap dosis ${dewasa ? 'dewasa' : 'anak'} menurut umur.`;
    }
    const label = merek === 'Vecon' ? `Vecon ${dewasa ? 'Adult' : 'Anak'}` : `Engerix-B ${dewasa ? 20 : 10}`;
    return p(label, merek, dewasa ? '43' : '08', dewasa ? 'Hep B, adult' : 'Hep B, adolescent or pediatric', 'hepb', duga);
  }
  return null;
}

const kunciKfaVaksin = (p: Isi) => `vaksin ${p.label}`.toLowerCase();
const kunciBatch = (p: Isi, batch: unknown) => `${p.label}|${String(batch || '').replace(/\s+/g, '').toLowerCase()}`;

// Vaksinasi yang sudah di-ACC pada tanggal kunjungan ini, dilengkapi kode dan
// kedaluwarsanya. Yang kurang ditulis ke `kurang`: kunjungan yang sudah
// terkirim tidak bisa ditambahi lagi, jadi tidak boleh terkirim setengah.
async function siapkanVaksin(rm: Isi, pasien: Isi, kurang: string[], catatan: string[]) {
  const [semua, kiriman] = await Promise.all([
    db(`vaccinations?patient_id=eq.${rm.patient_id}&date_given=eq.${rm.visit_date}&approval_status=eq.approved&select=*`),
    db(`satusehat_sends?patient_id=eq.${rm.patient_id}&status=eq.terkirim&select=resource_ids`),
  ]);
  const sudah = new Set(kiriman.flatMap((k) => k.resource_ids?.vaksin || []));
  const daftar = semua.filter((v) => !sudah.has(v.id));
  if (!daftar.length) {
    kurang.push('Tidak ada data vaksin yang sudah di-ACC untuk tanggal kunjungan ini.');
    return [];
  }
  const [berED, peta, nakes] = await Promise.all([
    db('vaccinations?expiry_date=not.is.null&select=vaccine_name,vaccine_brand,batch_number,expiry_date,date_given'),
    db('drug_kfa?select=drug_key,kfa_code'),
    db('staff_identities?satusehat=eq.true&select=doctor_id'),
  ]);
  const kfa = new Map(peta.map((p) => [p.drug_key, p.kfa_code]));
  const tersambung = new Set(nakes.map((n) => n.doctor_id));
  // Kedaluwarsa melekat pada batch, jadi cukup diisi sekali per batch.
  const edBatch = new Map<string, string>();
  for (const v of berED) {
    const p = produkVaksin(v, pasien.birth_date);
    if (p && String(v.batch_number || '').trim()) edBatch.set(kunciBatch(p, v.batch_number), v.expiry_date);
  }
  const hasil: Isi[] = [];
  for (const v of daftar) {
    const sebut = [v.vaccine_name, v.vaccine_brand].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    const p = produkVaksin(v, pasien.birth_date);
    if (!p) { kurang.push(`Vaksin "${sebut}" belum dikenali (nama, jenis, atau kekuatannya kurang jelas).`); continue; }
    if (v.administered_by && !tersambung.has(v.administered_by)) kurang.push(`Vaksin "${sebut}" diberikan dokter yang tidak disambungkan ke SATUSEHAT.`);
    const batch = String(v.batch_number || '').trim();
    const ed = v.expiry_date || (batch ? edBatch.get(kunciBatch(p, batch)) : '');
    const kode = kfa.get(kunciKfaVaksin(p));
    if (!batch) kurang.push(`Nomor batch ${p.label} belum diisi.`);
    if (!ed) kurang.push(`Tanggal kedaluwarsa ${p.label} belum diisi.`);
    else if (ed < v.date_given) kurang.push(`Tanggal kedaluwarsa ${p.label} (${ed}) lebih awal dari tanggal vaksinasi. Periksa lagi.`);
    if (!kode) kurang.push(`Kode KFA ${p.label} belum dipilih.`);
    if (p.duga) catatan.push(p.duga);
    if (v.date_given < '2022-08-31') kurang.push('SATUSEHAT tidak menerima vaksinasi sebelum 31 Agustus 2022.');
    hasil.push({ ...v, produk: p, batch, ed, kfa: kode });
  }
  return hasil;
}

const tanggalWib = (iso: string) => new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString().slice(0, 10);

async function siapkan(recordId: string, saya: Isi, dariLayar: Isi) {
  const [rm] = await db(`medical_records?id=eq.${recordId}&select=*`);
  if (!rm) throw new Gagal('Rekam medis tidak ditemukan.');

  const [dokter] = rm.doctor_id ? await db(`doctors?id=eq.${rm.doctor_id}&select=id,full_name,profile_id`) : [];
  const [jati] = dokter ? await db(`staff_identities?doctor_id=eq.${dokter.id}&select=nik,satusehat`) : [];
  if (!jati?.satusehat) throw new Gagal('Dokter pada rekam medis ini tidak disambungkan ke SATUSEHAT.');
  // Dokter hanya mengirim rekam medisnya sendiri; pemilik klinik boleh semua.
  if (saya.role === 'doctor' && dokter.profile_id !== saya.id) throw new Gagal('Anda hanya bisa mengirim rekam medis Anda sendiri.');

  const [[pasien], [setuju], tempat, resep, [masuk]] = await Promise.all([
    db(`patients?id=eq.${rm.patient_id}&select=id,full_name,nik,birth_date`),
    db(`satusehat_consents?patient_id=eq.${rm.patient_id}&select=agreed&order=created_at.desc&limit=1`),
    db('practice_locations?select=name,kind,ihs_id'),
    db(`prescriptions?record_id=eq.${rm.id}&status=not.in.(cancelled,rejected)&select=id,rx_number,status,approval_status,created_at`),
    db(`patient_checkins?medical_record_id=eq.${rm.id}&select=created_at&order=created_at.asc&limit=1`),
  ]);
  if (!pasien) throw new Gagal('Pasien tidak ditemukan.');

  const kurang: string[] = [];
  const catatan: string[] = [];

  if (!setuju?.agreed) kurang.push('Pasien belum menyetujui. Centang Persetujuan SATUSEHAT setelah formulirnya ditandatangani.');
  if (!nikSah(pasien.nik)) kurang.push('NIK pasien belum diisi atau bukan 16 angka.');
  else if ((await db(`patients?nik=eq.${pasien.nik.trim()}&select=id&limit=2`)).length > 1) kurang.push('NIK pasien ini dipakai juga oleh pasien lain di MedConnect. Betulkan dulu salah satunya.');
  if (!nikSah(jati.nik)) kurang.push('NIK dokter belum diisi di halaman Kesiapan SATUSEHAT.');

  const namaTempat = namaRapi(rm.location);
  const [pemilik] = TEMPAT_KEDUA && dokter.profile_id || namaTempat === 'home care'
    ? await db(`profiles?id=eq.${dokter.profile_id}&select=role`) : [];
  const milikPemilik = pemilik?.role === 'owner';
  const tempatKlinik = () => tempat.find((t) => t.kind !== 'service' && /^klinik\b/.test(namaRapi(t.name)) && t.ihs_id);
  const tempatPraktik = () => (TEMPAT_KEDUA ? tempat.find((t) => namaRapi(t.name) === TEMPAT_KEDUA) : undefined);

  // Sambungan dipilih dari tempat kunjungannya, supaya data tidak pernah masuk
  // atas nama tempat lain. Hanya home care milik dokter pemilik yang dipilih
  // sendiri, karena tempatnya tidak menentukan dilayani sebagai siapa.
  const rumah = namaTempat === 'home care' && milikPemilik;
  const pilihan = rumah ? [
    { nilai: 'klinik', nama: tempatKlinik()?.name || 'Klinik' },
    ...(TEMPAT_KEDUA ? [{ nilai: 'praktik', nama: `Praktik mandiri (${tempatPraktik()?.name || TEMPAT_KEDUA})` }] : []),
  ] : [];
  // Pilihan di layar kirim mengalahkan yang dicatat saat kunjungan diisi.
  const mau = String(dariLayar.akun || rm.satusehat_akun || '');
  const dipilih = pilihan.some((p) => p.nilai === mau) ? mau : '';
  const kedua = rumah ? dipilih === 'praktik' : !!TEMPAT_KEDUA && namaTempat === TEMPAT_KEDUA;
  const akun = kedua ? KEDUA : KLINIK;
  const lokasi = rumah
    ? (dipilih === 'praktik' ? tempatPraktik() : dipilih ? tempatKlinik() : undefined)
    : tempat.find((t) => namaRapi(t.name) === namaTempat);

  if (rumah && !dipilih) kurang.push('Pilih dulu home care ini dilayani atas nama siapa.');
  else if (!lokasi || lokasi.kind === 'service') kurang.push(rumah ? 'Lokasi SATUSEHAT untuk pilihan ini belum terdaftar.' : `Kunjungan di "${rm.location || 'tempat tidak diisi'}" bukan kunjungan di klinik, jadi tidak dikirim.`);
  // Selain tempat kedua, hanya klinik yang dikirim: apotek atau praktik lain
  // tidak boleh terkirim atas nama klinik walau kode lokasinya terisi.
  else if (!kedua && !/^klinik\b/.test(namaTempat) && !rumah) kurang.push(`Kunjungan di "${rm.location}" bukan kunjungan di klinik, jadi tidak dikirim.`);
  // Kode lokasi hanya diisi untuk tempat milik sendiri.
  else if (!lokasi.ihs_id) kurang.push(`"${lokasi.name}" belum punya kode lokasi SATUSEHAT, jadi kunjungannya tidak dikirim.`);
  if (kedua && !milikPemilik) kurang.push(`Di "${rm.location}" hanya kunjungan dokter pemilik praktik yang dikirim.`);

  // Kode vaksinasi diturunkan browser dari nama vaksinnya (kodeVaksin()).
  const namaIcd: Isi = dariLayar.nama_icd && typeof dariLayar.nama_icd === 'object' ? dariLayar.nama_icd : {};
  const resmi = (kode: string, cadangan: string) => (typeof namaIcd[kode] === 'string' && namaIcd[kode].slice(0, 250)) || cadangan || kode;
  const diagnosis: { kode: string; nama: string }[] = [];
  const utama = pisahKode(rm.diagnosis_code) || pisahKode(rm.diagnosis)
    || (rm.visit_type === 'vaccination' && /^Z2[3-7]\.[0-9]$/.test(String(dariLayar.kode_vaksin || '')) ? { kode: dariLayar.kode_vaksin, nama: '' } : null);
  if (utama) diagnosis.push({ kode: utama.kode, nama: resmi(utama.kode, utama.nama) });
  else kurang.push('Diagnosis utama belum punya kode ICD-10.');
  for (const t of String(rm.diagnosis_secondary || '').split(';').map((x) => x.trim()).filter(Boolean)) {
    const d = pisahKode(t);
    if (!d) catatan.push(`Diagnosis tambahan "${t}" tidak berkode, jadi tidak ikut dikirim.`);
    else if (!diagnosis.some((x) => x.kode === d.kode)) diagnosis.push({ kode: d.kode, nama: resmi(d.kode, d.nama) });
  }

  // Jam kunjungan yang diketahui hanya jam pasien didaftarkan dan jam rekam
  // medisnya ditulis. Rekam medis yang ditulis di hari lain tidak punya jam
  // yang benar, dan jam tidak boleh dikarang.
  const vaksin = rm.visit_type === 'vaccination' ? await siapkanVaksin(rm, pasien, kurang, catatan) : [];
  // Untuk vaksinasi, jam pencatatan vaksinnya di hari itu sama sahnya.
  const tercatat = [rm, ...vaksin].map((x) => x.created_at).find((t) => t && tanggalWib(t) === rm.visit_date);
  if (!tercatat) kurang.push('Rekam medis ini ditulis di hari yang berbeda dari kunjungannya, jadi jam kunjungannya tidak diketahui.');
  const selesai = new Date(tercatat || rm.created_at);
  const datang = masuk && tanggalWib(masuk.created_at) === rm.visit_date && new Date(masuk.created_at) < selesai ? new Date(masuk.created_at) : selesai;

  const obat: Isi[] = [];
  const resepSah = resep.filter((r) => !r.approval_status || r.approval_status === 'approved');
  if (resepSah.length) {
    const [butir, peta] = await Promise.all([
      db(`prescription_items?prescription_id=in.(${resepSah.map((r) => r.id).join(',')})&select=*`),
      db('drug_kfa?select=drug_key,kfa_code'),
    ]);
    const kfa = new Map(peta.map((p) => [p.drug_key, p.kfa_code]));
    for (const o of butir) {
      const nama = String(o.drug_name || '').trim();
      const kunci = kunciObat(nama, o.dosage);
      const kode = kfa.get(kunci.toLowerCase());
      if (o.is_compound) catatan.push(`Racikan "${o.display_name || nama}" belum bisa dikirim, jadi tidak ikut.`);
      else if (!kode) catatan.push(`Obat "${kunci}" belum punya kode KFA, jadi tidak ikut dikirim.`);
      else obat.push({ id: o.id, nama, kfa: kode, resep: resepSah.find((r) => r.id === o.prescription_id), ...aturanPakai(o) });
    }
  }
  if (resep.length > resepSah.length) catatan.push('Ada resep yang belum disetujui dokter, jadi tidak ikut dikirim.');

  return { rm, pasien, dokter, nikDokter: jati.nik, lokasi, akun, pilihan, dipilih, sambungan: kedua ? 'praktik' : 'klinik', rumah, diagnosis, obat, vaksin, datang, selesai, kurang, catatan };
}

// SATUSEHAT meminta waktu dalam UTC dengan akhiran +00:00, tanpa milidetik.
const waktu = (d: Date) => d.toISOString().replace(/\.\d+Z$/, '+00:00');
const kode = (system: string, code: string, display: string) => ({ coding: [{ system, code, display }] });
function susunBundle(k: Awaited<ReturnType<typeof siapkan>>, ihsPasien: string, ihsDokter: string, akun: Akun) {
  const nomorResmi = (jenis: string, value: string) => ({ system: `http://sys-ids.kemkes.go.id/${jenis}/${akun.org}`, use: 'official', value });
  const urn = () => `urn:uuid:${crypto.randomUUID()}`;
  const uKunjungan = urn();
  const pasien = { reference: `Patient/${ihsPasien}`, display: k.pasien.full_name };
  const dokter = { reference: `Practitioner/${ihsDokter}`, display: k.dokter.full_name };
  const klinik = { reference: `Organization/${akun.org}` };
  const rawatJalan = { system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode', ...(k.rumah ? { code: 'HH', display: 'home health' } : { code: 'AMB', display: 'ambulatory' }) };
  const [datang, selesai] = [k.datang, k.selesai].map(waktu);
  const entri = (fullUrl: string, resource: Isi) => ({ fullUrl, resource, request: { method: 'POST', url: resource.resourceType } });

  const daftarDiagnosis = k.diagnosis.map((d) => ({ ...d, u: urn() }));
  const kunjungan = {
    resourceType: 'Encounter',
    identifier: [nomorResmi('encounter', k.rm.id)],
    status: 'finished',
    class: rawatJalan,
    classHistory: [{ class: rawatJalan, period: { start: datang, end: selesai } }],
    subject: pasien,
    participant: [{ type: [kode('http://terminology.hl7.org/CodeSystem/v3-ParticipationType', 'ATND', 'attender')], individual: dokter }],
    period: { start: datang, end: selesai },
    location: [{ location: { reference: `Location/${k.lokasi!.ihs_id}`, display: k.lokasi!.name }, period: { start: datang, end: selesai } }],
    diagnosis: daftarDiagnosis.map((d, i) => ({
      condition: { reference: d.u, display: d.nama },
      use: kode('http://terminology.hl7.org/CodeSystem/diagnosis-role', 'DD', 'Discharge diagnosis'),
      rank: i + 1,
    })),
    statusHistory: [
      { status: 'arrived', period: { start: datang, end: datang } },
      { status: 'in-progress', period: { start: datang, end: selesai } },
      { status: 'finished', period: { start: selesai, end: selesai } },
    ],
    serviceProvider: klinik,
  };
  const entry = [entri(uKunjungan, kunjungan)];

  for (const d of daftarDiagnosis) {
    entry.push(entri(d.u, {
      resourceType: 'Condition',
      clinicalStatus: kode('http://terminology.hl7.org/CodeSystem/condition-clinical', 'active', 'Active'),
      category: [kode('http://terminology.hl7.org/CodeSystem/condition-category', 'encounter-diagnosis', 'Encounter Diagnosis')],
      code: kode('http://hl7.org/fhir/sid/icd-10', d.kode, d.nama),
      subject: pasien,
      encounter: { reference: uKunjungan },
      recordedDate: selesai,
    }));
  }
  for (const o of k.obat) {
    const uObat = urn();
    entry.push(entri(uObat, {
      resourceType: 'Medication',
      meta: { profile: ['https://fhir.kemkes.go.id/r4/StructureDefinition/Medication'] },
      identifier: [nomorResmi('medication', o.id)],
      code: kode('http://sys-ids.kemkes.go.id/kfa', o.kfa, o.nama),
      status: 'active',
      extension: [{
        url: 'https://fhir.kemkes.go.id/r4/StructureDefinition/MedicationType',
        valueCodeableConcept: kode('http://terminology.kemkes.go.id/CodeSystem/medication-type', 'NC', 'Non-compound'),
      }],
    }));
    entry.push(entri(urn(), {
      resourceType: 'MedicationRequest',
      identifier: [nomorResmi('prescription', o.resep.rx_number || o.resep.id), nomorResmi('prescription-item', o.id)],
      status: o.resep.status === 'completed' ? 'completed' : 'active',
      intent: 'order',
      category: [kode('http://terminology.hl7.org/CodeSystem/medicationrequest-category', 'outpatient', 'Outpatient')],
      priority: 'routine',
      medicationReference: { reference: uObat, display: o.nama },
      subject: pasien,
      encounter: { reference: uKunjungan },
      authoredOn: waktu(new Date(o.resep.created_at)),
      requester: dokter,
      dosageInstruction: [o.dosis],
      dispenseRequest: { ...(o.jumlah ? { quantity: o.jumlah } : {}), performer: klinik },
    }));
  }
  for (const v of k.vaksin) {
    const p = v.produk;
    entry.push(entri(urn(), {
      resourceType: 'Immunization',
      identifier: [nomorResmi('immunization', v.id)],
      status: 'completed',
      vaccineCode: { coding: [
        { system: 'http://sys-ids.kemkes.go.id/kfa', code: v.kfa, display: p.label },
        { system: 'http://sys-ids.kemkes.go.id/kfa', code: p.grup, display: p.grupNama },
        { system: 'http://hl7.org/fhir/sid/cvx', code: p.cvx, display: p.cvxNama },
      ] },
      patient: pasien,
      encounter: { reference: uKunjungan },
      occurrenceDateTime: datang,
      recorded: waktu(new Date(v.created_at)),
      primarySource: true,
      location: { reference: `Location/${k.lokasi!.ihs_id}`, display: k.lokasi!.name },
      lotNumber: v.batch,
      expirationDate: v.ed,
      performer: [{ function: kode('http://terminology.hl7.org/CodeSystem/v2-0443', 'AP', 'Administering Provider'), actor: dokter }],
      reasonCode: [kode('http://terminology.kemkes.go.id/CodeSystem/immunization-reason', 'IM-Pilihan', 'Imunisasi Pilihan')],
      protocolApplied: [{ doseNumberPositiveInt: Number(v.dose_number) > 0 ? Math.floor(Number(v.dose_number)) : 1 }],
    }));
  }
  return { resourceType: 'Bundle', type: 'transaction', entry };
}

// ---- Berbicara dengan SATUSEHAT -----------------------------------------------

function alasan(isi: Isi): string {
  const dari = (Array.isArray(isi.issue) ? isi.issue : []).map((i: Isi) => {
    const letak = (i.expression || i.location || []).join(', ');
    return [[i.details?.text, i.diagnostics].filter(Boolean).join(': ') || i.code, letak && `[${letak}]`].filter(Boolean).join(' ');
  }).join(' | ');
  return (dari || isi.fault?.faultstring || isi.message || 'tanpa penjelasan').slice(0, 500);
}

async function panggil(langkah: string, url: string, opsi: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Isi> {
  let res: Response, isi: Isi;
  try {
    res = await fetch(url, { ...opsi, headers: { ...HEADER_DASAR, ...opsi.headers }, signal: AbortSignal.timeout(30_000) });
    isi = (await res.json().catch(() => null)) || {};
  } catch {
    throw new Gagal(`${langkah}: SATUSEHAT tidak menjawab. Coba lagi beberapa menit lagi.`, false);
  }
  if (!res.ok) throw new Gagal(`${langkah} ditolak SATUSEHAT (HTTP ${res.status}): ${alasan(isi)}`, res.status < 500);
  return isi;
}

// SATUSEHAT menyamarkan nama ("Ar** Pu**"). Yang masih terlihat dibandingkan
// dengan nama di MedConnect, supaya NIK yang salah ketik tidak memasukkan
// kunjungan ini ke riwayat orang lain.
function namaCocok(samaran: string, nama: string) {
  const kata = (s: string) => s.toLowerCase().replace(/[^a-z*\s]/g, ' ').split(/\s+/).filter((w) => w && !/^(dr|drg|apt|ns|sp|tn|ny|nn|an|by|h|hj|d\**)$/.test(w));
  const kita = kata(nama);
  const awalan = kata(samaran).map((w) => w.split('*')[0]).filter((w) => w.length >= 2);
  return awalan.length > 0 && awalan.every((a) => kita.some((w) => w.startsWith(a)));
}

async function cariNik(jenis: 'Patient' | 'Practitioner', sebutan: string, nik: string, nama: string, izin: Record<string, string>): Promise<string> {
  const hasil = await panggil(`Mencari ${sebutan}`, `${FHIR}/${jenis}?identifier=${encodeURIComponent('https://fhir.kemkes.go.id/id/nik|' + nik.trim())}`, { headers: izin });
  const r = hasil.entry?.[0]?.resource;
  if (!r?.id) throw new Gagal(`NIK ${sebutan} tidak ditemukan di SATUSEHAT. Periksa lagi dengan KTP-nya.`);
  const terdaftar = r.name?.[0]?.text || '';
  if (!namaCocok(terdaftar, nama)) throw new Gagal(`NIK ${sebutan} terdaftar di SATUSEHAT atas nama "${terdaftar || 'tidak disebut'}", tidak cocok dengan "${nama}". Tidak ada yang dikirim. Periksa NIK dan ejaan namanya dengan KTP.`);
  return r.id;
}

async function kirim(k: Awaited<ReturnType<typeof siapkan>>, pernahDicoba: boolean, akun: Akun) {
  const masuk = await panggil('Login', `${PRODUKSI}/oauth2/v1/accesstoken?grant_type=client_credentials`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `client_id=${encodeURIComponent(akun.id)}&client_secret=${encodeURIComponent(akun.rahasia)}`,
  });
  const izin = { Authorization: `Bearer ${masuk.access_token}` };
  const ihsPasien = await cariNik('Patient', 'pasien', k.pasien.nik, k.pasien.full_name, izin);
  const ihsDokter = await cariNik('Practitioner', 'dokter', k.nikDokter, k.dokter.full_name, izin);

  // Percobaan sebelumnya mungkin sebenarnya sampai walau jawabannya hilang.
  if (pernahDicoba) {
    const lama = await panggil('Memeriksa kiriman sebelumnya', `${FHIR}/Encounter?subject=${encodeURIComponent(ihsPasien)}`, { headers: izin });
    const ada = (lama.entry || []).map((e: Isi) => e.resource).find((r: Isi) => (r?.identifier || []).some((i: Isi) => i.value === k.rm.id));
    if (ada) return { Encounter: [ada.id] };
  }

  const jawaban = await panggil('Kunjungan', FHIR, {
    method: 'POST', headers: { ...izin, 'Content-Type': 'application/json' }, body: JSON.stringify(susunBundle(k, ihsPasien, ihsDokter, akun)),
  });
  const nomor: Record<string, string[]> = {};
  for (const e of jawaban.entry || []) {
    const r = e.response || {};
    const [, jenis, id] = String(r.location || '').match(/(Encounter|Condition|MedicationRequest|Medication|Immunization)\/([^/]+)/) || [];
    const j = r.resourceType || jenis;
    if (j && (r.resourceID || id)) (nomor[j] ||= []).push(r.resourceID || id);
  }
  if (!nomor.Encounter) throw new Gagal('SATUSEHAT menjawab tanpa nomor kunjungan. Tekan kirim lagi untuk memeriksanya.', false);
  return nomor;
}

// ---- Pintu masuk ---------------------------------------------------------------

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Gunakan POST.' }, 405);

  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const TANPA_SESI = 'Sesi login tidak valid. Coba muat ulang halaman dan login lagi.';
  if (!token || !DB || !DB_KUNCI) return json({ error: TANPA_SESI }, 401);
  const minta: Isi = (await req.json().catch(() => null)) || {};
  if (!UUID.test(String(minta.record_id || '')) || !['periksa', 'kirim'].includes(minta.aksi)) return json({ error: 'Permintaan tidak lengkap.' }, 400);

  let kiriman: Isi | null = null;
  try {
    const meRes = await fetch(`${DB}/auth/v1/user`, { headers: { apikey: DB_KUNCI, Authorization: `Bearer ${token}` } });
    if (!meRes.ok) return json({ error: TANPA_SESI }, 401);
    const me = await meRes.json();
    const [saya] = await db(`profiles?auth_id=eq.${me.id}&select=id,role,is_active`);
    if (!saya || saya.is_active === false || !['owner', 'superadmin', 'doctor'].includes(saya.role)) {
      return json({ error: 'Akun ini tidak disambungkan ke SATUSEHAT.' }, 403);
    }

    const k = await siapkan(minta.record_id, saya, minta);
    const [lama] = await db(`satusehat_sends?record_id=eq.${k.rm.id}&select=*`);
    if (lama?.status === 'terkirim') return json({ ok: true, terkirim: true, kiriman: lama });

    const ringkasan = {
      ok: true, terkirim: false, aktif: k.akun.aktif, kurang: k.kurang, catatan: k.catatan,
      pilihan: k.pilihan, dipilih: k.dipilih,
      isi: {
        pasien: k.pasien.full_name, dokter: k.dokter.full_name, tempat: k.rm.location, tanggal: k.rm.visit_date,
        diagnosis: k.diagnosis.map((d) => `${d.kode} ${d.nama}`), obat: k.obat.map((o) => o.nama),
        vaksin: k.vaksin.map((v) => `${v.produk.label}, dosis ${v.dose_number || 1}, batch ${v.batch || '-'}, ED ${v.ed || '-'}`),
      },
    };
    if (minta.aksi === 'periksa') return json(ringkasan);
    if (k.kurang.length) return json({ error: 'Belum bisa dikirim: ' + k.kurang.join(' ') }, 422);
    if (!k.akun.aktif) return json({ error: 'Pengiriman ke SATUSEHAT Production belum diaktifkan. Tidak ada yang dikirim.' }, 409);

    // Rekam medis yang sama tidak boleh terkirim dua kali walau tombolnya
    // ditekan dari dua layar: hanya satu yang berhasil memegang barisnya.
    const sebelumnya = lama?.resource_ids?.akun?.[0];
    if (sebelumnya && sebelumnya !== k.sambungan) return json({ error: `Percobaan sebelumnya atas nama ${sebelumnya === 'praktik' ? 'praktik mandiri' : 'klinik'} belum pasti gagal. Kirim ulang dengan pilihan itu supaya tidak ganda.` }, 409);
    const SEDANG = 'Rekam medis ini sedang dikirim. Tunggu beberapa menit, lalu muat ulang.';
    const klaim = { status: 'mengirim', resource_ids: { akun: [k.sambungan] }, error: null, sent_by: saya.id, updated_at: new Date().toISOString() };
    if (lama) {
      const basi = new Date(Date.now() - 5 * 60_000).toISOString();
      [kiriman] = await db(`satusehat_sends?id=eq.${lama.id}&or=(status.eq.gagal,and(status.eq.mengirim,updated_at.lt.${basi}))`, { method: 'PATCH', body: klaim });
      if (!kiriman) return json({ error: SEDANG }, 409);
    } else {
      try {
        [kiriman] = await db('satusehat_sends', { method: 'POST', body: { ...klaim, record_id: k.rm.id, patient_id: k.rm.patient_id } });
      } catch (e) {
        if ((e as Isi).status === 409) return json({ error: SEDANG }, 409);
        throw e;
      }
    }

    const nomor = await kirim(k, !!lama, k.akun);
    nomor.akun = [k.sambungan];
    if (k.vaksin.length) nomor.vaksin = k.vaksin.map((v) => v.id);
    const kini = new Date().toISOString();
    const baris = { status: 'terkirim', encounter_id: nomor.Encounter[0], resource_ids: nomor, error: null, sent_at: kini, updated_at: kini };
    const [jadi] = await db(`satusehat_sends?id=eq.${kiriman!.id}`, { method: 'PATCH', body: baris });
    return json({ ok: true, terkirim: true, kiriman: jadi });
  } catch (e) {
    let pesan = e instanceof Gagal ? e.message : 'Kesalahan tak terduga. Coba lagi.';
    for (const r of [KLINIK.rahasia, KLINIK.id, KEDUA.rahasia, KEDUA.id, PERANTARA_KUNCI]) if (r) pesan = pesan.split(r).join('***');
    if (!(e instanceof Gagal)) console.error('satusehat-kirim:', e instanceof Error ? e.name : 'galat');
    if (kiriman) {
      await db(`satusehat_sends?id=eq.${kiriman.id}&status=eq.mengirim`, { method: 'PATCH', body: { status: 'gagal', error: pesan, ...(e instanceof Gagal && e.pasti ? { resource_ids: null } : {}), updated_at: new Date().toISOString() } }).catch(() => {});
      if (!(e instanceof Gagal && e.pasti)) pesan += ' Belum pasti apakah kunjungannya sampai; saat dikirim lagi, itu diperiksa dulu supaya tidak ganda.';
    }
    return json({ error: pesan }, 502);
  }
});
