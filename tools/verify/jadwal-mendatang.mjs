// Menu Jadwal 1 Bulan: vaksin dosis berikutnya dan follow up konsultasi harus
// terpisah, tanpa ada yang ganda maupun yang hilang.
function mk(){const m=new Map();return{getItem:k=>(m.has(k)?m.get(k):null),setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),clear:()=>m.clear()};}
global.localStorage=mk(); global.sessionStorage=mk();
global.fetch=async()=>({ok:false,status:0,json:async()=>({})});
global.window={innerWidth:1400,localStorage,sessionStorage,location:{origin:'https://myprima.id',hash:'',href:'x',pathname:'/'},addEventListener(){},removeEventListener(){},dispatchEvent(){},matchMedia:()=>({matches:false,addListener(){},addEventListener(){}})};
global.document={getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({style:{},appendChild(){},setAttribute(){}}),body:{appendChild(){}},addEventListener(){},images:[],head:{appendChild(){}}};

const { CONFIG } = await import('../../js/config.js');
CONFIG.DEMO_MODE = true;
const { store } = await import('../../js/store.js');
window.__store = store;

let fails = 0;
const ok = (n, c) => { let r = false, e = ''; try { r = !!c(); } catch (x) { e = ' (' + x.message + ')'; } if (!r) fails++; console.log(`  ${r ? '✅' : '❌'} ${n}${e}`); };

const today = '2026-12-23';
const D = store.data;
const pasien = (id, birth_date) => ({ id, full_name: 'Pasien ' + id, birth_date, phone: '0812' });
const vax = (id, patient_id, o) => ({ id, patient_id, vaccine_name: 'Hepatitis B', vax_mode: 'series', dose_number: 1, total_doses: 3, administered_by: 'd_1', ...o });
const rm = (id, patient_id, o) => ({ id, patient_id, doctor_id: 'd_1', visit_type: 'consultation', visit_date: '2026-12-10', ...o });

D.patients = ['a','b','c','d','e','f','g','h','i'].map(x => pasien(x, '1990-01-01')).concat(pasien('anak', '2026-10-01'), pasien('anak2', '2026-10-01'), pasien('baru', '2026-10-01'));
D.vaccinations = [
  vax('v1', 'a', { date_given: '2026-11-28', next_dose_date: '2026-12-28' }),
  // sudah lanjut, dan dosis 2 diberikan LEBIH AWAL dari jadwalnya
  vax('v2', 'b', { date_given: '2026-11-28', next_dose_date: '2026-12-28' }),
  vax('v3', 'b', { dose_number: 2, date_given: '2026-12-20', next_dose_date: '2027-05-28' }),
  // hari 0-7-21: dua dosis dalam sebulan
  vax('v4', 'c', { vaccine_name: 'Rabies', date_given: '2026-12-20', next_dose_date: '2026-12-27', dose_schedule: [{ dose: 2, date: '2026-12-27' }, { dose: 3, date: '2027-01-10' }] }),
  vax('v5', 'd', { date_given: '2026-11-23', next_dose_date: '2027-01-23' }),
  vax('v6', 'e', { date_given: '2026-11-24', next_dose_date: '2027-01-24' }),
  vax('v7', 'f', { date_given: '2026-11-24', next_dose_date: '2026-12-30', approval_status: 'rejected' }),
  vax('v8', 'g', { date_given: '2026-11-24', next_dose_date: '2026-12-30', approval_status: 'pending' }),
  vax('v9', 'h', { vaccine_name: 'Influenza', vax_mode: 'booster', total_doses: 1, date_given: '2026-01-05', next_dose_date: '2027-01-05' }),
  vax('v10', 'anak', { vaccine_name: 'DTP', date_given: '2026-12-01', next_dose_date: '' }),
  vax('v11', 'anak2', { vaccine_name: 'DTP', date_given: '2026-12-01', next_dose_date: '2027-01-15' }),
];
D.medical_records = [
  rm('r1', 'a', { visit_type: 'vaccination', visit_date: '2026-11-28', diagnosis: 'Vaksinasi Hepatitis B', follow_up_date: '2026-12-28', follow_up_notes: 'Vaksin dosis berikutnya' }),
  rm('r2', 'a', { diagnosis: 'Hipertensi', follow_up_date: '2026-12-28', follow_up_notes: 'Cek tensi' }),
  rm('r3', 'a', { diagnosis: 'Hipertensi', follow_up_date: '2026-12-28', follow_up_notes: 'Bawa hasil lab' }),
  rm('r4', 'b', { follow_up_date: '2026-12-22' }),
  rm('r5', 'c', { follow_up_date: '2026-12-23', diagnosis: 'Dispepsia' }),
  rm('r6', 'i', { visit_type: 'vaccination', diagnosis: 'Vaksinasi Tifoid', follow_up_date: '2026-12-29', follow_up_notes: 'Booster berikutnya' }),
  rm('r7', 'd', { visit_type: 'vaccination', visit_date: '2026-11-23', follow_up_date: '2026-12-26', follow_up_notes: 'Cek bengkak bekas suntik' }),
  rm('r8', 'e', { follow_up_date: '2026-12-21', follow_up_notes: 'Kontrol gula' }),
  rm('r9', 'f', { doctor_id: 'd_2', follow_up_date: '2027-01-02' }),
];
D.appointments = [
  { id: 'ap1', patient_id: 'e', doctor_id: 'd_1', type: 'follow_up', date: '2026-12-31', notes: 'Kontrol gula', patient_response: 'confirmed' },
];
D.vax_plan_reminders = [];

const j = store.jadwalMendatang({ today });
const V = id => j.vaksin.filter(x => x.patient_id === id);
const K = id => j.kontrol.filter(x => x.patient_id === id);

console.log('\n=== JADWAL 1 BULAN KE DEPAN ===');
ok('rentangnya sampai tanggal yang sama bulan depan', () => j.dari === today && j.sampai === '2027-01-23');
ok('31 Januari dijepit ke akhir Februari', () => store.rentangSebulan('2027-01-31').sampai === '2027-02-28');
ok('dosis berikutnya masuk daftar vaksin, sekali saja', () => V('a').length === 1 && V('a')[0].detail === 'Dosis ke-2 dari 3');
ok('kontrol otomatis dari vaksinasi TIDAK masuk follow up', () => j.kontrol.every(x => x.log_id !== 'r1'));
ok('dua follow up pada hari & dokter sama digabung, keperluannya utuh', () => K('a').length === 1 && K('a')[0].detail === 'Cek tensi; Bawa hasil lab');
ok('dosis yang sudah diberikan lebih awal tidak ditagih lagi', () => V('b').length === 0);
ok('dua dosis dalam sebulan tampil dua-duanya', () => V('c').map(x => x.due).join() === '2026-12-27,2027-01-10');
ok('hari terakhir rentang ikut, sehari sesudahnya tidak', () => V('d').length === 1 && V('e').length === 0);
ok('vaksinasi yang ditolak dokter tidak ikut', () => V('f').length === 0);
ok('yang menunggu ACC ikut dan ditandai', () => V('g').length === 1 && V('g')[0].pending);
ok('booster tahunan ikut', () => V('h').length === 1 && V('h')[0].detail === 'Booster berikutnya');
ok('hari ini ikut, kemarin tidak', () => K('c').length === 1 && K('c')[0].sisa === 0 && K('b').length === 0);
ok('jadwal vaksin tanpa catatan vaksinasi tetap terlihat, di daftar vaksin', () => V('i').length === 1 && V('i')[0].title === 'Tifoid' && K('i').length === 0);
ok('kontrol sungguhan sesudah vaksin masuk follow up', () => K('d').length === 1);
ok('jadwal yang digeser pasien memakai tanggal barunya', () => K('e').length === 1 && K('e')[0].due === '2026-12-31' && K('e')[0].due_asli === '2026-12-21');
ok('anak tanpa tanggal tertulis memakai hitungan IDAI', () => V('anak').some(x => x.sumber === 'idai'));
ok('anak dengan tanggal tertulis memakai tanggal itu, tidak ganda', () => V('anak2').length === 1 && V('anak2')[0].due === '2027-01-15');
ok('anak yang belum pernah divaksin tidak dianggap punya dosis BERIKUTNYA', () => V('baru').length === 0);
ok('saringan dokter', () => { const x = store.jadwalMendatang({ today, doctorId: 'd_2' }); return x.vaksin.length === 0 && x.kontrol.length === 1; });
ok('urut tanggal', () => [j.vaksin, j.kontrol].every(l => l.every((x, i) => !i || l[i - 1].due <= x.due)));
await store.markReminderSent('vaksin', 'v1');
ok('tanda sudah di-WA tercatat', () => store.jadwalMendatang({ today }).vaksin.find(x => x.log_id === 'v1').sent_count === 1);

const { jadwalXData, jadwalBody } = await import('../../js/pages/jadwal.js');
ok('dokter terkunci pada jadwalnya sendiri, tanpa pilihan dokter lain', () => jadwalXData('d_2').includes("dokter: 'd_2'") && !jadwalBody('doctor').includes('Semua dokter') && jadwalBody().includes('Semua dokter'));
ok('akun tanpa data dokter mendapat daftar kosong, bukan seluruh klinik', () => { const id = jadwalXData('').match(/dokter: '([^']*)'/)[1]; const x = store.jadwalMendatang({ today, doctorId: id }); return id && !x.vaksin.length && !x.kontrol.length; });

console.log(fails ? `\n${fails} GAGAL` : '\nSEMUA LOLOS');
process.exit(fails ? 1 : 0);
