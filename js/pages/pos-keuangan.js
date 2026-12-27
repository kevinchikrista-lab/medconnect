// ---------------------------------------------------------------------------
// POS: tab Peringatan, arus kas, alat klinik & pinjaman, dan kotak peringatan
// di dashboard.
//
// Digabungkan ke window.posApp() di pos.js. Semua angka dan aturan siapa boleh
// melihat apa ada di server, lihat supabase-arus-kas-peringatan.sql.
// ---------------------------------------------------------------------------
import { supabase } from '../supabase.js';
import { rp, openPrintWindow, printFinance } from '../pos-print.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export const LEVEL = {
  bahaya: { label: 'Tangani hari ini', icon: 'error', kotak: 'bg-red-50 border-red-200', teks: 'text-red-800', ikon: 'text-red-600' },
  awas: { label: 'Tangani minggu ini', icon: 'warning', kotak: 'bg-amber-50 border-amber-200', teks: 'text-amber-900', ikon: 'text-amber-600' },
  info: { label: 'Perlu dilengkapi', icon: 'info', kotak: 'bg-slate-50 border-slate-200', teks: 'text-slate-700', ikon: 'text-slate-500' },
};
const SECTION = { operasi: 'Operasional', investasi: 'Investasi', pendanaan: 'Pendanaan' };
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

// Batas yang boleh diatur Owner: [kunci, tulisan, satuan].
export const BATAS = [
  ['kas_hari_aman', 'Kas harus cukup untuk pengeluaran', 'hari'],
  ['kas_minimum', 'Kas dan bank paling sedikit (0 = tidak dipakai)', 'Rp'],
  ['stok_hari_aman', 'Peringatkan bila stok diperkirakan habis dalam', 'hari'],
  ['opname_hari', 'Stok opname paling lambat setiap', 'hari'],
  ['hutang_hari', 'Tempo hutang supplier', 'hari'],
  ['piutang_hari', 'Klaim BPJS/asuransi dianggap lama sesudah', 'hari'],
  ['tagihan_hari', 'Tagihan pasien dianggap lama sesudah', 'hari'],
];

export function buildCashflow(j) {
  const n = (x) => Number(x) || 0;
  const rows = (j.rows || []).map(r => ({ ...r, amount: n(r.amount) }));
  const sections = Object.keys(SECTION).map(k => {
    const isi = rows.filter(r => r.section === k);
    return { key: k, label: SECTION[k], rows: isi, total: r2(isi.reduce((a, r) => a + r.amount, 0)) };
  });
  const awal = r2(n(j.awal && j.awal.tunai) + n(j.awal && j.awal.bank));
  const akhir = r2(n(j.akhir && j.akhir.tunai) + n(j.akhir && j.akhir.bank));
  const net = r2(sections.reduce((a, s) => a + s.total, 0));
  return {
    sections, awal, akhir, net, tunai: n(j.akhir && j.akhir.tunai), bank: n(j.akhir && j.akhir.bank),
    cocok: Math.abs(awal + net - akhir) < 1,
    bulan: (j.bulan || []).map(b => ({ label: BULAN[Number(b.month.slice(5)) - 1] + ' ' + b.month.slice(0, 4), omzet: n(b.omzet), laba: n(b.laba), masuk: n(b.masuk), keluar: n(b.keluar), saldo: n(b.saldo) })),
  };
}

export function keuanganState({ rpc }) {
  return {
    alerts: [], alertsErr: '', alertsLoaded: false, alertBusy: '', levelInfo: LEVEL, batas: BATAS,
    cf: null, cfErr: '',

    async loadAlerts() {
      const r = await rpc('pos_alerts', {});
      this.alertsErr = r.error ? 'Peringatan gagal dimuat: ' + r.error : '';
      if (!r.error) this.alerts = Array.isArray(r.data) ? r.data : [];
      this.alertsLoaded = true;
    },
    alertCount() { return this.alerts.filter(a => a.level !== 'info').length; },
    alertsOf(level) { return this.alerts.filter(a => a.level === level); },
    openAlert(a) {
      if (String(a.tab).startsWith('#')) { window.location.hash = a.tab.slice(1); return; }
      if (a.tab === 'katalog') this.catKind = '!';
      this.go(a.tab);
    },
    async alertAction(key) {
      const opname = key === 'opname';
      if (!confirm(opname ? 'Semua stok sudah dihitung dan selisihnya sudah dimasukkan lewat Opname?' : 'Nilai persediaan di neraca akan disamakan dengan stok x HPP. Selisihnya masuk ke HPP bulan ini. Lanjutkan?')) return;
      this.alertBusy = key;
      const r = await rpc(opname ? 'pos_opname_finish' : 'pos_inventory_revalue', {});
      this.alertBusy = '';
      if (r.error) { this.flash(r.error, true); return; }
      this.flash(opname ? 'Opname dicatat selesai' : 'Nilai persediaan disamakan');
      this.fin = null; this.loadAlerts();
    },
    async saveBatas(key, value) { await this.saveSetting(key, value); this.loadAlerts(); },

    async loadCashflow() {
      const r = await rpc('pos_report_cashflow', { p_from: this.plFrom, p_to: this.plTo });
      this.cfErr = r.error ? 'Arus kas gagal dihitung: ' + r.error : '';
      this.cf = r.error ? null : buildCashflow(r.data);
    },
    printCF() {
      const c = this.cf; if (!c) return;
      printFinance(openPrintWindow(), 'Laporan Arus Kas', this.plFrom + ' s/d ' + this.plTo, [
        { title: 'Kas awal', rows: [{ label: 'Kas dan bank', value: c.awal, cls: 't' }] },
        ...c.sections.filter(s => s.rows.length).map(s => ({ title: s.label, rows: [...s.rows.map(r => ({ label: r.label, value: r.amount, cls: 'i' })), { label: 'Arus kas ' + s.label.toLowerCase(), value: s.total, cls: 't' }] })),
        { title: 'Kas akhir', rows: [{ label: 'Kenaikan (penurunan) kas', value: c.net, cls: 'i' }, { label: 'Kas tunai', value: c.tunai, cls: 'i' }, { label: 'Bank', value: c.bank, cls: 'i' }, { label: 'Kas dan bank', value: c.akhir, cls: 't' }] },
      ]);
    },

    // ---- koreksi catatan kas ----
    canVoidCash(e) { return this.isOwner && !e.voided_at && e.kind !== 'purchase' && e.account !== '6109'; },
    async voidCash(e) {
      const alasan = prompt('Batalkan catatan ' + rp(e.amount) + ' (' + (e.description || this.cashKindLabel(e.kind)) + ')? Tulis alasannya.');
      if (!alasan || !alasan.trim()) return;
      const r = await rpc('pos_cash_void', { p_id: e.id, p_reason: alasan });
      if (r.error) { this.flash(r.error, true); return; }
      this.flash('Catatan dibatalkan'); this.fin = null; this.loadCash();
    },
  };
}

const kartuPeringatan = (aksi) => `
  <div class="flex items-start gap-3 p-3.5 rounded-xl border" :class="levelInfo[a.level].kotak" :data-alert="a.key">
    <span class="ms text-[22px] shrink-0" :class="levelInfo[a.level].ikon" x-text="levelInfo[a.level].icon"></span>
    <div class="flex-1 min-w-0">
      <p class="text-sm font-bold" :class="levelInfo[a.level].teks"><span x-text="a.title"></span><span x-show="a.n" x-text="' (' + a.n + ')'"></span><span x-show="a.amount != null">: <span class="whitespace-nowrap" x-text="rp(a.amount)"></span></span></p>
      <p x-show="a.detail" class="text-[12.5px] text-slate-700 break-words" x-text="a.detail"></p>
    </div>
    ${aksi}
  </div>`;

export function peringatanHtml({ inp, btnS, card }) {
  return `
  <div x-show="tab==='peringatan'" x-cloak class="max-w-4xl mx-auto">
    <div class="flex items-center justify-between gap-2 mb-3"><p class="text-lg font-bold text-ink">Peringatan</p><button type="button" @click="loadAlerts()" class="${btnS}">Periksa lagi</button></div>
    <p x-show="alertsErr" class="p-3 rounded-lg bg-red-50 text-red-700 text-sm" x-text="alertsErr"></p>
    <p x-show="!alertsLoaded" class="text-center text-sm text-faint py-10">Memeriksa...</p>
    <div x-show="alertsLoaded && !alertsErr && !alerts.length" class="${card} p-8 text-center"><span class="ms text-[40px] text-green-600">task_alt</span><p class="font-bold text-ink mt-1">Tidak ada yang perlu ditangani</p></div>
    <template x-for="lv in ['bahaya','awas','info']" :key="lv"><div x-show="alertsOf(lv).length" class="mb-5">
      <p class="text-[12px] font-bold text-muted mb-2" x-text="levelInfo[lv].label"></p>
      <div class="space-y-2"><template x-for="a in alertsOf(lv)" :key="a.key">${kartuPeringatan(`
        <div class="flex flex-col sm:flex-row gap-1.5 shrink-0">
          <button type="button" x-show="a.key==='opname' || a.key==='persediaan_beda'" @click="alertAction(a.key)" :disabled="!!alertBusy" class="${btnS} !py-1.5 !text-[12.5px]" x-text="a.key==='opname' ? 'Sudah selesai' : 'Samakan'"></button>
          <button type="button" @click="openAlert(a)" class="${btnS} !py-1.5 !text-[12.5px]">Buka</button>
        </div>`)}</template></div>
    </div></template>
    <details x-show="isOwner" class="${card} p-4 mt-6"><summary class="font-bold text-ink text-sm cursor-pointer">Atur batas peringatan</summary>
      <div class="mt-3 divide-y divide-slate-50"><template x-for="b in batas" :key="b[0]"><label class="flex items-center justify-between gap-3 py-2 text-sm"><span x-text="b[1]"></span>
        <span class="flex items-center gap-1.5 shrink-0"><span x-show="b[2]==='Rp'" class="text-muted">Rp</span><input type="number" min="0" :value="settings[b[0]] ?? ''" @change="saveBatas(b[0], $event.target.value)" class="${inp} !w-28 !py-1 text-right"><span x-show="b[2]!=='Rp'" class="text-muted" x-text="b[2]"></span></span></label></template></div>
    </details>
  </div>`;
}

export function arusKasHtml({ btnS, card }) {
  const minus = (v) => `:class="${v} < 0 ? 'text-accent-600' : ''"`;
  return `
      <div class="${card} p-5 text-sm">
        <div class="flex justify-between items-center mb-2"><p class="font-bold text-ink text-base">Arus Kas</p><button type="button" x-show="cf" @click="printCF()" class="${btnS} py-1">Cetak</button></div>
        <p x-show="cfErr" class="p-3 rounded-lg bg-red-50 text-red-700" x-text="cfErr"></p>
        <template x-if="cf"><div>
          <div class="flex justify-between py-1 font-bold"><span>Kas awal</span><span x-text="rp(cf.awal)"></span></div>
          <template x-for="s in cf.sections.filter(s=>s.rows.length)" :key="s.key"><div>
            <p class="text-[12px] font-bold text-muted mt-3" x-text="s.label"></p>
            <template x-for="r in s.rows" :key="r.label"><div class="flex justify-between gap-3 py-1 pl-3"><span x-text="r.label"></span><span class="whitespace-nowrap" ${minus('r.amount')} x-text="rp(r.amount)"></span></div></template>
            <div class="flex justify-between py-1 font-bold border-t border-slate-200 mt-1"><span x-text="'Arus kas ' + s.label.toLowerCase()"></span><span ${minus('s.total')} x-text="rp(s.total)"></span></div>
          </div></template>
          <p x-show="!cf.sections.some(s=>s.rows.length)" class="py-2 text-faint">Tidak ada uang masuk atau keluar pada periode ini.</p>
          <div class="flex justify-between py-2 mt-2 border-t-2 border-ink text-base font-extrabold"><span>Kas akhir</span><span ${minus('cf.akhir')} x-text="rp(cf.akhir)"></span></div>
          <p class="text-[12px] text-muted" x-text="'Tunai ' + rp(cf.tunai) + ', bank ' + rp(cf.bank)"></p>
          <p x-show="!cf.cocok" class="text-[12px] text-accent-600">Tidak cocok dengan saldo kas di neraca, hubungi pengembang.</p>
        </div></template>
      </div>
      <div x-show="cf" class="${card} p-5 text-sm overflow-x-auto">
        <p class="font-bold text-ink text-base mb-2">Enam bulan terakhir</p>
        <table class="w-full tabular-nums"><thead><tr class="text-[12px] text-muted text-right"><th class="py-1 text-left">Bulan</th><th class="pl-3">Pendapatan</th><th class="pl-3">Laba</th><th class="pl-3">Kas masuk</th><th class="pl-3">Kas keluar</th><th class="pl-3">Saldo kas</th></tr></thead>
          <tbody><template x-for="b in (cf ? cf.bulan : [])" :key="b.label"><tr class="border-t border-slate-100 text-right whitespace-nowrap"><td class="py-1.5 text-left font-semibold" x-text="b.label"></td><td class="pl-3" x-text="rp(b.omzet)"></td><td class="pl-3" ${minus('b.laba')} x-text="rp(b.laba)"></td><td class="pl-3" x-text="rp(b.masuk)"></td><td class="pl-3" x-text="rp(b.keluar)"></td><td class="pl-3 font-semibold" ${minus('b.saldo')} x-text="rp(b.saldo)"></td></tr></template></tbody></table>
      </div>`;
}

// ---- Kotak di dashboard admin ---------------------------------------------------
// Diam bila tidak ada yang perlu ditangani, atau bila gagal dimuat: dashboard
// bukan tempat untuk pesan galat kasir.
window.peringatanDashboard = function () {
  return {
    alerts: [], levelInfo: LEVEL, rp,
    async init() {
      const r = await supabase.rpc('pos_alerts', {});
      if (Array.isArray(r)) this.alerts = r.filter(a => a.level !== 'info');
    },
    buka(tab) {
      if (String(tab).startsWith('#')) { window.location.hash = tab.slice(1); return; }
      sessionStorage.setItem('pos_tab', tab); window.location.hash = '/poscashier';
    },
  };
};
export function peringatanDashboardHtml() {
  return `
  <div x-data="peringatanDashboard()" x-show="alerts.length" x-cloak data-peringatan class="mb-6">
    <div class="flex items-center justify-between mb-2"><h3 class="font-semibold text-gray-800" x-text="alerts.length + ' hal perlu ditangani'"></h3><button type="button" @click="buka('peringatan')" class="text-[13px] font-semibold text-brand-dark hover:underline">Lihat semua</button></div>
    <div class="grid lg:grid-cols-2 gap-2"><template x-for="a in alerts.slice(0,6)" :key="a.key"><button type="button" @click="buka(a.tab)" class="block w-full text-left">${kartuPeringatan('')}</button></template></div>
  </div>`;
}
