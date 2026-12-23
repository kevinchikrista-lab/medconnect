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
const { doctorResepCepat, doctorEMRNew, doctorPrescriptions } = await import('../../js/pages/doctor.js');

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

// Server menolak tautan
store.data.prescriptions.push({ ...lama('rx_k3') });
CONFIG.DEMO_MODE = false; const up = supabase.update; supabase.update = async () => ({ error: 'ditolak' });
const t = await store.linkRecordTo('rx', 'rx_k3', susul.rmBaru.id).catch(e => ({ error: e.message }));
CONFIG.DEMO_MODE = true; supabase.update = up;
ok('tautan yang gagal di server dilaporkan dan tetap jadi kewajiban', !!t.error && !store.data.prescriptions.find(r => r.id === 'rx_k3').record_id);

const pagi = '2026-09-08T01:00:00Z', siang = '2026-09-08T05:00:00Z';
const st = (c, a, r, x) => mergeKunjunganHariIni(c, a, r, x)[0].status;
ok('menunggu lalu diberi resep = RM belum diisi; datang lagi sesudah resep = menunggu; sudah ada RM = selesai',
  st([{ patient_id: 'x', created_at: pagi }], [], [], [{ patient_id: 'x', created_at: siang }]) === 'resep'
  && st([{ patient_id: 'x', created_at: siang }], [], [], [{ patient_id: 'x', created_at: pagi }]) === 'menunggu'
  && st([], [], [{ patient_id: 'x', created_at: siang }], [{ patient_id: 'x', created_at: pagi }]) === 'selesai');

console.log('\n' + (fails ? `❌ ${fails} gagal` : '✅ semua lolos'));
process.exit(fails ? 1 : 0);
