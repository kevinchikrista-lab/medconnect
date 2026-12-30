// Resep Cepat: resep dikirim tanpa rekam medis, lalu tersambung sendiri ke
// rekam medis yang diisi belakangan. x-data halamannya dijalankan sungguhan.
function mk(){const m=new Map();return{getItem:k=>(m.has(k)?m.get(k):null),setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),clear:()=>m.clear()};}
global.localStorage=mk(); global.sessionStorage=mk();
global.fetch=async()=>({ok:false,status:0,json:async()=>({})});
global.window={innerWidth:1400,localStorage,sessionStorage,location:{origin:'https://myprima.id',hash:'',href:'x',pathname:'/'},addEventListener(){},removeEventListener(){},dispatchEvent(){},matchMedia:()=>({matches:false,addListener(){},addEventListener(){}}),setTimeout,scrollTo(){},__showToast(){},__rerender(){}};
global.document={getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({style:{},appendChild(){},setAttribute(){}}),body:{appendChild(){}},addEventListener(){},images:[],head:{appendChild(){}}};

const { CONFIG } = await import('../../js/config.js');
CONFIG.DEMO_MODE = true;
const { store, mergeKunjunganHariIni } = await import('../../js/store.js');
const { supabase } = await import('../../js/supabase.js');
window.__store = store;
sessionStorage.setItem('medconnect_user', JSON.stringify({ id: 'u_doc1', role: 'doctor' }));
await import('../../js/rekam-suara.js');
const { doctorResepCepat, doctorEMRNew, doctorPrescriptions, doctorRmDebt, doctorEMR } = await import('../../js/pages/doctor.js');

let fails = 0;
const ok = (n, c) => { if (!c) fails++; console.log(`  ${c ? '✅' : '❌'} ${n}`); };
const xdata = html => new Function('window', 'confirm', 'return (' + html.match(/x-data="([\s\S]*?)" (?:x-init|class)=/)[1].replace(/&quot;/g, '"') + ')')(window, () => true);
const obat = nama => ({ ...window.__obatKosong(), drug_name: nama });
const dok = store.getDoctorByUserId('u_doc1').id;
const P = 'p_1';
store.data.prescriptions = []; store.data.medical_records = store.data.medical_records.filter(r => r.patient_id !== P);
const status = () => (store.kunjunganHariIni({ doctorId: dok }).find(k => k.patient_id === P) || {}).status;
const bukaResep = async () => { const f = xdata(doctorResepCepat({ patientId: P })); await f.mulai(); return f; };
const bukaRm = (params = {}) => { const html = doctorEMRNew({ patientId: P, ...params }); const f = xdata(html); f.form.anamnesis = 'Batuk'; f.form.diagnosis = 'J06.9 - ISPA'; return { f, html }; };
const simpan = async f => { f.saveRecord(); for (let i = 0; i < 40 && !f.saved; i++) await new Promise(r => setTimeout(r, 50)); };

ok('daftar pilih pasien bisa dicari', (() => { const f = xdata(doctorResepCepat()); f.cari = store.getPatient(P).full_name; return f.hasil.some(p => p.id === P); })());

let f = await bukaResep();
ok('obat kosong belum bisa dikirim, tujuan belum terpilih', f.kurang.includes('nama obat') && f.rxTarget === '');
f.items = [obat('Cetirizine')]; f.rxTarget = 'luar';
const asli = store.createPrescription;
store.createPrescription = async () => ({ success: false, error: 'server sibuk' });
await f.kirim();
ok('gagal terkirim: tidak dianggap terkirim, obat disimpan di perangkat', !f.terkirim && f.error.includes('server sibuk') && doctorPrescriptions().includes('#/doctor/resep-cepat/' + P));
store.createPrescription = asli;
f = await bukaResep();
ok('dibuka lagi: obatnya masih ada', f.adaDraf && f.items[0].drug_name === 'Cetirizine');
f.rxTarget = 'luar'; await f.kirim(); await f.kirim();
const rx = store.data.prescriptions[0];
ok('terkirim sekali, tanpa rekam medis, simpanannya hilang', store.data.prescriptions.length === 1 && !rx.record_id && f.terkirim.id === rx.id && !store.getRxDraft('pasien:' + P));
ok('masuk Kewajiban RM dan Kunjungan Hari Ini', store.rmDebtsForDoctor(dok).some(h => h.id === rx.id) && status() === 'resep');
ok('membuka Resep Cepat lagi: diingatkan sudah ada resep hari ini', doctorResepCepat({ patientId: P }).includes('data-resep-hari-ini'));

ok('kunjungan terpisah: tidak disambungkan', !bukaRm({ debtKind: 'terpisah', debtId: '0' }).html.includes('data-hutang-rm'));
const { f: rm, html } = bukaRm();
ok('Kunjungan Baru mengenali resepnya sendiri, tanpa isian resep kedua', html.includes('data-hutang-rm') && html.includes(rx.rx_number) && !html.includes('data-e-resep'));
await simpan(rm);
ok('resep tersambung ke rekam medis baru, tidak terkirim ulang', rx.record_id === rm.rmBaru.id && store.data.prescriptions.length === 1);
ok('kewajiban lunas dan kunjungannya selesai', !store.rmDebtsForDoctor(dok).some(h => h.id === rx.id) && status() === 'selesai');

// Halaman sudah terbuka di laptop, lalu resepnya dikirim dari HP
{
  const semula = [...store.data.prescriptions];
  const kirimHp = async id => { store.muatResepPasienHariIni = async () => { if (!store.data.prescriptions.some(r => r.id === id)) store.data.prescriptions.push({ id, rx_number: id, patient_id: P, doctor_id: dok, status: 'sent', created_at: new Date().toISOString() }); return true; }; };
  const ambil = id => store.data.prescriptions.find(r => r.id === id);
  let { f: l } = bukaRm();
  await kirimHp('rx_hp1'); await simpan(l);
  ok('resep dari perangkat lain ikut tersambung saat disimpan', l.saved && ambil('rx_hp1').record_id === l.rmBaru.id && l.resepSudahAda);
  ({ f: l } = bukaRm());
  await kirimHp('rx_hp2'); await l.cekResepSusulan(); l.pisahSusulan = true; await simpan(l);
  ok('dipilih kunjungan lain: tidak disambungkan', l.saved && !ambil('rx_hp2').record_id);
  ambil('rx_hp2').record_id = 'lain';
  ({ f: l } = bukaRm());
  l.items = [obat('Cetirizine')]; l.rxTarget = 'luar';
  await kirimHp('rx_hp3'); const nRm = store.data.medical_records.length; await simpan(l);
  ok('obat juga ditulis di sini: ditahan dulu, belum ada yang tersimpan', !l.saved && !l.saving && l.simpanGalat.includes('sudah punya resep') && store.data.medical_records.length === nRm);
  await simpan(l);
  ok('ditekan Simpan lagi: keduanya di rekam medis yang sama', l.saved && ambil('rx_hp3').record_id === l.rmBaru.id && l.rxTerkirim.record_id === l.rmBaru.id);
  delete store.muatResepPasienHariIni;
  // Pemuatannya sendiri
  CONFIG.DEMO_MODE = false; const ss = supabase.selectStrict;
  supabase.selectStrict = async (tb, eq) => tb === 'prescriptions' ? { rows: [{ id: 'rx_srv', patient_id: eq.patient_id, doctor_id: dok, status: 'sent', created_at: new Date().toISOString() }] } : { rows: [{ id: 'it_srv', prescription_id: eq.prescription_id, drug_name: 'Sanmol' }] };
  await store.muatResepPasienHariIni(P);
  supabase.selectStrict = async () => ({ error: 'putus' }); const putus = await store.muatResepPasienHariIni(P);
  CONFIG.DEMO_MODE = true; supabase.selectStrict = ss;
  ok('resep dan obatnya diambil dari server, putus dilaporkan', store.rmDebtsForVisit(dok, P).some(h => h.id === 'rx_srv' && h.detail === 'Sanmol') && putus === false);
  store.data.prescriptions = semula;
}

// Diisi keesokan harinya
const kemarin = new Date(); kemarin.setDate(kemarin.getDate() - 1); kemarin.setHours(0, 30, 0, 0);
const tgl = kemarin.toLocaleDateString('en-CA');
const lama = id => ({ id, rx_number: id, patient_id: P, doctor_id: dok, status: 'sent', created_at: kemarin.toISOString() });
store.data.prescriptions.push(lama('rx_k1'), lama('rx_k2'));
const hariIni = new Date().toLocaleDateString('en-CA');
store.data.patient_checkins = [{ id: 'c_kini', patient_id: P, visit_date: hariIni, payment_type: 'umum', created_at: new Date().toISOString() }, { id: 'c_kemarin', patient_id: P, visit_date: tgl, payment_type: 'bpjs', created_at: kemarin.toISOString() }];
ok('resep kemarin tidak ikut kunjungan hari ini', !bukaRm().html.includes('data-hutang-rm'));
const { f: susul } = bukaRm({ debtKind: 'rx', debtId: 'rx_k1' });
ok('tanggal rekam medisnya mengikuti hari resepnya', susul.visitDate === tgl);
await simpan(susul);
ok('kedua resep hari itu tersambung', ['rx_k1', 'rx_k2'].every(id => store.data.prescriptions.find(r => r.id === id).record_id === susul.rmBaru.id));
ok('jenis kunjungan diambil dari kedatangan hari itu, bukan hari ini', susul.rmBaru.payment_type === 'bpjs' && !store.data.patient_checkins.find(c => c.id === 'c_kini').medical_record_id);

// Tanggal di daftar kewajiban, banner, dan surat
store.data.prescriptions.push(lama('rx_k4'));
store.data.medical_records.push({ id: 'mr_dulu', patient_id: P, doctor_id: dok, visit_date: '2026-01-05', diagnosis: 'Gastritis' });
store.data.medical_records = store.data.medical_records.filter(r => r.patient_id !== P || r.id === 'mr_dulu');
const panjang = d => new Date(d + 'T00:00:00').toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
doctorRmDebt();
const kartu = window.__rmHutang.find(h => h.id === 'rx_k4');
ok('daftar kewajiban menyebut tanggal resep dan konsultasi sebelumnya', kartu.tanggal === panjang(tgl) && kartu.sebelumnya === panjang('2026-01-05') + ', Gastritis');
const biasa = bukaRm();
ok('Kunjungan Baru biasa: bertanggal hari ini dan menawarkan tanggal resep lama', biasa.f.visitDate === hariIni && biasa.html.includes('data-hutang-lama') && biasa.html.includes('/new/rx/rx_k4'));
const dariHutang = bukaRm({ debtKind: 'rx', debtId: 'rx_k4' }).html;
ok('formulirnya menyebut tanggal resep dan konsultasi sebelumnya', dariHutang.includes('Tanggal resep: <b>' + panjang(tgl)) && dariHutang.includes(panjang('2026-01-05') + ', Gastritis'));
const besok = new Date(); besok.setDate(besok.getDate() + 1);
const surat = (id, letter_date) => ({ id, cert_type: 'skd', patient_id: P, doctor_name: store.getDoctor(dok).full_name, details: { letter_date }, issued_at: new Date().toISOString() });
store.data.certificates = [surat('s_lalu', tgl), surat('s_besok', besok.toLocaleDateString('en-CA'))];
ok('dari surat: tanggalnya mengikuti surat', bukaRm({ debtKind: 'skd', debtId: 's_lalu' }).f.visitDate === tgl);
ok('surat bertanggal besok: memakai hari surat dibuat', bukaRm({ debtKind: 'skd', debtId: 's_besok' }).f.visitDate === hariIni);

// Server menolak tautan
store.data.prescriptions.push({ ...lama('rx_k3') });
CONFIG.DEMO_MODE = false; const up = supabase.update; supabase.update = async () => ({ error: 'ditolak' });
const t = await store.linkRecordTo('rx', 'rx_k3', susul.rmBaru.id).catch(e => ({ error: e.message }));
CONFIG.DEMO_MODE = true; supabase.update = up;
ok('tautan yang gagal di server dilaporkan dan tetap jadi kewajiban', !!t.error && !store.data.prescriptions.find(r => r.id === 'rx_k3').record_id);

// Rekam medis sudah lebih dulu ada: resepnya langsung digabungkan
store.data.medical_records = store.data.medical_records.filter(r => r.patient_id !== P).concat({ id: 'mr_kini', patient_id: P, doctor_id: dok, visit_date: hariIni, diagnosis: 'Faringitis' }, { id: 'mr_tadi', patient_id: P, doctor_id: dok, visit_date: tgl, diagnosis: 'ISPA' });
f = await bukaResep();
ok('Resep Cepat memilih rekam medis hari ini', f.rmId === 'mr_kini' && doctorResepCepat({ patientId: P }).includes('data-pilih-rm'));
f.items = [obat('Paracetamol')]; f.rxTarget = 'luar'; await f.kirim();
ok('resepnya langsung tergabung dan tidak menjadi kewajiban', f.terkirim.record_id === 'mr_kini' && !store.rmDebtsForDoctor(dok).some(h => h.id === f.terkirim.id));
f = await bukaResep(); f.rmId = ''; f.items = [obat('Paracetamol')]; f.rxTarget = 'luar'; await f.kirim();
ok('bisa tetap dipilih isi belakangan', !f.terkirim.record_id && store.rmDebtsForDoctor(dok).some(h => h.id === f.terkirim.id));

// Resep yang terlanjur terpisah, digabungkan dari halaman pasien
const lepasXdata = () => { const m = doctorEMR({ patientId: P }).match(/data-resep-lepas x-data="([\s\S]*?)" x-init=/); return m && new Function('window', 'return (' + m[1] + ')')(window); };
let kl = lepasXdata();
const k3 = kl.lepas.find(x => x.id === 'rx_k3');
ok('halaman pasien menawarkan resep lepas dengan rekam medis di tanggal yang sama', k3.rm === 'mr_tadi' && kl.lepas.some(x => x.id === f.terkirim.id && x.rm === 'mr_kini'));
await kl.gabungkan(k3);
ok('tergabung dari halaman pasien', store.data.prescriptions.find(r => r.id === 'rx_k3').record_id === 'mr_tadi' && !lepasXdata().lepas.some(x => x.id === 'rx_k3'));
store.data.medical_records.push({ id: 'mr_kini2', patient_id: P, doctor_id: dok, visit_date: hariIni, diagnosis: 'Kontrol' });
ok('dua rekam medis di hari yang sama tidak ditebak', (await bukaResep()).rmId === '' && lepasXdata().lepas.find(x => x.id === f.terkirim.id).rm === '');
CONFIG.DEMO_MODE = false; supabase.update = async () => ({ success: true });
const kosong = await store.linkRecordTo('rx', f.terkirim.id, 'mr_kini').catch(e => ({ error: e.message }));
CONFIG.DEMO_MODE = true; supabase.update = up;
ok('server menjawab tanpa mengubah apa pun: dilaporkan gagal', !!kosong.error && !f.terkirim.record_id);

// Ketik Resep: diketik dulu, pasien dipilih, diperiksa, lalu dikirim
{
  let d = xdata(doctorResepCepat()); d.bukaKetik();
  d.ketikTeks = 'Nama: ' + store.getPatient(P).full_name + '\nPamol tab 500 mg No. X\nS 3 dd tab I\nJasa dokter 50.000'; d.teksKetikBerubah();
  ok('nama dari teks mengisi kolom nama dan pasiennya ditemukan', d.ketikNama === store.getPatient(P).full_name && d.ketikPasien.some(p => p.id === P) && d.href(P).endsWith(P + '/ketik'));
  d = xdata(doctorResepCepat()); d.bukaKetik();
  ok('ketikan masih ada setelah halamannya ditinggalkan', d.ketikBaca.obat.length === 1);
  d.simpanKetik(P);
  f = xdata(doctorResepCepat({ patientId: P, ketik: true })); await f.mulai();
  ok('isinya diperiksa dulu, belum masuk daftar', f.fotoOpen && f.fotoObat.length === 1 && !f.items[0].drug_name);
  f.pakaiFoto();
  ok('jasa dokter ikut terisi dan ada di teks WA', f.items[0].drug_name === 'Pamol' && f.serviceFeeEnabled && f.serviceFee === '50000' && f.teksWa().includes('Jasa dokter: Rp50.000') && f.waResep.startsWith('https://wa.me/?text='));
  f.rxTarget = 'luar'; await f.kirim();
  ok('terkirim: ketikannya dibuang', !!f.terkirim && !window.__ketikResep.ambil().teks);
}

const pagi = '2026-09-08T01:00:00Z', siang = '2026-09-08T05:00:00Z';
const st = (c, a, r, x) => mergeKunjunganHariIni(c, a, r, x)[0].status;
ok('menunggu lalu diberi resep = RM belum diisi; datang lagi sesudah resep = menunggu; sudah ada RM = selesai',
  st([{ patient_id: 'x', created_at: pagi }], [], [], [{ patient_id: 'x', created_at: siang }]) === 'resep'
  && st([{ patient_id: 'x', created_at: siang }], [], [], [{ patient_id: 'x', created_at: pagi }]) === 'menunggu'
  && st([], [], [{ patient_id: 'x', created_at: siang }], [{ patient_id: 'x', created_at: pagi }]) === 'selesai');

console.log('\n' + (fails ? `❌ ${fails} gagal` : '✅ semua lolos'));
process.exit(fails ? 1 : 0);
