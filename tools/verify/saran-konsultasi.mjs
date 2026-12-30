// Saran untuk dokter selagi konsultasi.
// (1) bahan yang dikirim, tanpa identitas; (2) saran tidak pernah mengubah
// formulir; (3) Edge Function yang sungguhan dengan Google tiruan; (4) halaman.
import { readFileSync } from 'fs';
import { stripTypeScriptTypes } from 'module';
function mk(){const m=new Map();return{getItem:k=>(m.has(k)?m.get(k):null),setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),clear:()=>m.clear()};}
global.localStorage=mk(); global.sessionStorage=mk();
global.fetch=async()=>({ok:false,status:0,json:async()=>({})});
global.window={innerWidth:1400,localStorage,sessionStorage,location:{origin:'https://myprima.id',hash:'',href:'x',pathname:'/'},addEventListener(){},removeEventListener(){},dispatchEvent(){},matchMedia:()=>({matches:false,addListener(){},addEventListener(){}}),setTimeout,scrollTo(){},__showToast(){},__rerender(){}};
global.document={getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({style:{},appendChild(){},setAttribute(){}}),body:{appendChild(){}},addEventListener(){},images:[],head:{appendChild(){}}};

const { CONFIG } = await import('../../js/config.js');
CONFIG.DEMO_MODE = true;
const { store } = await import('../../js/store.js');
window.__store = store;
sessionStorage.setItem('medconnect_user', JSON.stringify({ id: 'u_doc1', role: 'doctor' }));
const { saranCard } = await import('../../js/saran-konsultasi.js');
const { suaraXData } = await import('../../js/rekam-suara.js');

let fails = 0;
const ok = (n, c) => { if (!c) fails++; console.log(`  ${c ? '✅' : '❌'} ${n}`); };
const J = (b, s = 200, h = {}) => new Response(JSON.stringify(b), { status: s, headers: h });

const pasien = store.getPatient('p_2');
Object.assign(pasien, { full_name: 'Nama Rahasia', nik: '6171000000000001', phone: '081200001111', address: 'Jalan Rahasia' });
const hariIni = new Date().toLocaleDateString('en-CA');
store.data.lab_results = [
  { id: 'l1', patient_id: 'p_2', test_name: 'Darah Lengkap', result_date: hariIni, parameters: [{ name: 'Hb', value: '9.1', unit: 'g/dL', ref: '12-16', flag: 'L' }] },
  { id: 'l2', patient_id: 'p_2', test_name: 'Lab Lama', result_date: '2020-01-01', parameters: [] },
];
const formulir = () => Object.assign((0, eval)(`({${suaraXData('p_2')}})`), {
  riw: { alergi: '', penyakit: 'Asma' }, secondaries: [], oldRecords: [], rxIsi: [], peCompile: () => 'Abdomen: DBN',
  form: { anamnesis: '', diagnosis: '', therapy: 'Tulisan dokter', vital_signs: { td: '120/80', nadi: '' } },
});
const saran = { cukup_bahan: true, kesimpulan: 'K', tanda_bahaya: [], pertanyaan: [{ tanya: 'T', alasan: 'A' }], kemungkinan: [], penjelasan_pasien: 'P', non_obat: ['Istirahat'], pertimbangan_obat: [{ obat: 'Paracetamol', alasan: 'Demam', perhatian: '' }] };

console.log('\n=== (1) BAHAN ===');
let rekaman = null, kiriman = null, jawaban = () => J({ ok: true, hasil: saran });
window.__suara.cuplikan = () => rekaman;
global.fetch = async (url, o = {}) => { if (String(url).includes('/saran-konsultasi')) { kiriman = o; return jawaban(); } return J([]); };
let f = formulir();
CONFIG.DEMO_MODE = false;
store.getLabResults = async () => store.data.lab_results;
await f.mintaSaran();
ok('tanpa rekaman dan anamnesis: tidak mengirim apa pun', !kiriman && /Belum ada bahannya/.test(f.saranGalat));
rekaman = { suara: new Blob(['abc'], { type: 'audio/webm' }), detik: 75 };
await f.mintaSaran();
const data = JSON.parse(kiriman.body.get('data')), mentah = kiriman.body.get('data');
ok('rekaman yang masih berjalan ikut dikirim', kiriman.body.get('suara').size === 3 && f.saran.detik === 75 && !f.saranGalat);
ok('Content-Type diserahkan ke browser supaya boundary-nya ada', !('Content-Type' in kiriman.headers));
ok('nama, NIK, telepon, alamat tidak ikut', !/Rahasia|6171000000000001|081200001111/.test(mentah));
ok('alergi kosong ditulis belum dicatat, bukan tidak ada', data.alergi_obat === 'belum dicatat' && data.riwayat_penyakit === 'Asma');
ok('hasil lab terbaru ikut, yang lama tidak', data.hasil_lab.length === 1 && data.hasil_lab[0].hasil[0].includes('Hb 9.1 g/dL'));
window.__labKunjungan = { labPasien: 'p_2', teks: () => 'GDS 250' };
await f.mintaSaran();
ok('hasil lab yang dicentang di kunjungan ini ikut', JSON.parse(kiriman.body.get('data')).lab_kunjungan_ini === 'GDS 250');
window.__labKunjungan.labPasien = 'p_3';
await f.mintaSaran();
ok('hasil lab pasien lain tidak pernah ikut', !kiriman.body.get('data').includes('GDS 250'));

console.log('\n=== (2) TIDAK MENGUBAH REKAM MEDIS ===');
f = formulir(); const sebelum = JSON.stringify([f.form, f.riw, f.secondaries, f.rxIsi]);
await f.mintaSaran();
ok('saran tampil tetapi formulir dan resep tidak berubah', f.saran.non_obat[0] === 'Istirahat' && JSON.stringify([f.form, f.riw, f.secondaries, f.rxIsi]) === sebelum);
jawaban = () => J({}, 404); await f.mintaSaran();
ok('fungsi belum dipasang: ada pesannya, saran lama tetap ada', /belum dipasang/.test(f.saranGalat) && !!f.saran && !f.saranSibuk);
jawaban = () => J({ ok: true, hasil: { ...saran, cukup_bahan: false } }); f = formulir(); await f.mintaSaran();
ok('bahan belum cukup: tidak menampilkan saran', !f.saran && /belum cukup jelas/.test(f.saranGalat));

console.log('\n=== (2b) MUNCUL SENDIRI ===');
let jumlah = 0;
jawaban = () => { jumlah++; return J({ ok: true, hasil: saran }); };
const jalan = async (f, dari, sampai, status = 'merekam') => {
  for (let d = dari; d <= sampai; d++) { rekaman = { suara: new Blob(['abc'], { type: 'audio/webm' }), detik: d }; f.suara = { ...f.suara, status, detik: d }; f.saranBerkala(); while (f.saranSibuk) await new Promise(r => setTimeout(r)); }
};
f = formulir(); await jalan(f, 1, 59);
ok('menit pertama belum meminta apa pun', jumlah === 0);
await jalan(f, 60, 60);
ok('muncul sendiri di menit pertama tanpa ditekan', jumlah === 1 && f.saran.detik === 60);
await jalan(f, 61, 900);
ok('kunjungan 15 menit: 5 permintaan, bukan tiap detik', jumlah === 5 && f.saran.detik === 900);
await jalan(f, 901, 3600);
ok('rekaman 60 menit: paling banyak 8 permintaan', jumlah === 8);
f = formulir(); jumlah = 0; await jalan(f, 60, 200, 'jeda');
ok('selagi dijeda tidak meminta', jumlah === 0);
f.visitType = 'vaccination'; await jalan(f, 60, 200); f.visitType = ''; f.saved = true; await jalan(f, 60, 200);
ok('vaksinasi atau sudah disimpan: tidak meminta', jumlah === 0);
f = formulir(); await jalan(f, 100, 100); await f.mintaSaran(); jumlah = 0; await jalan(f, 101, 179);
ok('sesudah diminta dengan tombol, menunggu jadwal berikutnya', jumlah === 0);
jawaban = () => J({ ok: true, hasil: { ...saran, cukup_bahan: false } }); f = formulir(); await jalan(f, 60, 60);
ok('bahan belum cukup: diam, tanpa pesan merah', !f.saran && !f.saranGalat);
jawaban = () => J({ error: 'Layanan Gemini sedang sibuk.' }, 502); await jalan(f, 180, 180);
ok('gagal: pesannya tetap terlihat', /sibuk/.test(f.saranGalat));

console.log('\n=== (3) EDGE FUNCTION ===');
let layani, env, profil, jawabGemini, panggil;
global.Deno = { serve: h => { layani = h; }, env: { get: k => env[k] } };
const ts = readFileSync(new URL('../../supabase/functions/saran-konsultasi/index.ts', import.meta.url), 'utf8');
await import('data:text/javascript,' + encodeURIComponent(stripTypeScriptTypes(ts)));
global.fetch = async (url, o = {}) => {
  url = String(url); panggil.push({ url, ...o });
  if (url.endsWith('/auth/v1/user')) return J({ id: 'a1' });
  if (url.includes('/profiles?')) return J([profil]);
  if (url.endsWith('/upload/v1beta/files')) return J({}, 200, { 'x-goog-upload-url': 'https://unggah.test/x' });
  if (url === 'https://unggah.test/x') return J({ file: { name: 'files/abc', uri: 'https://g/files/abc', state: 'ACTIVE' } });
  if (o.method === 'DELETE') return J({});
  return jawabGemini();
};
const minta = async (isi = {}) => {
  panggil = [];
  const b = new FormData(); for (const [k, v] of Object.entries(isi)) b.append(k, v);
  const res = await layani(new Request('https://x/f', { method: 'POST', headers: { Authorization: 'Bearer t' }, body: b }));
  return { status: res.status, ...(await res.json()) };
};
const awal = () => { env = { SUPABASE_URL: 'https://s', SUPABASE_SERVICE_ROLE_KEY: 'k', GEMINI_API_KEY: 'g' }; profil = { role: 'doctor', is_active: true }; jawabGemini = () => J({ candidates: [{ content: { parts: [{ text: JSON.stringify(saran) }] } }] }); };
const gemini = () => JSON.parse(panggil.find(p => p.url.includes(':generateContent')).body);
const asli = console.error; console.error = () => {};
const suara = new Blob(['abcd'], { type: 'audio/mp4' });
awal(); let j = await minta({ data: '{"umur":"30 tahun"}', suara });
ok('rekaman dan isian sampai ke Gemini', j.ok && gemini().contents[0].parts[0].file_data.mime_type === 'audio/m4a' && gemini().contents[0].parts[1].text.includes('30 tahun'));
ok('rekaman dihapus dari Google sesudahnya', panggil.some(p => p.method === 'DELETE' && p.url.endsWith('/files/abc')));
j = await minta({ data: '{"anamnesis":"batuk"}' });
ok('tanpa rekaman tetap bisa, tanpa mengunggah apa pun', j.ok && !panggil.some(p => p.url.includes('upload') || p.method === 'DELETE'));
ok('kiriman kosong ditolak', (await minta()).status === 400);
jawabGemini = () => J({ error: { message: 'x' } }, 503); j = await minta({ data: '{}', suara });
ok('Gemini sibuk: pesan jelas, rekaman tetap dihapus', j.status === 502 && /sibuk/.test(j.error) && panggil.some(p => p.method === 'DELETE'));
awal(); profil.role = 'patient'; j = await minta({ data: '{}' });
ok('akun pasien ditolak sebelum menyentuh Google', j.status === 403 && !panggil.some(p => p.url.includes('google')));
console.error = asli;

console.log('\n=== (4) HALAMAN ===');
CONFIG.DEMO_MODE = true;
const { doctorEMRNew } = await import('../../js/pages/doctor.js');
const html = doctorEMRNew({ patientId: 'p_2' });
const kartu = saranCard();
ok('kartu saran ada di Kunjungan Baru', html.includes(kartu) && kartu.includes('mintaSaran()'));
ok('kartu saran tidak punya jalan menulis ke formulir', !/\bform\.|items\.push|x-model|secondaries/.test(kartu));

console.log('\n' + (fails ? `❌ ${fails} gagal` : '✅ semua lolos'));
process.exit(fails ? 1 : 0);
