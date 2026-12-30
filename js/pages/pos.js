// ---------------------------------------------------------------------------
// POS KASIR — myprima.id/poscashier (rute #/poscashier).
//
// Satu halaman layar penuh untuk kasir klinik: menjual obat, vaksin,
// tindakan, jasa dokter dan biaya administrasi; menerima tunai, QRIS,
// transfer, debit, BPJS dan asuransi (boleh dipecah); mencetak struk thermal
// atau invoice A5; laporan harian; dan bagi Owner, neraca & laba rugi yang
// disusun otomatis dari jurnal.
//
// Semua angka uang dihitung ULANG di server (fungsi pos_checkout di
// supabase-pos.sql). Perhitungan di sini hanya untuk tampilan, dan sengaja
// memakai rumus yang sama supaya kasir tidak melihat angka yang berbeda dari
// yang tersimpan.
//
// Logika halaman ada di window.posApp() (bukan di dalam atribut x-data),
// jadi bebas memakai tanda kutip apa pun tanpa memotong atribut HTML.
// ---------------------------------------------------------------------------
import { store } from '../store.js';
import { supabase } from '../supabase.js';
import { CONFIG } from '../config.js';
import { waHref } from '../wa.js';
import { METHOD_LABEL, rp, openPrintWindow, printSale, printDaily, printFinance } from '../pos-print.js';
import { bacaAngka } from '../angka.js';
import { tagihanState, tagihanHtml, stokAjuanHtml, tutupKasHtml, sesuaiUangMuka } from './pos-tagihan.js';
import { keuanganState, peringatanHtml, arusKasHtml } from './pos-keuangan.js';

export const POS_KINDS = [
  { key: 'obat', label: 'Obat', icon: 'medication' },
  { key: 'vaksin', label: 'Vaksin', icon: 'vaccines' },
  { key: 'tindakan', label: 'Tindakan', icon: 'healing' },
  { key: 'jasa_dokter', label: 'Jasa Dokter', icon: 'stethoscope' },
  { key: 'admin', label: 'Administrasi', icon: 'receipt_long' },
  { key: 'lainnya', label: 'Lainnya', icon: 'category' },
];
export const POS_METHODS = ['tunai', 'qris', 'transfer', 'debit', 'bpjs', 'asuransi'];
export const POS_EXPENSE_ACCOUNTS = [
  { code: '6101', name: 'Gaji & Honor Staf' },
  { code: '6102', name: 'Jasa Dokter' },
  { code: '6103', name: 'Sewa' },
  { code: '6104', name: 'Listrik, Air & Internet' },
  { code: '6105', name: 'BMHP & Perlengkapan' },
  { code: '6106', name: 'Pemasaran' },
  { code: '6199', name: 'Lain-lain' },
];
// Dibukukan otomatis dari pencairan cashback, jadi tidak bisa dipilih tangan.
const ACCOUNT_NAMES = { ...Object.fromEntries(POS_EXPENSE_ACCOUNTS.map(a => [a.code, a.name])), 6109: 'Cashback Travel' };

// Peran di POS: owner > manager (manager & superadmin) > cashier (kasir).
// Akun apotek tidak masuk POS: hanya menerima resep.
export function posRole(user) {
  if (!user) return null;
  if (user.role === 'owner') return 'owner';
  if (user.role === 'superadmin' || user.role === 'manager') return 'manager';
  if (user.role === 'kasir') return 'cashier';
  return null;
}
export function canOpenPos(user) { return posRole(user) !== null; }

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Rumus yang sama dengan pos_checkout di server.
export function calcCart(cart, saleDiscount) {
  let gross = 0, lineDisc = 0;
  (cart || []).forEach(l => {
    const lg = r2((Number(l.qty) || 0) * (Number(l.price) || 0));
    gross += lg;
    lineDisc += Math.min(Math.max(Number(l.discount) || 0, 0), lg);
  });
  gross = r2(gross); lineDisc = r2(lineDisc);
  const saleDisc = Math.min(Math.max(Number(saleDiscount) || 0, 0), r2(gross - lineDisc));
  return { gross, lineDisc, saleDisc, total: r2(gross - lineDisc - saleDisc) };
}
export function calcPayment(total, payments) {
  let paid = 0, cash = 0;
  (payments || []).forEach(p => {
    const a = r2(p.amount);
    if (a <= 0) return;
    paid += a;
    if (p.method === 'tunai') cash += a;
  });
  paid = r2(paid); cash = r2(cash);
  const short = Math.max(r2(total - paid), 0);
  const change = Math.max(r2(paid - total), 0);
  let error = '';
  if (short > 0) error = 'Pembayaran kurang ' + rp(short);
  else if (change > cash) error = 'Non-tunai melebihi total. Kembalian hanya dari uang tunai.';
  return { paid, cash, short, change, error };
}

// Ringkasan laporan harian dari baris penjualan + kas.
export function summarizeDay(sales, entries, depositByMethod) {
  const kindLabel = Object.fromEntries(POS_KINDS.map(k => [k.key, k.label]));
  const ok = (sales || []).filter(s => s.status !== 'void');
  const voids = (sales || []).filter(s => s.status === 'void');
  const sum = (arr, f) => r2(arr.reduce((a, x) => a + (Number(f(x)) || 0), 0));
  const byMethod = {}, byKind = {}, byCashier = {}, items = {};
  let cashIn = 0;
  ok.forEach(s => {
    (s.pos_payments || []).forEach(p => {
      let a = Number(p.amount) || 0;
      byMethod[p.method] = r2((byMethod[p.method] || 0) + a);
    });
    if (Number(s.change_amount) > 0) byMethod.tunai = r2((byMethod.tunai || 0) - Number(s.change_amount));
    (s.pos_sale_items || []).forEach(i => {
      // Sama dengan pembukuan: bagian tindakan dari barang "+ tindakan dokter"
      // dihitung sebagai Tindakan, bukan ikut kategori barangnya.
      const svc = i.with_service ? Math.max(r2((Number(i.price) - Number(i.base_price)) * Number(i.qty)), 0) : 0;
      const lt = Number(i.line_total || 0);
      const svcPart = Math.min(svc, lt);
      byKind[i.kind] = r2((byKind[i.kind] || 0) + lt - svcPart);
      if (svcPart > 0) byKind.tindakan = r2((byKind.tindakan || 0) + svcPart);
      const key = i.name;
      items[key] = items[key] || { name: i.name, qty: 0, amount: 0 };
      items[key].qty += Number(i.qty) || 0; items[key].amount = r2(items[key].amount + Number(i.line_total || 0));
    });
    const c = s.cashier_name || '-';
    byCashier[c] = byCashier[c] || { name: c, count: 0, amount: 0 };
    byCashier[c].count++; byCashier[c].amount = r2(byCashier[c].amount + Number(s.total || 0));
  });
  const deposits = Object.entries(depositByMethod || {}).map(([method, amount]) => ({ method, amount }));
  deposits.forEach(d => { byMethod[d.method] = r2((byMethod[d.method] || 0) + d.amount); });
  cashIn = byMethod.tunai || 0;
  // Stok awal dari modal pemilik bukan uang yang bergerak; tidak ikut laporan kas.
  const ent = (entries || []).filter(e => e.method !== 'modal' && !e.voided_at);
  const cashOut = sum(ent.filter(e => e.method === 'tunai' && ['expense', 'purchase', 'withdraw', 'pay_debt', 'asset', 'loan_pay'].includes(e.kind)), e => e.amount);
  const cashCapital = sum(ent.filter(e => e.method === 'tunai' && (e.kind === 'capital' || e.kind === 'loan')), e => e.amount);
  const deposit = sum(ent.filter(e => e.kind === 'deposit'), e => e.amount);
  return {
    count: ok.length, voidCount: voids.length, voidTotal: sum(voids, s => s.total),
    gross: sum(ok, s => s.gross), discount: sum(ok, s => s.discount), total: sum(ok, s => s.total),
    receivable: sum(ok, s => s.receivable), deposits, depositTotal: sum(deposits, d => d.amount),
    byMethod: POS_METHODS.filter(m => byMethod[m]).map(m => ({ method: m, amount: byMethod[m] })),
    byKind: Object.keys(byKind).map(k => ({ kind: k, label: kindLabel[k] || k, amount: byKind[k] })).sort((a, b) => b.amount - a.amount),
    byCashier: Object.values(byCashier),
    topItems: Object.values(items).sort((a, b) => b.amount - a.amount),
    cashIn: r2(cashIn + cashCapital), cashOut, deposit,
    expenses: ent.filter(e => e.kind === 'expense').map(e => ({ ...e, account_name: ACCOUNT_NAMES[e.account] || e.account })),
  };
}

// Laba rugi & neraca dari baris laporan server.
export function buildFinance(plRows, bsRows) {
  const pick = (rows, t) => (rows || []).filter(r => r.type === t).map(r => ({ ...r, amount: Number(r.amount ?? r.balance) || 0 }));
  const revenue = pick(plRows, 'revenue'), contra = pick(plRows, 'contra_revenue'), cogs = pick(plRows, 'cogs'), expense = pick(plRows, 'expense');
  const tot = (a) => r2(a.reduce((x, r) => x + r.amount, 0));
  const netRevenue = r2(tot(revenue) - tot(contra));
  const grossProfit = r2(netRevenue - tot(cogs));
  const netIncome = r2(grossProfit - tot(expense));
  const pl = { revenue, contra, cogs, expense, totalRevenue: tot(revenue), netRevenue, grossProfit, totalExpense: tot(expense), netIncome };

  const b = (t) => (bsRows || []).filter(r => r.type === t).map(r => ({ ...r, amount: Number(r.balance) || 0 }));
  const assets = b('asset'), liabilities = b('liability');
  // Saldo ekuitas dari server bersisi kredit, jadi Prive (bersisi debit)
  // sudah otomatis bernilai minus dan mengurangi ekuitas.
  const equity = b('equity');
  const earnings = r2(tot(b('revenue')) - tot(b('contra_revenue')) - tot(b('cogs')) - tot(b('expense')));
  const totalAssets = tot(assets), totalLiab = tot(liabilities), totalEquity = r2(tot(equity) + earnings);
  const bs = { assets, liabilities, equity, earnings, totalAssets, totalLiab, totalEquity, balanced: Math.abs(totalAssets - totalLiab - totalEquity) < 1 };
  return { pl, bs };
}

function todayStr() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function monthStart() { return todayStr().slice(0, 8) + '01'; }

async function rpc(fn, params, opsi) {
  const r = await supabase.rpc(fn, params, opsi);
  if (r && typeof r === 'object' && !Array.isArray(r) && (r.error || (r.message && (r.code || r.hint !== undefined)))) {
    return { error: r.message || r.error || 'Gagal', kode: r.code || '', jaringan: !!r.jaringan };
  }
  return { data: r };
}

// Tanda satu pembayaran. Dikirim ulang dengan tanda yang sama, server
// menjawab nota yang sama dan tidak membuat nota kedua.
const tandaBaru = () => crypto.randomUUID ? crypto.randomUUID()
  : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));

const PUTUS = 'Jawaban server tidak sampai, jadi pembayaran ini belum pasti tersimpan. Tekan Bayar sekali lagi; notanya tidak akan dobel.';
async function kirimBayar(fn, params) {
  const kirim = () => rpc(fn, params, { timeoutMs: 20000 });
  let r = await kirim();
  if (r.jaringan) r = await kirim();
  return r.jaringan ? { error: PUTUS } : r;
}

function me() { try { return JSON.parse(sessionStorage.getItem('medconnect_user') || 'null'); } catch (e) { return null; } }

function homeFor(user) {
  const r = user && user.role;
  if (r === 'owner' || r === 'superadmin' || r === 'manager') return '#/admin/dashboard';
  return r === 'kasir' ? '#/staf' : '';
}

function newPayment(method) { return { method: method || 'tunai', amount: 0, reference: '', insurer: '' }; }

window.posApp = function () {
  const user = me();
  const role = posRole(user);
  const prof = (user && store.getProfile(user)) || {};
  const isManager = role === 'manager' || role === 'owner';
  return {
    // Tagihan memuat nama jamaah; peran apotek dipakai juga oleh apotek rekanan.
    ...tagihanState({ rpc, today: todayStr, monthStart, isManager, isBilling: isManager || (user && user.role) === 'kasir' }),
    ...keuanganState({ rpc }),
    role, isManager: role === 'manager' || role === 'owner', isOwner: role === 'owner',
    myName: prof.full_name || prof.name || (user && user.full_name) || (user && user.email) || '',
    home: homeFor(user),
    tab: 'kasir', dayToday: todayStr(),
    kinds: POS_KINDS, methods: POS_METHODS, methodLabel: METHOD_LABEL, expenseAccounts: POS_EXPENSE_ACCOUNTS,
    receiptWidth: localStorage.getItem('pos_receipt_width') || '80',
    toast: '', toastErr: false,

    // katalog
    items: [], loadingItems: true, setupMissing: false,
    q: '', kindFilter: '',

    // keranjang
    cart: [], saleDiscount: 0, saleDiscountId: '', notes: '',
    discounts: [], discForm: { name: '', item_id: '', amount: 0 }, discBusy: false, voidQueue: [],
    patientQ: '', patient: null, patientOpen: false, customerName: '', customerPhone: '', doctorId: '',
    payments: [newPayment('tunai')],
    paying: false, payErr: '', lastSale: null,
    // Pasien yang selesai diperiksa: tagihannya diisi dokter.
    antre: [], antreErr: '', kunjungan: null, tanda: tandaBaru(),
    manualOpen: false, manual: { name: '', kind: 'tindakan', price: 0, qty: 1 },

    // transaksi
    txFrom: todayStr(), txTo: todayStr(), txList: [], txLoading: false, txQ: '', txDetail: null, voidReason: '', voidBusy: false,

    // harian
    dayDate: todayStr(), daySales: [], dayEntries: [], dayLoading: false, day: null,

    // katalog (kelola)
    catQ: '', catKind: '', form: null, formBusy: false, formErr: '',
    opname: null, opnameBusy: false,
    impBusy: false, impMsg: '',

    // kas
    cash: { kind: 'expense', account: '6199', method: 'tunai', amount: 0, description: '', item_id: '', qty: 1, entry_date: todayStr(), life_months: 48, residual: 0, interest: 0 },
    cashBusy: false, cashErr: '', cashList: [], cashFrom: monthStart(), cashTo: todayStr(),

    // piutang
    recvList: [], recvLoading: false, settle: null, settleBusy: false,

    // keuangan
    plFrom: monthStart(), plTo: todayStr(), bsDate: todayStr(), fin: null, finLoading: false, finErr: '',

    rp,

    async init() {
      if (!role) return;
      this.syncPeople();
      [1500, 4000, 9000].forEach(t => setTimeout(() => this.syncPeople(), t));
      // Dibuka dari peringatan di dashboard.
      const tujuan = sessionStorage.getItem('pos_tab'); sessionStorage.removeItem('pos_tab');
      this.loadAlerts();
      await this.loadItems();
      if (tujuan) this.openAlert({ tab: tujuan });
      this.loadDiscounts(); this.loadVoidQueue(); this.loadAntre();
      window.__pagePollInterval = setInterval(() => { if (!document.hidden && this.tab === 'kasir') this.loadAntre(); }, 15000);
      window.addEventListener('keydown', (e) => {
        if (this.tab !== 'kasir') return;
        if (e.key === 'F2') { e.preventDefault(); const el = document.getElementById('pos-search'); if (el) el.focus(); }
        if (e.key === 'F9') { e.preventDefault(); this.checkout(); }
      });
    },

    flash(msg, err) { this.toast = msg; this.toastErr = !!err; clearTimeout(this._t); this._t = setTimeout(() => { this.toast = ''; }, 3500); },

    go(t) {
      this.tab = t;
      if (t === 'peringatan') { this.loadAlerts(); this.loadStockReqs(); }
      if (t === 'transaksi') { this.loadVoidQueue(); if (!this.txList.length) this.loadTx(); }
      if (t === 'harian') this.loadDay();
      if (t === 'tagihan') this.loadBills();
      if (t === 'katalog') this.loadStockReqs();
      if (t === 'kas') { this.loadCash(); this.loadCounts(); }
      if (t === 'piutang') this.loadRecv();
      if (t === 'keuangan' && !this.fin) this.loadFin();
    },

    // ---- katalog ----
    async loadItems() {
      this.loadingItems = true;
      const rows = await supabase.select('pos_items', { order: 'name.asc', limit: 5000 });
      this.items = Array.isArray(rows) ? rows : [];
      this.loadingItems = false;
      // Tabel belum dibuat -> select mengembalikan [] juga; cek sekali lewat rpc peran.
      if (!this.items.length) {
        const r = await rpc('pos_my_role', {});
        this.setupMissing = !!r.error;
      }
    },
    kindLabel(k) { const f = POS_KINDS.find(x => x.key === k); return f ? f.label : k; },
    kindIcon(k) { const f = POS_KINDS.find(x => x.key === k); return f ? f.icon : 'category'; },
    filtered() {
      const q = this.q.trim().toLowerCase();
      return this.items.filter(i => i.active !== false && (!this.kindFilter || i.kind === this.kindFilter) &&
        (!q || i.name.toLowerCase().includes(q) || String(i.sku || '').toLowerCase().includes(q))).slice(0, 120);
    },
    // Kedaluwarsa dalam 90 hari, atau sudah lewat.
    expiring(i) { return !!i.expiry_date && i.track_stock && Number(i.stock_qty) > 0 && (new Date(i.expiry_date) - new Date(todayStr())) / 864e5 <= 90; },
    needsCare(i) { return i.active !== false && (this.lowStock(i) || this.expiring(i)); },
    lowStock(i) { return i.track_stock && Number(i.stock_qty) <= Number(i.min_stock || 0); },

    // ---- menunggu pembayaran ----
    async loadAntre() {
      let r = await rpc('kunjungan_kasir_umroh', {});
      // supabase-kasir-admin-depan.sql belum dijalankan: daftar tanpa tanda umroh.
      if (r.error) r = await rpc('kunjungan_kasir', {});
      this.antreErr = r.error ? 'Daftar pasien gagal dimuat: ' + r.error : '';
      if (!r.error) this.antre = Array.isArray(r.data) ? r.data : [];
    },
    kunciAntre(k) { return k ? k.id || k.record_id || k.checkin_id : null; },
    // Selisih hari dari tanggal kunjungannya.
    umurAntre(k) { return Math.round((new Date(todayStr()) - new Date(k.visit_date)) / 864e5); },
    antreTotal(k) { return k.items.reduce((a, i) => a + Number(i.price || 0) * Number(i.qty), 0); },
    async ambilKunjungan(k) {
      if (this.cart.length && !confirm('Keranjang yang sedang diisi akan diganti dengan tagihan ' + k.full_name + '. Lanjutkan?')) return;
      this.resetSale();
      if (k.items.some(i => !this.items.find(x => x.id === i.item_id))) await this.loadItems();
      this.kunjungan = k;
      this.patient = { id: k.patient_id, full_name: k.full_name, rm_number: k.rm_number, phone: k.phone };
      this.customerName = k.full_name; this.customerPhone = k.phone || ''; this.doctorId = k.doctor_id || '';
      const hilang = [];
      k.items.forEach(i => {
        const b = i.active && this.items.find(x => x.id === i.item_id);
        if (!b) { hilang.push(i.name || 'item'); return; }
        this.add(b, i.with_service);
        const l = this.cart[this.cart.length - 1]; l.qty = Number(i.qty);
        // Harga khusus travel: diskon yang namanya sama dengan travelnya.
        const d = k.travel && this.discountsFor(i.item_id).find(x => String(x.name).trim().toLowerCase() === k.travel.trim().toLowerCase());
        if (d) l.discount_id = d.id;
      });
      if (k.payment_type === 'bpjs') this.payments = [newPayment('bpjs')];
      if (hilang.length) this.payErr = 'Tidak dijual lagi, jadi tidak ikut: ' + hilang.join(', ');
    },
    async tutupKunjungan(k) {
      const alasan = prompt('Tutup tagihan ' + k.full_name + ' tanpa pembayaran. Alasannya?');
      if (!alasan || !alasan.trim()) return;
      const r = await rpc('kunjungan_tagihan_tutup', { p_id: k.id, p_reason: alasan });
      if (r.error) { this.flash(r.error, true); return; }
      if (this.kunjungan && this.kunjungan.id === k.id) this.resetSale();
      this.loadAntre();
    },
    async tanpaBiaya(k) {
      const alasan = prompt('Kunjungan ' + k.full_name + ' ditandai tidak ada biaya. Alasannya?', k.payment_type === 'bpjs' ? 'Ditanggung BPJS' : '');
      if (!alasan || !alasan.trim()) return;
      const r = await rpc('kunjungan_tanpa_biaya', { p_record: k.record_id, p_reason: alasan });
      if (r.error) { this.flash(r.error, true); return; }
      if (this.kunciAntre(this.kunjungan) === this.kunciAntre(k)) this.resetSale();
      this.loadAntre();
    },

    // ---- keranjang ----
    add(item, withService) {
      if (!item) return;
      const ws = !!withService && item.service_price != null;
      const existing = this.cart.find(l => l.item_id === item.id && l.with_service === ws);
      if (existing) { existing.qty = Number(existing.qty) + 1; }
      else {
        this.cart.push({
          key: item.id + (ws ? '-s' : '') + '-' + Date.now(), item_id: item.id, name: item.name, kind: item.kind, unit: item.unit,
          qty: 1, base_price: Number(item.price), service_price: item.service_price == null ? null : Number(item.service_price),
          price: ws ? Number(item.service_price) : Number(item.price), with_service: ws, discount: 0, discount_id: '',
          track_stock: item.track_stock, stock_qty: Number(item.stock_qty),
        });
      }
      this.payErr = '';
    },
    addFirst() { const f = this.filtered(); if (f.length) { this.add(f[0]); this.q = ''; } },
    addManual() {
      const m = this.manual;
      if (!String(m.name).trim() || !(Number(m.price) >= 0) || !(Number(m.qty) > 0)) { this.flash('Isi nama, harga, dan jumlah', true); return; }
      this.cart.push({ key: 'm-' + Date.now(), item_id: null, name: m.name.trim(), kind: m.kind, unit: 'x', qty: Number(m.qty),
        base_price: Number(m.price), service_price: null, price: Number(m.price), with_service: false, discount: 0, discount_id: '', track_stock: false, stock_qty: 0 });
      this.manual = { name: '', kind: 'tindakan', price: 0, qty: 1 }; this.manualOpen = false;
    },
    toggleService(l) {
      if (l.service_price == null) return;
      l.with_service = !l.with_service;
      l.price = l.with_service ? l.service_price : l.base_price;
    },
    inc(l, d) { l.qty = Math.max(1, (Number(l.qty) || 0) + d); },
    remove(l) { this.cart = this.cart.filter(x => x !== l); },
    // Diskon pilihan mengikuti jumlah barang; angka bebas hanya untuk Owner.
    discountsFor(itemId) { return this.discounts.filter(d => d.active !== false && (d.item_id || null) === (itemId || null)); },
    discOf(l) {
      const d = l.discount_id && this.discounts.find(x => x.id === l.discount_id);
      if (d) return r2(Number(d.amount) * (Number(l.qty) || 0));
      return this.isOwner ? Number(l.discount) || 0 : 0;
    },
    saleDiscOf() {
      const d = this.saleDiscountId && this.discounts.find(x => x.id === this.saleDiscountId);
      if (d) return Number(d.amount);
      return this.isOwner ? Number(this.saleDiscount) || 0 : 0;
    },
    lineTotal(l) { return calcCart([{ ...l, discount: this.discOf(l) }], 0).total; },
    totals() { return calcCart(this.cart.map(l => ({ ...l, discount: this.discOf(l) })), this.saleDiscOf()); },
    pay() { return calcPayment(this.totals().total, this.payments); },
    setExact(p) { const others = this.payments.filter(x => x !== p).reduce((a, x) => a + (Number(x.amount) || 0), 0); p.amount = Math.max(r2(this.totals().total - others), 0); },
    quickCash() {
      const t = this.totals().total; if (t <= 0) return [];
      const opts = new Set([t]);
      [5000, 10000, 20000, 50000, 100000].forEach(step => { const v = Math.ceil(t / step) * step; if (v > t) opts.add(v); });
      return Array.from(opts).sort((a, b) => a - b).slice(0, 5);
    },
    addPayment() { this.payments.push(newPayment('qris')); },
    removePayment(p) { if (this.payments.length > 1) this.payments = this.payments.filter(x => x !== p); },

    patientMatches() {
      const q = this.patientQ.trim().toLowerCase();
      if (q.length < 2) return [];
      return (store.data.patients || []).filter(p => String(p.full_name || '').toLowerCase().includes(q) ||
        String(p.phone || '').includes(q) || String(p.rm_number || '').toLowerCase().includes(q)).slice(0, 8);
    },
    pickPatient(p) {
      const k = this.antre.find(x => x.patient_id === p.id);
      if (k) { this.patientQ = ''; this.patientOpen = false; this.ambilKunjungan(k); return; }
      this.patient = p; this.customerName = p.full_name; this.customerPhone = p.phone || ''; this.patientQ = ''; this.patientOpen = false; },
    clearPatient() { this.patient = null; this.kunjungan = null; this.customerName = ''; this.customerPhone = ''; },
    // Isi keranjang dari dokter milik kunjungan itu. Kalau nama pasiennya
    // saja yang dilepas, tagihannya terbayar sebagai pembeli umum dan
    // kunjungannya tetap tercatat belum dibayar.
    lepasPasien() {
      if (!this.kunjungan) { this.clearPatient(); return; }
      if (this.cart.length && !confirm('Lepas tagihan ' + this.kunjungan.full_name + '? Keranjang dikosongkan, dan pasiennya tetap di daftar menunggu pembayaran.')) return;
      this.resetSale();
    },
    // Data dokter dimuat aplikasi di latar saat halaman dibuka, dan store
    // tidak reaktif bagi Alpine -- jadi salinannya disegarkan beberapa kali.
    doctorList: [],
    syncPeople() { this.doctorList = (store.data.doctors || []).slice().sort((a, b) => String(a.full_name).localeCompare(String(b.full_name))); },
    doctorName(id) { const d = (store.data.doctors || []).find(x => x.id === id); return d ? d.full_name : ''; },

    resetSale() {
      this.cart = []; this.saleDiscount = 0; this.saleDiscountId = ''; this.notes = ''; this.clearPatient(); this.doctorId = '';
      this.payments = [newPayment('tunai')]; this.payErr = ''; this.lastSale = null; this.tanda = tandaBaru();
    },

    // Bayar sebagian: hanya untuk kunjungan, dengan satu cara bayar yang
    // nominalnya kurang dari total. Sisanya menjadi tagihan di tab Tagihan.
    bisaSebagian() {
      const p = this.pay();
      return !!this.kunjungan && this.cart.length > 0 && p.short > 0 && (p.paid > 0 || this.isManager);
    },
    async bayarSebagian() {
      if (this.paying || !this.bisaSebagian()) return;
      const p = this.pay(), isi = this.payments.filter(x => Number(x.amount) > 0), k = this.kunjungan;
      if (isi.length > 1) { this.payErr = 'Bayar sebagian memakai satu cara bayar. Cara lain bisa ditambahkan nanti di tab Tagihan.'; return; }
      if (this.saleDiscOf() > 0 || this.cart.some(l => !l.item_id || (!l.discount_id && this.discOf(l) > 0) || Number(l.price) !== Number(l.with_service ? l.service_price : l.base_price))) {
        this.payErr = 'Bayar sebagian memakai harga katalog. Hapus item manual, perubahan harga, dan diskon bebas dulu.'; return;
      }
      const u = isi[0] || newPayment('tunai');
      if (['bpjs', 'asuransi'].includes(u.method)) { this.payErr = 'Bayar sebagian hanya untuk uang yang diterima dari pasien.'; return; }
      if (u.method !== 'tunai' && String(u.reference || '').trim().length < 3) { this.payErr = 'Isi bukti bayar ' + METHOD_LABEL[u.method] + ' (nomor mutasi atau nomor struk)'; return; }
      if (!confirm(k.full_name + ' membayar ' + rp(p.paid) + ' sekarang. Sisa ' + rp(p.short) + ' dicatat sebagai tagihan. Lanjutkan?')) return;
      this.paying = true; this.payErr = '';
      const r = await rpc('kunjungan_cicil', { p_id: k.id, p_checkin: k.checkin_id, p: {
        record_id: k.record_id || null, customer_phone: this.customerPhone, method: u.method, amount: p.paid, reference: u.reference,
        items: this.cart.map(l => ({ item_id: l.item_id, qty: Number(l.qty), with_service: l.with_service, discount_id: l.discount_id || null })),
      } }, { timeoutMs: 20000 });
      this.paying = false; this.loadAntre();
      if (r.error) { this.payErr = r.jaringan ? 'Jawaban server tidak sampai. Periksa tab Tagihan dulu sebelum mencoba lagi.' : r.error; return; }
      this.resetSale(); this.go('tagihan');
      this.flash(r.data.bill_no + ' dibuat. Sisa ' + rp(r.data.sisa) + ' dilunasi di sini.');
    },

    async checkout() {
      if (this.paying) return;
      if (!this.cart.length) { this.payErr = 'Keranjang masih kosong'; return; }
      const p = this.pay();
      if (p.error) { this.payErr = p.error; return; }
      const noProof = this.payments.find(x => Number(x.amount) > 0 && ['qris', 'transfer', 'debit'].includes(x.method) && !String(x.reference || '').trim());
      if (noProof) { this.payErr = 'Isi bukti bayar ' + METHOD_LABEL[noProof.method] + ' (nomor mutasi atau nomor struk)'; return; }
      this.paying = true; this.payErr = '';
      const payload = {
        client_ref: this.tanda,
        patient_id: this.patient ? this.patient.id : null,
        customer_name: this.customerName, customer_phone: this.customerPhone, doctor_id: this.doctorId || null,
        discount: this.saleDiscountId ? 0 : this.saleDiscOf(), discount_id: this.saleDiscountId || null, notes: this.notes,
        items: this.cart.map(l => l.item_id
          ? { item_id: l.item_id, qty: Number(l.qty), price: Number(l.price), with_service: l.with_service, discount: l.discount_id ? 0 : this.discOf(l), discount_id: l.discount_id || null }
          : { name: l.name, kind: l.kind, qty: Number(l.qty), price: Number(l.price), discount: this.discOf(l) }),
        payments: this.payments.filter(x => Number(x.amount) > 0).map(x => ({ method: x.method, amount: Number(x.amount), reference: x.reference, insurer: x.insurer })),
      };
      const k = this.kunjungan;
      let r = k ? await kirimBayar('kunjungan_bayar', { p_id: k.id, p_checkin: k.checkin_id, p: { ...payload, record_id: k.record_id || null } })
        : await kirimBayar('pos_bayar', { p: payload });
      // Server belum memakai supabase-alur-kunjungan.sql yang baru.
      if (r.kode === 'PGRST202' && !k) r = await rpc('pos_checkout', { p: payload }, { timeoutMs: 20000 });
      this.paying = false;
      if (r.error) { this.payErr = r.error; this.loadAntre(); return; }
      this.loadAntre();
      this.lastSale = await this.fetchSale(r.data.id) || { id: r.data.id, sale_no: r.data.sale_no, total: r.data.total, change_amount: r.data.change };
      this.loadItems();
      this.txList = [];
    },

    async fetchSale(id) {
      const rows = await supabase.select('pos_sales', { select: '*,pos_sale_items(*),pos_payments(*)', eq: { id }, limit: 1 });
      const s = Array.isArray(rows) && rows[0];
      if (!s) return null;
      s.doctor_name = this.doctorName(s.doctor_id);
      return s;
    },

    print(sale, kind) {
      if (!sale) return;
      const w = openPrintWindow();
      if (sale.pos_sale_items) { printSale(w, sale, kind, this.receiptWidth); return; }
      this.fetchSale(sale.id).then(s => { if (s) printSale(w, s, kind, this.receiptWidth); else if (w) w.close(); });
    },
    setWidth(w) { this.receiptWidth = w; localStorage.setItem('pos_receipt_width', w); },
    waLink(sale) {
      if (!sale || !sale.customer_phone) return '';
      const lines = (sale.pos_sale_items || []).map(i => '- ' + i.name + ' x' + Number(i.qty) + ' = ' + rp(i.line_total));
      const msg = 'Terima kasih telah berkunjung ke ' + CONFIG.APP_NAME + '.\n\nNo: ' + sale.sale_no + '\n' + lines.join('\n') +
        '\n\nTotal: ' + rp(sale.total) + '\nStatus: LUNAS\n\nSemoga lekas sehat.';
      return waHref(sale.customer_phone, msg);
    },

    // ---- transaksi ----
    async loadTx() {
      this.txLoading = true;
      const rows = await supabase.select('pos_sales', { select: '*,pos_sale_items(*),pos_payments(*)', gte: { sale_date: this.txFrom }, lte: { sale_date: this.txTo }, order: 'created_at.desc', limit: 1000 });
      this.txList = (Array.isArray(rows) ? rows : []).map(s => ({ ...s, doctor_name: this.doctorName(s.doctor_id) }));
      this.txLoading = false;
    },
    txFiltered() {
      const q = this.txQ.trim().toLowerCase();
      if (!q) return this.txList;
      return this.txList.filter(s => String(s.sale_no).toLowerCase().includes(q) || String(s.customer_name || '').toLowerCase().includes(q) ||
        (s.pos_sale_items || []).some(i => String(i.name).toLowerCase().includes(q)));
    },
    methodsOf(s) { return (s.pos_payments || []).map(p => METHOD_LABEL[p.method] || p.method).join(' + '); },
    // Sama dengan aturan server: semua staf boleh mengajukan, hanya Owner yang membatalkan.
    canVoid(s) { return !!s && s.status !== 'void' && (this.isOwner || !s.void_req_at); },
    async loadVoidQueue() {
      const rows = await supabase.select('pos_sales', { select: '*,pos_sale_items(*),pos_payments(*)', eq: { status: 'paid' }, gte: { void_req_at: '2000-01-01' }, order: 'void_req_at.asc', limit: 200 });
      this.voidQueue = (Array.isArray(rows) ? rows : []).map(s => ({ ...s, doctor_name: this.doctorName(s.doctor_id) }));
    },
    async rejectVoid() {
      const s = this.txDetail; if (!s || this.voidBusy) return;
      this.voidBusy = true;
      const r = await rpc('pos_reject_void', { p_id: s.id, p_note: this.voidReason.trim() });
      this.voidBusy = false;
      if (r.error) { this.flash(r.error, true); return; }
      this.flash('Pengajuan ditolak, ' + s.sale_no + ' tetap berlaku');
      this.txDetail = null; this.voidReason = '';
      await this.loadTx(); this.loadVoidQueue();
    },
    async voidSale() {
      const s = this.txDetail;
      if (!s || this.voidBusy) return;
      if (!this.voidReason.trim() && !(this.isOwner && s.void_req_at)) { this.flash('Tulis alasan pembatalan', true); return; }
      this.voidBusy = true;
      const r = await rpc(this.isOwner ? 'pos_void_sale' : 'pos_request_void', { p_id: s.id, p_reason: this.voidReason.trim() });
      this.voidBusy = false;
      if (r.error) { this.flash(r.error, true); return; }
      this.flash(this.isOwner ? 'Transaksi ' + s.sale_no + ' dibatalkan' : 'Pembatalan diajukan, menunggu persetujuan Owner');
      this.txDetail = null; this.voidReason = '';
      await this.loadTx(); this.loadItems(); this.loadVoidQueue();
    },

    // ---- diskon (Owner) ----
    async loadDiscounts() {
      const rows = await supabase.select('pos_discounts', { order: 'name.asc', limit: 500 });
      this.discounts = Array.isArray(rows) ? rows : [];
    },
    itemName(id) { const i = this.items.find(x => x.id === id); return i ? i.name : ''; },
    async addDiscount() {
      const f = this.discForm;
      if (!String(f.name).trim() || !(Number(f.amount) > 0)) { this.flash('Isi nama dan nominal diskon', true); return; }
      this.discBusy = true;
      const res = await supabase.insert('pos_discounts', { name: f.name.trim(), item_id: f.item_id || null, amount: Number(f.amount) });
      this.discBusy = false;
      if (!res || res.error) { this.flash((res && res.error) || 'Diskon gagal disimpan', true); return; }
      this.discForm = { name: '', item_id: '', amount: 0 };
      this.flash('Diskon tersimpan'); await this.loadDiscounts();
    },
    async toggleDiscount(d) {
      const res = await supabase.update('pos_discounts', d.id, { active: !d.active });
      if (res && res.error) { this.flash(res.error, true); return; }
      await this.loadDiscounts();
    },

    // ---- harian ----
    async loadDay() {
      this.dayLoading = true;
      const [sales, entries, dpIn, dpUsed] = await Promise.all([
        supabase.select('pos_sales', { select: '*,pos_sale_items(*),pos_payments(*)', eq: { sale_date: this.dayDate }, order: 'created_at.asc', limit: 5000 }),
        supabase.select('pos_cash_entries', { eq: { entry_date: this.dayDate }, order: 'created_at.asc' }),
        supabase.select('pos_bill_payments', { eq: { paid_date: this.dayDate }, limit: 5000 }),
        supabase.select('pos_bill_payments', { eq: { applied_date: this.dayDate }, limit: 5000 }),
      ]);
      const dp = new Map([...(Array.isArray(dpIn) ? dpIn : []), ...(Array.isArray(dpUsed) ? dpUsed : [])].map(x => [x.id, x]));
      this.daySales = Array.isArray(sales) ? sales : [];
      this.dayEntries = (Array.isArray(entries) ? entries : []).filter(e => !e.voided_at);
      this.day = summarizeDay(this.daySales, this.dayEntries, sesuaiUangMuka(Array.from(dp.values()), this.dayDate));
      this.dayLoading = false;
    },
    printDay(width) { if (!this.day) return; printDaily(openPrintWindow(), this.dayDate, this.day, width); },

    // ---- katalog (kelola) ----
    catFiltered() {
      const q = this.catQ.trim().toLowerCase();
      return this.items.filter(i => (this.catKind === '!' ? this.needsCare(i) : (!this.catKind || i.kind === this.catKind)) && (!q || i.name.toLowerCase().includes(q) || String(i.sku || '').toLowerCase().includes(q)));
    },
    newItem() { this.formErr = ''; this.form = { id: null, kind: 'obat', name: '', sku: '', unit: 'pcs', price: 0, service_price: '', cost: 0, track_stock: true, min_stock: 0, initial_stock: 0, expiry_date: '', active: true }; },
    editItem(i) { this.formErr = ''; this.form = { ...i, service_price: i.service_price == null ? '' : Number(i.service_price), initial_stock: 0, expiry_date: i.expiry_date || '' }; },
    async saveItem() {
      const f = this.form;
      if (!String(f.name).trim()) { this.formErr = 'Nama wajib diisi'; return; }
      if (!(Number(f.price) >= 0)) { this.formErr = 'Harga tidak valid'; return; }
      const sp = f.service_price === '' || f.service_price == null ? null : Number(f.service_price);
      if (sp != null && sp < Number(f.price)) { this.formErr = 'Harga + tindakan tidak boleh lebih kecil dari harga jual'; return; }
      this.formBusy = true; this.formErr = '';
      const row = { kind: f.kind, name: String(f.name).trim(), sku: f.sku || null, unit: f.unit || 'pcs', price: Number(f.price) || 0,
        service_price: sp, cost: Number(f.cost) || 0, track_stock: !!f.track_stock, min_stock: Number(f.min_stock) || 0, expiry_date: f.expiry_date || null, active: f.active !== false,
        updated_at: new Date().toISOString() };
      let res;
      if (f.id) res = await supabase.update('pos_items', f.id, row);
      else res = await supabase.insert('pos_items', row);
      if (res && res.error) { this.formBusy = false; this.formErr = res.error; return; }
      // Stok awal dibukukan sebagai persediaan dari modal pemilik, supaya
      // neraca tidak menunjukkan persediaan minus saat barangnya terjual.
      if (!f.id && Number(f.initial_stock) > 0 && res && res.id) {
        const r = await rpc('pos_cash_entry', { p: { kind: 'purchase', item_id: res.id, qty: Number(f.initial_stock), amount: r2(Number(f.initial_stock) * (Number(f.cost) || 0)) || 0.01, method: 'modal', description: 'Stok awal ' + row.name } });
        if (r.error) this.flash('Barang tersimpan, tapi stok awal gagal: ' + r.error, true);
      }
      this.formBusy = false; this.form = null;
      this.flash('Katalog tersimpan');
      await this.loadItems();
    },
    startOpname(i) { this.opname = { item: i, actual: Number(i.stock_qty), reason: '' }; },
    async saveOpname() {
      const o = this.opname; this.opnameBusy = true;
      const r = await rpc('pos_stock_adjust', { p_item_id: o.item.id, p_actual: Number(o.actual), p_reason: o.reason });
      this.opnameBusy = false;
      if (r.error) { this.flash(r.error, true); return; }
      this.opname = null; this.flash(r.data && r.data.pending ? 'Menunggu persetujuan Owner. Stok belum berubah.' : 'Stok disesuaikan'); this.loadStockReqs(); await this.loadItems();
    },
    async importFile(ev) {
      const file = ev.target.files && ev.target.files[0]; if (!file) return;
      this.impBusy = true; this.impMsg = 'Membaca berkas...';
      try {
        const XLSX = await window.__loadXLSX();
        const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
        const json = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
        const col = (row, names) => { const k = Object.keys(row).find(c => names.some(n => String(c).toLowerCase().replace(/[^a-z]/g, '').includes(n))); return k ? row[k] : ''; };
        const toN = bacaAngka;
        const kindOf = (v) => { const s = String(v).toLowerCase(); return (POS_KINDS.find(k => s.includes(k.key.replace('_', ' ')) || s.includes(k.label.toLowerCase())) || { key: 'obat' }).key; };
        const existing = new Set(this.items.map(i => i.name.toLowerCase()));
        const rows = json.map(r => ({
          name: String(col(r, ['nama', 'barang', 'item', 'produk'])).trim(),
          kind: kindOf(col(r, ['jenis', 'kategori', 'kind'])),
          unit: String(col(r, ['satuan', 'unit'])).trim() || 'pcs',
          price: toN(col(r, ['hargajual', 'harga', 'price'])),
          service_price: toN(col(r, ['tindakan', 'hargatindakan'])) || null,
          cost: toN(col(r, ['hpp', 'modal', 'hargabeli', 'cost'])),
          stock: toN(col(r, ['stok', 'stock', 'qty', 'jumlah'])),
        })).filter(r => r.name && !existing.has(r.name.toLowerCase()));
        if (!rows.length) { this.impMsg = 'Tidak ada barang baru di berkas ini (kolom Nama wajib, nama yang sudah ada dilewati).'; this.impBusy = false; return; }
        let done = 0;
        for (let i = 0; i < rows.length; i += 200) {
          const chunk = rows.slice(i, i + 200);
          const ins = await supabase.insert('pos_items', chunk.map(r => ({ kind: r.kind, name: r.name, unit: r.unit, price: r.price, service_price: r.service_price, cost: r.cost, track_stock: r.kind === 'obat' || r.kind === 'vaksin' || r.stock > 0 })));
          if (ins && ins.error) { this.impMsg = 'Gagal menyimpan: ' + ins.error; this.impBusy = false; return; }
          for (const it of (Array.isArray(ins) ? ins : [])) {
            const src = chunk.find(r => r.name === it.name);
            if (src && src.stock > 0) await rpc('pos_cash_entry', { p: { kind: 'purchase', item_id: it.id, qty: src.stock, amount: r2(src.stock * src.cost) || 0.01, method: 'modal', description: 'Stok awal ' + it.name } });
            done++; this.impMsg = 'Menyimpan ' + done + ' / ' + rows.length + '...';
          }
        }
        this.impMsg = done + ' barang baru ditambahkan.';
        await this.loadItems();
      } catch (e) { this.impMsg = 'Gagal membaca berkas: ' + (e.message || e); }
      this.impBusy = false; ev.target.value = '';
    },

    // ---- kas ----
    beliAjuan: [],
    cashKinds() {
      const k = [{ key: 'expense', label: 'Pengeluaran / beban' }, { key: 'deposit', label: 'Setor tunai ke bank' }];
      if (this.isManager) k.push({ key: 'purchase', label: 'Pembelian stok' }, { key: 'pay_debt', label: 'Bayar hutang supplier' });
      if (this.isOwner) k.push({ key: 'capital', label: 'Setoran modal' }, { key: 'withdraw', label: 'Prive (ambil pemilik)' }, { key: 'asset', label: 'Alat klinik (aset)' }, { key: 'loan', label: 'Pinjaman diterima' }, { key: 'loan_pay', label: 'Bayar cicilan pinjaman' });
      return k;
    },
    cashMethods() {
      const k = this.cash.kind;
      if (k === 'deposit') return [{ key: 'tunai', label: 'Kas tunai' }];
      if (!this.isManager) return [{ key: 'tunai', label: 'Kas tunai' }];
      const m = [{ key: 'tunai', label: 'Kas tunai' }, { key: 'bank', label: 'Bank' }];
      if (k === 'expense' || k === 'purchase' || k === 'asset') m.push({ key: 'hutang', label: 'Hutang (bayar nanti)' });
      if (k === 'asset') m.push({ key: 'modal', label: 'Sudah dimiliki sebelum aplikasi ini' });
      return m;
    },
    async saveCash() {
      const c = this.cash; this.cashErr = '';
      const p = { ...c, amount: Number(c.amount) || 0, qty: Number(c.qty) || 0 };
      if (c.kind !== 'purchase' && !(p.amount > 0)) { this.cashErr = 'Isi nominal'; return; }
      if (c.kind === 'deposit') p.method = 'tunai';
      this.cashBusy = true;
      const r = await rpc(['asset', 'loan', 'loan_pay'].includes(c.kind) ? 'pos_finance_entry' : 'pos_cash_entry', { p });
      this.cashBusy = false;
      if (r.error) { this.cashErr = r.error; return; }
      this.flash(r.data && r.data.pending ? 'Menunggu persetujuan apoteker. Stok dan kas belum berubah.' : 'Tercatat');
      this.cash = { ...this.cash, amount: 0, description: '', item_id: '', qty: 1, residual: 0, interest: 0 };
      this.fin = null; this.loadCash(); if (c.kind === 'purchase') this.loadItems();
    },
    async loadCash() {
      const rows = await supabase.select('pos_cash_entries', { gte: { entry_date: this.cashFrom }, lte: { entry_date: this.cashTo }, order: 'created_at.desc', limit: 1000 });
      this.cashList = Array.isArray(rows) ? rows : [];
      if (!this.isManager) return;
      const ajuan = await supabase.select('pos_purchase_requests', { order: 'created_at.desc', limit: 300 });
      const mingguLalu = new Date(Date.now() - 7 * 864e5).toISOString();
      this.beliAjuan = (Array.isArray(ajuan) ? ajuan : []).filter(a => a.status === 'pending' || (a.status === 'rejected' && a.decided_at > mingguLalu));
    },
    // Dicatat apoteker sendiri, jadi tidak ada orang kedua yang memeriksanya.
    beliSendiri(e) { return e.kind === 'purchase' && !!e.approved_by && e.approved_by === e.created_by; },
    tunaiTertunda() { return this.beliAjuan.filter(a => a.status === 'pending' && a.method === 'tunai').reduce((n, a) => n + Number(a.amount), 0); },
    cashKindLabel(k) { return ({ expense: 'Pengeluaran', deposit: 'Setor ke bank', purchase: 'Pembelian stok', pay_debt: 'Bayar hutang', capital: 'Modal', withdraw: 'Prive', asset: 'Alat klinik', loan: 'Pinjaman diterima', loan_pay: 'Cicilan pinjaman' })[k] || k; },
    accountName(code) { return ACCOUNT_NAMES[code] || code || ''; },

    // ---- piutang ----
    async loadRecv() {
      this.recvLoading = true;
      const rows = await supabase.select('pos_payments', { select: '*,pos_sales(sale_no,sale_date,customer_name,status)', eq: { settled: false }, limit: 2000 });
      this.recvList = (Array.isArray(rows) ? rows : []).filter(p => p.pos_sales && p.pos_sales.status !== 'void')
        .sort((a, b) => String(a.pos_sales.sale_date).localeCompare(String(b.pos_sales.sale_date)));
      this.recvLoading = false;
    },
    recvTotal(m) { return r2(this.recvList.filter(p => !m || p.method === m).reduce((a, p) => a + Number(p.amount), 0)); },
    openSettle(p) { this.settle = { pay: p, received: Number(p.amount), method: 'bank', date: todayStr() }; },
    async doSettle() {
      const s = this.settle; this.settleBusy = true;
      const r = await rpc('pos_settle_receivable', { p_payment_id: s.pay.id, p_received: Number(s.received), p_method: s.method, p_date: s.date });
      this.settleBusy = false;
      if (r.error) { this.flash(r.error, true); return; }
      this.settle = null; this.flash('Klaim dicatat cair'); this.loadRecv();
    },

    // ---- keuangan ----
    async loadFin() {
      this.finLoading = true; this.finErr = '';
      // Penyusutan alat bulan-bulan yang sudah lewat dibukukan dulu.
      await rpc('pos_run_depreciation', {});
      const [pl, bs] = await Promise.all([
        rpc('pos_report_pl', { p_from: this.plFrom, p_to: this.plTo }),
        rpc('pos_report_balance', { p_as_of: this.bsDate }),
        this.loadCashflow(),
      ]);
      this.finLoading = false;
      if (pl.error || bs.error) { this.finErr = pl.error || bs.error; this.fin = null; return; }
      this.fin = buildFinance(pl.data, bs.data);
    },
    printPL() {
      const f = this.fin && this.fin.pl; if (!f) return;
      const rows = (arr) => arr.filter(r => r.amount).map(r => ({ label: r.name, value: r.amount, cls: 'i' }));
      printFinance(openPrintWindow(), 'Laporan Laba Rugi', this.plFrom + ' s/d ' + this.plTo, [
        { title: 'Pendapatan', rows: [...rows(f.revenue), ...f.contra.filter(r => r.amount).map(r => ({ label: r.name, value: -r.amount, cls: 'i' })), { label: 'Pendapatan bersih', value: f.netRevenue, cls: 't' }] },
        { title: 'Harga Pokok Penjualan', rows: [...rows(f.cogs), { label: 'Laba kotor', value: f.grossProfit, cls: 't' }] },
        { title: 'Beban Operasional', rows: [...rows(f.expense), { label: 'Total beban', value: f.totalExpense, cls: 't' }] },
        { title: f.netIncome >= 0 ? 'Laba Bersih' : 'Rugi Bersih', rows: [{ label: 'Laba (rugi) bersih', value: f.netIncome, cls: 't' }] },
      ]);
    },
    printBS() {
      const b = this.fin && this.fin.bs; if (!b) return;
      const rows = (arr) => arr.filter(r => r.amount).map(r => ({ label: r.name, value: r.amount, cls: 'i' }));
      printFinance(openPrintWindow(), 'Neraca', 'Per ' + this.bsDate, [
        { title: 'Aset', rows: [...rows(b.assets), { label: 'Total aset', value: b.totalAssets, cls: 't' }] },
        { title: 'Kewajiban', rows: [...rows(b.liabilities), { label: 'Total kewajiban', value: b.totalLiab, cls: 't' }] },
        { title: 'Ekuitas', rows: [...rows(b.equity), { label: 'Laba ditahan & laba berjalan', value: b.earnings, cls: 'i' }, { label: 'Total ekuitas', value: b.totalEquity, cls: 't' }] },
        { title: 'Kontrol', rows: [{ label: 'Kewajiban + Ekuitas', value: r2(b.totalLiab + b.totalEquity), cls: 't' }] },
      ]);
    },

    logout() { sessionStorage.clear(); window.location.hash = '/login'; window.dispatchEvent(new CustomEvent('auth-changed')); },
  };
};

const inp = 'w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand/30 bg-white';
const lbl = 'block text-[11.5px] font-semibold text-muted mb-1';
const btnP = 'px-4 py-2 rounded-lg text-sm font-semibold text-white bg-brand hover:bg-brand-dark disabled:opacity-50 transition';
const btnS = 'px-3 py-2 rounded-lg text-sm font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition';
const card = 'bg-white border border-slate-100 rounded-2xl';

function tabsHtml() {
  const t = [
    ['kasir', 'Kasir', 'point_of_sale', ''],
    ['peringatan', 'Peringatan', 'notifications_active', ''],
    ['transaksi', 'Transaksi', 'receipt_long', ''],
    ['tagihan', 'Tagihan', 'request_page', 'isBilling'],
    ['harian', 'Laporan Harian', 'today', ''],
    ['katalog', 'Katalog & Stok', 'inventory_2', ''],
    ['kas', 'Kas & Pengeluaran', 'account_balance_wallet', ''],
    ['piutang', 'Piutang BPJS/Asuransi', 'request_quote', 'isManager'],
    ['keuangan', 'Neraca, Laba Rugi & Kas', 'monitoring', 'isOwner'],
  ];
  return t.map(([k, label, icon, cond]) => `<button type="button" ${cond ? `x-show="${cond}"` : ''} @click="go('${k}')"
      :class="tab==='${k}' ? 'bg-brand text-white' : 'text-slate-600 hover:bg-slate-100'"
      class="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[13px] font-semibold whitespace-nowrap transition"><span class="ms text-[18px]">${icon}</span>${label}${k === 'peringatan' ? `<span x-show="alertCount()" x-text="alertCount()" class="min-w-[18px] px-1 rounded-full bg-accent-600 text-white text-[11px] font-bold text-center"></span>` : ''}</button>`).join('');
}

function kasirHtml() {
  return `
  <div x-show="tab==='kasir' && (antre.length || antreErr)" x-cloak data-antre class="${card} p-4 mb-4">
    <h2 class="text-sm font-bold text-ink">Menunggu pembayaran <span x-text="'(' + antre.filter(k => k.id).length + ')'"></span></h2>
    <p class="text-xs text-muted">Pilih nama pasien. Tagihan dari dokter langsung masuk ke keranjang.</p>
    <p x-show="antreErr" class="mt-2 text-sm text-red-700" x-text="antreErr"></p>
    <div class="mt-3 grid sm:grid-cols-2 xl:grid-cols-4 gap-2 max-h-[30vh] overflow-y-auto">
      <template x-for="k in antre" :key="kunciAntre(k)">
        <div class="rounded-xl border p-3" :class="kunjungan && kunciAntre(kunjungan) === kunciAntre(k) ? 'border-brand bg-tint' : 'border-slate-200'">
          <button type="button" data-ambil @click="ambilKunjungan(k)" class="w-full text-left">
            <span class="flex items-start justify-between gap-2"><span class="text-sm font-bold text-ink break-words" x-text="k.full_name"></span><span class="shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-full" :class="k.payment_type === 'bpjs' ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-700'" x-text="k.umroh ? 'UMROH' : k.payment_type === 'bpjs' ? 'BPJS' : 'UMUM'"></span></span>
            <span class="block text-xs text-muted" x-text="[k.travel || '', k.rm_number ? 'RM ' + k.rm_number : '', k.doctor_name].filter(Boolean).join(' · ')"></span>
            <span x-show="umurAntre(k) > 0" class="block text-xs font-semibold text-orange-800" x-text="'Sejak ' + (umurAntre(k) === 1 ? 'kemarin' : umurAntre(k) + ' hari lalu') + ' (' + k.visit_date.split('-').reverse().join('/') + ')'"></span>
            <span class="block mt-1 text-xs text-slate-700 break-words" x-text="k.items.map(i => i.name + (Number(i.qty) > 1 ? ' x' + Number(i.qty) : '')).join(', ') || 'Dokter tidak mengisi tagihan. Tanyakan dokter bila ada biaya.'"></span>
            <span x-show="k.items.length" class="block mt-1 text-sm font-bold text-brand-dark" x-text="rp(antreTotal(k))"></span>
          </button>
          <button type="button" x-show="isManager && k.id" @click="tutupKunjungan(k)" class="mt-1 text-xs font-semibold text-muted underline">Tutup tanpa bayar</button>
          <button type="button" data-tanpa-biaya x-show="!k.id && k.record_id && (isManager || k.payment_type === 'bpjs')" @click="tanpaBiaya(k)" class="mt-1 text-xs font-semibold text-muted underline">Tidak ada biaya</button>
        </div>
      </template>
    </div>
  </div>
  <div x-show="tab==='kasir'" class="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[1fr_440px] gap-4 items-start">
    <!-- Kiri: cari & pilih -->
    <div class="${card} p-4">
      <div class="flex gap-2">
        <div class="relative flex-1">
          <span class="ms absolute left-3 top-2.5 text-[20px] text-faint">search</span>
          <input id="pos-search" type="text" x-model="q" @keydown.enter.prevent="addFirst()" placeholder="Cari obat, vaksin, tindakan... (F2)  Enter = tambah teratas" class="${inp} pl-10 py-2.5" autocomplete="off">
        </div>
        <button type="button" x-show="isManager" @click="manualOpen=!manualOpen" class="${btnS}" title="Tambah item yang belum ada di katalog"><span class="ms text-[18px] align-middle">add</span> Item manual</button>
      </div>
      <div x-show="manualOpen" x-cloak class="mt-3 grid grid-cols-2 sm:grid-cols-5 gap-2 p-3 rounded-xl bg-wash">
        <input type="text" x-model="manual.name" placeholder="Nama item / jasa" class="${inp} col-span-2">
        <select x-model="manual.kind" class="${inp}"><template x-for="k in kinds" :key="k.key"><option :value="k.key" x-text="k.label"></option></template></select>
        <input type="number" min="0" x-model.number="manual.price" placeholder="Harga" class="${inp}">
        <div class="flex gap-2"><input type="number" min="1" x-model.number="manual.qty" class="${inp} w-16"><button type="button" @click="addManual()" class="${btnP}">Tambah</button></div>
      </div>
      <div class="flex gap-1.5 mt-3 overflow-x-auto pb-1">
        <button type="button" @click="kindFilter=''" :class="kindFilter==='' ? 'bg-ink text-white' : 'bg-wash text-slate-600'" class="px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap">Semua</button>
        <template x-for="k in kinds" :key="k.key"><button type="button" @click="kindFilter=k.key" :class="kindFilter===k.key ? 'bg-ink text-white' : 'bg-wash text-slate-600'" class="px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap" x-text="k.label"></button></template>
      </div>
      <div x-show="loadingItems" class="py-10 text-center text-sm text-faint">Memuat katalog...</div>
      <div x-show="!loadingItems && setupMissing" x-cloak class="mt-4 p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-800">Database POS belum disiapkan. Jalankan berkas <b>supabase-pos.sql</b> sekali di Supabase SQL editor.</div>
      <div x-show="!loadingItems && !setupMissing && items.length===0" x-cloak class="mt-4 p-6 rounded-xl bg-wash text-center text-sm text-muted">Katalog masih kosong. <span x-show="isManager">Tambahkan barang & jasa di tab <b>Katalog &amp; Stok</b>.</span><span x-show="!isManager">Minta manajemen mengisi katalog.</span></div>
      <div class="grid sm:grid-cols-2 xl:grid-cols-3 gap-2 mt-3 max-h-[calc(100vh-260px)] overflow-y-auto pr-1">
        <template x-for="i in filtered()" :key="i.id">
          <div class="border border-slate-100 rounded-xl p-3 hover:border-brand/40 hover:bg-tint/40 transition">
            <button type="button" @click="add(i)" class="w-full text-left">
              <div class="flex items-start gap-2">
                <span class="ms text-[20px] text-brand mt-0.5" x-text="kindIcon(i.kind)"></span>
                <div class="min-w-0 flex-1">
                  <p class="text-[13px] font-semibold text-ink leading-snug line-clamp-2" x-text="i.name"></p>
                  <p class="text-[13px] font-bold text-brand-dark mt-0.5" x-text="rp(i.price)"></p>
                  <p class="text-[11px]" :class="lowStock(i) ? 'text-accent-600 font-semibold' : 'text-faint'" x-show="i.track_stock" x-text="'Stok ' + Number(i.stock_qty) + ' ' + i.unit"></p>
                </div>
              </div>
            </button>
            <button type="button" x-show="i.service_price != null" @click="add(i, true)" class="mt-2 w-full text-[11.5px] font-semibold px-2 py-1.5 rounded-lg bg-green-50 text-green-700 hover:bg-green-100" x-text="'+ tindakan dokter: ' + rp(i.service_price)"></button>
          </div>
        </template>
      </div>
    </div>

    <!-- Kanan: keranjang & bayar -->
    <div class="${card} p-4 lg:sticky lg:top-[76px]">
      <div class="relative">
        <template x-if="!patient">
          <div>
            <input type="text" x-model="patientQ" @input="patientOpen=true" @focus="patientOpen=true" @click.outside="patientOpen=false" placeholder="Cari pasien (nama / HP / No. RM) — opsional" class="${inp}" autocomplete="off">
            <div x-show="patientOpen && patientMatches().length" x-cloak class="absolute z-20 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg max-h-64 overflow-y-auto">
              <template x-for="p in patientMatches()" :key="p.id"><button type="button" @click="pickPatient(p)" class="block w-full text-left px-3 py-2 hover:bg-wash"><span class="text-sm font-semibold text-ink" x-text="p.full_name"></span><span class="block text-[11px] text-faint" x-text="[p.rm_number, p.phone].filter(Boolean).join(' · ')"></span></button></template>
            </div>
          </div>
        </template>
        <template x-if="patient">
          <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-tint"><div><p class="text-sm font-bold text-ink" x-text="patient.full_name"></p><p class="text-[11px] text-muted" x-text="[patient.rm_number, patient.phone].filter(Boolean).join(' · ')"></p></div><button type="button" @click="lepasPasien()" aria-label="Lepas pasien" class="ms text-[18px] text-muted">close</button></div>
        </template>
      </div>
      <div class="grid grid-cols-2 gap-2 mt-2" x-show="!patient">
        <input type="text" x-model="customerName" placeholder="Nama pembeli (umum)" class="${inp}">
        <input type="tel" x-model="customerPhone" placeholder="No. WA (untuk struk)" class="${inp}">
      </div>
      <select x-model="doctorId" :disabled="!!kunjungan" @focus="syncPeople()" class="${inp} mt-2"><option value="">Dokter (opsional)</option><template x-for="d in doctorList" :key="d.id"><option :value="d.id" x-text="d.full_name"></option></template></select>

      <div class="mt-3 border-t border-slate-100 pt-3 space-y-2 max-h-[34vh] overflow-y-auto">
        <p x-show="!cart.length" class="text-center text-sm text-faint py-6">Belum ada item. Klik barang di kiri.</p>
        <template x-for="l in cart" :key="l.key">
          <div class="rounded-xl border border-slate-100 p-2.5">
            <div class="flex justify-between gap-2">
              <p class="text-[13px] font-semibold text-ink leading-snug" x-text="l.name"></p>
              <button type="button" @click="remove(l)" class="ms text-[18px] text-faint hover:text-accent-600">delete</button>
            </div>
            <button type="button" x-show="l.service_price != null" @click="toggleService(l)" class="mt-1 text-[11px] font-semibold px-2 py-0.5 rounded-full" :class="l.with_service ? 'bg-green-100 text-green-800' : 'bg-slate-100 text-slate-600'" x-text="l.with_service ? '✓ termasuk tindakan dokter' : 'beli saja (tanpa tindakan)'"></button>
            <div class="flex items-center gap-2 mt-2">
              <div class="flex items-center border border-slate-200 rounded-lg">
                <button type="button" @click="inc(l,-1)" class="px-2 py-1 text-muted">−</button>
                <input type="number" min="1" step="any" x-model.number="l.qty" class="w-12 text-center text-sm border-0 focus:outline-none">
                <button type="button" @click="inc(l,1)" class="px-2 py-1 text-muted">+</button>
              </div>
              <span x-show="!isOwner" class="text-sm text-muted whitespace-nowrap" x-text="'x ' + rp(l.price)"></span>
              <input type="number" min="0" x-show="isOwner" x-model.number="l.price" title="Harga satuan" class="w-[88px] px-2 py-1 border border-slate-200 rounded-lg text-sm text-right">
              <input type="number" min="0" x-show="isOwner && !l.discount_id" x-model.number="l.discount" title="Diskon baris (Rp)" placeholder="Disc" class="w-16 px-2 py-1 border border-slate-200 rounded-lg text-sm text-right">
              <span class="ml-auto text-sm font-bold text-ink whitespace-nowrap" x-text="rp(lineTotal(l))"></span>
            </div>
            <select x-show="discountsFor(l.item_id).length && l.item_id" x-model="l.discount_id" aria-label="Diskon barang" class="mt-2 w-full px-2 py-1 border border-slate-200 rounded-lg text-xs bg-white"><option value="">Tanpa diskon</option><template x-for="d in (l.item_id ? discountsFor(l.item_id) : [])" :key="d.id"><option :value="d.id" x-text="d.name + ' (−' + rp(d.amount) + ')'"></option></template></select>
            <p x-show="l.track_stock && Number(l.qty) > Number(l.stock_qty)" class="text-[11px] text-amber-700 mt-1" x-text="'Stok di aplikasi tinggal ' + l.stock_qty"></p>
          </div>
        </template>
      </div>

      <div class="mt-3 border-t border-slate-100 pt-3 text-sm space-y-1">
        <div class="flex justify-between text-muted"><span>Subtotal</span><span x-text="rp(totals().gross - totals().lineDisc)"></span></div>
        <div class="flex justify-between items-center gap-2 text-muted" x-show="isOwner || discountsFor(null).length"><span>Diskon nota</span>
          <select x-show="discountsFor(null).length" x-model="saleDiscountId" aria-label="Diskon nota" class="ml-auto px-2 py-1 border border-slate-200 rounded-lg text-xs bg-white max-w-[210px]"><option value="">Tanpa diskon</option><template x-for="d in discountsFor(null)" :key="d.id"><option :value="d.id" x-text="d.name + ' (−' + rp(d.amount) + ')'"></option></template></select>
          <input type="number" min="0" x-show="isOwner && !saleDiscountId" x-model.number="saleDiscount" class="w-28 px-2 py-1 border border-slate-200 rounded-lg text-sm text-right"></div>
        <div class="flex justify-between text-xl font-extrabold text-ink pt-1"><span>Total</span><span x-text="rp(totals().total)"></span></div>
      </div>

      <div class="mt-3 space-y-2">
        <template x-for="(p, pi) in payments" :key="pi">
          <div class="rounded-xl bg-wash p-2.5">
            <div class="flex gap-2">
              <select x-model="p.method" class="px-2 py-2 border border-slate-200 rounded-lg text-sm bg-white"><template x-for="m in methods" :key="m"><option :value="m" x-text="methodLabel[m]"></option></template></select>
              <input type="number" min="0" x-model.number="p.amount" class="flex-1 min-w-0 px-3 py-2 border border-slate-200 rounded-lg text-sm text-right font-semibold" placeholder="Nominal">
              <button type="button" @click="setExact(p)" class="px-2 text-[11.5px] font-semibold text-brand-dark bg-white border border-slate-200 rounded-lg">Pas</button>
              <button type="button" x-show="payments.length>1" @click="removePayment(p)" class="ms text-[18px] text-faint">close</button>
            </div>
            <div x-show="p.method==='tunai' && pi===0" class="flex flex-wrap gap-1 mt-2">
              <template x-for="v in quickCash()" :key="v"><button type="button" @click="p.amount=v" class="px-2 py-1 rounded-md bg-white border border-slate-200 text-[11.5px] font-semibold text-slate-700" x-text="rp(v)"></button></template>
            </div>
            <div x-show="p.method==='bpjs' || p.method==='asuransi' || p.method==='transfer' || p.method==='qris' || p.method==='debit'" class="grid grid-cols-2 gap-2 mt-2">
              <input type="text" x-show="p.method==='asuransi'" x-model="p.insurer" placeholder="Nama asuransi" class="px-2 py-1.5 border border-slate-200 rounded-lg text-xs bg-white">
              <input type="text" x-model="p.reference" :placeholder="p.method==='bpjs' ? 'No. SEP / kartu BPJS' : (p.method==='asuransi' ? 'No. polis / klaim' : 'Bukti bayar: no. mutasi / struk (wajib)')" class="px-2 py-1.5 border border-slate-200 rounded-lg text-xs bg-white" :class="p.method==='asuransi' ? '' : 'col-span-2'">
            </div>
          </div>
        </template>
        <button type="button" @click="addPayment()" class="text-[12px] font-semibold text-brand-dark">+ Bayar dengan metode lain (split)</button>
      </div>

      <div class="mt-3 flex justify-between text-sm" x-show="pay().change > 0"><span class="text-muted">Kembalian</span><span class="text-lg font-extrabold text-green-700" x-text="rp(pay().change)"></span></div>
      <p x-show="payErr" x-cloak class="mt-2 p-2 rounded-lg bg-red-50 text-red-700 text-sm" x-text="payErr"></p>
      <div class="mt-3 flex gap-2">
        <button type="button" @click="resetSale()" class="${btnS}">Batal</button>
        <button type="button" @click="checkout()" :disabled="paying || !cart.length" class="${btnP} flex-1 py-3 text-base"><span x-text="paying ? 'Menyimpan...' : 'Bayar ' + rp(totals().total) + '  (F9)'"></span></button>
      </div>
      <button type="button" data-sebagian x-show="bisaSebagian()" x-cloak @click="bayarSebagian()" :disabled="paying" class="${btnS} w-full mt-2" x-text="pay().paid > 0 ? 'Bayar sebagian, sisa ' + rp(pay().short) : 'Bayar nanti, seluruhnya jadi tagihan'"></button>
    </div>
  </div>

  <!-- Berhasil -->
  <div x-show="lastSale" x-cloak class="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
    <div class="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 text-center">
      <span class="ms ms-fill text-[52px] text-green-600">check_circle</span>
      <p class="text-lg font-bold text-ink mt-1">Pembayaran berhasil</p>
      <p class="text-sm text-muted" x-text="lastSale && lastSale.sale_no"></p>
      <p class="mt-3 text-sm text-muted">Kembalian</p>
      <p class="text-3xl font-extrabold text-green-700" x-text="rp(lastSale && lastSale.change_amount)"></p>
      <div class="flex justify-center gap-1 mt-4 text-xs">
        <span class="text-muted self-center mr-1">Kertas thermal:</span>
        <button type="button" @click="setWidth('58')" :class="receiptWidth==='58' ? 'bg-ink text-white' : 'bg-wash'" class="px-2 py-1 rounded">58 mm</button>
        <button type="button" @click="setWidth('80')" :class="receiptWidth==='80' ? 'bg-ink text-white' : 'bg-wash'" class="px-2 py-1 rounded">80 mm</button>
      </div>
      <div class="grid grid-cols-2 gap-2 mt-3">
        <button type="button" @click="print(lastSale,'thermal')" class="${btnS}"><span class="ms text-[18px] align-middle">receipt</span> Struk</button>
        <button type="button" @click="print(lastSale,'a5')" class="${btnS}"><span class="ms text-[18px] align-middle">description</span> Invoice A5</button>
      </div>
      <a x-show="waLink(lastSale)" :href="waLink(lastSale)" target="_blank" rel="noopener" class="mt-2 block ${btnS} text-green-700">Kirim rincian via WhatsApp</a>
      <button type="button" @click="resetSale()" class="${btnP} w-full mt-3 py-3">Transaksi baru</button>
    </div>
  </div>`;
}

function transaksiHtml() {
  return `
  <div x-show="tab==='transaksi'" x-cloak>
    <div class="flex flex-wrap items-end gap-2 mb-3">
      <div><label class="${lbl}">Dari</label><input type="date" x-model="txFrom" class="${inp}"></div>
      <div><label class="${lbl}">Sampai</label><input type="date" x-model="txTo" class="${inp}"></div>
      <button type="button" @click="loadTx()" class="${btnP}">Tampilkan</button>
      <input type="text" x-model="txQ" placeholder="Cari no. nota, pasien, item..." class="${inp} max-w-xs ml-auto">
    </div>
    <div x-show="voidQueue.length" x-cloak class="mb-3 p-3 rounded-xl bg-amber-50 border border-amber-200">
      <p class="text-sm font-semibold text-amber-900" x-text="voidQueue.length + ' pembatalan menunggu persetujuan Owner'"></p>
      <template x-for="s in voidQueue" :key="s.id"><button type="button" @click="txDetail=s; voidReason=''" class="mt-1.5 flex w-full flex-wrap justify-between gap-x-3 text-left text-sm text-amber-900 hover:underline"><span x-text="s.sale_no + ' · ' + (s.void_req_by || '') + ': ' + (s.void_req_reason || '')"></span><b x-text="rp(s.total)"></b></button></template>
    </div>
    <div class="${card} overflow-x-auto">
      <table class="w-full text-sm">
        <thead><tr class="bg-wash text-left text-[11.5px] text-muted uppercase"><th class="px-3 py-2">No. Nota</th><th class="px-3 py-2">Waktu</th><th class="px-3 py-2">Pasien</th><th class="px-3 py-2">Bayar</th><th class="px-3 py-2">Admin</th><th class="px-3 py-2 text-right">Total</th></tr></thead>
        <tbody class="divide-y divide-slate-50">
          <template x-for="s in txFiltered()" :key="s.id">
            <tr @click="txDetail=s; voidReason=''" class="cursor-pointer hover:bg-wash" :class="s.status==='void' ? 'opacity-50 line-through' : ''">
              <td class="px-3 py-2 font-semibold text-ink" x-text="s.sale_no"></td>
              <td class="px-3 py-2 text-muted" x-text="new Date(s.created_at).toLocaleString('id-ID',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})"></td>
              <td class="px-3 py-2" x-text="s.customer_name || 'Umum'"></td>
              <td class="px-3 py-2 text-muted" x-text="methodsOf(s)"></td>
              <td class="px-3 py-2 text-muted" x-text="s.cashier_name"></td>
              <td class="px-3 py-2 text-right font-bold" x-text="rp(s.total)"></td>
            </tr>
          </template>
        </tbody>
      </table>
      <p x-show="txLoading" class="p-6 text-center text-sm text-faint">Memuat...</p>
      <p x-show="!txLoading && !txFiltered().length" class="p-6 text-center text-sm text-faint">Tidak ada transaksi.</p>
    </div>
    <p class="text-xs text-faint mt-2" x-show="txList.length" x-text="txList.filter(s=>s.status!=='void').length + ' transaksi, total ' + rp(txList.filter(s=>s.status!=='void').reduce((a,s)=>a+Number(s.total),0))"></p>

    <div x-show="txDetail" x-cloak class="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" @click.self="txDetail=null">
      <div class="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-5 max-h-[90vh] overflow-y-auto">
        <template x-if="txDetail">
          <div>
            <div class="flex justify-between items-start"><div><p class="text-lg font-bold text-ink" x-text="txDetail.sale_no"></p><p class="text-xs text-muted" x-text="new Date(txDetail.created_at).toLocaleString('id-ID') + ' · ' + (txDetail.cashier_name||'')"></p></div><button type="button" @click="txDetail=null" class="ms text-muted">close</button></div>
            <p x-show="txDetail.status==='void'" class="mt-2 p-2 rounded-lg bg-red-50 text-red-700 text-sm" x-text="'DIBATALKAN oleh ' + (txDetail.voided_by||'-') + ': ' + (txDetail.void_reason||'')"></p>
            <p class="mt-2 text-sm"><b x-text="txDetail.customer_name || 'Umum'"></b> <span class="text-muted" x-text="txDetail.doctor_name ? ' · dr. ' + txDetail.doctor_name : ''"></span></p>
            <table class="w-full text-sm mt-3"><tbody class="divide-y divide-slate-50">
              <template x-for="i in (txDetail.pos_sale_items||[])" :key="i.id"><tr><td class="py-1.5"><span x-text="i.name"></span><span x-show="i.with_service" class="text-[11px] text-green-700"> + tindakan</span><span class="block text-[11px] text-faint" x-text="Number(i.qty) + ' x ' + rp(i.price) + (Number(i.discount)>0 ? ' − ' + rp(i.discount) + (i.discount_name ? ' (' + i.discount_name + ')' : '') : '')"></span></td><td class="text-right font-semibold" x-text="rp(i.line_total)"></td></tr></template>
            </tbody></table>
            <div class="mt-2 border-t pt-2 text-sm space-y-0.5">
              <div class="flex justify-between text-muted"><span x-text="'Diskon' + (txDetail.discount_name ? ' (' + txDetail.discount_name + ')' : '')"></span><span x-text="rp(txDetail.discount)"></span></div>
              <div class="flex justify-between font-bold text-ink"><span>Total</span><span x-text="rp(txDetail.total)"></span></div>
              <template x-for="p in (txDetail.pos_payments||[])" :key="p.id"><div class="flex justify-between text-muted"><span x-text="methodLabel[p.method] + (p.insurer ? ' ' + p.insurer : '') + (p.reference ? ' · ' + p.reference : '') + (!p.settled ? ' (belum cair)' : '')"></span><span x-text="rp(p.amount)"></span></div></template>
              <div class="flex justify-between text-muted" x-show="Number(txDetail.change_amount)>0"><span>Kembali</span><span x-text="rp(txDetail.change_amount)"></span></div>
            </div>
            <div class="grid grid-cols-2 gap-2 mt-4">
              <button type="button" @click="print(txDetail,'thermal')" class="${btnS}">Cetak struk</button>
              <button type="button" @click="print(txDetail,'a5')" class="${btnS}">Invoice A5</button>
            </div>
            <p x-show="txDetail.status!=='void' && txDetail.void_req_at" class="mt-4 p-2 rounded-lg bg-amber-50 text-amber-900 text-sm" x-text="'Pembatalan diajukan ' + (txDetail.void_req_by||'') + ': ' + (txDetail.void_req_reason||'') + '. Menunggu persetujuan Owner.'"></p>
            <div x-show="canVoid(txDetail)" class="mt-3 p-3 rounded-xl bg-red-50/60 border border-red-100">
              <p class="text-xs font-semibold text-red-800 mb-1" x-text="isOwner ? 'Batalkan transaksi' : 'Ajukan pembatalan'"></p>
              <p class="text-[11px] text-red-700 mb-2" x-text="isOwner ? 'Stok dikembalikan dan jurnal dibalik otomatis.' : 'Transaksi tetap berlaku sampai Owner menyetujui.'"></p>
              <input type="text" x-model="voidReason" :placeholder="isOwner && txDetail.void_req_at ? 'Catatan (opsional)' : 'Alasan pembatalan'" class="${inp}">
              <div class="flex gap-2 mt-2">
                <button type="button" @click="voidSale()" :disabled="voidBusy" class="px-3 py-2 rounded-lg text-sm font-semibold text-white bg-accent-600 disabled:opacity-50" x-text="!isOwner ? 'Ajukan' : (txDetail.void_req_at ? 'Setujui pembatalan' : 'Batalkan')"></button>
                <button type="button" x-show="isOwner && txDetail.void_req_at" @click="rejectVoid()" :disabled="voidBusy" class="${btnS}">Tolak</button>
              </div>
            </div>
          </div>
        </template>
      </div>
    </div>
  </div>`;
}

function harianHtml() {
  return `
  <div x-show="tab==='harian'" x-cloak>
    <div class="flex flex-wrap items-end gap-2 mb-4">
      <div><label class="${lbl}">Tanggal</label><input type="date" x-model="dayDate" @change="loadDay()" class="${inp}"></div>
      <div class="ml-auto flex gap-2">
        <button type="button" @click="printDay(receiptWidth)" class="${btnS}"><span class="ms text-[18px] align-middle">receipt</span> Cetak thermal</button>
        <button type="button" @click="printDay('a4')" class="${btnS}"><span class="ms text-[18px] align-middle">print</span> Cetak A4</button>
      </div>
    </div>
    <p x-show="dayLoading" class="text-center text-sm text-faint py-10">Memuat...</p>
    <template x-if="day && !dayLoading">
      <div>
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div class="${card} p-4"><p class="text-[11.5px] font-semibold text-muted uppercase">Penjualan bersih</p><p class="text-2xl font-extrabold text-ink mt-1" x-text="rp(day.total)"></p><p class="text-xs text-faint" x-text="day.count + ' transaksi'"></p></div>
          <div class="${card} p-4"><p class="text-[11.5px] font-semibold text-muted uppercase">Tunai seharusnya di laci</p><p class="text-2xl font-extrabold text-green-700 mt-1" x-text="rp(day.cashIn - day.cashOut - day.deposit)"></p><p class="text-xs text-faint" x-text="'masuk ' + rp(day.cashIn) + ' · keluar ' + rp(day.cashOut + day.deposit)"></p></div>
          <div class="${card} p-4"><p class="text-[11.5px] font-semibold text-muted uppercase">Ditanggung BPJS/asuransi</p><p class="text-2xl font-extrabold text-ink mt-1" x-text="rp(day.receivable)"></p></div>
          <div class="${card} p-4"><p class="text-[11.5px] font-semibold text-muted uppercase">Diskon &amp; batal</p><p class="text-2xl font-extrabold text-ink mt-1" x-text="rp(day.discount)"></p><p class="text-xs text-faint" x-text="day.voidCount + ' dibatalkan (' + rp(day.voidTotal) + ')'"></p></div>
        </div>
        <div class="grid lg:grid-cols-3 gap-3 mt-3">
          <div class="${card} p-4"><p class="font-bold text-ink mb-2">Per metode bayar</p><template x-for="m in day.byMethod" :key="m.method"><div class="flex justify-between text-sm py-1"><span x-text="methodLabel[m.method]"></span><span class="font-semibold" x-text="rp(m.amount)"></span></div></template><p x-show="!day.byMethod.length" class="text-sm text-faint">-</p><p x-show="day.depositTotal" class="mt-1 text-[11px] text-muted" x-text="'Termasuk uang muka tagihan ' + rp(day.depositTotal)"></p></div>
          <div class="${card} p-4"><p class="font-bold text-ink mb-2">Per kategori</p><template x-for="k in day.byKind" :key="k.kind"><div class="flex justify-between text-sm py-1"><span x-text="k.label"></span><span class="font-semibold" x-text="rp(k.amount)"></span></div></template><p x-show="!day.byKind.length" class="text-sm text-faint">-</p></div>
          <div class="${card} p-4"><p class="font-bold text-ink mb-2">Per admin</p><template x-for="c in day.byCashier" :key="c.name"><div class="flex justify-between text-sm py-1"><span x-text="c.name + ' (' + c.count + ')'"></span><span class="font-semibold" x-text="rp(c.amount)"></span></div></template><p x-show="!day.byCashier.length" class="text-sm text-faint">-</p></div>
        </div>
        <div class="grid lg:grid-cols-2 gap-3 mt-3">
          <div class="${card} p-4"><p class="font-bold text-ink mb-2">Terlaris</p><template x-for="i in day.topItems.slice(0,15)" :key="i.name"><div class="flex justify-between text-sm py-1"><span x-text="i.name + ' × ' + i.qty"></span><span class="font-semibold" x-text="rp(i.amount)"></span></div></template><p x-show="!day.topItems.length" class="text-sm text-faint">-</p></div>
          <div class="${card} p-4"><p class="font-bold text-ink mb-2">Kas keluar/masuk lain</p><template x-for="e in dayEntries.filter(x => x.method !== 'modal')" :key="e.id"><div class="flex justify-between text-sm py-1"><span x-text="cashKindLabel(e.kind) + (e.description ? ': ' + e.description : '')"></span><span class="font-semibold" x-text="rp(e.amount)"></span></div></template><p x-show="!dayEntries.filter(x => x.method !== 'modal').length" class="text-sm text-faint">-</p></div>
        </div>
      </div>
    </template>
  </div>`;
}

function katalogHtml() {
  return `
  <div x-show="tab==='katalog'" x-cloak>
    <div class="flex flex-wrap items-center gap-2 mb-3">
      <input type="text" x-model="catQ" placeholder="Cari di katalog..." class="${inp} max-w-xs">
      <select x-model="catKind" class="${inp} max-w-[160px]"><option value="">Semua jenis</option><option value="!">Perlu perhatian</option><template x-for="k in kinds" :key="k.key"><option :value="k.key" x-text="k.label"></option></template></select>
      <div class="ml-auto flex gap-2" x-show="isManager">
        <label class="${btnS} cursor-pointer" :class="impBusy ? 'opacity-50 pointer-events-none' : ''"><span class="ms text-[18px] align-middle">upload_file</span> Impor Excel<input type="file" accept=".xlsx,.xls,.csv" class="hidden" @change="importFile($event)"></label>
        <button type="button" @click="newItem()" class="${btnP}">+ Barang / jasa</button>
      </div>
    </div>
    ${stokAjuanHtml({ inp, btnS, card })}
    <button type="button" x-show="catKind!=='!' && items.some(i=>needsCare(i))" x-cloak @click="catKind='!'" class="mb-3 block w-full text-left p-3 rounded-xl bg-amber-50 border border-amber-200 text-sm font-semibold text-amber-900" x-text="items.filter(i=>i.active!==false && lowStock(i)).length + ' barang di bawah stok minimum, ' + items.filter(i=>i.active!==false && expiring(i)).length + ' mendekati kedaluwarsa. Lihat daftarnya.'"></button>
    <p x-show="impMsg" x-cloak class="mb-3 p-2 rounded-lg bg-tint text-sm text-brand-dark" x-text="impMsg"></p>
    <p x-show="isManager" class="text-[11.5px] text-muted mb-3">Impor Excel: kolom <b>Nama</b> wajib; kolom lain yang dikenali: Jenis, Satuan, Harga Jual, Harga Tindakan, HPP, Stok. Nama yang sudah ada dilewati.</p>
    <div class="${card} overflow-x-auto">
      <table class="w-full text-sm">
        <thead><tr class="bg-wash text-left text-[11.5px] text-muted uppercase"><th class="px-3 py-2">Nama</th><th class="px-3 py-2">Jenis</th><th class="px-3 py-2 text-right">Harga</th><th class="px-3 py-2 text-right">+ Tindakan</th><th class="px-3 py-2 text-right">HPP</th><th class="px-3 py-2 text-right">Stok</th><th class="px-3 py-2"></th></tr></thead>
        <tbody class="divide-y divide-slate-50">
          <template x-for="i in catFiltered()" :key="i.id">
            <tr :class="i.active===false ? 'opacity-40' : ''">
              <td class="px-3 py-2 font-semibold text-ink" x-text="i.name"></td>
              <td class="px-3 py-2 text-muted" x-text="kindLabel(i.kind)"></td>
              <td class="px-3 py-2 text-right" x-text="rp(i.price)"></td>
              <td class="px-3 py-2 text-right text-muted" x-text="i.service_price != null ? rp(i.service_price) : '-'"></td>
              <td class="px-3 py-2 text-right text-muted" x-text="rp(i.cost)"></td>
              <td class="px-3 py-2 text-right" :class="lowStock(i) ? 'text-accent-600 font-bold' : ''" ><span x-text="i.track_stock ? Number(i.stock_qty) + ' ' + i.unit : '-'"></span><span x-show="i.expiry_date && i.track_stock" class="block text-[11px] font-normal" :class="expiring(i) ? 'text-accent-600' : 'text-faint'" x-text="'ED ' + i.expiry_date"></span></td>
              <td class="px-3 py-2 text-right whitespace-nowrap"><template x-if="isManager"><span><button type="button" @click="editItem(i)" class="text-xs font-semibold text-brand-dark mr-2">Ubah</button><button type="button" x-show="i.track_stock" @click="startOpname(i)" class="text-xs font-semibold text-slate-600">Opname</button></span></template></td>
            </tr>
          </template>
        </tbody>
      </table>
      <p x-show="!catFiltered().length" class="p-6 text-center text-sm text-faint">Belum ada barang.</p>
    </div>

    <div x-show="isOwner" class="${card} p-4 mt-4">
      <p class="text-sm font-bold text-ink">Diskon yang boleh dipakai admin</p>
      <p class="text-[11.5px] text-muted mb-3">Hanya Owner yang melihat pengaturan ini. Admin memilih dari daftar ini dan tidak bisa mengetik angka sendiri.</p>
      <div class="flex flex-wrap items-end gap-2">
        <div><label class="${lbl}">Nama diskon</label><input type="text" x-model="discForm.name" placeholder="mis. nama travel" class="${inp}"></div>
        <div><label class="${lbl}">Untuk</label><select x-model="discForm.item_id" class="${inp} max-w-[260px]"><option value="">Seluruh nota</option><template x-for="i in items.filter(x=>x.active!==false)" :key="i.id"><option :value="i.id" x-text="i.name"></option></template></select></div>
        <div><label class="${lbl}" x-text="discForm.item_id ? 'Potongan per satuan (Rp)' : 'Potongan per nota (Rp)'"></label><input type="number" min="0" x-model.number="discForm.amount" class="${inp}"></div>
        <button type="button" @click="addDiscount()" :disabled="discBusy" class="${btnP}">Tambah diskon</button>
      </div>
      <p x-show="!discounts.length" class="mt-3 text-sm text-faint">Belum ada diskon. Admin belum bisa memberi potongan apa pun.</p>
      <div class="mt-3 divide-y divide-slate-50">
        <template x-for="d in discounts" :key="d.id"><div class="flex flex-wrap items-center gap-3 py-2 text-sm" :class="d.active ? '' : 'opacity-50'"><b class="text-ink" x-text="d.name"></b><span class="text-muted" x-text="d.item_id ? itemName(d.item_id) : 'Seluruh nota'"></span><span class="ml-auto font-semibold" x-text="rp(d.amount)"></span><button type="button" @click="toggleDiscount(d)" class="text-xs font-semibold text-brand-dark" x-text="d.active ? 'Nonaktifkan' : 'Aktifkan'"></button></div></template>
      </div>
    </div>

    <div x-show="form" x-cloak class="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <div class="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-5 max-h-[90vh] overflow-y-auto">
        <template x-if="form">
          <div>
            <p class="text-lg font-bold text-ink mb-3" x-text="form.id ? 'Ubah barang / jasa' : 'Barang / jasa baru'"></p>
            <div class="grid grid-cols-2 gap-3">
              <div class="col-span-2"><label class="${lbl}">Nama *</label><input type="text" x-model="form.name" class="${inp}"></div>
              <div><label class="${lbl}">Jenis</label><select x-model="form.kind" class="${inp}"><template x-for="k in kinds" :key="k.key"><option :value="k.key" x-text="k.label"></option></template></select></div>
              <div><label class="${lbl}">Satuan</label><input type="text" x-model="form.unit" placeholder="strip, vial, tablet, x" class="${inp}"></div>
              <div><label class="${lbl}">Harga jual *</label><input type="number" min="0" x-model.number="form.price" class="${inp}"></div>
              <div><label class="${lbl}">Harga + tindakan dokter</label><input type="number" min="0" x-model="form.service_price" placeholder="kosongkan bila tidak ada" class="${inp}"></div>
              <div class="col-span-2 -mt-1 text-[11px] text-muted">Contoh vaksin meningitis: harga jual 300.000 (vaksin dibawa pulang), harga + tindakan 450.000 (disuntik dokter). Selisihnya otomatis masuk Pendapatan Jasa Medis.</div>
              <div><label class="${lbl}">HPP / harga modal per satuan</label><input type="number" min="0" x-model.number="form.cost" class="${inp}"></div>
              <div><label class="${lbl}">Kode / SKU</label><input type="text" x-model="form.sku" class="${inp}"></div>
              <label class="col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" x-model="form.track_stock"> Hitung stok barang ini</label>
              <div x-show="form.track_stock"><label class="${lbl}">Peringatan bila stok ≤</label><input type="number" min="0" x-model.number="form.min_stock" class="${inp}"></div>
              <div x-show="form.track_stock && !form.id"><label class="${lbl}">Stok awal</label><input type="number" min="0" x-model.number="form.initial_stock" class="${inp}"></div>
              <div x-show="form.track_stock"><label class="${lbl}">Kedaluwarsa terdekat</label><input type="date" x-model="form.expiry_date" class="${inp}"></div>
              <label x-show="form.id" class="col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" x-model="form.active"> Aktif (tampil di kasir)</label>
            </div>
            <p x-show="form.id && form.track_stock" class="mt-2 text-[11px] text-muted">Stok tidak diubah di sini. Pakai tombol Opname, atau catat Pembelian stok di tab Kas.</p>
            <p x-show="formErr" class="mt-3 p-2 rounded-lg bg-red-50 text-red-700 text-sm" x-text="formErr"></p>
            <div class="flex justify-end gap-2 mt-4"><button type="button" @click="form=null" class="${btnS}">Batal</button><button type="button" @click="saveItem()" :disabled="formBusy" class="${btnP}" x-text="formBusy ? 'Menyimpan...' : 'Simpan'"></button></div>
          </div>
        </template>
      </div>
    </div>

    <div x-show="opname" x-cloak class="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <div class="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-5">
        <template x-if="opname">
          <div>
            <p class="text-lg font-bold text-ink">Stok opname</p>
            <p class="text-sm text-muted" x-text="opname.item.name + ' · di aplikasi ' + Number(opname.item.stock_qty) + ' ' + opname.item.unit"></p>
            <label class="${lbl} mt-3">Hitungan fisik</label><input type="number" min="0" x-model.number="opname.actual" class="${inp}">
            <label class="${lbl} mt-2">Keterangan</label><input type="text" x-model="opname.reason" placeholder="mis. kedaluwarsa, pecah" class="${inp}">
            <p class="text-[11px] text-muted mt-2"><span x-show="!isOwner">Menunggu persetujuan Owner bila nilainya di atas batas. </span>Selisihnya dibukukan ke Selisih Stok Opname.</p>
            <div class="flex justify-end gap-2 mt-4"><button type="button" @click="opname=null" class="${btnS}">Batal</button><button type="button" @click="saveOpname()" :disabled="opnameBusy" class="${btnP}">Simpan</button></div>
          </div>
        </template>
      </div>
    </div>
  </div>`;
}

function kasHtml() {
  return `
  <div x-show="tab==='kas'" x-cloak class="grid lg:grid-cols-[380px_1fr] gap-4 items-start">
    <div><div class="${card} p-4">
      <p class="font-bold text-ink mb-3">Catat kas keluar / masuk</p>
      <label class="${lbl}">Jenis</label>
      <select x-model="cash.kind" @change="cash.method='tunai'" class="${inp}"><template x-for="k in cashKinds()" :key="k.key"><option :value="k.key" x-text="k.label"></option></template></select>
      <div x-show="cash.kind==='expense'" class="mt-2"><label class="${lbl}">Jenis beban</label><select x-model="cash.account" class="${inp}"><template x-for="a in expenseAccounts" :key="a.code"><option :value="a.code" x-text="a.name"></option></template></select></div>
      <div x-show="cash.kind==='purchase'" class="mt-2 grid grid-cols-3 gap-2">
        <div class="col-span-2"><label class="${lbl}">Barang</label><select x-model="cash.item_id" class="${inp}"><option value="">Pilih barang</option><template x-for="i in items.filter(x=>x.kind==='obat'||x.kind==='vaksin'||x.track_stock)" :key="i.id"><option :value="i.id" x-text="i.name"></option></template></select></div>
        <div><label class="${lbl}">Jumlah</label><input type="number" min="0" x-model.number="cash.qty" class="${inp}"></div>
      </div>
      <div class="mt-2"><label class="${lbl}" x-text="cash.kind==='purchase' ? 'Total harga beli' : 'Nominal'"></label><input type="number" min="0" x-model.number="cash.amount" class="${inp}"></div>
      <div class="mt-2" x-show="cash.kind!=='deposit'"><label class="${lbl}">Dibayar dari</label><select x-model="cash.method" class="${inp}"><template x-for="m in cashMethods()" :key="m.key"><option :value="m.key" x-text="m.label"></option></template></select></div>
      <div x-show="cash.kind==='asset'" class="mt-2 grid grid-cols-2 gap-2">
        <div><label class="${lbl}">Umur pakai (bulan)</label><input type="number" min="1" x-model.number="cash.life_months" class="${inp}"></div>
        <div><label class="${lbl}">Nilai sisa</label><input type="number" min="0" x-model.number="cash.residual" class="${inp}"></div>
        <p class="col-span-2 text-[11.5px] text-muted">Nilainya berkurang tiap bulan sebagai Beban Penyusutan. Untuk alat lama, isi taksiran nilainya sekarang dan sisa umur pakainya.</p>
      </div>
      <div x-show="cash.kind==='loan_pay'" class="mt-2"><label class="${lbl}">Bunga di dalamnya</label><input type="number" min="0" x-model.number="cash.interest" class="${inp}"></div>
      <div class="mt-2" x-show="isManager"><label class="${lbl}">Tanggal</label><input type="date" x-model="cash.entry_date" class="${inp}"></div>
      <div class="mt-2"><label class="${lbl}" x-text="cash.kind==='asset' ? 'Nama alat' : 'Keterangan'"></label><input type="text" x-model="cash.description" :placeholder="cash.kind==='asset' ? 'mis. kulkas vaksin' : 'mis. beli galon, bayar listrik'" class="${inp}"></div>
      <p x-show="cash.kind==='purchase'" class="mt-2 text-[11.5px] text-muted">Stok dan kas berubah sesudah apoteker menyetujui.</p>
      <p x-show="cashErr" class="mt-2 p-2 rounded-lg bg-red-50 text-red-700 text-sm" x-text="cashErr"></p>
      <button type="button" @click="saveCash()" :disabled="cashBusy" class="${btnP} w-full mt-3" x-text="cashBusy ? 'Menyimpan...' : 'Simpan'"></button>
    </div>${tutupKasHtml({ inp, lbl, btnP, card })}</div>
    <div>
      <div class="flex flex-wrap items-end gap-2 mb-3">
        <div><label class="${lbl}">Dari</label><input type="date" x-model="cashFrom" class="${inp}"></div>
        <div><label class="${lbl}">Sampai</label><input type="date" x-model="cashTo" class="${inp}"></div>
        <button type="button" @click="loadCash()" class="${btnS}">Tampilkan</button>
      </div>
      <div x-show="beliAjuan.length" x-cloak class="${card} p-4 mb-3">
        <p class="font-bold text-ink">Pembelian yang belum disetujui</p>
        <p x-show="tunaiTertunda()" class="text-[11.5px] text-muted" x-text="rp(tunaiTertunda()) + ' dibayar tunai dan belum mengurangi saldo kas di sistem.'"></p>
        <template x-for="a in beliAjuan" :key="a.id"><div class="flex flex-wrap justify-between gap-x-3 py-2 border-t border-slate-50 text-sm">
          <span class="flex-1 min-w-[200px]"><b class="text-ink" x-text="a.item_name"></b> <span x-text="Number(a.qty) + ' ' + (a.unit || '') + ', ' + a.entry_date + ', dicatat ' + (a.requested_by_name || '-')"></span><span class="block text-[11.5px]" :class="a.status==='rejected' ? 'text-accent-600 font-semibold' : 'text-muted'" x-text="a.status==='rejected' ? 'Ditolak ' + a.decided_by_name + ': ' + a.note : 'Menunggu apoteker'"></span></span>
          <span class="font-semibold" x-text="rp(a.amount)"></span>
        </div></template>
      </div>
      <p x-show="isOwner && cashList.some(e=>beliSendiri(e))" x-cloak class="mb-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900" x-text="cashList.filter(e=>beliSendiri(e)).length + ' pembelian dicatat apoteker sendiri tanpa pemeriksa kedua, total ' + rp(cashList.filter(e=>beliSendiri(e)).reduce((n,e)=>n+Number(e.amount),0)) + '.'"></p>
      <div class="${card} overflow-x-auto">
        <table class="w-full text-sm">
          <thead><tr class="bg-wash text-left text-[11.5px] text-muted uppercase"><th class="px-3 py-2">Tanggal</th><th class="px-3 py-2">Jenis</th><th class="px-3 py-2">Keterangan</th><th class="px-3 py-2">Dari</th><th class="px-3 py-2">Oleh</th><th class="px-3 py-2 text-right">Nominal</th></tr></thead>
          <tbody class="divide-y divide-slate-50">
            <template x-for="e in cashList" :key="e.id"><tr :class="e.voided_at ? 'opacity-60' : ''">
              <td class="px-3 py-2 text-muted" x-text="e.entry_date"></td>
              <td class="px-3 py-2" x-text="cashKindLabel(e.kind) + (e.account ? ' · ' + accountName(e.account) : '')"></td>
              <td class="px-3 py-2"><span x-text="e.description || '-'"></span><span x-show="e.voided_at" class="block text-[11.5px] text-accent-600" x-text="'Dibatalkan ' + (e.voided_by_name || '') + ': ' + e.void_reason"></span></td>
              <td class="px-3 py-2 text-muted" x-text="e.method"></td>
              <td class="px-3 py-2 text-muted"><span x-text="e.created_by_name || '-'"></span><span x-show="e.approved_by" class="block text-[11.5px]" :class="beliSendiri(e) ? 'text-amber-800 font-semibold' : ''" x-text="beliSendiri(e) ? 'Dicatat apoteker sendiri' : 'Disetujui ' + e.approved_by_name"></span></td>
              <td class="px-3 py-2 text-right font-semibold"><span :class="e.voided_at ? 'line-through' : ''" x-text="rp(e.amount)"></span><button type="button" x-show="canVoidCash(e)" @click="voidCash(e)" class="block ml-auto text-xs font-semibold text-accent-600">Batalkan</button></td>
            </tr></template>
          </tbody>
        </table>
        <p x-show="!cashList.length" class="p-6 text-center text-sm text-faint">Belum ada catatan.</p>
      </div>
    </div>
  </div>`;
}

function piutangHtml() {
  return `
  <div x-show="tab==='piutang' && isManager" x-cloak>
    <div class="grid grid-cols-3 gap-3 mb-3">
      <div class="${card} p-4"><p class="text-[11.5px] font-semibold text-muted uppercase">Total belum cair</p><p class="text-2xl font-extrabold text-ink mt-1" x-text="rp(recvTotal())"></p></div>
      <div class="${card} p-4"><p class="text-[11.5px] font-semibold text-muted uppercase">BPJS</p><p class="text-2xl font-extrabold text-ink mt-1" x-text="rp(recvTotal('bpjs'))"></p></div>
      <div class="${card} p-4"><p class="text-[11.5px] font-semibold text-muted uppercase">Asuransi</p><p class="text-2xl font-extrabold text-ink mt-1" x-text="rp(recvTotal('asuransi'))"></p></div>
    </div>
    <div class="${card} overflow-x-auto">
      <table class="w-full text-sm">
        <thead><tr class="bg-wash text-left text-[11.5px] text-muted uppercase"><th class="px-3 py-2">Tanggal</th><th class="px-3 py-2">Nota</th><th class="px-3 py-2">Pasien</th><th class="px-3 py-2">Penjamin</th><th class="px-3 py-2">Referensi</th><th class="px-3 py-2 text-right">Nominal</th><th class="px-3 py-2"></th></tr></thead>
        <tbody class="divide-y divide-slate-50">
          <template x-for="p in recvList" :key="p.id"><tr>
            <td class="px-3 py-2 text-muted" x-text="p.pos_sales.sale_date"></td>
            <td class="px-3 py-2 font-semibold" x-text="p.pos_sales.sale_no"></td>
            <td class="px-3 py-2" x-text="p.pos_sales.customer_name || 'Umum'"></td>
            <td class="px-3 py-2" x-text="methodLabel[p.method] + (p.insurer ? ' ' + p.insurer : '')"></td>
            <td class="px-3 py-2 text-muted" x-text="p.reference || '-'"></td>
            <td class="px-3 py-2 text-right font-semibold" x-text="rp(p.amount)"></td>
            <td class="px-3 py-2 text-right"><button type="button" @click="openSettle(p)" class="text-xs font-semibold text-green-700">Tandai cair</button></td>
          </tr></template>
        </tbody>
      </table>
      <p x-show="recvLoading" class="p-6 text-center text-sm text-faint">Memuat...</p>
      <p x-show="!recvLoading && !recvList.length" class="p-6 text-center text-sm text-faint">Tidak ada piutang terbuka.</p>
    </div>
    <div x-show="settle" x-cloak class="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <div class="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-5">
        <template x-if="settle">
          <div>
            <p class="text-lg font-bold text-ink">Klaim cair</p>
            <p class="text-sm text-muted" x-text="settle.pay.pos_sales.sale_no + ' · tagihan ' + rp(settle.pay.amount)"></p>
            <label class="${lbl} mt-3">Nominal yang diterima</label><input type="number" min="0" x-model.number="settle.received" class="${inp}">
            <label class="${lbl} mt-2">Masuk ke</label><select x-model="settle.method" class="${inp}"><option value="bank">Bank</option><option value="tunai">Kas tunai</option></select>
            <label class="${lbl} mt-2">Tanggal cair</label><input type="date" x-model="settle.date" class="${inp}">
            <p class="text-[11px] text-muted mt-2">Bila yang cair lebih kecil, selisihnya dibukukan ke Selisih Klaim.</p>
            <div class="flex justify-end gap-2 mt-4"><button type="button" @click="settle=null" class="${btnS}">Batal</button><button type="button" @click="doSettle()" :disabled="settleBusy" class="${btnP}">Simpan</button></div>
          </div>
        </template>
      </div>
    </div>
  </div>`;
}

function keuanganHtml() {
  const row = (label, val, cls = '') => `<div class="flex justify-between py-1 ${cls}"><span>${label}</span><span x-text="rp(${val})"></span></div>`;
  return `
  <div x-show="tab==='keuangan' && isOwner" x-cloak>
    <div class="flex flex-wrap items-end gap-2 mb-4">
      <div><label class="${lbl}">Laba rugi &amp; arus kas dari</label><input type="date" x-model="plFrom" class="${inp}"></div>
      <div><label class="${lbl}">sampai</label><input type="date" x-model="plTo" class="${inp}"></div>
      <div><label class="${lbl}">Neraca per</label><input type="date" x-model="bsDate" class="${inp}"></div>
      <button type="button" @click="loadFin()" class="${btnP}">Hitung</button>
    </div>
    <p x-show="finLoading" class="text-center text-sm text-faint py-10">Menghitung...</p>
    <p x-show="finErr" x-cloak class="p-3 rounded-lg bg-red-50 text-red-700 text-sm" x-text="finErr"></p>
    <template x-if="fin && !finLoading">
      <div class="grid lg:grid-cols-2 gap-4 items-start">
        <div class="${card} p-5 text-sm">
          <div class="flex justify-between items-center mb-2"><p class="font-bold text-ink text-base">Laba Rugi</p><button type="button" @click="printPL()" class="${btnS} py-1">Cetak</button></div>
          <p class="text-[11.5px] font-bold text-muted uppercase mt-2">Pendapatan</p>
          <template x-for="r in fin.pl.revenue.filter(r=>r.amount)" :key="r.code"><div class="flex justify-between py-1 pl-3"><span x-text="r.name"></span><span class="whitespace-nowrap pl-2" x-text="rp(r.amount)"></span></div></template>
          <template x-for="r in fin.pl.contra.filter(r=>r.amount)" :key="r.code"><div class="flex justify-between py-1 pl-3 text-muted"><span x-text="r.name"></span><span class="whitespace-nowrap pl-2" x-text="rp(-r.amount)"></span></div></template>
          ${row('Pendapatan bersih', 'fin.pl.netRevenue', 'font-bold border-t border-slate-200 mt-1')}
          <template x-for="r in fin.pl.cogs.filter(r=>r.amount)" :key="r.code"><div class="flex justify-between py-1 pl-3 text-muted"><span x-text="r.name"></span><span class="whitespace-nowrap pl-2" x-text="rp(-r.amount)"></span></div></template>
          ${row('Laba kotor', 'fin.pl.grossProfit', 'font-bold border-t border-slate-200 mt-1')}
          <p class="text-[11.5px] font-bold text-muted uppercase mt-3">Beban operasional</p>
          <template x-for="r in fin.pl.expense.filter(r=>r.amount)" :key="r.code"><div class="flex justify-between py-1 pl-3"><span x-text="r.name"></span><span class="whitespace-nowrap pl-2" x-text="rp(-r.amount)"></span></div></template>
          <p x-show="!fin.pl.expense.some(r=>r.amount)" class="pl-3 text-faint py-1">Belum ada beban tercatat</p>
          <div class="flex justify-between py-2 mt-2 border-t-2 border-ink text-base font-extrabold" :class="fin.pl.netIncome >= 0 ? 'text-green-700' : 'text-accent-600'"><span x-text="fin.pl.netIncome >= 0 ? 'Laba bersih' : 'Rugi bersih'"></span><span x-text="rp(fin.pl.netIncome)"></span></div>
        </div>
        <div class="${card} p-5 text-sm">
          <div class="flex justify-between items-center mb-2"><p class="font-bold text-ink text-base">Neraca</p><button type="button" @click="printBS()" class="${btnS} py-1">Cetak</button></div>
          <p class="text-[11.5px] font-bold text-muted uppercase mt-2">Aset</p>
          <template x-for="r in fin.bs.assets.filter(r=>r.amount)" :key="r.code"><div class="flex justify-between py-1 pl-3" :class="r.amount < 0 && r.code !== '1591' ? 'text-accent-600' : ''"><span x-text="r.name"></span><span class="whitespace-nowrap pl-2" x-text="rp(r.amount)"></span></div></template>
          ${row('Total aset', 'fin.bs.totalAssets', 'font-bold border-t border-slate-200 mt-1')}
          <p class="text-[11.5px] font-bold text-muted uppercase mt-3">Kewajiban</p>
          <template x-for="r in fin.bs.liabilities.filter(r=>r.amount)" :key="r.code"><div class="flex justify-between py-1 pl-3"><span x-text="r.name"></span><span class="whitespace-nowrap pl-2" x-text="rp(r.amount)"></span></div></template>
          ${row('Total kewajiban', 'fin.bs.totalLiab', 'font-bold border-t border-slate-200 mt-1')}
          <p class="text-[11.5px] font-bold text-muted uppercase mt-3">Ekuitas</p>
          <template x-for="r in fin.bs.equity.filter(r=>r.amount)" :key="r.code"><div class="flex justify-between py-1 pl-3"><span x-text="r.name"></span><span class="whitespace-nowrap pl-2" x-text="rp(r.amount)"></span></div></template>
          <div class="flex justify-between py-1 pl-3"><span>Laba ditahan &amp; laba berjalan</span><span x-text="rp(fin.bs.earnings)"></span></div>
          ${row('Total ekuitas', 'fin.bs.totalEquity', 'font-bold border-t border-slate-200 mt-1')}
          <div class="flex justify-between py-2 mt-2 border-t-2 border-ink font-extrabold"><span>Kewajiban + Ekuitas</span><span x-text="rp(fin.bs.totalLiab + fin.bs.totalEquity)"></span></div>
          <p class="text-[11.5px] mt-1" :class="fin.bs.balanced ? 'text-green-700' : 'text-accent-600'" x-text="fin.bs.balanced ? '✓ Seimbang' : 'Tidak seimbang, hubungi pengembang'"></p>
          <p x-show="fin.bs.assets.some(r=>r.code==='1301' && r.amount<0)" class="text-[11.5px] mt-2 p-2 rounded-lg bg-amber-50 text-amber-800">Persediaan minus artinya ada barang terjual yang stok awal atau pembeliannya belum dicatat. Catat lewat Pembelian stok atau isi Stok awal di katalog.</p>
        </div>
        ${arusKasHtml({ btnS, card })}
        <p class="lg:col-span-2 text-[11.5px] text-muted">Semua angka disusun otomatis dari jurnal: tiap penjualan, pembatalan, pengeluaran, pembelian stok, opname, setoran modal dan pencairan klaim langsung membentuk jurnal berpasangan, jadi neraca selalu seimbang.</p>
      </div>
    </template>
  </div>`;
}

export function posPage() {
  const user = me();
  if (!canOpenPos(user)) {
    return `<div class="min-h-screen flex items-center justify-center bg-wash p-6"><div class="${card} p-8 max-w-sm text-center"><span class="ms text-[44px] text-faint">lock</span><p class="font-bold text-ink mt-2">Menu POS tidak tersedia untuk akun ini</p><p class="text-sm text-muted mt-1">Minta Owner atau Admin memberi peran Kasir.</p><a href="#/login" class="${btnP} inline-block mt-4">Kembali</a></div></div>`;
  }
  return `
  <div x-data="posApp()" class="min-h-screen bg-wash">
    <header class="sticky top-0 z-30 bg-white border-b border-slate-100">
      <div class="px-4 h-[60px] flex items-center gap-3">
        <a :href="home || null" class="flex items-center gap-2 shrink-0"><img src="assets/logos/medconnect-logo.svg" alt="" class="h-7 w-auto"><span class="hidden sm:block leading-tight"><span class="block font-extrabold text-[13.5px] text-ink">MedConnect POS</span><span class="block text-[10.5px] text-faint font-semibold">${CONFIG.APP_NAME}</span></span></a>
        <nav class="flex-1 flex gap-1 overflow-x-auto mx-2">${tabsHtml()}</nav>
        <div class="flex items-center gap-2 shrink-0">
          <span class="hidden md:block text-right leading-tight"><span class="block text-sm font-semibold text-ink" x-text="myName"></span><span class="block text-[10.5px] text-faint" x-text="isOwner ? 'Owner' : '${user.role === 'manager' ? 'Manager' : 'Admin'}'"></span></span>
          <a x-show="home" :href="home" class="p-2 rounded-lg hover:bg-wash" title="Kembali ke dashboard"><span class="ms text-[21px] text-muted">dashboard</span></a>
          <button type="button" @click="logout()" class="p-2 rounded-lg hover:bg-wash" title="Keluar"><span class="ms text-[21px] text-muted">logout</span></button>
        </div>
      </div>
    </header>
    <main class="p-4 max-w-[1500px] mx-auto">
      ${kasirHtml()}
      ${peringatanHtml({ inp, btnS, card })}
      ${transaksiHtml()}
      ${tagihanHtml({ inp, lbl, btnP, btnS, card })}
      ${harianHtml()}
      ${katalogHtml()}
      ${kasHtml()}
      ${piutangHtml()}
      ${keuanganHtml()}
    </main>
    <div x-show="toast" x-cloak x-transition class="fixed bottom-5 left-1/2 -translate-x-1/2 z-[60] px-4 py-2.5 rounded-xl shadow-lg text-sm font-semibold text-white" :class="toastErr ? 'bg-accent-600' : 'bg-ink'" x-text="toast"></div>
  </div>`;
}
