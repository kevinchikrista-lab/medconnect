// Foto resep dulu, dicocokkan belakangan: antreannya per akun, dibaca satu per
// satu, dan hilang hanya sesudah resepnya terkirim.
function mk(){const m=new Map();return{getItem:k=>(m.has(k)?m.get(k):null),setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),clear:()=>m.clear()};}
global.localStorage=mk(); global.sessionStorage=mk();
global.fetch=async()=>({ok:false,status:0,json:async()=>({})});
global.window={innerWidth:1400,localStorage,sessionStorage,location:{origin:'https://myprima.id',hash:'',href:'x',pathname:'/'},addEventListener(){},removeEventListener(){},dispatchEvent(){},matchMedia:()=>({matches:false,addListener(){},addEventListener(){}}),scrollTo(){}};
global.document={getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({style:{},appendChild(){},setAttribute(){}}),body:{appendChild(){}},addEventListener(){},images:[],head:{appendChild(){}}};
const { CONFIG } = await import('../../js/config.js');
CONFIG.DEMO_MODE = true;
const { store } = await import('../../js/store.js');
window.__store = store;
sessionStorage.setItem('medconnect_user', JSON.stringify({ id: 'u_doc1', role: 'doctor' }));
await import('../../js/rekam-suara.js');
const { doctorResepCepat, doctorDashboard, doctorRmDebt } = await import('../../js/pages/doctor.js');
const { antreanFoto, gantiUntukUji } = await import('../../js/antrean-foto.js');

let fails = 0;
const ok = (n, c) => { if (!c) fails++; console.log(`  ${c ? '✅' : '❌'} ${n}`); };
const xdata = html => new Function('window', 'confirm', 'return (' + html.match(/x-data="([\s\S]*?)" (?:x-init|class)=/)[1].replace(/&quot;/g, '"') + ')')(window, () => true);
const tunggu = () => new Promise(r => setTimeout(r, 30));
const P = 'p_1', nama = store.getPatient(P).full_name;
const simpananUji = m => ({ semua: async () => [...m.values()], taruh: async x => { m.set(x.id, structuredClone(x)); }, buang: async id => { m.delete(id); }, ubah: async (id, x) => { if (!m.has(id)) return false; m.set(id, structuredClone({ ...m.get(id), ...x })); return true; } });
const isi = new Map();
let serentak = 0, puncak = 0, gagal = false;
gantiUntukUji({
  simpanan: simpananUji(isi),
  penyiap: async f => (f === 'rusak' ? { error: 'Foto ini tidak bisa dibuka.' } : { dataUrl: 'data:' + f }),
  pembaca: async () => { puncak = Math.max(puncak, ++serentak); await new Promise(r => setTimeout(r, 5)); serentak--; return gagal ? { error: 'tidak ada sinyal' } : { nama: 'Tn. ' + nama + ', 40 th', catatan: '', obat: [{ drug_name: 'Cetirizine', dosage: '10 mg', quantity: '10', unit: 'Tablet', frequency: '1 x 1', dipilih: true }, { drug_name: 'Ragu', dipilih: false }] }; },
});

const galat = await antreanFoto.tambah(['a', 'b', 'rusak']);
await antreanFoto.bacaSemua();
let d = await antreanFoto.daftar();
ok('dua foto tersimpan dan terbaca satu per satu, yang rusak dilaporkan', d.length === 2 && d.every(f => f.hasil) && puncak === 1 && galat.includes('tidak bisa dibuka'));
sessionStorage.setItem('medconnect_user', JSON.stringify({ id: 'u_lain', role: 'doctor' }));
ok('akun lain di perangkat yang sama tidak melihatnya', !(await antreanFoto.daftar()).length && !(await antreanFoto.ambil(d[0].id)));
sessionStorage.setItem('medconnect_user', JSON.stringify({ id: 'u_doc1', role: 'doctor' }));

gagal = true; await antreanFoto.tambah(['c']); await antreanFoto.bacaSemua();
const c = (await antreanFoto.daftar())[2];
ok('gagal dibaca: fotonya tetap ada', c.galat === 'tidak ada sinyal' && !c.hasil);
gagal = false; await antreanFoto.bacaUlang(c.id);
ok('bisa dibaca ulang', !!(await antreanFoto.ambil(c.id)).hasil);

const pr = window.__prResep(store.getDoctorByUserId('u_doc1').id, true); await pr.muat();
const rxLepas = store.rmDebtsForDoctor(store.getDoctorByUserId('u_doc1').id).filter(h => h.kind === 'rx').length;
ok('dashboard dan Kewajiban RM mengingatkan foto dan resep yang belum digabung', pr.foto === 3 && pr.resep === rxLepas && antreanFoto.jumlah() === 3 && doctorDashboard().includes('data-pr-resep') && doctorRmDebt().includes('data-pr-resep'));

const pilih = xdata(doctorResepCepat()); await pilih.muatFoto();
ok('nama bersapaan dan berumur menemukan pasiennya', pilih.usul(pilih.foto[0]).some(p => p.id === P));
ok('nama kosong tidak menebak pasien', !window.__usulPasienFoto('').length && !window.__usulPasienFoto('Ny.').length);
pilih.mulaiCocok(pilih.foto[0]);
ok('pasien yang dipilih membawa fotonya', pilih.href(P, pilih.cocok) === '#/doctor/resep-cepat/' + P + '/foto/' + d[0].id);

store.data.medical_records = store.data.medical_records.filter(r => r.patient_id !== P);
const dok = store.getDoctorByUserId('u_doc1').id;
const kemarin = new Date(Date.now() - 864e5);
store.data.medical_records.push({ id: 'mr_kemarin', patient_id: P, doctor_id: dok, visit_date: kemarin.toLocaleDateString('en-CA'), diagnosis: 'ISPA' });
isi.get(d[0].id).dibuat = kemarin.getTime();
const buka = async fotoId => { const f = xdata(doctorResepCepat({ patientId: P, fotoId })); await f.mulai(); await tunggu(); return f; };
let f = await buka(d[0].id);
ok('formulir langsung menampilkan hasil baca dengan centangnya', f.fotoOpen && f.fotoObat.length === 2 && !f.fotoNamaBeda && f.fotoObat[0].dipilih && !f.fotoObat[1].dipilih);
ok('foto kemarin memilih rekam medis kemarin', f.rmId === 'mr_kemarin');
f.pakaiFoto(); f.rxTarget = 'luar';
ok('hanya yang dicentang yang masuk', f.items.length === 1 && f.items[0].drug_name === 'Cetirizine');
const asli = store.createPrescription;
store.createPrescription = async () => ({ success: false, error: 'server sibuk' });
await f.kirim();
ok('gagal terkirim: fotonya tidak hilang', isi.has(d[0].id));
store.createPrescription = asli;
f = await buka(d[0].id);
ok('dibuka lagi: obat dari draf, foto tidak menawarkan obat yang sama dua kali', f.adaDraf && f.items.length === 1 && !f.fotoOpen && !!f.fotoAsal);
f.rxTarget = 'luar'; await f.kirim(); await tunggu();
ok('terkirim dan tergabung: fotonya keluar dari antrean, yang lain tetap', f.terkirim.record_id === 'mr_kemarin' && !isi.has(d[0].id) && isi.size === 2);
ok('foto yang sudah tidak ada: formulir tetap bisa dipakai', !(await buka(d[0].id)).fotoOpen);

// Dua perangkat, satu server
const srv = new Map(), hp = new Map(), web = new Map(); let putus = false, dibaca = 0;
const galatJaringan = { error: 'x', status: 0 };
const server = {
  daftar: async () => (putus ? galatJaringan : { rows: [...srv.values()].map(({ foto, ...x }) => structuredClone(x)) }),
  foto: async id => (putus ? galatJaringan : { rows: srv.has(id) ? [{ foto: srv.get(id).foto }] : [] }),
  kirim: async x => { if (putus) return galatJaringan; if (srv.has(x.id)) return { error: 'duplikat', status: 409 }; srv.set(x.id, structuredClone({ id: x.id, dibuat: new Date(x.dibuat).toISOString(), foto: x.dataUrl, hasil: x.hasil, galat: x.galat })); return { rows: [] }; },
  ubah: async (id, x) => { if (putus) return galatJaringan; if (srv.has(id)) Object.assign(srv.get(id), structuredClone(x)); return { rows: [] }; },
  hapus: async id => { if (putus) return galatJaringan; srv.delete(id); return { rows: [] }; },
};
const pakai = m => gantiUntukUji({ simpanan: simpananUji(m), server, penyiap: async x => ({ dataUrl: 'data:' + x }), pembaca: async () => { dibaca++; return { nama: 'Contoh', catatan: '', obat: [] }; } });
const samakan = async () => { await antreanFoto.sinkron(); await tunggu(); await antreanFoto.sinkron(); };
hp.set('fotolama1', { id: 'fotolama1', akun: 'u_doc1', dibuat: Date.now() - 1000, dataUrl: 'data:lama', hasil: { nama: 'Lama', obat: [] }, galat: '' });
pakai(hp); putus = true; await antreanFoto.tambah(['baru']); await tunggu();
ok('tanpa sinyal: foto tetap ada di HP dan ditandai belum terkirim', (await antreanFoto.daftar()).length === 2 && (await antreanFoto.daftar()).every(x => !x.diServer) && !srv.size);
putus = false; await samakan();
ok('sinyal kembali: foto lama dan baru terkirim beserta hasil bacanya', srv.size === 2 && [...srv.values()].every(x => x.hasil));
const nBaca = dibaca;
pakai(web); await samakan();
let dw = await antreanFoto.daftar();
ok('muncul di web dengan gambarnya, tanpa dibaca ulang dan tanpa ditinggal di perangkat itu', dw.length === 2 && dw[0].dataUrl === 'data:lama' && dw[0].hasil.nama === 'Lama' && dibaca === nBaca && !web.size && antreanFoto.jumlah() === 2);
sessionStorage.setItem('medconnect_user', JSON.stringify({ id: 'u_lain', role: 'doctor' }));
ok('berganti akun: foto akun sebelumnya langsung tidak terlihat', !(await antreanFoto.daftar()).length);
sessionStorage.setItem('medconnect_user', JSON.stringify({ id: 'u_doc1', role: 'doctor' })); await samakan();
putus = true; await antreanFoto.hapus('fotolama1'); await tunggu();
ok('dihapus tanpa sinyal: hilang dari layar, belum dari server', (await antreanFoto.daftar()).length === 1 && srv.size === 2);
putus = false; await samakan();
ok('sinyal kembali: terhapus dari server dan tidak muncul lagi', !srv.has('fotolama1') && (await antreanFoto.daftar()).length === 1 && !web.size);
pakai(hp); await samakan();
ok('HP ikut membuang yang sudah dipakai di web', (await antreanFoto.daftar()).length === 1 && hp.size === 1);
server.daftar = async () => ({ error: 'tidak ada', status: 404 }); server.kirim = async () => ({ error: 'tidak ada', status: 404 });
await antreanFoto.tambah(['c']); await samakan();
ok('tabel belum dipasang: foto di HP tidak hilang', (await antreanFoto.daftar()).length === 2);

console.log('\n' + (fails ? `❌ ${fails} gagal` : '✅ semua lolos'));
process.exit(fails ? 1 : 0);
