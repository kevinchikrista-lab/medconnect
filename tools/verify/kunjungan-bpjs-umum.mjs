// Kunjungan Hari Ini — BPJS atau Umum, ditentukan ADMIN saat pasien datang,
// bukan dokter. (1) dinamis -- lewat store.js yang sungguhan; (2) statis --
// halaman admin & badge di halaman dokter benar-benar ada dan tersambung.

import { readFileSync } from 'fs';

function mk(){const m=new Map();return{getItem:k=>(m.has(k)?m.get(k):null),setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),clear:()=>m.clear()};}
global.localStorage=mk(); global.sessionStorage=mk();
global.fetch=async()=>({ok:false,status:0,json:async()=>({})});
global.window={innerWidth:1400,localStorage,sessionStorage,location:{origin:'https://myprima.id',hash:'#/admin/kunjungan',href:'x',pathname:'/'},addEventListener(){},removeEventListener(){},dispatchEvent(){},matchMedia:()=>({matches:false,addListener(){},addEventListener(){}}),alert(){},prompt:()=>'',setTimeout:(f,t)=>setTimeout(f,t),scrollTo(){},__showToast:()=>{},__rerender:()=>{},open:()=>null};
global.document={getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({style:{},appendChild(){},setAttribute(){}}),body:{appendChild(){}},addEventListener(){},images:[],head:{appendChild(){}}};
try{global.navigator={onLine:true};}catch(e){}
global.alert=()=>{}; global.confirm=()=>true;

const { CONFIG } = await import('../../js/config.js');
CONFIG.DEMO_MODE = true;
const { store, statusKunjungan } = await import('../../js/store.js');
window.__store = store;

let fails = 0;
const ok = (n, c) => {
  let r = false, e = '';
  try { r = !!c(); } catch (x) { r = false; e = ' (' + x.message + ')'; }
  if (!r) fails++;
  console.log(`  ${r ? '✅' : '❌'} ${n}${e}`);
  return r;
};

console.log('\n=== (1) KEDATANGAN & JENIS KUNJUNGAN (dinamis, store.js sungguhan) ===');

const gagalTanpaPasien = await store.createCheckin({ payment_type: 'bpjs' });
ok('createCheckin menolak tanpa pasien', () => !!gagalTanpaPasien.error);
const gagalJenisSalah = await store.createCheckin({ patient_id: 'p_1', payment_type: 'tunai' });
ok('createCheckin menolak jenis yang bukan bpjs/umum', () => !!gagalJenisSalah.error);

const checkin = await store.createCheckin({ patient_id: 'p_1', payment_type: 'bpjs', notes: 'kontrol rutin' });
ok('createCheckin berhasil untuk input yang benar', () => checkin && !checkin.error && checkin.id);
const hariIni = await store.getCheckinsToday();
ok('kedatangan hari ini memuatnya', () => hariIni.some(c => c.id === checkin.id));
ok('getCheckinForPatientToday menemukan yang baru dibuat (belum ditangani)', () => {
  const c = store.getCheckinForPatientToday('p_1');
  return c && c.id === checkin.id && c.payment_type === 'bpjs';
});

const dok = { id: 'd_1' };
const rec = await store.createRecord({ patient_id: 'p_1', doctor_id: dok.id, diagnosis: 'Kontrol rutin', therapy: '-' });
ok('createRecord otomatis mewarisi payment_type dari kedatangan hari ini', () => rec.payment_type === 'bpjs');
ok('kedatangan ditandai selesai (medical_record_id terisi) sesudah rekam medis dibuat', () => {
  const c = (store.data.patient_checkins || []).find(x => x.id === checkin.id);
  return c && c.medical_record_id === rec.id;
});
ok('kedatangan yang sudah ditangani TIDAK lagi ditemukan getCheckinForPatientToday (tidak dipakai dua kali)',
   () => store.getCheckinForPatientToday('p_1') === null);

// Rekam medis kedua hari yang sama, TANPA kedatangan baru: payment_type
// kosong, bukan menebak dari kunjungan sebelumnya atau menganggap Umum.
const rec2 = await store.createRecord({ patient_id: 'p_1', doctor_id: dok.id, diagnosis: 'Keluhan lain', therapy: '-' });
ok('rekam medis TANPA kedatangan terdaftar: payment_type kosong, bukan ditebak', () => !rec2.payment_type);

// payment_type yang sudah eksplisit di parameter (mis. jalur vaksin/lain)
// tidak boleh ditimpa oleh kedatangan yang kebetulan ada.
await store.createCheckin({ patient_id: 'p_2', payment_type: 'umum' });
const rec3 = await store.createRecord({ patient_id: 'p_2', doctor_id: dok.id, diagnosis: 'x', therapy: '-', payment_type: 'bpjs' });
ok('payment_type yang sudah ditentukan pemanggil tidak ditimpa oleh kedatangan', () => rec3.payment_type === 'bpjs');

const checkinBatal = await store.createCheckin({ patient_id: 'p_3', payment_type: 'umum' });
await store.cancelCheckin(checkinBatal.id);
ok('cancelCheckin menghapusnya dari daftar', () => !(store.data.patient_checkins || []).some(x => x.id === checkinBatal.id));

// TTV sederhana ikut tersimpan di kedatangannya.
const checkinTtv = await store.createCheckin({ patient_id: 'p_4', payment_type: 'umum', td: '120/80', nadi: '88', suhu: '36.7' });
ok('TTV (td/nadi/suhu) tersimpan di kedatangan', () => checkinTtv.td === '120/80' && checkinTtv.nadi === '88' && checkinTtv.suhu === '36.7');

console.log('\n=== (1b) NOTIFIKASI KE DOKTER TUJUAN (dinamis) ===');

const sebelumNotif = (store.data.notifications || []).length;
await store.createCheckin({ patient_id: 'p_5', payment_type: 'bpjs', doctor_id: 'd_1' });
ok('dokter tujuan diberi notifikasi saat kedatangan didaftarkan', () => {
  const setelah = store.data.notifications || [];
  return setelah.length > sebelumNotif && setelah.some(n => n.user_id === 'u_doc1' && /menunggu/i.test(n.message || ''));
});

// Superadmin menyunting kedatangan: ganti dokter tujuan, jenis kunjungan,
// dan TTV -- dokter yang BARU diberi tahu, bukan cuma dicatat diam-diam.
const checkinEdit = await store.createCheckin({ patient_id: 'p_1', payment_type: 'umum' });
const sebelumNotif2 = (store.data.notifications || []).length;
const hasilEdit = await store.updateCheckin(checkinEdit.id, { payment_type: 'bpjs', doctor_id: 'd_1', td: '110/70', nadi: '80', suhu: '36.5' });
ok('updateCheckin berhasil mengubah data kedatangan', () => hasilEdit && !hasilEdit.error);
ok('perubahan payment_type & TTV benar-benar tersimpan', () => {
  const c = (store.data.patient_checkins || []).find(x => x.id === checkinEdit.id);
  return c && c.payment_type === 'bpjs' && c.td === '110/70' && c.nadi === '80' && c.suhu === '36.5';
});
ok('mengganti dokter tujuan lewat edit ikut mengirim notifikasi', () => {
  const setelah = store.data.notifications || [];
  return setelah.length > sebelumNotif2 && setelah.some(n => n.user_id === 'u_doc1' && /dialihkan|menunggu/i.test(n.message || ''));
});

console.log('\n=== (2) HALAMAN ADMIN & RUTE (statis) ===');

const adminSrc = readFileSync('../../js/pages/admin.js', 'utf8');
const appSrc = readFileSync('../../js/app.js', 'utf8');
const doctorSrc = readFileSync('../../js/pages/doctor.js', 'utf8');

ok('adminKunjunganHariIni() ada', () => /export function adminKunjunganHariIni\(\)/.test(adminSrc));
ok('tombol Pasien Datang ada, dan bisa mendaftarkan pasien baru', () => adminSrc.includes('+ Pasien Datang') && adminSrc.includes('data-pasien-baru'));
ok('pilihan Umum & BPJS ada di modalnya', () => /payment_type=.umum./.test(adminSrc) && /payment_type=.bpjs./.test(adminSrc));
ok('daftar menampilkan badge BPJS/UMUM & status kunjungan',
   () => adminSrc.includes("'BPJS' : 'UMUM'") && adminSrc.includes('statusKunjungan(c).label') && statusKunjungan({ status: 'menunggu' }).label === 'Menunggu dokter');
ok('menu sidebar "Kunjungan Hari Ini" ada, menuju #/admin/kunjungan',
   () => /id: 'kunjungan', label: 'Kunjungan Hari Ini'.*href: '#\/admin\/kunjungan'/.test(adminSrc));
ok('rute /admin/kunjungan terdaftar ke adminKunjunganHariIni', () => /router\.add\('\/admin\/kunjungan', \(\) => render\(adminKunjunganHariIni\)\)/.test(appSrc));
ok('adminKunjunganHariIni diimpor dari pages/admin.js', () => /adminKunjunganHariIni.*\} from '\.\/pages\/admin\.js'/.test(appSrc));

console.log('\n=== (3) BADGE & EDIT (statis) ===');
ok('tombol Edit ada di daftar kedatangan admin (superadmin bisa ubah data)',
   () => /openEdit\(c\)/.test(adminSrc) && adminSrc.includes('>Edit<'));
ok('form admin punya input TTV (td/nadi/suhu)',
   () => /x-model="form\.td"/.test(adminSrc) && /x-model="form\.nadi"/.test(adminSrc) && /x-model="form\.suhu"/.test(adminSrc));
ok('updateCheckin dipanggil saat menyunting (bukan createCheckin lagi)',
   () => /editingId \? await window\.__store\.updateCheckin/.test(adminSrc));

ok('halaman dokter (EMR & Kunjungan Baru) SAMA-SAMA memuat kedatangan hari ini saat dibuka',
   () => /x-init="[^"]*cekKedatangan\(\)/.test(doctorSrc) && /mulaiHalaman\(\) \{[\s\S]*?this\.cekKedatangan\(\);[\s\S]*?x-init="mulaiHalaman\(\)"/.test(doctorSrc));
ok('badge "Kunjungan BPJS" / "Kunjungan Umum" ditampilkan di halaman rekam medis',
   () => doctorSrc.includes("'Kunjungan BPJS' : 'Kunjungan Umum'"));
ok('badge BPJS/Umum juga ditampilkan di formulir Kunjungan Baru',
   () => doctorSrc.includes("kedatangan.payment_type === 'bpjs' ? 'BPJS' : 'Umum')"));
ok('TTV dari kedatangan mengisi form vital_signs TAPI hanya kalau masih kosong (tidak menimpa isian dokter)',
   () => /if \(this\.kedatangan\.td && !this\.form\.vital_signs\.td\)/.test(doctorSrc)
      && /if \(this\.kedatangan\.nadi && !this\.form\.vital_signs\.nadi\)/.test(doctorSrc)
      && /if \(this\.kedatangan\.suhu && !this\.form\.vital_signs\.suhu\)/.test(doctorSrc));

console.log('\n=== (4) KUNJUNGAN HARI INI — SISI DOKTER (statis & dinamis) ===');
ok('doctorKunjunganHariIni() ada', () => /export function doctorKunjunganHariIni\(\)/.test(doctorSrc));
ok('menu sidebar dokter "Kunjungan Hari Ini" ada, menuju #/doctor/kunjungan',
   () => /id: 'kunjungan', label: 'Kunjungan Hari Ini'.*href: '#\/doctor\/kunjungan'/.test(doctorSrc));
ok('rute /doctor/kunjungan terdaftar ke doctorKunjunganHariIni', () => /router\.add\('\/doctor\/kunjungan', \(\) => render\(doctorKunjunganHariIni\)\)/.test(appSrc));
ok('doctorKunjunganHariIni diimpor dari pages/doctor.js', () => /doctorKunjunganHariIni.*\} from '\.\/pages\/doctor\.js'/.test(appSrc));
ok('mengklik baris pasien langsung membuka Kunjungan Baru pasien itu',
   () => doctorSrc.includes("'#/doctor/emr/' + k.patient_id + (k.status === 'selesai' ? '' : '/new')"));
// Dinamis: kedatangan untuk dokter LAIN tidak boleh nyasar ke sini, tapi yang
// belum ditentukan dokternya harus tetap kelihatan.
store.data.patient_checkins = []; store.data.medical_records = [];
await store.createCheckin({ patient_id: 'p_3', payment_type: 'umum', doctor_id: 'd_2' });
await store.createCheckin({ patient_id: 'p_4', payment_type: 'umum' });
const d1 = () => store.kunjunganHariIni({ doctorId: 'd_1' });
ok('kedatangan tanpa dokter tujuan muncul, yang untuk dokter lain tidak',
   () => d1().some(k => k.patient_id === 'p_4' && k.status === 'menunggu') && !d1().some(k => k.patient_id === 'p_3'));
await store.createRecord({ patient_id: 'p_1', doctor_id: 'd_1', diagnosis: 'x' });
await store.createRecord({ patient_id: 'p_2', doctor_id: 'd_2', diagnosis: 'x' });
ok('kunjungan yang LANGSUNG dibuat dokter (tanpa pendaftaran & jadwal) muncul sebagai selesai',
   () => d1().some(k => k.patient_id === 'p_1' && k.status === 'selesai'));
ok('kunjungan milik dokter lain tidak muncul di sini, tapi muncul di halaman admin',
   () => !d1().some(k => k.patient_id === 'p_2') && store.kunjunganHariIni().length === 4);
await store.createRecord({ patient_id: 'p_5', doctor_id: 'd_1', diagnosis: 'x', visit_date: '2020-01-01' });
ok('kunjungan tanggal lain tidak ikut', () => !store.kunjunganHariIni().some(k => k.patient_id === 'p_5'));

// Pasien baru hari ini: yang belum punya kunjungan harus kelihatan.
const pasienSemula = store.data.patients;
const kini = new Date().toISOString();
store.data.patients = [...pasienSemula.map(p => (['p_2', 'p_5'].includes(p.id) ? { ...p, created_at: kini } : p)),
  { id: 'px_baru', full_name: 'Lupa Kunjungan', created_at: kini }, { id: 'px_lama', full_name: 'Pasien Lama', created_at: '2020-01-01T00:00:00Z' }];
const baru = Object.fromEntries(store.pasienBaruHariIni().map(b => [b.id, b.berkunjung]));
ok('pasien baru tanpa kunjungan ditandai belum; pasien lama tidak ikut', () => baru.px_baru === false && !('px_lama' in baru));
ok('kunjungan ke dokter lain atau bertanggal mundur tetap dihitung sudah berkunjung', () => baru.p_2 === true && baru.p_5 === true);
store.data.patients = pasienSemula;

// Gagal memuat: dilaporkan, dan yang sudah ada di layar tidak hilang.
CONFIG.DEMO_MODE = false;
const semulaFetch = global.fetch, peringatan = console.warn; console.warn = () => {};
const muatGagal = await store.muatKunjunganHariIni();
ok('gagal memuat dilaporkan dan data lama tidak terhapus', () => muatGagal === false && store.kunjunganHariIni().length === 4);
const tgl = store.data.medical_records[0].visit_date;
global.fetch = async (u) => ({ ok: true, status: 200, json: async () => String(u).includes('/medical_records?') ? [{ id: 'srv', patient_id: 'p_3', doctor_id: 'd_1', visit_date: tgl, created_at: new Date().toISOString() }] : [] });
const muatBerhasil = await store.muatKunjunganHariIni();
ok('rekam medis yang dibuat di perangkat lain ikut termuat', () => muatBerhasil === true && d1().some(k => k.patient_id === 'p_3' && k.status === 'selesai'));
global.fetch = semulaFetch; console.warn = peringatan; CONFIG.DEMO_MODE = true;

console.log('\n=== (5) KUNJUNGAN HARI INI — GABUNGAN KEDATANGAN + APPOINTMENT (dinamis, mergeKunjunganHariIni sungguhan) ===');

const { mergeKunjunganHariIni } = await import('../../js/store.js');

ok('mergeKunjunganHariIni diekspor sebagai fungsi murni (bisa diuji langsung)',
   () => typeof mergeKunjunganHariIni === 'function');

// Pasien hanya kedatangan (tanpa jadwal): tetap muncul, tanpa time_slot.
const hanyaCheckin = mergeKunjunganHariIni(
  [{ patient_id: 'px_1', payment_type: 'bpjs', td: '120/80', nadi: '', suhu: '', notes: '', created_at: '2026-09-08T01:00:00Z' }],
  []
);
ok('pasien yang hanya punya kedatangan (tanpa jadwal) tetap muncul di daftar gabungan',
   () => hanyaCheckin.length === 1 && hanyaCheckin[0].patient_id === 'px_1' && hanyaCheckin[0].payment_type === 'bpjs' && !hanyaCheckin[0].time_slot);

// Pasien hanya appointment (tanpa didaftarkan admin): tetap muncul, tanpa payment_type.
const hanyaAppt = mergeKunjunganHariIni(
  [],
  [{ patient_id: 'px_2', time_slot: '09:00', queue_number: 3, notes: 'Kontrol' }]
);
ok('pasien yang hanya punya jadwal appointment (tanpa kedatangan admin) tetap muncul di daftar gabungan',
   () => hanyaAppt.length === 1 && hanyaAppt[0].patient_id === 'px_2' && hanyaAppt[0].time_slot === '09:00' && !hanyaAppt[0].payment_type);

// Pasien yang ADA DI KEDUANYA: digabung jadi SATU baris, bukan dua baris
// untuk orang yang sama -- payment_type/TTV dari kedatangan, time_slot/
// queue_number dari appointment.
const keduanya = mergeKunjunganHariIni(
  [{ patient_id: 'px_3', payment_type: 'umum', td: '110/70', nadi: '78', suhu: '36.6', notes: '', created_at: '2026-09-08T01:00:00Z' }],
  [{ patient_id: 'px_3', time_slot: '10:30', queue_number: 5, notes: 'Vaksinasi' }]
);
ok('pasien yang ada di KEDUA sumber digabung jadi satu baris, bukan dua baris terpisah',
   () => keduanya.length === 1);
ok('baris gabungan membawa payment_type & TTV dari kedatangan',
   () => keduanya[0].payment_type === 'umum' && keduanya[0].td === '110/70' && keduanya[0].nadi === '78' && keduanya[0].suhu === '36.6');
ok('baris gabungan membawa time_slot & queue_number dari appointment',
   () => keduanya[0].time_slot === '10:30' && keduanya[0].queue_number === 5);

// Catatan: kalau kedatangan belum ada catatannya, dipakai catatan dari
// appointment supaya tidak kosong begitu saja.
const catatanDariAppt = mergeKunjunganHariIni(
  [{ patient_id: 'px_4', payment_type: 'bpjs', td: '', nadi: '', suhu: '', notes: '', created_at: '2026-09-08T01:00:00Z' }],
  [{ patient_id: 'px_4', time_slot: '11:00', queue_number: 2, notes: 'Kontrol diabetes' }]
);
ok('catatan appointment dipakai kalau kedatangan belum punya catatan sendiri',
   () => catatanDariAppt[0].notes === 'Kontrol diabetes');

// Urutan: yang sudah datang di atas sesuai urutan datangnya; yang baru
// terjadwal dan belum datang menyusul sesuai jamnya.
const urutan = mergeKunjunganHariIni(
  [
    { patient_id: 'px_urut_checkin1', payment_type: 'bpjs', notes: '', created_at: '2026-09-08T01:00:00Z' },
    { patient_id: 'px_urut_checkin2', payment_type: 'umum', notes: '', created_at: '2026-09-08T02:00:00Z' },
  ],
  [
    { patient_id: 'px_urut_jam2', time_slot: '14:00', queue_number: 4, notes: '' },
    { patient_id: 'px_urut_jam1', time_slot: '08:00', queue_number: 1, notes: '' },
  ]
);
ok('yang baru terjadwal berurutan sesuai jamnya (08:00 sebelum 14:00)',
   () => urutan.findIndex(x => x.patient_id === 'px_urut_jam1') < urutan.findIndex(x => x.patient_id === 'px_urut_jam2'));
ok('yang sudah datang tampil SEBELUM yang baru terjadwal',
   () => urutan.findIndex(x => x.patient_id === 'px_urut_checkin2') < urutan.findIndex(x => x.patient_id === 'px_urut_jam1'));
ok('di antara yang cuma kedatangan tanpa jadwal, urut sesuai waktu didaftarkan (created_at)',
   () => urutan.findIndex(x => x.patient_id === 'px_urut_checkin1') < urutan.findIndex(x => x.patient_id === 'px_urut_checkin2'));

console.log('\n=== (6) STATUS & TAMPILAN ===');
const st = (c, a, r) => mergeKunjunganHariIni(c, a, r)[0].status;
const pagi = '2026-09-08T01:00:00Z', siang = '2026-09-08T05:00:00Z';
ok('jadwal: scheduled = terjadwal, waiting = menunggu, sudah ada rekam medis = selesai', () =>
  st([], [{ patient_id: 'x', time_slot: '09:00', status: 'scheduled' }]) === 'terjadwal'
  && st([], [{ patient_id: 'x', time_slot: '09:00', status: 'waiting' }]) === 'menunggu'
  && st([], [{ patient_id: 'x', time_slot: '09:00', status: 'scheduled' }], [{ patient_id: 'x', created_at: pagi }]) === 'selesai');
const alur = (c, r, t) => statusKunjungan(mergeKunjunganHariIni(c, [], r, [], t)[0]).label;
const datang = { patient_id: 'x', created_at: pagi }, rm = { patient_id: 'x', id: 'r1', created_at: siang };
ok('alur: menunggu dokter, sedang diperiksa, menunggu pembayaran, lunas', () =>
  alur([datang], [], []) === 'Menunggu dokter' && alur([{ ...datang, started_at: pagi }], [], []) === 'Sedang diperiksa'
  && alur([datang], [rm], []) === 'Selesai diperiksa' && alur([datang], [rm], [{ patient_id: 'x', status: 'menunggu' }]) === 'Menunggu pembayaran'
  && alur([datang], [rm], [{ patient_id: 'x', status: 'lunas' }]) === 'Lunas' && alur([datang], [rm], [{ patient_id: 'x', status: 'batal' }]) === 'Selesai diperiksa');
ok('masih ada satu tagihan belum dibayar = menunggu pembayaran; datang lagi = menunggu dokter', () =>
  alur([], [rm], [{ patient_id: 'x', status: 'menunggu', created_at: pagi }, { patient_id: 'x', status: 'lunas', created_at: siang }]) === 'Menunggu pembayaran'
  && alur([{ patient_id: 'x', created_at: '2026-09-08T06:00:00Z' }], [rm], [{ patient_id: 'x', status: 'lunas' }]) === 'Menunggu dokter');
ok('jadwal yang dibatalkan tidak tampil', () => mergeKunjunganHariIni([], [{ patient_id: 'x', status: 'cancelled' }], []).length === 0);
ok('datang lagi SESUDAH diperiksa = menunggu; didaftarkan sebelum diperiksa = selesai', () =>
  st([{ patient_id: 'x', created_at: siang }], [], [{ patient_id: 'x', created_at: pagi }]) === 'menunggu'
  && st([{ patient_id: 'x', created_at: pagi }], [], [{ patient_id: 'x', created_at: siang }]) === 'selesai');
ok('yang selesai tampil di bawah yang masih menunggu', () =>
  mergeKunjunganHariIni([{ patient_id: 'tunggu', created_at: siang }], [], [{ patient_id: 'beres', created_at: pagi }]).map(k => k.patient_id).join() === 'tunggu,beres');
ok('yang selesai juga urut dari yang datang lebih dulu', () =>
  mergeKunjunganHariIni([], [], [{ patient_id: 'b', created_at: siang }, { patient_id: 'a', created_at: pagi }]).map(k => k.patient_id).join() === 'a,b');
ok('dashboard dokter menaut ke Kunjungan Hari Ini', () => /Kunjungan Pasien Hari Ini<\/h3><a href="#\/doctor\/kunjungan"/.test(doctorSrc));
ok('badge time_slot/nomor antrean ditampilkan berdampingan dengan badge BPJS/UMUM, bukan saling menggantikan',
   () => /x-show="c\.time_slot".*queue_number \|\| c\.time_slot/.test(doctorSrc.replace(/\n/g, ' ')));

console.log('\n=== (7) OBAT E-RESEP KE DAFTAR HARGA ===');
const { cocokkanResep, diKlinik } = await import('../../js/tagihan-kunjungan.js');
const kat = [{ id: 'a', kind: 'obat', name: 'Paracetamol 500 mg tablet' }, { id: 'b', kind: 'obat', name: 'Paracetamol Syrup 60 ml' }, { id: 'c', kind: 'obat', name: 'Amlodipine 5 mg' }, { id: 'd', kind: 'obat', name: 'Amlodipine 10 mg' }];
const hasil = cocokkanResep([{ drug_name: 'paracetamol', dosage: '500mg', quantity: '10' }, { drug_name: 'Amlodipine', quantity: '30' }, { drug_name: 'Paracetamol', dosage: '500 mg', quantity: '' }, { drug_name: 'Batuk', is_compound: true, quantity: '10' }], kat);
ok('hanya yang cocok dengan tepat satu barang dan punya jumlah yang ikut', () => hasil.ada.length === 1 && hasil.ada[0].item_id === 'a' && hasil.ada[0].qty === 10 && hasil.tidak.length === 3);
ok('tagihan hanya untuk klinik, bukan apotek lain', () => diKlinik('Klinik Pratama Kasih Anugerah Prima') && !diKlinik('Apotek Seraya') && !diKlinik(''));

console.log('\n=== (8) KASIR SEBAGAI ADMIN DEPAN ===');
const ks = { role: 'kasir' };
ok('kasir membuka kunjungan dan data pasien', () => ['/admin/kunjungan', '/admin/patients'].every(p => store.canOpenAdminPath(ks, p)));
ok('kasir tidak membuka rekam medis dan menu lain', () => ['/admin', '/admin/dashboard', '/admin/patients/x', '/admin/rm-debt', '/admin/satusehat', '/admin/umroh', '/admin/users'].every(p => !store.canOpenAdminPath(ks, p)));

console.log('\n' + (fails ? `❌ ${fails} gagal` : '✅ semua lolos'));
process.exit(fails ? 1 : 0);
