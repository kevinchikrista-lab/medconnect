// Menu Jadwal 1 Bulan: vaksin dosis berikutnya dan follow up konsultasi harus
// terpisah, tanpa ada yang ganda maupun yang hilang.
function mk(){const m=new Map();return{getItem:k=>(m.has(k)?m.get(k):null),setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),clear:()=>m.clear()};}
global.localStorage=mk(); global.sessionStorage=mk();
global.fetch=async()=>({ok:false,status:0,json:async()=>({})});
global.window={innerWidth:1400,localStorage,sessionStorage,location:{origin:'https://myprima.id',hash:'',href:'x',pathname:'/'},addEventListener(){},removeEventListener(){},dispatchEvent(){},matchMedia:()=>({matches:false,addListener(){},addEventListener(){}})};
global.document={getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({style:{},appendChild(){},setAttribute(){}}),body:{appendChild(){}},addEventListener(){},images:[],head:{appendChild(){}}};

const { CONFIG } = await import('../../js/config.js');
CONFIG.DEMO_MODE = true;
const vaksinAnakBawaan = CONFIG.VAKSIN_ANAK_AKTIF;
CONFIG.VAKSIN_ANAK_AKTIF = true;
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

// ---- Kalender & Pengingat Kontrol memakai pemilahan yang sama ----
const hari = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const auto = (id, p, n, o) => rm(id, p, { visit_type: 'vaccination', visit_date: hari(-30), diagnosis: 'Vaksinasi Hepatitis B', follow_up_date: hari(n), follow_up_notes: 'Vaksin dosis berikutnya', ...o });
D.vaccinations = [
  vax('p1', 'a', { date_given: hari(-30), next_dose_date: hari(3) }),
  vax('p2', 'b', { date_given: hari(-30), next_dose_date: hari(3), approval_status: 'pending' }),
  vax('p3', 'c', { date_given: hari(-30), next_dose_date: hari(3), approval_status: 'rejected' }),
  vax('p4', 'd', { date_given: hari(-30), next_dose_date: hari(3) }),
  vax('p5', 'd', { dose_number: 2, date_given: hari(-1) }),
  vax('p6', 'anakP', { vaccine_name: 'DTP', date_given: hari(-30), next_dose_date: hari(5) }),
];
D.patients.push(pasien('anakP', hari(-90)));
D.medical_records = [auto('q1', 'a', 3), auto('q2', 'b', 3), auto('q3', 'c', 3), auto('q4', 'd', 3), auto('q5', 'e', -4),
  auto('q6', 'anakP', 5, { diagnosis: 'Vaksinasi DTP' }), rm('q7', 'f', { follow_up_date: hari(2), follow_up_notes: 'Cek tensi' })];
D.appointments = [
  { id: 'k1', patient_id: 'a', doctor_id: 'd_1', type: 'follow_up', date: hari(3), time_slot: '09:00', notes: 'Vaksin dosis berikutnya' },
  { id: 'k2', patient_id: 'f', doctor_id: 'd_1', type: 'follow_up', date: hari(2), time_slot: '09:00', notes: 'Cek tensi' },
];
const P = store.dueReminders();
const PP = id => P.filter(x => x.patient_id === id && x.title !== 'Kontrol ulang');
ok('pengingat: hanya kontrol sungguhan yang berlabel kontrol', () => P.filter(x => x.kind === 'kontrol').map(x => x.id).join() === 'q7');
ok('pengingat: dosis vaksin tampil sekali saja', () => PP('a').length === 1 && PP('a')[0].kind === 'vaksin');
ok('pengingat: vaksinasi menunggu ACC tidak hilang, dan ditandai', () => PP('b').length === 1 && PP('b')[0].kind === 'vaksin' && PP('b')[0].pending);
ok('pengingat: ditolak atau sudah dilanjutkan tidak ditagih', () => !PP('c').length && !PP('d').length);
ok('pengingat: tanpa catatan vaksinasi tetap tampil sebagai vaksin', () => PP('e').length === 1 && PP('e')[0].kind === 'vaksin');
ok('pengingat: dosis anak yang akan datang tidak hilang', () => PP('anakP').some(x => x.due === hari(5)));
ok('pengingat: saringan jenis', () => store.dueReminders({ kind: 'kontrol' }).length === 1 && store.dueReminders({ kind: 'vaksin' }).every(x => x.kind === 'vaksin') && store.dueReminders({ kind: 'vaksin' }).length === P.length - 1);
await store.markReminderSent(PP('e')[0].log_kind, PP('e')[0].id);
ok('pengingat: tanda WA tercatat di rekam medisnya', () => D.medical_records.find(r => r.id === 'q5').wa_reminder_count === 1);
sessionStorage.setItem('medconnect_user', JSON.stringify({ id: D.doctors.find(d => d.id === 'd_1').user_id, role: 'doctor' }));
const { adminCalendar } = await import('../../js/pages/admin.js');
const { doctorCalendar } = await import('../../js/pages/doctor.js');
const ha = adminCalendar({}), hd = doctorCalendar({});
ok('kalender: janji temu dosis ditandai vaksin beserta namanya', () => { const a = window.__adminCalendarAppts.find(x => x.id === 'k1'); return a.vaksin && a.type === 'vaccination' && a.notes.startsWith('Hepatitis B') && decodeURIComponent(a.wa).includes('*vaksinasi Hepatitis B*') && decodeURIComponent(a.wa).includes('/#/konfirmasi/k1'); });
ok('kalender: kontrol sungguhan tetap kontrol', () => !window.__adminCalendarAppts.find(x => x.id === 'k2').vaksin && window.__adminCalendarFollowUps.find(x => x.id === 'q7').vaksin === false);
ok('kalender: dosis yang punya janji temu tidak digandakan', () => !window.__adminCalendarFollowUps.some(x => x.id === 'q1') && window.__adminCalendarFollowUps.find(x => x.id === 'q5').vaksin);
ok('kalender: saringan dokter bisa bekerja pada follow up', () => window.__adminCalendarFollowUps.every(x => x.doctor_id) && window.__adminCalendarVisits.every(x => x.doctor_id));
ok('kalender admin & dokter punya bagian Vaksin Berikutnya', () => ha.includes('Vaksin Berikutnya') && hd.includes('Vaksin Berikutnya'));

// ---- Pasien tanpa No. HP ----
{
  const p = D.patients.find(x => x.id === 'f'); p.phone = '08';
  D.vax_plan_reminders = [];
  const J = () => store.jadwalMendatang().kontrol.find(x => x.patient_id === 'f');
  const R = () => store.dueReminders().find(x => x.patient_id === 'f');
  ok('nomor yang tidak layak dianggap tidak ada', () => J().tanpa_hp && !J().phone && !J().kendala);
  const total = store.dueReminderCounts().total;
  await store.tandaiTanpaHp('f', J().kendala_key); await store.tandaiTanpaHp('f', J().kendala_key);
  ok('tanda berlaku di Jadwal dan Pengingat, tersimpan sekali', () => J().kendala && R().kendala && D.vax_plan_reminders.length === 1);
  ok('yang ditandai keluar dari hitungan kerja', () => store.dueReminderCounts().total === total - 1 && store.dueReminderCounts().kendala === 1);
  const rm7 = D.medical_records.find(r => r.id === 'q7'), lama = rm7.follow_up_date;
  rm7.follow_up_date = hari(6);
  ok('jadwal baru ditanyakan lagi', () => !J().kendala);
  rm7.follow_up_date = lama;
  await store.batalTanpaHp('f', J().kendala_key);
  ok('tanda bisa dibatalkan', () => !J().kendala && D.vax_plan_reminders.length === 0);
  await store.tandaiTanpaHp('f', J().kendala_key);
  const salah = await store.simpanHpPasien('f', '123');
  ok('nomor salah ditolak', () => salah.error && J().kendala);
  await store.simpanHpPasien('f', '0812-3456-7890');
  ok('begitu nomornya ada, tandanya gugur', () => !J().tanpa_hp && !J().kendala && !R().kendala);
  D.patients.find(x => x.id === 'a').phone = '';
  const va = store.jadwalMendatang().vaksin.find(x => x.patient_id === 'a');
  await store.tandaiTanpaHp('a', va.kendala_key);
  ok('tanda pada dosis vaksin terbaca juga di Pengingat', () => store.dueReminders().find(x => x.patient_id === 'a').kendala);
}

// ---- Vaksin Anak disembunyikan ----
{
  D.patients.push(pasien('belumVaksin', '2024-01-01'), pasien('anakDtp', hari(-90)));
  D.vaccinations.push(vax('z1', 'anakDtp', { vaccine_name: 'DTP', date_given: hari(-35), next_dose_date: hari(-2) }));
  const isi = () => store.dueReminders().filter(x => x.patient_id === 'belumVaksin').length;
  ok('saat aktif, hitungan IDAI membanjiri Pengingat', () => isi() > 0);
  CONFIG.VAKSIN_ANAK_AKTIF = vaksinAnakBawaan;
  ok('bawaannya disembunyikan', () => vaksinAnakBawaan === false && isi() === 0 && store.dueReminders().every(x => x.sumber !== 'idai') && store.jadwalMendatang().vaksin.every(x => x.sumber !== 'idai'));
  ok('dosis anak yang tanggalnya ditulis petugas tetap tampil', () => store.jadwalMendatang().vaksin.some(x => x.patient_id === 'anakP') && store.dueReminders().some(x => x.patient_id === 'anakDtp' && x.due === hari(-2)));
  ok('menunya hilang di admin dan dokter', () => !adminCalendar({}).includes('Vaksin Anak') && !adminCalendar({}).includes('Jadwal Vaksin IDAI') && !doctorCalendar({}).includes('Vaksin Anak'));
}

console.log(fails ? `\n${fails} GAGAL` : '\nSEMUA LOLOS');
process.exit(fails ? 1 : 0);
