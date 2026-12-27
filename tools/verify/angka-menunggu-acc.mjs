// Angka "Menunggu ACC" di menu harus selalu sama dengan isi halamannya.
// Fungsi dan halaman yang sungguhan dijalankan; server ditiru lewat fetch.
function mk(){const m=new Map();return{getItem:k=>(m.has(k)?m.get(k):null),setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),clear:()=>m.clear()};}
global.localStorage=mk(); global.sessionStorage=mk();
let server = [], mati = false;
global.fetch = async (url) => mati ? { ok: false, status: 500, json: async () => ({}) }
  : { ok: true, status: 200, json: async () => (String(url).includes('/certificates') ? JSON.parse(JSON.stringify(server)) : []) };
const lencana = { textContent: '', style: {} };
global.window={innerWidth:400,localStorage,sessionStorage,location:{origin:'https://myprima.id',hash:'',href:'x',pathname:'/'},addEventListener(){},removeEventListener(){},dispatchEvent(){},matchMedia:()=>({matches:false,addListener(){},addEventListener(){}}),setTimeout,scrollTo(){}};
global.document={getElementById:()=>null,querySelector:()=>null,querySelectorAll:q=>q==='[data-acc-count]'?[lencana]:[],createElement:()=>({style:{},appendChild(){},setAttribute(){}}),body:{appendChild(){}},addEventListener(){},images:[],head:{appendChild(){}}};

const { CONFIG } = await import('../../js/config.js');
CONFIG.DEMO_MODE = true;
const { store } = await import('../../js/store.js');
window.__store = store;
const { doctorSKDApproval } = await import('../../js/pages/doctor.js');
CONFIG.DEMO_MODE = false;
sessionStorage.setItem('medconnect_user', JSON.stringify({ id: 'u_doc1', role: 'owner' }));

let fails = 0;
const ok = (n, c) => { if (!c) fails++; console.log(`  ${c ? '✅' : '❌'} ${n}`); };
const xdata = html => new Function('window', 'return (' + html.match(/x-data="([\s\S]*?)" x-init=/)[1].replace(/&quot;/g, '"') + ')')(window);
const surat = (id, status, no = id) => ({ id, cert_type: 'skd', perihal: 'SAKIT', cert_number: no, patient_id: 'p_1', patient_name: 'Budi', issued_at: '2026-12-10T03:00:00Z', details: { approval: { status, doctor_id: 'd_1' } } });
const buka = async (lokal, diServer) => {
  store.data.certificates = lokal; server = diServer;
  const html = doctorSKDApproval(); const f = xdata(html); await f.load();
  return { html, f };
};
store.data.prescriptions = []; store.data.vaccinations = [];
const span = html => html.match(/<span data-acc-count[^>]*>\d*<\/span>/)[0];

let { html, f } = await buka([surat('a', 'pending')], [surat('a', 'approved')]);
ok('salinan lama: menu semula 1', span(html).includes('>1<') && !span(html).includes('display:none'));
ok('sesudah halaman dibuka: daftar kosong dan angkanya hilang', f.totalMenunggu === 0 && lencana.style.display === 'none');
ok('digambar ulang pun tetap tersembunyi', span(doctorSKDApproval()).includes('display:none'));

({ html, f } = await buka([surat('id_x', 'pending', 'TAK-SAMPAI')], []));
ok('surat yang tidak pernah sampai ke server tidak dihitung', span(html).includes('display:none') && f.totalMenunggu === 0);
ok('tetapi salinannya tidak dibuang', store.data.certificates.some(c => c.id === 'id_x'));

({ html, f } = await buka([], [surat('b', 'pending'), surat('c', 'pending'), surat('d', 'approved')]));
ok('surat baru di server: daftar 2, angka 2', f.totalMenunggu === 2 && lencana.textContent === '2' && lencana.style.display === '');

mati = true;
({ f } = await buka([surat('e', 'pending')], []));
ok('server tidak terjangkau: daftar dan angka tetap sama', f.totalMenunggu === 1 && lencana.textContent === '1');

console.log(fails ? `\n${fails} GAGAL` : '\nSemua lolos'); process.exit(fails ? 1 : 0);
