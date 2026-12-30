// Isi rekam medis dari rekaman suara.
// (1) ringkasan dituangkan ke formulir tanpa menimpa isian dokter;
// (2) Edge Function ringkas-suara yang sungguhan, dengan Supabase & Gemini tiruan;
// (3) pindah pasien dan izin mikrofon; (4) halaman yang benar-benar dirender.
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
const { ICD10 } = await import('../../js/icd10.js');
let pindahHalaman;
window.addEventListener = (n, f) => { if (n === 'hashchange') pindahHalaman = f; };
await import('../../js/rekam-suara.js');
window.__icd10 = ICD10;

let fails = 0;
const ok = (n, c) => { if (!c) fails++; console.log(`  ${c ? '✅' : '❌'} ${n}`); };

const formulir = () => ({
  visitDate: '2026-12-30', secondaries: [], icdSearch: '', peOther: '', peSystems: CONFIG.PHYSICAL_EXAM_SYSTEMS,
  pe: Object.fromEntries(CONFIG.PHYSICAL_EXAM_SYSTEMS.map(s => [s.key, { normal: false, abn: false, detail: '' }])),
  form: { anamnesis: '', diagnosis: '', diagnosis_code: '', therapy: '', follow_up_date: '', follow_up_notes: '', vital_signs: { td: '', nadi: '', suhu: '', rr: '', spo2: '', bb: '', tb: '' } },
  riw: { alergi: '', penyakit: '', edit: false, memuat: false, galatMuat: '' },
  riwDaftar: t => String(t || '').split(/[,;]/).map(s => s.trim()).filter(Boolean),
  selectICD(i) { this.form.diagnosis = i.code + ' - ' + i.name_id; this.form.diagnosis_code = i.code; },
});
const ringkasan = (x = {}) => ({
  terdengar_percakapan: true, anamnesis: 'Batuk 3 hari.', tanda_vital: { td: '130/80', nadi: '', suhu: '37,8', rr: '', spo2: '', bb: 'enam puluh', tb: '' },
  pemeriksaan_fisik: [{ sistem: 'thorax_paru', normal: false, temuan: 'Ronki\nbasah' }, { sistem: 'abdomen', normal: true, temuan: '' }, { sistem: 'lain_lain', normal: false, temuan: 'Tampak lemas' }],
  diagnosis_utama: { nama: 'Demam tifoid', kode: 'a01.0' }, diagnosis_tambahan: [{ nama: 'Penyakit langka', kode: 'Z99.99' }],
  terapi_non_obat: 'Istirahat', alergi_obat: ['Amoxicillin'], riwayat_penyakit: ['Asma'], kontrol_dalam_hari: 3, kontrol_catatan: 'Evaluasi demam', perlu_dicek: ['Lama demam kurang jelas'], ...x,
});

console.log('\n=== (1) MENUANGKAN RINGKASAN ===');
let f = formulir(), r = window.__suara.tuang(f, ringkasan());
ok('anamnesis, terapi, dan tanda vital terisi', f.form.anamnesis === 'Batuk 3 hari.' && f.form.therapy === 'Istirahat' && f.form.vital_signs.td === '130/80' && f.form.vital_signs.suhu === '37.8');
ok('angka yang bukan angka tidak masuk kolom, tapi dilaporkan', f.form.vital_signs.bb === '' && r.cek.some(c => c.includes('enam puluh')));
ok('kelainan, normal, dan catatan lain masuk pemeriksaan fisik', f.pe.thorax_paru.abn && f.pe.thorax_paru.detail === 'Ronki; basah' && f.pe.abdomen.normal && f.peOther === 'Tampak lemas');
ok('bagian yang tidak disebut tetap kosong, bukan normal', !f.pe.kulit.normal && !f.pe.kulit.abn);
ok('diagnosis memakai nama dari daftar klinik', f.form.diagnosis_code === 'A01.0' && f.form.diagnosis.includes('Tifoid') && r.cek.some(c => c.includes('A01.0')));
ok('kode di luar daftar tidak dipakai', f.secondaries[0] === 'Penyakit langka');
ok('kontrol 3 hari melewati pergantian tahun', f.form.follow_up_date === '2027-01-02');
ok('alergi dan riwayat terisi dan kotaknya terbuka', f.riw.alergi === 'Amoxicillin' && f.riw.penyakit === 'Asma' && f.riw.edit);

f = formulir();
Object.assign(f.form, { anamnesis: 'Tulisan dokter', diagnosis: 'I10 - Hipertensi', follow_up_date: '2027-02-01' });
f.form.vital_signs.td = '120/70'; f.pe.abdomen.abn = true; f.pe.abdomen.detail = 'Nyeri tekan'; f.riw.alergi = 'Ibuprofen';
r = window.__suara.tuang(f, ringkasan());
ok('isian dokter tidak tertimpa', f.form.vital_signs.td === '120/70' && f.form.diagnosis === 'I10 - Hipertensi' && f.pe.abdomen.detail === 'Nyeri tekan' && !f.pe.abdomen.normal && f.form.follow_up_date === '2027-02-01');
ok('anamnesis dan alergi ditambahkan, bukan diganti', f.form.anamnesis === 'Tulisan dokter\nBatuk 3 hari.' && f.riw.alergi === 'Ibuprofen, Amoxicillin');
ok('perbedaannya dilaporkan', ['TD', 'Diagnosis', 'Abdomen'].every(k => r.cek.some(c => c.startsWith(k))));
f = formulir(); f.riw.galatMuat = 'belum aktif'; window.__suara.tuang(f, ringkasan());
ok('riwayat yang gagal dimuat tidak ditulisi', f.riw.penyakit === '' && f.riw.alergi === 'Amoxicillin');

console.log('\n=== (2) EDGE FUNCTION ===');
let layani, env, profil, jawabGemini, panggil;
global.Deno = { serve: h => { layani = h; }, env: { get: k => env[k] } };
const ts = readFileSync(new URL('../../supabase/functions/ringkas-suara/index.ts', import.meta.url), 'utf8');
await import('data:text/javascript,' + encodeURIComponent(stripTypeScriptTypes(ts)));
const J = (b, s = 200, h = {}) => new Response(JSON.stringify(b), { status: s, headers: h });
global.fetch = async (url, o = {}) => {
  url = String(url); panggil.push({ url, ...o });
  if (url.endsWith('/auth/v1/user')) return J({ id: 'a1' });
  if (url.includes('/profiles?')) return J([profil]);
  if (url.endsWith('/upload/v1beta/files')) return J({}, 200, { 'x-goog-upload-url': 'https://unggah.test/x' });
  if (url === 'https://unggah.test/x') return J({ file: { name: 'files/abc', uri: 'https://g/files/abc', state: 'PROCESSING' } });
  if (o.method === 'DELETE') return J({});
  if (url.endsWith('/files/abc')) return J({ name: 'files/abc', uri: 'https://g/files/abc', state: 'ACTIVE' });
  return jawabGemini();
};
const utuh = () => J({ candidates: [{ content: { parts: [{ text: 'mikir', thought: true }, { text: JSON.stringify(ringkasan()) }] } }] });
const minta = async (tipe = 'audio/mp4', isi = new Uint8Array(2000)) => {
  panggil = [];
  const res = await layani(new Request('https://x/f', { method: 'POST', headers: { Authorization: 'Bearer t', 'Content-Type': tipe }, body: isi }));
  return { status: res.status, ...(await res.json()) };
};
const dihapus = () => panggil.some(p => p.method === 'DELETE' && p.url.endsWith('/files/abc'));
const awal = () => { env = { SUPABASE_URL: 'https://s', SUPABASE_SERVICE_ROLE_KEY: 'k', GEMINI_API_KEY: 'g' }; profil = { role: 'doctor', is_active: true }; jawabGemini = utuh; };
const console_error = console.error; console.error = () => {};
awal(); let j = await minta();
ok('ringkasan kembali utuh', j.ok && j.hasil.anamnesis === 'Batuk 3 hari.');
ok('rekaman iPhone dikirim sebagai audio/m4a', panggil.some(p => p.body && String(p.body).includes('"mime_type":"audio/m4a"')));
ok('rekaman dihapus dari Google sesudahnya', dihapus());
jawabGemini = () => J({ error: { message: 'quota' } }, 429); j = await minta();
ok('kuota habis: pesan jelas, rekaman tetap dihapus', j.status === 502 && /Kuota/.test(j.error) && dihapus());
jawabGemini = () => J({ candidates: [{ content: { parts: [{ text: '{"anam' }] }, finishReason: 'MAX_TOKENS' }] }); j = await minta();
ok('jawaban terpotong ditolak', j.status === 502 && !j.hasil);
awal(); profil = { role: 'patient', is_active: true }; j = await minta();
ok('akun pasien ditolak sebelum menyentuh Google', j.status === 403 && !panggil.some(p => p.url.includes('google')));
awal(); profil.is_active = false; ok('akun nonaktif ditolak', (await minta()).status === 403);
awal(); delete env.GEMINI_API_KEY; ok('kunci belum dipasang: diberi tahu', /GEMINI_API_KEY/.test((await minta()).error));
awal(); ok('kiriman bukan suara ditolak', (await minta('text/plain')).status === 400);
console.error = console_error;
const kunciFungsi = ts.match(/SISTEM_FISIK = \[([^\]]+)\]/)[1].match(/\w+/g).filter(k => k !== 'lain_lain');
ok('daftar pemeriksaan fisik sama dengan config.js', kunciFungsi.join() === CONFIG.PHYSICAL_EXAM_SYSTEMS.map(s => s.key).join());

console.log('\n=== (3) PINDAH PASIEN ===');
// Alpine memasang halaman baru sebelum pendengar hashchange modul ini jalan.
let trek = 0;
Object.defineProperty(global, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: async () => {
  trek++; const t = { stop() { trek--; } };
  return { getTracks: () => [t], getAudioTracks: () => [t] };
} } } });
global.MediaRecorder = window.MediaRecorder = class {
  static isTypeSupported() { return true; }
  constructor() { this.state = 'inactive'; this.mimeType = 'audio/webm'; }
  start() { this.state = 'recording'; } stop() { this.state = 'inactive'; setTimeout(() => this.onstop && this.onstop()); }
};
global.location = window.location;
const layar = {}, buka = p => { location.hash = '#/doctor/emr/' + p + '/new'; window.__suara.pasang(p, s => { layar[p] = s; }, () => {}); pindahHalaman(); };
const jeda = () => new Promise(s => setTimeout(s, 20));
buka('p_1'); await window.__suara.mulai('p_1');
ok('pasien pertama merekam', layar.p_1.status === 'merekam' && trek === 1);
buka('p_2'); await jeda();
ok('mikrofon mati begitu pindah pasien', trek === 0);
ok('rekaman pasien pertama tidak tampil di pasien kedua', layar.p_2.status === 'siap' && layar.p_2.adaLain);
await window.__suara.mulai('p_2');
ok('pasien kedua juga merekam DAN tampil di layarnya', layar.p_2.status === 'merekam' && trek === 1);
location.hash = '#/doctor'; pindahHalaman(); await jeda();
ok('mikrofon mati di halaman tanpa kartu rekam', trek === 0);
window.__suara.buang();
let jawabIzin;
navigator.mediaDevices.getUserMedia = () => new Promise((_, tolak) => { jawabIzin = tolak; });
buka('p_3'); const tunggu = window.__suara.mulai('p_3');
ok('menunggu izin mikrofon terlihat di layar', layar.p_3.status === 'izin');
jawabIzin(Object.assign(new Error(), { name: 'NotAllowedError' })); await tunggu;
ok('izin ditolak: ada pesannya dan bisa dicoba lagi', layar.p_3.status === 'siap' && /belum diizinkan/.test(layar.p_3.galat));

console.log('\n=== (4) HALAMAN ===');
const { doctorEMRNew } = await import('../../js/pages/doctor.js');
const html = doctorEMRNew({ patientId: 'p_2' });
ok('kartu rekam ada dan terpasang saat halaman dibuka', html.includes('data-rekam-suara') && /x-init="mulaiHalaman\(\)"/.test(html) && /mulaiHalaman\(\) \{[^"]*this\.pasangSuara\(\)/.test(html));
ok('persetujuan pasien ditanyakan sebelum merekam', html.indexOf('@click="mulaiSuara()"') > html.indexOf('sudah setuju percakapannya direkam'));
ok('Simpan menolak dengan alasannya selagi merekam atau meringkas', html.includes('data-simpan @click="belumLengkap()') && html.includes('data-rekaman-menahan'));

console.log('\n' + (fails ? `❌ ${fails} gagal` : '✅ semua lolos'));
process.exit(fails ? 1 : 0);
