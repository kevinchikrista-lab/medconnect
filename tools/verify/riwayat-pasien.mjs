// Riwayat pasien (alergi obat & riwayat penyakit) di awal kunjungan.
// (1) mode demo; (2) mode Supabase dengan server tiruan, termasuk kegagalan;
// (3) halaman yang benar-benar dirender.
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

let fails = 0;
const ok = (n, c) => { if (!c) fails++; console.log(`  ${c ? '✅' : '❌'} ${n}`); };

console.log('\n=== (1) MODE DEMO ===');
await store.savePatientHistory('p_2', { allergies: 'Ibuprofen', conditions: 'Darah tinggi, Asma' });
ok('riwayat penyakit terbaca lagi', (await store.loadPatientHistory('p_2')).conditions === 'Darah tinggi, Asma');
ok('alergi masuk ke data yang dipakai peringatan obat', store.patientAllergyTerms('p_2').includes('ibuprofen'));
ok('riwayat pasien lain tidak ikut terisi', (await store.loadPatientHistory('p_3')).conditions === '');
await store.savePatientHistory('p_2', { allergies: '' });
ok('alergi dikosongkan tersimpan sebagai -', store.getPatient('p_2').allergies === '-');

console.log('\n=== (2) MODE SUPABASE (server tiruan) ===');
CONFIG.DEMO_MODE = false;
let db = [], kirim = [], tabelAda = true, tolakAlergi = false;
global.fetch = async (url, o = {}) => {
  const jawab = (status, b) => ({ ok: status < 300, status, json: async () => b });
  const m = o.method || 'GET', isi = o.body && JSON.parse(o.body);
  if (url.includes('/patients?')) { kirim.push(isi); return tolakAlergi ? jawab(403, { message: 'ditolak' }) : jawab(200, [{ id: 'p_2', ...isi }]); }
  if (!url.includes('/patient_histories')) return jawab(200, []);
  if (!tabelAda) return jawab(404, { message: 'no table' });
  if (m === 'GET') return jawab(200, db);
  if (m === 'POST') { db = [{ id: 'h1', ...isi[0] }]; return jawab(201, db); }
  Object.assign(db[0], isi); return jawab(200, db);
};
await store.savePatientHistory('p_2', { conditions: 'Asma' });
await store.savePatientHistory('p_2', { conditions: 'Asma, Maag' });
ok('simpan kedua memperbarui baris yang sama', db.length === 1 && db[0].id === 'h1' && db[0].conditions === 'Asma, Maag');
ok('riwayat dimuat dari server', (await store.loadPatientHistory('p_2')).conditions === 'Asma, Maag');
tolakAlergi = true;
ok('alergi yang ditolak server dilaporkan gagal', !!(await store.savePatientHistory('p_2', { allergies: 'Aspirin' })).error);
ok('...dan tidak masuk cache seolah tersimpan', store.getPatient('p_2').allergies === '-');
tolakAlergi = false; tabelAda = false;
ok('tabel belum dibuat: error, BUKAN riwayat kosong', /belum aktif/.test((await store.loadPatientHistory('p_2')).error || ''));
kirim = [];
ok('tabel belum dibuat: alergi tetap bisa disimpan', (await store.savePatientHistory('p_2', { allergies: 'Aspirin' })).success && kirim[0].allergies === 'Aspirin');

console.log('\n=== (3) HALAMAN ===');
CONFIG.DEMO_MODE = true;
store.getPatient('p_2').allergies = 'Obat "X"';
const { doctorEMRNew, doctorEMR } = await import('../../js/pages/doctor.js');
const baru = doctorEMRNew({ patientId: 'p_2' });
ok('kartu riwayat ada, sebelum Tipe Kunjungan', baru.includes('data-riwayat') && baru.indexOf('data-riwayat') < baru.indexOf('Tipe Kunjungan & Lokasi'));
ok('riwayat dimuat saat halaman dibuka', /x-init="mulaiHalaman\(\)"/.test(baru) && /mulaiHalaman\(\) \{[^"]*this\.muatRiwayat\(\)/.test(baru));
ok('ringkasan juga ada di halaman rekam medis pasien', /x-init="[^"]*muatRiwayat\(\)/.test(doctorEMR({ patientId: 'p_2' })));

console.log('\n' + (fails ? `❌ ${fails} gagal` : '✅ semua lolos'));
process.exit(fails ? 1 : 0);
