// Foto resep: jawaban Gemini sampai jadi isian formulir. Edge Function-nya
// dijalankan sungguhan (Node membuang tipenya) dengan Supabase dan Gemini tiruan.
import { readFileSync } from 'fs';

function mk(){const m=new Map();return{getItem:k=>(m.has(k)?m.get(k):null),setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};}
global.localStorage=mk(); global.sessionStorage=mk();
global.window={location:{hash:''},addEventListener(){}};

const { CONFIG } = await import('../../js/config.js');
const foto = await import('../../js/foto-resep.js');

let fails = 0;
const ok = (n, c) => {
  let r = false, e = '';
  try { r = !!c(); } catch (x) { e = ' (' + x.message + ')'; }
  if (!r) fails++;
  console.log(`  ${r ? '✅' : '❌'} ${n}${e}`);
};

const env = { SUPABASE_URL: 'https://sb.test', SUPABASE_SERVICE_ROLE_KEY: 'srv', GEMINI_API_KEY: 'kunci-rahasia' };
let layani;
global.Deno = { env: { get: k => env[k] }, serve: f => { layani = f; } };
const { stripTypeScriptTypes } = await import('module');
const src = readFileSync('../../supabase/functions/baca-resep/index.ts', 'utf8');
await import('data:text/javascript,' + encodeURIComponent(stripTypeScriptTypes(src)));

const OBAT = { tulisan_asli: 'R/ Amoxicillin 500 No XV S 3 dd 1 pc', drug_name: 'Amoxicillin', dosage: '500 mg', quantity: '15', unit: 'Kapsul', frequency: '3 x 1', time: 'Sesudah makan (PC)', duration: '', instructions: '', is_compound: false, compound_details: '', ragu: '' };
const HASIL = { terbaca: true, alasan: '', nama_pasien: 'Budi', catatan: '', obat: [OBAT] };
let profil, jawaban, dikirim;
const kandidat = (isi, finishReason = 'STOP') => ({ status: 200, body: { candidates: [{ finishReason, content: { parts: [{ text: 'pikiran', thought: true }, { text: JSON.stringify(isi) }] } }] } });
console.error = () => {};
global.fetch = async (url, opt) => {
  const balas = (b, s = 200) => new Response(JSON.stringify(b), { status: s });
  if (url.includes('/auth/v1/user')) return balas({ id: 'a1' });
  if (url.includes('/profiles')) return balas([profil]);
  dikirim = { url, headers: opt.headers, body: JSON.parse(opt.body) };
  return balas(jawaban.body, jawaban.status);
};
async function panggil({ peran = 'doctor', aktif = true, jwb = kandidat(HASIL), gambar = 'AAAA', token = 'Bearer t' } = {}) {
  profil = { role: peran, is_active: aktif }; jawaban = jwb; dikirim = null;
  const r = await layani(new Request('https://fn.test', { method: 'POST', headers: token ? { Authorization: token } : {}, body: JSON.stringify({ foto: gambar }) }));
  const teks = await r.text();
  return { status: r.status, teks, data: JSON.parse(teks) };
}

console.log('\n=== EDGE FUNCTION ===');
let h = await panggil();
ok('resep terbaca dikembalikan sebagai daftar obat', () => h.status === 200 && h.data.obat[0].drug_name === 'Amoxicillin' && h.data.obat[0].quantity === '15');
ok('kunci dikirim di header, tidak di URL dan tidak dikembalikan', () => dikirim.headers['x-goog-api-key'] === 'kunci-rahasia' && !dikirim.url.includes('kunci') && !h.teks.includes('kunci-rahasia'));
const pil = dikirim.body.generationConfig.responseFormat.text.schema.properties.obat.items.properties;
ok('pilihan satuan, signa, dan waktu sama dengan formulir', () =>
  [['unit', 'DRUG_UNITS'], ['frequency', 'SIGNA_OPTIONS'], ['time', 'SIGNA_TIME']].every(([k, c]) => JSON.stringify(pil[k].enum.slice(0, -1)) === JSON.stringify(CONFIG[c])));
for (const [n, o] of [['pasien', { peran: 'patient' }], ['kasir', { peran: 'kasir' }], ['dokter nonaktif', { aktif: false }], ['tanpa login', { token: '' }]]) {
  const r = await panggil(o);
  ok(`${n} ditolak sebelum foto dikirim ke Gemini`, () => [401, 403].includes(r.status) && dikirim === null);
}
h = await panggil({ jwb: kandidat({ ...HASIL, obat: [{ ...OBAT, unit: 'TIDAK_ADA', frequency: '9 x 9', quantity: 'XV' }] }) });
ok('nilai di luar pilihan formulir dikosongkan, bukan diteruskan', () => { const o = h.data.obat[0]; return !o.unit && !o.frequency && !o.quantity; });
h = await panggil({ jwb: kandidat(HASIL, 'MAX_TOKENS') });
ok('jawaban terpotong ditolak walau JSON-nya utuh', () => h.status === 422 && !h.data.obat);
h = await panggil({ jwb: kandidat({ ...HASIL, terbaca: false, obat: [], alasan: 'foto buram' }) });
ok('foto buram memberi alasan', () => h.status === 422 && h.data.error.includes('foto buram'));
h = await panggil({ jwb: { status: 400, body: { error: { message: 'API key not valid.' } } } });
ok('kunci salah disebut sebagai kunci salah', () => h.status === 502 && /Kunci Gemini ditolak/.test(h.data.error));
h = await panggil({ jwb: { status: 429, body: {} } });
ok('batas pemakaian disebut', () => /Batas pemakaian/.test(h.data.error));

console.log('\n=== HALAMAN ===');
const baca = async (status, body) => { global.fetch = async () => new Response(JSON.stringify(body), { status }); return foto.bacaFotoResep('data:image/jpeg;base64,AAAA'); };
let b = await baca(200, { ok: true, nama_pasien: 'Budi', obat: [OBAT, { ...OBAT, ragu: 'bisa 250' }, { ...OBAT, drug_name: '' }] });
ok('yang jelas tercentang; yang ragu dan tanpa nama tidak', () => b.obat.map(o => o.dipilih).join() === 'true,false,false');
b = await baca(404, { message: 'not found' });
ok('fungsi belum dipasang diberi pesan yang jelas', () => /belum diaktifkan/.test(b.error));
ok('aturan di luar dropdown tetap terbawa di instruksi', () => { const i = foto.jadiItemResep({ ...OBAT, frequency: '', instructions: '5 x sehari' }); return i.frequency === 'Sesuai petunjuk dokter' && i.instructions === '5 x sehari'; });
ok('aturan yang tidak terbaca dibiarkan kosong, tidak diisi bawaan', () => foto.jadiItemResep({ ...OBAT, frequency: '' }).frequency === '');
ok('nama berbeda ketahuan, nama disingkat tidak', () => foto.namaBeda('Tn. Andi', 'Budi Santoso') && !foto.namaBeda('Tn. Budi S', 'Budi Santoso') && !foto.namaBeda('', 'Budi'));
const komp = foto.susunKomposisi;
ok('komposisi racikan disusun satu bahan per baris dengan No. romawi', () =>
  komp('Lameson tab 16 mg no V, Loratadine tab 10 mg no VI, Na Dic tab 50 mg no X') === 'Lameson tab 16 mg No. V\nLoratadine tab 10 mg No. VI\nNa Dic tab 50 mg No. X');
ok('koma desimal, jumlah, dan isi kurung tidak ikut dipecah', () =>
  komp('Dexamethasone 0,5 mg, no v, CTM (4 mg, tab) no. 10') === 'Dexamethasone 0,5 mg, No. V\nCTM (4 mg, tab) No. 10');
ok('komposisi yang sudah per baris tidak berubah', () => komp('A 1 mg No. V\nB 2 mg No. X') === 'A 1 mg No. V\nB 2 mg No. X');
b = await baca(200, { ok: true, obat: [{ ...OBAT, is_compound: true, compound_details: 'A 1 mg no V, B 2 mg no X' }] });
ok('hasil foto langsung memakai susunan itu', () => b.obat[0].compound_details === 'A 1 mg No. V\nB 2 mg No. X');
foto.simpanDrafResep('r1', { items: [OBAT], notes: '' });
ok('titipan obat hanya untuk kunjungannya sendiri', () => foto.ambilDrafResep('r1').items.length === 1 && foto.ambilDrafResep('r2') === null);
foto.hapusDrafResep('r1');
ok('titipan hilang sesudah dikirim', () => foto.ambilDrafResep('r1') === null);

console.log('\n' + (fails ? `❌ ${fails} gagal` : '✅ semua lolos'));
process.exit(fails ? 1 : 0);
