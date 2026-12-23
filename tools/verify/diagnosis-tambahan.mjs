// Diagnosis lebih dari satu: kartu di Kirim E-Resep, penyimpanannya ke rekam
// medis (server tiruan, termasuk kegagalan), dan daftar saran ICD-10 yang
// tidak boleh menutup saat kotak kode barunya diklik.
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
const { doctorPrescriptionNew, doctorEMRNew, doctorEMREdit, doctorRecords } = await import('../../js/pages/doctor.js');

let fails = 0;
const ok = (n, c) => { if (!c) fails++; console.log(`  ${c ? '✅' : '❌'} ${n}`); };
const rm = store.data.medical_records.find(r => r.id === 'mr_1');

console.log('\n=== PENYIMPANAN ===');
await store.saveSecondaryDiagnoses('mr_1', 'I10 - Hipertensi; A09 - Diare');
ok('mode demo: tersimpan di rekam medisnya', rm.diagnosis_secondary === 'I10 - Hipertensi; A09 - Diare');
CONFIG.DEMO_MODE = false;
let kirim = null, jawaban = [200, [{ id: 'mr_1' }]];
global.fetch = async (url, o = {}) => { kirim = { url, isi: JSON.parse(o.body) }; return { ok: jawaban[0] < 300, status: jawaban[0], json: async () => jawaban[1] }; };
await store.saveSecondaryDiagnoses('mr_1', 'I10 - Hipertensi');
ok('hanya kolom diagnosis_secondary yang dikirim', kirim.url.includes('/medical_records?id=eq.mr_1') && JSON.stringify(kirim.isi) === '{"diagnosis_secondary":"I10 - Hipertensi"}');
jawaban = [403, { message: 'ditolak' }];
ok('ditolak server: dilaporkan gagal', !!(await store.saveSecondaryDiagnoses('mr_1', 'X')).error);
jawaban = [200, []];
ok('tidak ada baris yang berubah: dilaporkan gagal', !!(await store.saveSecondaryDiagnoses('mr_1', 'X')).error);
ok('yang gagal tidak masuk cache', rm.diagnosis_secondary === 'I10 - Hipertensi');

console.log('\n=== HALAMAN ===');
CONFIG.DEMO_MODE = true;
rm.diagnosis_secondary = 'Maag "akut"';
const rx = doctorPrescriptionNew({ recordId: 'mr_1' });
ok('kartu ada di Kirim E-Resep, sebelum Daftar Obat', rx.includes('data-diagnosis-tambahan') && rx.indexOf('data-diagnosis-tambahan') < rx.indexOf('Daftar Obat</h4>'));
ok('tanda kutip di diagnosis tidak ditulis ke atribut', !rx.includes('Maag "akut"') && window.__rxDx === 'Maag "akut"');
for (const [nama, html] of [['kunjungan baru', doctorEMRNew({ patientId: 'p_1' })], ['edit rekam medis', doctorEMREdit({ recordId: 'mr_1' })], ['e-resep', rx]]) {
  ok(nama + ': klik kotak kode baru tidak menutup daftar saran', html.includes('@click.away="icdOpen2=false"') && !/<input[^>]*@click\.away="icdOpen/.test(html));
}
rm.diagnosis_secondary = 'I10 - Hipertensi';
ok('daftar Rekam Medis menampilkan diagnosis tambahan', doctorRecords().includes('; I10 - Hipertensi'));

console.log('\n' + (fails ? `❌ ${fails} gagal` : '✅ semua lolos'));
process.exit(fails ? 1 : 0);
