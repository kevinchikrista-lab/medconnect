// Rekam medis otomatis dari surat sehat: saat ACC, dan sekaligus untuk yang
// lama sesudah daftarnya diperiksa. Fungsi dan x-data yang sungguhan dijalankan.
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
const { doctorRmDebt } = await import('../../js/pages/doctor.js');
sessionStorage.setItem('medconnect_user', JSON.stringify({ id: 'u_doc1', role: 'owner' }));

const { kodeSuratSehat, DIAGNOSIS_SEHAT } = await import('../../js/icd10.js');
let fails = 0;
const ok = (n, c) => { if (!c) fails++; console.log(`  ${c ? '✅' : '❌'} ${n}`); };
const xdata = html => new Function('window', 'return (' + html.match(/x-data="([\s\S]*?)" x-init=/)[1].replace(/&quot;/g, '"') + ')')(window);
const surat = (id, tgl, status, perihal = 'SEHAT', d = {}, pasien = 'p_1') => ({ id, cert_type: 'skd', perihal, cert_number: id, patient_id: pasien, patient_name: 'Budi', doctor_name: 'x', record_id: null, issued_at: tgl + 'T03:00:00Z',
  details: { record_id: '', letter_date: tgl, keperluan: 'Melamar kerja', kesimpulan: 'SEHAT FISIK DAN MENTAL', tekanan_darah: '120/80', nadi: '80', berat_badan: '60', tinggi_badan: '170', buta_warna: 'Tidak buta warna', approval: { status, doctor_id: 'd_1' }, ...d } });
const cari = id => store.data.certificates.find(c => c.id === id);
store.data.prescriptions = []; store.data.medical_records = []; store.data.practice_locations = [{ id: 'l0', name: 'Home Care' }, { id: 'l1', name: 'Klinik Pratama Kasih Anugerah Prima' }];
store.data.certificates = [surat('a', '2026-12-10', 'pending'), surat('b', '2026-12-11', 'pending', 'SAKIT')];

ok('diagnosis mengikuti keperluan', [['Perpanjang SIM C', 'Z02.4'], ['Mengikuti POPROV XIV karate', 'Z02.5'], ['Syarat pertandingan MMA', 'Z02.5'], ['Masuk sekolah', 'Z02.0'], ['Melamar pekerjaan', 'Z02.1'], ['Ibadah umroh', 'Z00.0'], ['Simpanan', 'Z00.0'], ['', 'Z00.0']].every(([k, v]) => kodeSuratSehat(k) === v) && DIAGNOSIS_SEHAT.every(Boolean));
let r = await store.approveSKD('a');
const rm = store.data.medical_records[0];
ok('ACC surat sehat: satu RM dengan tanggal, dokter, dan tanda vital dari surat', store.data.medical_records.length === 1 && rm.visit_date === '2026-12-10' && rm.doctor_id === 'd_1' && rm.vital_signs.td === '120/80' && rm.vital_signs.bb === '60' && rm.vital_signs.nadi === '80');
ok('keperluan, diagnosis, buta warna, dan tempat kliniknya terisi', rm.anamnesis.includes('Melamar kerja') && rm.diagnosis_code === 'Z02.1' && rm.examination.includes('Tidak buta warna') && rm.location.includes('Klinik Pratama'));
ok('yang tidak diperiksa dibiarkan kosong', rm.vital_signs.suhu === '' && rm.vital_signs.spo2 === '');
ok('suratnya tertaut dan tidak masuk Kewajiban RM', r.rm.success && cari('a').record_id === rm.id && !store.rmDebtsForDoctor('d_1').some(h => h.id === 'a'));
store.data.certificates.push(surat('g', '2026-12-12', 'pending', 'SEHAT', { diagnosis_rm: 'Z02.5', ttv_oleh: 'Anis' }, 'p_5'), surat('h', '2026-12-13', 'pending', 'SEHAT', { diagnosis_rm: 'Z02.5' }, 'p_5'));
await store.approveSKD('g'); await store.approveSKD('h', 'Z02.4');
const kode = id => store.data.medical_records.find(x => x.id === cari(id).record_id).diagnosis_code;
ok('nama pemeriksa tanda vital tercatat di RM, tidak dikarang bila kosong', store.data.medical_records.find(x => x.id === cari('g').record_id).notes.includes('diperiksa oleh Anis') && !rm.notes.includes('diperiksa oleh'));
ok('pilihan admin dipakai, dan pilihan dokter saat ACC menang', kode('g') === 'Z02.5' && kode('h') === 'Z02.4');
store.data.medical_records.length = 1;
r = await store.rmDariSuratSehat('a');
ok('dijalankan lagi: tidak kembar', r.sudahAda && store.data.medical_records.length === 1);
r = await store.approveSKD('b');
ok('surat sakit: tetap diisi dokter lewat Kewajiban RM', !r.rm && store.data.medical_records.length === 1 && store.rmDebtsForDoctor('d_1').some(h => h.id === 'b'));

store.data.medical_records.push({ id: 'mr_v', patient_id: 'p_2', doctor_id: 'd_1', visit_date: '2026-11-01', visit_type: 'vaccination' }, { id: 'mr_k', patient_id: 'p_3', doctor_id: 'd_1', visit_date: '2026-11-02', visit_type: 'consultation' });
store.data.certificates.push(surat('c', '2026-11-01', 'approved', 'SEHAT', {}, 'p_2'), surat('d', '2026-11-02', 'approved', 'SEHAT', {}, 'p_3'), surat('e', '2026-11-03', 'approved', 'SEHAT', { tekanan_darah: '', nadi: '' }, 'p_4'), surat('f', '2026-11-04', 'pending', 'SEHAT', {}, 'p_4'));
ok('surat yang belum di-ACC tidak dibuatkan RM', !!(await store.rmDariSuratSehat('f')).error);
const f = xdata(doctorRmDebt()); f.bukaSehat(); f.sehatDaftar[0].kode = 'Z02.4';
ok('daftar lama: hanya surat sehat sah, yang tanda vitalnya kurang tidak dicentang', f.sehatDaftar.map(s => s.id).join() === 'c,d,e' && !f.sehatPilih.e && f.sehatDaftar[2].kurang === 'tensi, nadi' && f.sehatDipilih.length === 2);
const n = store.data.medical_records.length; await f.buatSehat();
ok('diagnosis yang diganti dokter dipakai', store.data.medical_records.find(x => x.id === cari('c').record_id).diagnosis_code === 'Z02.4');
ok('dibuat untuk yang dicentang saja; hari yang sudah ada konsultasinya hanya ditautkan', store.data.medical_records.length === n + 1 && cari('d').record_id === 'mr_k' && cari('c').record_id !== 'mr_v' && !!cari('c').record_id && !cari('e').record_id && !f.sehatOpen);

// Halaman Buat Surat, dari akun manager
const { suratApp } = await import('../../js/pages/surat.js');
sessionStorage.setItem('medconnect_user', JSON.stringify({ id: 'u_anis', role: 'manager', full_name: 'Anis' }));
global.alert = () => {};
const w = suratApp(); await w.init();
w.cari = 'bu'; await w.cariPasien(); ok('mencari mulai 3 huruf', w.hasil.length === 0);
w.pilih(store.data.patients[0]); w.dokterId = 'd_1';
await w.kirim(); ok('tanpa tanda vital tidak terkirim', w.err.includes('tekanan darah') && !w.daftar.length);
Object.assign(w.skd, { tekanan_darah: '120 / 80', nadi: '82', berat_badan: '60', tinggi_badan: '165', keperluan: 'Perpanjang SIM', birth_date: '1990-01-01', gender: 'Laki-laki' });
await w.kirim();
const baru = w.daftar[0];
ok('surat dari manager: menunggu ACC, nama pemeriksa ikut', !w.err && w.status(baru) === 'pending' && baru.details.ttv_oleh === 'Anis' && baru.details.tekanan_darah === '120/80' && baru.details.approval.doctor_id === 'd_1');
sessionStorage.setItem('medconnect_user', JSON.stringify({ id: 'u_doc1', role: 'owner' }));
const jadi = await store.approveSKD(baru.id);
ok('di-ACC: RM berisi tanda vital dari manager', !jadi.rm.error && (jadi.rm.ditautkan || (jadi.rm.record.vital_signs.nadi === '82' && jadi.rm.record.diagnosis_code === 'Z02.4')));

// Server menolak rekam medisnya
CONFIG.DEMO_MODE = false; supabase.insert = async () => ({ error: 'ditolak' }); supabase.select = async () => []; supabase.update = async () => ({ success: true }); supabase.rpc = async () => [];
const m = store.data.medical_records.length; r = await store.approveSKD('f');
ok('RM gagal tersimpan: surat tetap sah, dilaporkan, dan tetap jadi kewajiban', r.success && !!r.rm.error && store.data.medical_records.length === m && cari('f').details.approval.status === 'approved' && store.rmDebtsForDoctor('d_1').some(h => h.id === 'f'));

console.log('\n' + (fails ? `❌ ${fails} gagal` : '✅ semua lolos'));
process.exit(fails ? 1 : 0);
