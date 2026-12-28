// Urutan rekam medis menurut kedatangan, kewajiban RM per dokter yang melayani,
// dan tanggungan SATUSEHAT di dashboard. Servernya ditiru.
function mk(){const m=new Map();return{getItem:k=>(m.has(k)?m.get(k):null),setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),clear:()=>m.clear()};}
global.localStorage=mk(); global.sessionStorage=mk();
global.fetch=async()=>({ok:false,status:0,json:async()=>({})});
global.window={innerWidth:1400,localStorage,sessionStorage,location:{origin:'https://myprima.id',hash:'',href:'x',pathname:'/'},addEventListener(){},removeEventListener(){},dispatchEvent(){},matchMedia:()=>({matches:false,addListener(){},addEventListener(){}}),setTimeout,scrollTo(){},__showToast(){},__rerender(){}};
global.document={getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({style:{},appendChild(){},setAttribute(){}}),body:{appendChild(){}},addEventListener(){},images:[],head:{appendChild(){}}};

const { CONFIG } = await import('../../js/config.js');
CONFIG.DEMO_MODE = true;
const { store } = await import('../../js/store.js');
const { supabase } = await import('../../js/supabase.js');
window.__store = store;
const { doctorRmDebt, doctorDashboard, doctorRecords, doctorEMRNew } = await import('../../js/pages/doctor.js');
const { adminRmDebt } = await import('../../js/pages/admin.js');
CONFIG.DEMO_MODE = false;

let fails = 0;
const ok = (n, c) => { if (!c) fails++; console.log(`  ${c ? '✅' : '❌'} ${n}`); };
const hari = n => new Date(Date.now() - n * 86400000).toLocaleDateString('sv-SE');
const jam = (n, j) => new Date(hari(n) + 'T' + j).toISOString();
sessionStorage.setItem('medconnect_user', JSON.stringify({ id: 'u_doc2', role: 'doctor' }));
const rm = (id, p, n, dibuat, x = {}) => ({ id, patient_id: p, doctor_id: 'd_2', visit_date: hari(n), visit_type: 'consultation', location: 'Klinik X', diagnosis: 'J06.9 - ISPA', diagnosis_code: 'J06.9', created_at: dibuat, ...x });
const cek = (id, p, n, j, x = {}) => ({ id, patient_id: p, doctor_id: 'd_2', visit_date: hari(n), payment_type: 'umum', medical_record_id: null, created_at: jam(n, j), ...x });
store.data.prescriptions = []; store.data.prescription_items = []; store.data.certificates = []; store.data.appointments = [];
store.data.medical_records = [
  rm('susulan', 'p_3', 5, jam(1, '09:00')),            // kunjungan 5 hari lalu, baru ditulis kemarin
  rm('b', 'p_1', 2, jam(2, '09:00')),
  rm('a', 'p_2', 2, jam(2, '11:00')),                  // ditulis terakhir, tapi datang pertama
  rm('c', 'p_4', 2, jam(1, '08:00')),                  // jam datangnya tidak diketahui
];
store.data.patient_checkins = [cek('k1', 'p_2', 2, '08:00', { medical_record_id: 'a' })];
const id = l => l.map(r => r.id).join();
ok('daftar dokter: hari terbaru dulu, di hari itu urut datang, susulan tetap di harinya', id(store.getRecordsByDoctor('d_2')) === 'a,b,c,susulan');
store.data.medical_records.push(rm('lama', 'p_1', 9, jam(0, '00:01')), rm('siang', 'p_1', 2, jam(2, '15:00')));
ok('riwayat satu pasien: kunjungan terbaru di atas, bukan yang terakhir diketik', id(store.getRecords('p_1')) === 'siang,b,lama');
const halaman = doctorRecords();
ok('halaman Rekam Medis dikelompokkan per hari dengan jam datang', (halaman.match(/data-hari=/g) || []).length === 3 && /Datang 08[.:]00/.test(halaman));

store.data.patient_checkins.push(
  cek('t1', 'p_5', 3, '09:00', { td: '130/80' }), cek('t1b', 'p_5', 3, '10:00'), // didaftarkan dua kali
  cek('t2', 'p_1', 3, '09:00', { doctor_id: 'd_1' }), cek('t3', 'p_1', 0, '00:01'), cek('t4', 'p_1', 9, '09:00'));
let h = store.rmDebtsForDoctor('d_2');
ok('pasien yang datang tanpa RM menjadi kewajiban dokternya, sekali saja', h.length === 1 && h[0].kind === 'datang' && h[0].id === 't1' && h[0].date === hari(3) && h[0].detail === 'TD 130/80');
ok('dokter lain hanya melihat miliknya', store.rmDebtsForDoctor('d_1').map(x => x.id).join() === 't2');
store.data.prescriptions = [{ id: 'rx1', patient_id: 'p_5', doctor_id: 'd_2', status: 'sent', created_at: jam(3, '10:00') }];
ok('resep di hari yang sama tidak menagih dua kali', store.rmDebtsForDoctor('d_2').map(x => x.kind).join() === 'rx');
store.data.prescriptions = [];
const form = doctorEMRNew({ patientId: 'p_5', debtKind: 'datang', debtId: 't1' });
ok('formulir RM bertanggal hari kedatangan', form.includes(`visitDate: '${hari(3)}'`) && form.includes('Tanggal kedatangan') && window.__rmDebt[0].kind === 'datang');
store.data.medical_records.push(rm('baru', 'p_5', 3, jam(0, '00:01')));
let rpc = [], jawab = { message: 'ditolak' };
supabase.rpc = async (fn, p) => { rpc.push([fn, p]); return jawab; };
ok('tautan yang ditolak server dilaporkan', !!(await store.linkRecordTo('datang', 't1', 'baru')).error && !store.data.patient_checkins.find(c => c.id === 't1').medical_record_id);
jawab = null;
ok('tautan tersimpan dan kewajibannya lunas', (await store.linkRecordTo('datang', 't1', 'baru')).success && rpc.at(-1)[1].p_checkin_id === 't1' && !store.rmDebtsForDoctor('d_2').length);

// SATUSEHAT
store.data.practice_locations = [{ id: 'l1', name: 'Klinik X', ihs_id: 'abc' }, { id: 'l2', name: 'Apotek Y' }];
store.loadLocations = async () => {};
store.data.medical_records = [rm('siap', 'p_1', 2, jam(2, '09:00')), rm('izin', 'p_2', 1, jam(1, '09:00')), rm('terkirim', 'p_1', 1, jam(1, '09:00')),
  rm('telat', 'p_1', 4, jam(1, '09:00')), rm('luar', 'p_1', 1, jam(1, '09:00'), { location: 'Apotek Y' }), rm('tua', 'p_1', 60, jam(60, '09:00')), rm('lain', 'p_1', 1, jam(1, '09:00'), { doctor_id: 'd_1' })];
supabase.rpc = async () => ['d_1', 'd_2'];
supabase.selectStrict = async t => ({ rows: t === 'satusehat_sends' ? [{ record_id: 'terkirim', status: 'terkirim' }] : [{ patient_id: 'p_1', agreed: true, created_at: jam(0, '00:01') }] });
let ss = await store.satusehatTanggungan('d_2');
ok('SATUSEHAT: hanya milik dokter ini, di klinik, belum terkirim; yang siap di atas', ss.boleh && ss.daftar.map(d => d.id).join() === 'siap,izin' && !ss.daftar[0].kurang.length && ss.daftar[1].kurang.join() === 'Persetujuan pasien');
ok('SATUSEHAT: RM yang ditulis di hari lain dihitung terpisah', ss.terlambat === 1);
supabase.rpc = async () => ['d_1'];
ss = await store.satusehatTanggungan('d_2');
ok('SATUSEHAT: dokter yang tidak disambungkan tidak melihat kotaknya', !ss.boleh && !ss.daftar.length);

const dash = doctorDashboard();
ok('dashboard memuat kedua kotak', dash.includes('data-dash-rm') && dash.includes('data-dash-satusehat'));
ok('menu dokter tanpa CRM, Pesan, BMHP & Jasa', !/CRM Prospek|>Pesan<|BMHP/.test(dash) && dash.includes('Kewajiban RM'));
store.data.patient_checkins = [cek('x1', 'p_1', 2, '09:00', { doctor_id: 'd_1' })];
ok('halaman admin punya pilihan per dokter', adminRmDebt().includes('data-per-dokter'));

console.log('\n' + (fails ? `❌ ${fails} gagal` : '✅ semua lolos'));
process.exit(fails ? 1 : 0);
