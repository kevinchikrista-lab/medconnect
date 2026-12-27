// Hapus kewajiban RM: owner menghapus, yang lain mengusulkan. x-data halamannya
// dijalankan sungguhan; servernya ditiru. Aturan servernya diuji di rm-hapus.sql.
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
const { adminRmDebt } = await import('../../js/pages/admin.js');
CONFIG.DEMO_MODE = false;

let fails = 0;
const ok = (n, c) => { if (!c) fails++; console.log(`  ${c ? '✅' : '❌'} ${n}`); };
const xdata = html => new Function('window', 'return (' + html.match(/x-data="([\s\S]*?)" x-init=/)[1].replace(/&quot;/g, '"') + ')')(window);
const masuk = (id, role) => sessionStorage.setItem('medconnect_user', JSON.stringify({ id, role }));
const rx = (id, dok) => ({ id, rx_number: id, patient_id: 'p_1', doctor_id: dok, status: 'completed', created_at: '2026-12-01T03:00:00Z' });
store.data.prescriptions = [rx('rx_a', 'd_1'), rx('rx_b', 'd_2')];
store.data.prescription_items = [{ id: 'i1', prescription_id: 'rx_a', drug_name: 'X' }, { id: 'i2', prescription_id: 'rx_b', drug_name: 'Y' }];
store.data.certificates = [{ id: 'c1', cert_type: 'resep', details: { rx_id: 'rx_b' } },
  { id: 's1', cert_type: 'skd', patient_id: 'p_1', patient_name: 'Budi', doctor_name: 'x', details: { approval: { status: 'approved', doctor_id: 'd_1' } }, issued_at: '2026-12-02T03:00:00Z' }];
let daftar = [], panggilan = [], jawab = { ok: true };
supabase.rpc = async (fn, p) => { if (fn === 'rm_hapus_daftar') return daftar; panggilan.push([fn, p]); return jawab; };

masuk('u_doc2', 'doctor');
let html = doctorRmDebt(), f = xdata(html);
ok('dokter lain: tidak ada kotak keputusan, tombolnya mengusulkan', !html.includes('data-usulan') && f.pemilik === false && f.hutang.length === 1);
f.bukaHapus(f.hutang[0]); await f.kirimHapus();
ok('usul tanpa alasan tidak terkirim', panggilan.length === 0);
f.alasan = 'ganda';
daftar = [{ kind: 'rx', id: 'rx_b', status: 'usul', alasan: 'ganda', oleh: 'dr. Sarah', pasien: 'Budi', judul: 'Resep rx_b', dokter: 'dr. Sarah', tanggal: '2026-12-01', status_resep: 'completed' }];
await f.kirimHapus();
ok('usulan terkirim, resepnya tetap ada', panggilan[0][0] === 'rm_hapus_usul' && panggilan[0][1].p_alasan === 'ganda' && f.dlg === null && f.hutang[0].hapus.status === 'usul' && store.data.prescriptions.length === 2);

masuk('m1', 'manager');
html = adminRmDebt(); f = xdata(html);
ok('admin: semua dokter terlihat, hanya mengusulkan', f.hutang.length === 3 && !f.pemilik && !html.includes('data-usulan') && store.canOpenAdminPath({ role: 'manager' }, '/admin/rm-debt'));

masuk('u_doc1', 'owner');
html = doctorRmDebt(); f = xdata(html);
ok('owner: usulan dokter lain muncul dan dihitung di menu', html.includes('data-usulan') && f.usulan.length === 1 && f.usulan[0].patient_name === 'Budi' && store.rmDebtCount('d_1') === 3);
f.bukaHapus(f.usulan[0]);
ok('peringatan resep yang sudah dilayani apotek', f.sudahDilayani && f.dariUsulan);
jawab = { message: 'Hanya pemilik klinik yang bisa menghapus.', code: 'P0001' };
await f.kirimHapus();
ok('ditolak server: tidak hilang, galatnya tampil', store.data.prescriptions.length === 2 && f.hapusGalat.includes('pemilik') && f.dlg);
jawab = { ok: true }; daftar = [];
await f.kirimHapus();
ok('disetujui: resep, obat, dan catatan cetaknya hilang', panggilan.at(-1)[0] === 'rm_hapus_jalankan' && store.data.prescriptions.length === 1 && store.data.prescription_items.length === 1 && !store.data.certificates.some(c => c.id === 'c1') && f.usulan.length === 0);
f.bukaHapus(f.hutang.find(h => h.kind === 'skd'));
daftar = [{ kind: 'skd', id: 's1', status: 'dihapus', alasan: '' }];
await f.kirimHapus();
ok('surat: keluar dari daftar, suratnya tetap ada', !f.hutang.some(h => h.kind === 'skd') && store.data.certificates.some(c => c.id === 's1'));

console.log('\n' + (fails ? `❌ ${fails} gagal` : '✅ semua lolos'));
process.exit(fails ? 1 : 0);
