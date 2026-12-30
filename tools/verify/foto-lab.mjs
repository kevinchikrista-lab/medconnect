// Foto hasil lab: jawaban Gemini sampai jadi isian, dan antreannya terpisah dari
// foto resep. Edge Function-nya dijalankan sungguhan dengan Supabase dan Gemini
// tiruan. Datanya karangan.
import { readFileSync } from 'fs';
function mk(){const m=new Map();return{getItem:k=>(m.has(k)?m.get(k):null),setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};}
global.localStorage=mk(); global.sessionStorage=mk();
global.window={location:{hash:''},addEventListener(){},dispatchEvent(){}};
sessionStorage.setItem('medconnect_user', JSON.stringify({ id: 'u1', role: 'doctor' }));
const { nilaiTanda, jadiBaris, isianDari, teksLab } = await import('../../js/lab-foto.js');
const { antreanFoto, gantiUntukUji } = await import('../../js/antrean-foto.js');
let fails = 0;
const ok = (n, c) => { let r = false, e = ''; try { r = !!(typeof c === 'function' ? c() : c); } catch (x) { e = ' (' + x.message + ')'; } if (!r) fails++; console.log(`  ${r ? '✅' : '❌'} ${n}${e}`); };

console.log('\n=== EDGE FUNCTION ===');
const env = { SUPABASE_URL: 'https://sb.test', SUPABASE_SERVICE_ROLE_KEY: 'srv', GEMINI_API_KEY: 'kunci-rahasia' };
let layani, profil, jawaban, dikirim;
global.Deno = { env: { get: k => env[k] }, serve: f => { layani = f; } };
const { stripTypeScriptTypes } = await import('module');
await import('data:text/javascript,' + encodeURIComponent(stripTypeScriptTypes(readFileSync('../../supabase/functions/baca-lab/index.ts', 'utf8'))));
console.error = () => {};
global.fetch = async (url, opt) => {
  const balas = (b, s = 200) => new Response(JSON.stringify(b), { status: s });
  if (url.includes('/auth/v1/user')) return balas({ id: 'a1' });
  if (url.includes('/profiles')) return balas([profil]);
  dikirim = JSON.parse(opt.body); return balas(jawaban);
};
const BARIS = { nama: 'Hemoglobin', nilai: '10,2', satuan: 'g/dL', rujukan: '12,0 - 16,0', tanda: 'rendah', ragu: '' };
const HASIL = { terbaca: true, alasan: '', jenis: 'lab', judul: 'Darah Lengkap', asal: 'Lab Contoh', tanggal: '2026-12-05', nama_pasien: 'Contoh', kesan: '', hasil: [BARIS] };
async function panggil(isi, { peran = 'doctor', aktif = true, henti = 'STOP', token = 'Bearer t' } = {}) {
  profil = { role: peran, is_active: aktif }; dikirim = null;
  jawaban = { candidates: [{ finishReason: henti, content: { parts: [{ text: JSON.stringify(isi) }] } }] };
  const r = await layani(new Request('https://fn.test', { method: 'POST', headers: token ? { Authorization: token } : {}, body: JSON.stringify({ foto: 'AAAA' }) }));
  return { status: r.status, data: await r.json() };
}
let h = await panggil(HASIL);
ok('nilai, tanggal, dan asalnya kembali apa adanya', () => h.status === 200 && h.data.hasil[0].nilai === '10,2' && h.data.tanggal === '2026-12-05' && h.data.asal === 'Lab Contoh');
for (const [n, o] of [['pasien', { peran: 'patient' }], ['apotek', { peran: 'pharmacy' }], ['kasir', { peran: 'kasir' }], ['dokter nonaktif', { aktif: false }], ['tanpa login', { token: '' }]]) {
  const r = await panggil(HASIL, o);
  ok(`${n} ditolak sebelum foto dikirim ke Gemini`, () => [401, 403].includes(r.status) && dikirim === null);
}
h = await panggil({ ...HASIL, tanggal: '2026-02-31', hasil: [{ ...BARIS, tanda: 'aneh' }] });
ok('tanggal mustahil dan tanda di luar pilihan dikosongkan', () => h.data.tanggal === '' && h.data.hasil[0].tanda === '');
h = await panggil(HASIL, { henti: 'MAX_TOKENS' }); ok('jawaban terpotong ditolak', () => h.status === 422 && !h.data.hasil);
h = await panggil({ ...HASIL, terbaca: false, hasil: [], alasan: 'foto buram' }); ok('foto buram memberi alasan', () => h.status === 422 && h.data.error.includes('foto buram'));
h = await panggil({ ...HASIL, jenis: 'radiologi', hasil: [], kesan: 'Cor dan pulmo normal' }); ok('radiologi tanpa angka diterima dari kesannya', () => h.status === 200 && h.data.jenis === 'radiologi');

console.log('\n=== PENILAIAN ===');
const T = (value, ref, unit = '') => nilaiTanda({ value, ref, unit });
for (const [v, r, u, harap] of [
  ['10,2', '12,0 - 16,0', 'g/dL', 'rendah'], ['17.1', '12 – 16 g/dL', 'g/dL', 'tinggi'], ['14', '12-16', '', 'normal'], ['200', '< 200', '', 'tinggi'], ['200', '<= 200', '', 'normal'], ['38', '> 40', '', 'rendah'],
  ['9.500', '4.000 - 10.000', '/uL', 'normal'], ['12.300', '4.000 - 10.000', '/uL', 'tinggi'],
  ['9500', '4.000 - 10.000', '/uL', ''], ['350', '150.000 - 450.000', '', ''], ['14', '13 - 17 (L) 12 - 15 (P)', '', ''], ['14', 'L: 13-17', '', ''], ['Negatif', 'Negatif', '', ''], ['<0,5', '0 - 1', '', ''], ['14', '', '', ''],
]) ok(`${v} terhadap "${r}" -> ${harap || 'tidak dinilai'}`, () => T(v, r, u) === harap);
ok('baris jelas tercentang dengan tandanya', () => { const b = jadiBaris(BARIS); return b.pakai && b.flag === 'rendah' && !b.ragu; });
ok('baris ragu dan baris tanpa nilai tidak tercentang', () => !jadiBaris({ ...BARIS, ragu: 'bisa 16,2' }).pakai && !jadiBaris({ ...BARIS, nilai: '' }).pakai);
ok('tanda di lembar berlawanan dengan angkanya: dianggap ragu', () => !jadiBaris({ ...BARIS, nilai: '13,2' }).pakai && !jadiBaris({ ...BARIS, nilai: '18,2' }).pakai);
ok('tanggal yang belum terjadi diganti tanggal foto dan ditandai', () => { const i = isianDari({ dibuat: Date.now() }, { ...HASIL, tanggal: '2999-01-01' }); return i.tanggalFoto && i.result_date === new Date().toLocaleDateString('en-CA'); });
ok('teksnya memuat nilai, rujukan, dan penilaian', () => teksLab({ test_name: 'Darah', parameters: [{ name: 'Hb', value: '10', unit: 'g/dL', ref: '12 - 16', flag: 'rendah' }] }).includes('Hb: 10 g/dL [rujukan 12 - 16] (Rendah)'));

console.log('\n=== ANTREAN ===');
const m = new Map(); let resep = 0, lab = 0;
gantiUntukUji({ simpanan: { semua: async () => [...m.values()], taruh: async x => { m.set(x.id, structuredClone(x)); }, buang: async id => { m.delete(id); }, ubah: async (id, x) => { if (!m.has(id)) return false; m.set(id, { ...m.get(id), ...x }); return true; } },
  penyiap: async f => ({ dataUrl: 'data:' + f }), pembaca: async () => { resep++; return { nama: 'R', obat: [] }; }, pembacaLab: async () => { lab++; return { nama: 'L', hasil: [] }; } });
const masuk = [];
await antreanFoto.tambah(['a', 'b'], 'lab', id => masuk.push(id)); await antreanFoto.tambah(['c']); await antreanFoto.bacaSemua(); await antreanFoto.bacaSemua();
ok('foto lab dan resep dibaca pembacanya masing-masing', lab === 2 && resep === 1);
ok('daftar dan angkanya terpisah', (await antreanFoto.daftar('lab')).length === 2 && (await antreanFoto.daftar()).length === 1 && antreanFoto.jumlah('lab') === 2 && antreanFoto.jumlah() === 1);
ok('id-nya dikembalikan dan muat di kolom server', masuk.length === 2 && masuk.every(id => id.length >= 8 && id.length <= 40));
console.log('\n' + (fails ? `❌ ${fails} gagal` : '✅ semua lolos'));
process.exit(fails ? 1 : 0);
