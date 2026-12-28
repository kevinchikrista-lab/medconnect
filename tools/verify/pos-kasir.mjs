// POS Kasir (#/poscashier) — hitungan keranjang, pembayaran, laporan harian,
// neraca/laba rugi, hak akses per peran, dan halaman yang benar-benar dirender.
// Perhitungan uang yang SESUNGGUHNYA ada di server (supabase-pos.sql); di sini
// dipastikan tampilan kasir memakai rumus yang sama.

import { readFileSync } from 'fs';

function mk(){const m=new Map();return{getItem:k=>(m.has(k)?m.get(k):null),setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),clear:()=>m.clear()};}
global.localStorage=mk(); global.sessionStorage=mk();
global.fetch=async()=>({ok:false,status:0,json:async()=>({})});
global.window={innerWidth:1400,localStorage,sessionStorage,location:{origin:'https://myprima.id',hash:'#/poscashier',href:'x',pathname:'/'},addEventListener(){},removeEventListener(){},dispatchEvent(){},matchMedia:()=>({matches:false,addListener(){},addEventListener(){}}),alert(){},prompt:()=>'',setTimeout:(f,t)=>setTimeout(f,t),scrollTo(){},__showToast:()=>{},__rerender:()=>{},open:()=>null};
global.document={getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({style:{},appendChild(){},setAttribute(){}}),body:{appendChild(){}},addEventListener(){},images:[],head:{appendChild(){}}};
try{global.navigator={onLine:true};}catch(e){}
global.alert=()=>{}; global.confirm=()=>true;

const { CONFIG } = await import('../../js/config.js');
CONFIG.DEMO_MODE = true;
const pos = await import('../../js/pages/pos.js');
const { thermalHtml, invoiceA5Html } = await import('../../js/pos-print.js');

let fails = 0;
const ok = (n, c) => {
  let r = false, e = '';
  try { r = !!c(); } catch (x) { r = false; e = ' (' + x.message + ')'; }
  if (!r) fails++;
  console.log(`  ${r ? '✅' : '❌'} ${n}${e}`);
  return r;
};

console.log('\n=== (1) KERANJANG & PEMBAYARAN ===');
const cart = [
  { qty: 1, price: 450000, discount: 0 },
  { qty: 2, price: 5000, discount: 1000 },
  { qty: 1, price: 10000, discount: 99999 },  // diskon melebihi baris -> dibatasi
];
const t = pos.calcCart(cart, 5000);
ok('gross = 470.000', () => t.gross === 470000);
ok('diskon baris dibatasi sebesar barisnya (1.000 + 10.000)', () => t.lineDisc === 11000);
ok('total = 470.000 - 11.000 - 5.000 = 454.000', () => t.total === 454000);
ok('diskon nota tidak bisa membuat total minus', () => pos.calcCart([{ qty: 1, price: 1000 }], 5000).total === 0);

ok('tunai lebih -> kembalian', () => { const p = pos.calcPayment(454000, [{ method: 'tunai', amount: 500000 }]); return !p.error && p.change === 46000; });
ok('kurang bayar ditolak', () => /kurang/.test(pos.calcPayment(454000, [{ method: 'tunai', amount: 400000 }]).error));
ok('QRIS melebihi total ditolak (kembalian hanya dari tunai)', () => /tunai/i.test(pos.calcPayment(100000, [{ method: 'qris', amount: 150000 }]).error));
ok('split BPJS + tunai pas diterima', () => { const p = pos.calcPayment(87000, [{ method: 'bpjs', amount: 75000 }, { method: 'tunai', amount: 12000 }]); return !p.error && p.change === 0; });

console.log('\n=== (2) LAPORAN HARIAN ===');
const sales = [
  { status: 'paid', gross: 470000, discount: 0, total: 470000, change_amount: 30000, receivable: 0, cashier_name: 'Ani',
    pos_payments: [{ method: 'tunai', amount: 500000 }],
    pos_sale_items: [
      { kind: 'vaksin', name: 'Menivax', qty: 1, price: 450000, base_price: 300000, with_service: true, line_total: 450000 },
      { kind: 'obat', name: 'PCT', qty: 2, price: 5000, base_price: 5000, line_total: 10000 },
      { kind: 'admin', name: 'Admin', qty: 1, price: 10000, base_price: 10000, line_total: 10000 }] },
  { status: 'paid', gross: 87000, discount: 0, total: 87000, change_amount: 0, receivable: 75000, cashier_name: 'Ani',
    pos_payments: [{ method: 'bpjs', amount: 75000 }, { method: 'tunai', amount: 12000 }],
    pos_sale_items: [{ kind: 'jasa_dokter', name: 'Konsul', qty: 1, price: 75000, base_price: 75000, line_total: 75000 }, { kind: 'obat', name: 'Amox', qty: 1, price: 12000, base_price: 12000, line_total: 12000 }] },
  { status: 'void', gross: 50000, discount: 0, total: 50000, change_amount: 0, cashier_name: 'Ani', pos_payments: [{ method: 'qris', amount: 50000 }], pos_sale_items: [] },
];
const entries = [
  { kind: 'expense', method: 'tunai', amount: 25000, account: '6105' },
  { kind: 'purchase', method: 'modal', amount: 2000000 },   // stok awal: bukan uang
  { kind: 'deposit', method: 'tunai', amount: 100000 },
];
const d = pos.summarizeDay(sales, entries);
ok('transaksi batal tidak dihitung', () => d.count === 2 && d.voidCount === 1 && d.total === 557000);
ok('tunai bersih = 500.000 - 30.000 + 12.000', () => d.byMethod.find(m => m.method === 'tunai').amount === 482000);
ok('laci = 482.000 - 25.000 - 100.000 (stok awal dari modal tidak ikut)', () => d.cashIn - d.cashOut - d.deposit === 357000);
ok('bagian tindakan vaksin masuk kategori Tindakan (150.000), vaksinnya 300.000', () =>
  d.byKind.find(k => k.kind === 'tindakan').amount === 150000 && d.byKind.find(k => k.kind === 'vaksin').amount === 300000);

console.log('\n=== (3) NERACA & LABA RUGI ===');
const pl = [
  { code: '4101', type: 'revenue', amount: 22000 }, { code: '4102', type: 'revenue', amount: 300000 },
  { code: '4103', type: 'revenue', amount: 225000 }, { code: '4901', type: 'contra_revenue', amount: 0 },
  { code: '5101', type: 'cogs', amount: 213000 }, { code: '6105', type: 'expense', amount: 25000 },
];
const bs = [
  { code: '1101', type: 'asset', balance: 357000 }, { code: '1201', type: 'asset', balance: 75000 },
  { code: '1301', type: 'asset', balance: 2367000 }, { code: '2101', type: 'liability', balance: 0 },
  { code: '3101', type: 'equity', balance: 2580000 }, { code: '3301', type: 'equity', balance: -100000 },
  { code: '4104', type: 'revenue', balance: 10000 },
  { code: '4101', type: 'revenue', balance: 22000 }, { code: '4102', type: 'revenue', balance: 300000 }, { code: '4103', type: 'revenue', balance: 225000 },
  { code: '5101', type: 'cogs', balance: 213000 }, { code: '6105', type: 'expense', balance: 25000 },
];
const f = pos.buildFinance(pl, bs);
ok('laba bersih = 547.000 - 213.000 - 25.000 = 309.000', () => f.pl.netIncome === 309000);
ok('prive mengurangi ekuitas dan neraca seimbang', () => f.bs.totalEquity === 2580000 - 100000 + 319000 && f.bs.balanced);
ok('neraca yang tidak seimbang terdeteksi', () => !pos.buildFinance(pl, bs.map(r => r.code === '1101' ? { ...r, balance: 1 } : r)).bs.balanced);

const { buildCashflow } = await import('../../js/pages/pos-keuangan.js');
const cf = { awal: { tunai: 100, bank: 200 }, akhir: { tunai: 50, bank: 550 }, rows: [{ section: 'operasi', label: 'Penerimaan dari pasien', amount: 400 }, { section: 'operasi', label: 'Beban Sewa', amount: -150 }, { section: 'pendanaan', label: 'Setoran modal', amount: 50 }], bulan: [{ month: '2026-12', omzet: 1, laba: 1, masuk: 1, keluar: 1, saldo: 600 }] };
ok('arus kas: awal 300 + 300 = 600', () => { const c = buildCashflow(cf); return c.awal === 300 && c.net === 300 && c.akhir === 600 && c.cocok && c.sections[0].total === 250 && c.bulan[0].label === 'Des 2026'; });
ok('arus kas yang tidak menutup terdeteksi', () => !buildCashflow({ ...cf, akhir: { tunai: 0, bank: 0 } }).cocok);
const lac = pos.summarizeDay([], [{ kind: 'asset', method: 'tunai', amount: 100 }, { kind: 'loan', method: 'tunai', amount: 500 }, { kind: 'loan_pay', method: 'tunai', amount: 50 }, { kind: 'expense', method: 'tunai', amount: 999, voided_at: 'x' }]);
ok('laci: alat dan cicilan keluar, pinjaman masuk, yang batal tidak ikut', () => lac.cashIn === 500 && lac.cashOut === 150 && lac.expenses.length === 0);

console.log('\n=== (4) HAK AKSES ===');
ok('kasir masuk POS, apotek tidak', () => pos.posRole({ role: 'kasir' }) === 'cashier' && pos.canOpenPos({ role: 'pharmacy' }) === false);
ok('superadmin = manajemen, owner = owner', () => pos.posRole({ role: 'superadmin' }) === 'manager' && pos.posRole({ role: 'owner' }) === 'owner');
ok('dokter & pasien tidak bisa membuka POS', () => !pos.canOpenPos({ role: 'doctor' }) && !pos.canOpenPos({ role: 'patient' }));

console.log('\n=== (5) HALAMAN & CETAKAN ===');
sessionStorage.setItem('medconnect_user', JSON.stringify({ id: 'u1', role: 'kasir', email: 'k@x', full_name: 'Kasir' }));
const html = pos.posPage();
ok('halaman memakai posApp()', () => html.includes('x-data="posApp()"'));
ok('menu Neraca hanya tampil untuk Owner (x-show)', () => /x-show="isOwner"[^>]*>[\s\S]{0,400}Neraca/.test(html));
ok('window.posApp terdaftar', () => typeof window.posApp === 'function');
const app = window.posApp();
ok('kasir: bukan manajemen, bukan owner', () => app.isManager === false && app.isOwner === false);
ok('kasir tidak ditawari pembelian stok / modal / alat / pinjaman', () => !app.cashKinds().some(k => ['purchase', 'capital', 'withdraw', 'asset', 'loan', 'loan_pay'].includes(k.key)));
ok('diskon ketikan kasir diabaikan, harga tampil saja', () => { app.cart = [{ item_id: 'a', qty: 2, price: 650000, discount: 99999 }]; app.saleDiscount = 5000; return app.totals().total === 1300000; });
ok('diskon dari daftar Owner dihitung per satuan', () => { app.discounts = [{ id: 'd1', name: 'Travel', item_id: 'a', amount: 150000, active: true }, { id: 'd2', name: 'Nota', item_id: null, amount: 1000, active: true }, { id: 'd3', item_id: 'a', amount: 1, active: false }];
  app.cart[0].discount_id = 'd1'; app.saleDiscountId = 'd2'; return app.totals().total === 999000 && app.discountsFor('a').length === 1 && app.discountsFor(null).length === 1; });
ok('kasir bisa mengajukan pembatalan sekali saja', () => app.canVoid({ status: 'paid' }) && !app.canVoid({ status: 'paid', void_req_at: 'x' }) && !app.canVoid({ status: 'void' }));
sessionStorage.setItem('medconnect_user', JSON.stringify({ id: 'u3', role: 'owner' }));
const own = window.posApp();
ok('Owner boleh memberi diskon bebas dan memutus pengajuan', () => { own.cart = [{ item_id: 'a', qty: 1, price: 10000, discount: 1000 }]; own.saleDiscount = 500; return own.totals().total === 8500 && own.canVoid({ status: 'paid', void_req_at: 'x' }); });
sessionStorage.setItem('medconnect_user', JSON.stringify({ id: 'u2', role: 'doctor' }));
ok('dokter mendapat halaman "tidak tersedia"', () => pos.posPage().includes('tidak tersedia'));

const sale = { ...sales[0], sale_no: 'INV-261221-0001', created_at: '2026-12-21T03:00:00Z', customer_name: '<b>Siti</b>' };
const th = thermalHtml(sale, { width: '58' });
ok('struk 58 mm memakai @page 58mm', () => th.includes('size: 58mm auto'));
ok('nama pasien di-escape di struk', () => th.includes('&lt;b&gt;Siti') && !th.includes('<b>Siti'));
ok('invoice memakai @page A5', () => invoiceA5Html(sale).includes('size: A5'));

console.log('\n=== (6) TERSAMBUNG KE APLIKASI ===');
const appJs = readFileSync(new URL('../../js/app.js', import.meta.url), 'utf8');
ok('rute /poscashier terdaftar', () => appJs.includes("router.add('/poscashier'"));
ok('akun kasir diarahkan ke berandanya, yang memuat POS dan Buat Surat Sehat', () => appJs.includes("kasir: '#/staf'"));
ok('myprima.id/poscashier meneruskan ke rute POS', () => readFileSync(new URL('../../poscashier/index.html', import.meta.url), 'utf8').includes('#/poscashier'));
const sql = readFileSync(new URL('../../supabase-pos.sql', import.meta.url), 'utf8');
ok('SQL menambah peran kasir', () => /CHECK \(role IN \([^)]*'kasir'/.test(sql));
const sqlP = readFileSync(new URL('../../supabase-pos-persetujuan.sql', import.meta.url), 'utf8');
ok('SQL: pembatalan hanya Owner, diskon hanya dari daftar', () => /FUNCTION public\.pos_void_sale[\s\S]{0,260}IF NOT public\.is_pos_owner\(\)/.test(sqlP) && sqlP.includes('Diskon hanya bisa dipilih dari daftar'));
ok('SQL memagari perubahan peran oleh non-manajemen', () => sql.includes('trg_guard_profile_role'));

console.log(fails ? `\n❌ ${fails} pemeriksaan gagal` : '\n✅ Semua pemeriksaan POS lulus');
process.exit(fails ? 1 : 0);
