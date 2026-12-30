// Hak akses per peran: menu dan rute manager, siapa yang boleh membuka Hak
// Akses, dan perubahan peran yang gagal/berhasil. Pagar di server
// (supabase-role-manager.sql) diuji terpisah di Postgres.

function mk(){const m=new Map();return{getItem:k=>(m.has(k)?m.get(k):null),setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),clear:()=>m.clear()};}
global.localStorage=mk(); global.sessionStorage=mk();
let jawabServer = () => ({ ok: true, status: 200, json: async () => [{ id: 'x' }] });
global.fetch=async(u,o)=>jawabServer(u,o);
global.window={innerWidth:1400,localStorage,sessionStorage,location:{origin:'https://myprima.id',hash:'#/',href:'x',pathname:'/'},addEventListener(){},removeEventListener(){},dispatchEvent(){},matchMedia:()=>({matches:false,addListener(){},addEventListener(){}}),setTimeout,scrollTo(){},__showToast(){},__rerender(){},open:()=>null};
global.document={getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({style:{},appendChild(){},setAttribute(){}}),body:{appendChild(){}},addEventListener(){},images:[],head:{appendChild(){}}};
global.alert=()=>{}; global.confirm=()=>true;

const { CONFIG } = await import('../../js/config.js');
CONFIG.DEMO_MODE = true;
const { store } = await import('../../js/store.js');
const admin = await import('../../js/pages/admin.js');
const hak = await import('../../js/pages/hakakses.js');
const pos = await import('../../js/pages/pos.js');
window.__store = store;

let fails = 0;
const ok = (n, c) => { let r = false, e = ''; try { r = !!c(); } catch (x) { e = ' (' + x.message + ')'; } if (!r) fails++; console.log(`  ${r ? '✅' : '❌'} ${n}${e}`); };
const masuk = u => sessionStorage.setItem('medconnect_user', JSON.stringify(u));

const owner = { id: 'o1', email: CONFIG.HAK_AKSES_EMAILS[0], role: 'owner', is_active: true, full_name: 'Pemilik' };
const ownerLain = { id: 'o2', email: 'lain@x.id', role: 'owner', is_active: true };
const manager = { id: 'm1', email: 'manager@x.id', role: 'manager', is_active: true, full_name: 'Mira Manager' };
const kasir = { id: 'k1', email: 'kasir@x.id', role: 'kasir', is_active: true, full_name: 'Kiki Kasir' };
const sa = store.data.users.find(u => u.role === 'superadmin');
store.data.users.push(owner, manager, kasir);

console.log('\n=== (1) RUTE MANAGER ===');
for (const p of ['/admin/dashboard', '/admin/stock', '/admin/calendar/2026/12', '/admin/umroh', '/admin/tasks', '/admin/notifications', '/admin/patients'])
  ok('boleh ' + p, () => store.canOpenAdminPath(manager, p));
for (const p of ['/admin/users', '/admin/hak-akses', '/admin/patients/p1', '/admin/services', '/admin/satusehat', '/admin/locations', '/admin/stocks'])
  ok('ditolak ' + p, () => !store.canOpenAdminPath(manager, p));
ok('admin membuka semua menu kecuali SATUSEHAT', () => store.canOpenAdminPath(sa, '/admin/services') && store.canOpenAdminPath(sa, '/admin/patients/x') && !store.canOpenAdminPath(sa, '/admin/satusehat'));

console.log('\n=== (2) SIAPA YANG BOLEH MENGATUR AKUN ===');
ok('owner terdaftar boleh', () => store.canManageAccess(owner));
ok('owner lain, superadmin, manager, kasir tidak', () => ![ownerLain, sa, manager, kasir, null].some(u => store.canManageAccess(u)));
ok('email owner dengan peran lain tidak lolos', () => !store.canManageAccess({ ...manager, email: owner.email }));

console.log('\n=== (3) TAMPILAN ===');
masuk(manager);
let h = admin.adminDashboard();
ok('manager tidak melihat Manajemen User, Hak Akses, Layanan', () => !/#\/admin\/(users|hak-akses|services)"/.test(h));
ok('manager melihat Stok, Umroh, POS, Tugas', () => ['#/admin/stock', '#/admin/umroh', '#/poscashier', '#/admin/tasks'].every(x => h.includes(x)));
ok('judul memakai peran Manager', () => h.includes('Dashboard Manager') && !h.includes('User Terbaru'));
ok('daftar pasien tanpa tombol rekam medis', () => !admin.adminPatients().includes('Lihat Rekam Medis'));
masuk(sa);
ok('superadmin tidak melihat Hak Akses', () => !admin.adminDashboard().includes('#/admin/hak-akses'));
admin.adminUsers();
ok('superadmin tidak bisa mengatur akun', () => admin.adminUsersData && window.__bolehAturAkun === false);
masuk(owner);
ok('owner melihat Hak Akses', () => admin.adminDashboard().includes('#/admin/hak-akses'));
admin.adminUsers();
ok('owner bisa mengatur akun', () => window.__bolehAturAkun === true);
ok('manager masuk POS sebagai manajemen', () => pos.posRole(manager) === 'manager' && pos.posRole(kasir) === 'cashier');
ok('manager muncul di daftar penerima tugas', () => store.getStaffList().some(s => s.id === 'm1' && s.role_label === 'Manager'));

ok('Super Admin terakhir boleh ditutup selama ada Owner aktif', () => {
  const semua = store.data.users;
  const bebas = store.isLastSuperadmin(sa.id) === false;
  store.data.users = semua.filter(u => u.role !== 'owner');
  const dijaga = store.isLastSuperadmin(sa.id) === true;
  store.data.users = semua;
  return bebas && dijaga;
});

console.log('\n=== (4) MENGUBAH PERAN ===');
const d = hak.hakAksesData();
ok('pasien tidak ikut terdaftar', () => d.users.length > 0 && !d.users.some(u => u.role === 'patient'));
ok('kasir tidak ditawari peran dokter/apotek (tanpa data dokter)', () => { const p = d.users.find(u => u.id === 'k1').peran.map(x => x.id); return p.includes('manager') && !p.includes('doctor') && !p.includes('pharmacy'); });
CONFIG.DEMO_MODE = false;
await d.ubahPeran(d.users.find(u => u.id === sa.id), 'manager', {});
ok('superadmin -> manager tersimpan', () => !d.gagal && store.data.users.find(u => u.id === sa.id).role === 'manager');
jawabServer = () => ({ ok: false, status: 400, json: async () => ({ message: 'Hanya Owner yang boleh' }) });
const pilih = {};
await d.ubahPeran(d.users.find(u => u.id === 'k1'), 'manager', pilih);
ok('ditolak server -> pesan gagal, data dan pilihan tetap', () => d.gagal && /Hanya Owner/.test(d.pesan) && store.data.users.find(u => u.id === 'k1').role === 'kasir' && pilih.value === 'kasir');
jawabServer = () => { throw new Error('server tidak boleh dipanggil'); };
const r = await store.updateUserAccess('o1', { role: 'manager' });
ok('owner terakhir tidak bisa diturunkan', () => /Minimal/.test(r.error));

console.log(fails ? `\n❌ ${fails} gagal` : '\n✅ Semua pemeriksaan hak akses lolos');
process.exit(fails ? 1 : 0);
