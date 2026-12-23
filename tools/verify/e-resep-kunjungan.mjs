// E-resep di bawah Kunjungan Baru: sekali simpan, boleh kosong, dan yang gagal
// terkirim tidak hilang. x-data halamannya dijalankan sungguhan.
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
await import('../../js/rekam-suara.js');
const { doctorEMR, doctorPrescriptions, doctorEMRNew, doctorEMREdit, doctorPrescriptionNew, doctorPrescriptionEdit } = await import('../../js/pages/doctor.js');

let fails = 0;
const ok = (n, c) => { if (!c) fails++; console.log(`  ${c ? '✅' : '❌'} ${n}`); };
const xdata = html => new Function('window', 'confirm', 'return (' + html.match(/x-data="([\s\S]*?)" (?:x-init|class)=/)[1].replace(/&quot;/g, '"') + ')');
const tanya = []; let jawab = true;
const buka = (params = {}) => { const html = doctorEMRNew({ patientId: 'p_1', ...params }); const f = xdata(html)(window, t => { tanya.push(t); return jawab; }); f.form.anamnesis = 'Batuk'; f.form.diagnosis = 'J06.9 - ISPA'; f.riw.alergi = f.riw.awalAlergi = 'Penisilin'; return { f, html }; };
const simpan = async f => { f.saveRecord(); for (let i = 0; i < 40 && !f.saved; i++) await new Promise(r => setTimeout(r, 50)); };
const obat = (nama, isi = {}) => ({ ...window.__obatKosong(), drug_name: nama, ...isi });
const jumlahRm = () => store.data.medical_records.length, jumlahRx = () => store.data.prescriptions.length;

let { f, html } = buka();
ok('isian e-resep ada di Kunjungan Baru, di bawah Jadwal Kontrol', html.indexOf('data-e-resep') > html.indexOf('Jadwal Kontrol Ulang'));
f.items = [window.__obatKosong()];
let a = jumlahRm(), b = jumlahRx();
await simpan(f);
ok('tanpa obat: hanya rekam medis yang tersimpan', jumlahRm() === a + 1 && jumlahRx() === b && !f.rxGalat);

ok('tujuan dan kop hanya ada di jendela Kirim E-Resep, di ketiga halaman', [html, doctorEMREdit({ recordId: 'mr_1' }), doctorPrescriptionNew({ recordId: 'mr_1' })]
  .every(h => (h.match(/x-model="(rxTarget" value="apotek|kopId)"/g) || []).length === 2 && h.indexOf('data-kirim-resep') < h.indexOf('x-model="rxTarget"') && h.includes('kirimOpen = true')));

({ f } = buka());
f.items = [obat('', { dosage: '5 mg' })];
ok('obat tanpa nama menahan penyimpanan', f.kurang.includes('nama obat'));
f.items = [obat('Penisilin V')]; jawab = false; a = jumlahRm();
f.saveRecord();
ok('peringatan alergi ditolak: tidak ada yang tersimpan', tanya.length === 1 && !f.saving && jumlahRm() === a);
f.items = [obat('Cetirizine')]; b = jumlahRx();
f.visitType = 'vaccination';
ok('vaksinasi saja: obat tidak ikut dikirim', f.rxIsi.length === 0);
f.visitType = 'consultation';
const asli = store.createPrescription;
store.createPrescription = async () => ({ success: false, error: 'server sibuk' });
await simpan(f);
ok('resep gagal: rekam medis tetap ada, obat dititipkan', jumlahRm() === a + 1 && f.rxGalat === 'server sibuk' && store.getRxDraft(f.rmBaru.id).items[0].drug_name === 'Cetirizine');
const lanjut = xdata(doctorPrescriptionNew({ recordId: f.rmBaru.id }))(window, () => true); await lanjut.bukaDraf();
ok('Kirim E-Resep membuka obat titipan itu', lanjut.items[0].drug_name === 'Cetirizine');
store.createPrescription = asli;
await f.kirimResepKunjungan();
const rx = store.data.prescriptions[store.data.prescriptions.length - 1];
ok('Kirim Lagi: tertaut ke rekam medis yang sama, tanpa rekam medis kedua', jumlahRx() === b + 1 && jumlahRm() === a + 1 && rx.record_id === f.rmBaru.id && !store.getRxDraft(f.rmBaru.id));

Object.assign(rx, { record_id: null, doctor_id: store.getDoctorByUserId('u_doc1').id });
ok('melunasi resep yang sudah ada: isian resep kedua tidak ditawarkan', !buka({ debtKind: 'rx', debtId: rx.id }).html.includes('data-e-resep'));

// Edit Rekam Medis
const sunting = id => { const html = doctorEMREdit({ recordId: id }); return { html, f: xdata(html)(window, t => { tanya.push(t); return jawab; }) }; };
const simpanEdit = async (f, tujuan) => { f.saveEdit(tujuan); for (let i = 0; i < 40 && !f.saved; i++) await new Promise(r => setTimeout(r, 50)); };
const { id: rmId } = await store.createRecord({ patient_id: 'p_1', doctor_id: rx.doctor_id, anamnesis: 'Pilek', diagnosis: 'J00 - Nasofaringitis', location: 'Klinik Utama Prima' });
let e = sunting(rmId);
ok('Edit Rekam Medis punya isian e-resep dan Foto Resep', e.html.includes('data-e-resep') && e.html.includes('Foto Resep') && e.f.rxBuka);
b = jumlahRx();
await simpanEdit(e.f);
ok('disimpan tanpa obat: tidak ada resep', jumlahRx() === b);
e = sunting(rmId); e.f.items = [obat('Cetirizine')];
await simpanEdit(e.f);
ok('disimpan dengan obat: satu resep, tertaut ke kunjungan itu', jumlahRx() === b + 1 && e.f.rxTerkirim.record_id === rmId);
e = sunting(rmId);
ok('kunjungan yang sudah beresep: isiannya tertutup, resepnya terlihat', !e.f.rxBuka && e.html.includes('data-resep-ada') && e.html.includes('Cetirizine') && e.html.includes('Ubah Resep'));
e.f.items = [obat('Sisa')]; e.f.form.anamnesis = 'Pilek 2 hari';
await simpanEdit(e.f);
ok('disimpan ulang: resep tidak terkirim lagi, rekam medisnya berubah', jumlahRx() === b + 1 && store.data.medical_records.find(r => r.id === rmId).anamnesis === 'Pilek 2 hari');
const rxE = store.getPrescriptionsByRecord(rmId)[0];
rxE.status = 'completed';
ok('resep yang sudah selesai tidak bisa diubah', !sunting(rmId).html.includes('>Ubah Resep</button>'));
rxE.status = 'cancelled';
ok('resep yang dibatalkan: isian resep baru terbuka', sunting(rmId).f.rxBuka);
rxE.status = 'sent';
ok('Edit E-Resep punya Foto Resep', doctorPrescriptionEdit({ rxId: rxE.id }).includes('Foto Resep'));

// Kirim nanti
({ f } = buka()); f.items = [obat('Obat Racikan', { is_compound: true, compound_details: 'A mg No. V\nB mg No. VI' })]; b = jumlahRx();
f.saveRecord(true); for (let i = 0; i < 40 && !f.saved; i++) await new Promise(r => setTimeout(r, 50));
const idDraf = f.rmBaru.id;
ok('Kirim Nanti: tidak menjadi resep apa pun, bertanda belum dikirim', jumlahRx() === b && !f.rxTerkirim && f.rxDraf.success && doctorEMR({ patientId: 'p_1' }).includes('data-draf-resep') && doctorPrescriptions().includes('Belum Dikirim'));
e = sunting(idDraf); await e.f.bukaDraf();
ok('Edit Rekam Medis membuka obat yang belum dikirim', e.f.rxBuka && e.f.items[0].compound_details.includes('B mg'));
await simpanEdit(e.f);
ok('sesudah dikirim, drafnya hilang', jumlahRx() === b + 1 && !store.getRxDraft(idDraf));

// Server: draf tidak pernah masuk ke tabel resep; tabelnya belum ada = lokal.
CONFIG.DEMO_MODE = false;
let tabelAda = false; const kiriman = []; let baris = [];
global.fetch = async (url, o = {}) => {
  const j = (s, x) => ({ ok: s < 300, status: s, json: async () => x });
  if (o.method && o.method !== 'GET') kiriman.push([o.method, url]);
  if (!url.includes('/prescription_drafts')) return j(200, []);
  if (!tabelAda) return j(404, { message: 'tidak ada' });
  if (o.method === 'POST') { baris = JSON.parse(o.body).map(x => ({ id: 'srv1', ...x })); return j(201, baris); }
  if (o.method === 'DELETE') { baris = []; return j(200, []); }
  return j(200, baris);
};
store.data.medical_records.push({ id: 'rm-uuid', patient_id: 'p_1', doctor_id: 'd_1' });
let d = await store.saveRxDraft('rm-uuid', { items: [obat('Cetirizine')], notes: '' });
ok('tabel draf belum dipasang: tetap ada di perangkat ini dan diberi tahu', d.lokal && store.getRxDraft('rm-uuid').lokal);
tabelAda = true;
await store.loadRxDrafts();
ok('begitu tabelnya ada, draf lokal menyusul ke server', baris.length === 1 && !store.getRxDraft('rm-uuid').lokal);
ok('draf tidak pernah dikirim ke tabel resep atau notifikasi', kiriman.length > 0 && kiriman.every(k => k[1].includes('/prescription_drafts')));
baris = [];
await store.loadRxDrafts();
ok('draf yang dihapus dari perangkat lain ikut hilang di sini', !store.getRxDraft('rm-uuid'));

console.log('\n' + (fails ? `❌ ${fails} gagal` : '✅ semua lolos'));
process.exit(fails ? 1 : 0);
