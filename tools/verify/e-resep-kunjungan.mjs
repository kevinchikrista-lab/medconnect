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
{
  // Menekan Simpan selagi ada yang kosong: ditolak, ditandai, dan dilompati ke sana.
  const { f } = buka(), lompat = []; f.$nextTick = fn => fn(); window.__keKolom = s => lompat.push(s);
  f.items = [window.__obatKosong(), obat('', { dosage: '5 mg' })]; f.form.location = 'Home Care'; f.form.location_detail = ' ';
  ok('belum ditekan: tidak ada yang merah', !f.kolomMerah('alamat Home Care') && !f.obatMerah(f.items[1], 'drug_name'));
  ok('Simpan ditolak dan kolom kosongnya merah', f.belumLengkap() && f.kolomMerah('alamat Home Care') && !f.kolomMerah('anamnesis') && lompat[0] === '.kolom-kurang');
  ok('baris obat kosong yang tidak dipakai tidak ikut merah', f.obatMerah(f.items[1], 'drug_name') && !f.obatMerah(f.items[0], 'drug_name'));
  f.form.location_detail = 'Jl. A'; f.items = [];
  ok('begitu diisi merahnya hilang dan bisa disimpan', !f.kolomMerah('alamat Home Care') && !f.belumLengkap());
  f.suara = { status: 'jeda' };
  ok('rekaman belum selesai: ditolak dengan alasannya', f.belumLengkap() && f.rekamanMenahan && lompat.at(-1) === '[data-rekaman-menahan]');
  const h = doctorEMRNew({ patientId: 'p_1' });
  ok('tombol simpan atas dan bawah memeriksa dulu', (h.match(/data-simpan @click="belumLengkap\(\)/g) || []).length === 2 && !/data-simpan[^>]*kurang\.length/.test(h));
}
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
ok('kunjungan yang sudah beresep: isiannya tertutup, resepnya terlihat', !e.f.rxBuka && e.html.includes('data-resep-ada') && e.html.includes('Cetirizine') && e.html.includes('Ubah atau Foto Resep') && e.html.includes('Terapi Farmakologis'));
e.f.items = [obat('Sisa')]; e.f.form.anamnesis = 'Pilek 2 hari';
await simpanEdit(e.f);
ok('disimpan ulang: resep tidak terkirim lagi, rekam medisnya berubah', jumlahRx() === b + 1 && store.data.medical_records.find(r => r.id === rmId).anamnesis === 'Pilek 2 hari');
const rxE = store.getPrescriptionsByRecord(rmId)[0];
rxE.status = 'completed';
ok('resep yang sudah selesai tidak bisa diubah', !sunting(rmId).html.includes('>Ubah atau Foto Resep</button>') && sunting(rmId).html.includes('sudah diproses'));
rxE.status = 'cancelled';
ok('resep yang dibatalkan: isian resep baru terbuka', sunting(rmId).f.rxBuka);
rxE.status = 'sent';
ok('Edit E-Resep punya Foto Resep', doctorPrescriptionEdit({ rxId: rxE.id }).includes('Foto Resep'));

// Status resep
({ f } = buka()); f.items = [obat('Cetirizine')];
ok('ada obat: tujuan belum terpilih, tombol kirim terkunci sampai dipilih', f.rxTarget === '' && /data-kirim @click="[^"]*" :disabled="saving \|\| !rxTarget/.test(html));
ok('tidak ada pilihan menunda pengiriman', !/Kirim Nanti/.test(html + doctorPrescriptionNew({ recordId: 'mr_1' }) + e.html));
const { id: kosongId } = await store.createRecord({ patient_id: 'p_5', doctor_id: rx.doctor_id, anamnesis: 'Kontrol', diagnosis: 'Z00 - Kontrol', location: 'Klinik Utama Prima' });
ok('tanpa obat: status tidak ada resep', doctorEMR({ patientId: 'p_5' }).includes('Status resep: tidak ada resep'));
await store.createPrescription({ record_id: kosongId, doctor_id: rx.doctor_id, patient_id: 'p_5', rx_target: 'luar' }, [obat('Cetirizine')]);
ok('resep luar disebut resep luar di rekam medis', doctorEMR({ patientId: 'p_5' }).includes('Resep luar, ditebus pasien sendiri'));
store.saveRxDraft(kosongId, { items: [obat('Loratadine')], notes: '' });
ok('yang gagal terkirim tampil sebagai belum selesai', doctorEMR({ patientId: 'p_5' }).includes('Resep belum selesai') && doctorPrescriptions().includes('Resep Belum Selesai'));
store.deleteRxDraft(kosongId);

console.log('\n' + (fails ? `❌ ${fails} gagal` : '✅ semua lolos'));
process.exit(fails ? 1 : 0);
