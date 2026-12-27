// STOK & PEMBELIAN (#/apoteker): halaman apoteker klinik.
//
// Pembelian yang dicatat orang lain baru berlaku sesudah disetujui di sini;
// yang dicatat apoteker sendiri langsung berlaku dan ditandai di laporan owner.
// Semua batasnya ditegakkan server (supabase-apoteker.sql).
import { supabase } from '../supabase.js';
import { CONFIG } from '../config.js';
import { rp } from '../pos-print.js';
import { POS_KINDS } from './pos.js';

const BARANG = ['obat', 'vaksin', 'lainnya'];
const SUMBER = { tunai: 'Kas tunai', bank: 'Bank', hutang: 'Hutang supplier', modal: 'Stok awal' };

function tgl(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

export function apotekerApp() {
  const me = JSON.parse(sessionStorage.getItem('medconnect_user') || 'null') || {};
  const hariIni = tgl(new Date());
  return {
    rp, nama: me.full_name || me.email || 'Apoteker', tab: 'stok', q: '', saring: '',
    barang: [], beli: [], ajuan: [], antre: [], sibuk: false, pesan: '', gagal: false,
    baru: { item_id: '', qty: '', amount: '', method: 'tunai', entry_date: hariIni, description: '' },
    memuat: true, dari: hariIni.slice(0, 8) + '01', sampai: hariIni,
    async init() { await Promise.all([this.muatStok(), this.muatBeli(), this.muatAntre()]); this.memuat = false; if (this.antre.length) this.tab = 'beli'; },
    async muatAntre() {
      const r = await supabase.select('pos_purchase_requests', { eq: { status: 'pending' }, order: 'created_at.asc', limit: 500 });
      this.antre = Array.isArray(r) ? r : [];
    },
    async kirim(fn, params, berhasil) {
      if (this.sibuk) return false;
      this.sibuk = true; this.pesan = '';
      const r = await supabase.rpc(fn, params);
      this.sibuk = false;
      const salah = r && (r.error || r.message);
      this.gagal = !!salah; this.pesan = salah || berhasil;
      await Promise.all([this.muatStok(), this.muatBeli(), this.muatAntre()]);
      return !salah;
    },
    setujui(a) { return this.kirim('pos_purchase_decide', { p_id: a.id, p_approve: true }, a.item_name + ' disetujui. Stok bertambah ' + Number(a.qty) + ' ' + (a.unit || '') + '.'); },
    tolak(a) {
      const alasan = window.prompt('Alasan menolak pembelian ' + a.item_name + ':');
      if (alasan === null) return;
      return this.kirim('pos_purchase_decide', { p_id: a.id, p_approve: false, p_note: alasan }, 'Pembelian ' + a.item_name + ' ditolak.');
    },
    async catat() {
      const b = this.baru;
      if (!b.item_id || !(Number(b.qty) > 0) || !(Number(b.amount) > 0)) { this.gagal = true; this.pesan = 'Isi barang, jumlah, dan total harga'; return; }
      const ok = await this.kirim('pos_cash_entry', { p: { ...b, kind: 'purchase', qty: Number(b.qty), amount: Number(b.amount) } }, 'Pembelian tercatat dan stok bertambah.');
      if (ok) this.baru = { ...b, item_id: '', qty: '', amount: '', description: '' };
    },
    async muatStok() {
      const [items, ajuan] = await Promise.all([
        supabase.select('pos_items', { order: 'name.asc', limit: 5000 }),
        supabase.select('pos_stock_requests', { eq: { status: 'pending' }, order: 'created_at.desc', limit: 500 }),
      ]);
      this.barang = (Array.isArray(items) ? items : []).filter(i => i.active !== false && (i.track_stock || BARANG.includes(i.kind)));
      this.ajuan = Array.isArray(ajuan) ? ajuan : [];
    },
    async muatBeli() {
      const r = await supabase.select('pos_cash_entries', { eq: { kind: 'purchase' }, gte: { entry_date: this.dari }, lte: { entry_date: this.sampai }, order: 'entry_date.desc,created_at.desc', limit: 2000 });
      this.beli = Array.isArray(r) ? r : [];
    },
    jenis(k) { return (POS_KINDS.find(x => x.key === k) || { label: k }).label; },
    sumber(m) { return SUMBER[m] || m; },
    menipis(i) { return i.track_stock && Number(i.stock_qty) <= Number(i.min_stock || 0); },
    // Kedaluwarsa dalam 90 hari, atau sudah lewat. Ambang yang sama dengan POS.
    kedaluwarsa(i) { return !!i.expiry_date && Number(i.stock_qty) > 0 && (new Date(i.expiry_date) - new Date(hariIni)) / 864e5 <= 90; },
    daftar() {
      const q = this.q.trim().toLowerCase();
      return this.barang.filter(i => (!q || i.name.toLowerCase().includes(q)) &&
        (!this.saring || (this.saring === 'menipis' ? this.menipis(i) : this.kedaluwarsa(i))));
    },
    namaBarang(e) { const i = this.barang.find(x => x.id === e.item_id); return i ? i.name : (e.description || 'Barang dihapus'); },
    // Stok awal bukan pembelian: tidak ada uang yang keluar.
    totalBeli() { return this.beli.filter(e => e.method !== 'modal').reduce((n, e) => n + Number(e.amount), 0); },
    keluar() { sessionStorage.clear(); window.location.hash = '/login'; window.dispatchEvent(new CustomEvent('auth-changed')); },
  };
}

const inp = 'px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white';
const lbl = 'text-[11.5px] font-semibold text-muted';
const card = 'bg-white border border-slate-100 rounded-2xl';
const th = 'px-3 py-2 whitespace-nowrap';

export function apotekerPage() {
  const tab = (id, label) => `<button type="button" @click="tab='${id}'" :aria-pressed="tab==='${id}'" class="px-3 py-2 rounded-lg text-sm font-semibold whitespace-nowrap" :class="tab==='${id}' ? 'bg-tint text-brand-dark' : 'text-muted hover:bg-wash'">${label}</button>`;
  return `
  <div x-data="apotekerApp()" class="min-h-screen bg-wash">
    <header class="sticky top-0 z-30 bg-white border-b border-slate-100">
      <div class="px-4 h-[60px] flex items-center gap-3">
        <img src="assets/logos/medconnect-logo.svg" alt="${CONFIG.APP_NAME}" class="h-7 w-auto shrink-0">
        <nav class="flex-1 flex gap-1 overflow-x-auto">${tab('stok', 'Stok')}${tab('beli', '<span x-text="antre.length ? \'Pembelian (\' + antre.length + \')\' : \'Pembelian\'">Pembelian</span>')}</nav>
        <a href="#/surat" class="px-3 py-2 rounded-lg text-sm font-semibold text-teal-700 bg-teal-50 whitespace-nowrap">Surat Sehat</a>
        <span class="hidden sm:block text-sm font-semibold text-ink" x-text="nama"></span>
        <button type="button" @click="keluar()" class="p-2 rounded-lg hover:bg-wash" title="Keluar" aria-label="Keluar"><span class="ms text-[21px] text-muted">logout</span></button>
      </div>
    </header>
    <main class="p-4 max-w-5xl mx-auto">
      <p x-show="memuat" class="text-sm text-muted">Memuat...</p>
      <div x-show="tab==='stok' && !memuat" x-cloak>
        <div class="flex flex-wrap gap-2 mb-3">
          <input type="search" x-model="q" placeholder="Cari barang..." aria-label="Cari barang" class="${inp} flex-1 min-w-[160px]">
          <select x-model="saring" aria-label="Saring stok" class="${inp}"><option value="">Semua barang</option><option value="menipis">Stok menipis</option><option value="ed">Mendekati kedaluwarsa</option></select>
        </div>
        <div x-show="ajuan.length" class="${card} p-4 mb-3">
          <p class="text-sm font-bold text-ink mb-1">Opname menunggu persetujuan Owner</p>
          <template x-for="a in ajuan" :key="a.id"><div class="flex justify-between gap-3 text-sm py-1"><span x-text="a.item_name + (a.reason ? ' · ' + a.reason : '')"></span><span class="font-semibold whitespace-nowrap" x-text="Number(a.system_qty) + ' menjadi ' + Number(a.actual_qty)"></span></div></template>
        </div>
        <div class="${card} overflow-x-auto"><table class="w-full text-sm">
          <thead><tr class="bg-wash text-left text-[11.5px] text-muted"><th class="${th}">Nama</th><th class="${th}">Jenis</th><th class="${th} text-right">Stok</th><th class="${th} text-right">Minimum</th><th class="${th}">Kedaluwarsa</th><th class="${th} text-right">HPP</th></tr></thead>
          <tbody class="divide-y divide-slate-50"><template x-for="i in daftar()" :key="i.id"><tr>
            <td class="px-3 py-2 font-semibold text-ink" x-text="i.name"></td>
            <td class="px-3 py-2 text-muted" x-text="jenis(i.kind)"></td>
            <td class="px-3 py-2 text-right whitespace-nowrap" :class="menipis(i) ? 'text-accent-600 font-bold' : ''" x-text="i.track_stock ? Number(i.stock_qty) + ' ' + i.unit : 'Tidak dihitung'"></td>
            <td class="px-3 py-2 text-right text-muted" x-text="Number(i.min_stock || 0)"></td>
            <td class="px-3 py-2 whitespace-nowrap" :class="kedaluwarsa(i) ? 'text-accent-600 font-bold' : 'text-muted'" x-text="i.expiry_date || '-'"></td>
            <td class="px-3 py-2 text-right text-muted whitespace-nowrap" x-text="rp(i.cost)"></td>
          </tr></template></tbody></table>
          <p x-show="!daftar().length" class="p-6 text-center text-sm text-muted">Tidak ada barang.</p>
        </div>
      </div>
      <p x-show="pesan" x-cloak role="status" class="mb-3 p-3 rounded-xl text-sm font-semibold" :class="gagal ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'" x-text="pesan"></p>
      <div x-show="tab==='beli' && !memuat" x-cloak>
        <div class="${card} p-4 mb-3">
          <p class="font-bold text-ink" x-text="antre.length ? antre.length + ' pembelian menunggu persetujuan Anda' : 'Tidak ada pembelian yang menunggu persetujuan'"></p>
          <template x-for="a in antre" :key="a.id"><div class="flex flex-wrap items-center gap-3 py-3 border-t border-slate-50 mt-2 text-sm">
            <div class="flex-1 min-w-[200px]"><p class="font-semibold text-ink" x-text="a.item_name + ', ' + Number(a.qty) + ' ' + (a.unit || '')"></p><p class="text-muted" x-text="rp(a.amount) + ' (' + rp(a.amount / a.qty) + ' per ' + (a.unit || 'satuan') + '), ' + sumber(a.method)"></p><p class="text-[11.5px] text-muted" x-text="a.entry_date + ', dicatat ' + (a.requested_by_name || '-') + (a.description ? '. ' + a.description : '')"></p></div>
            <button type="button" @click="setujui(a)" :disabled="sibuk" class="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-brand hover:bg-brand-dark disabled:opacity-50">Setujui</button>
            <button type="button" @click="tolak(a)" :disabled="sibuk" class="px-3 py-2 rounded-lg text-sm font-semibold text-slate-700 border border-slate-200 disabled:opacity-50">Tolak</button>
          </div></template>
        </div>
        <details class="${card} p-4 mb-3">
          <summary class="font-bold text-ink cursor-pointer">Catat pembelian</summary>
          <form @submit.prevent="catat()" class="grid sm:grid-cols-2 gap-3 mt-3">
            <label class="${lbl}">Barang<select x-model="baru.item_id" class="${inp} w-full block mt-1"><option value="">Pilih barang</option><template x-for="i in barang" :key="i.id"><option :value="i.id" x-text="i.name"></option></template></select></label>
            <label class="${lbl}">Jumlah<input type="number" min="0" step="any" x-model="baru.qty" class="${inp} w-full block mt-1"></label>
            <label class="${lbl}">Total harga beli<input type="number" min="0" step="any" x-model="baru.amount" class="${inp} w-full block mt-1"></label>
            <label class="${lbl}">Dibayar dari<select x-model="baru.method" class="${inp} w-full block mt-1"><option value="tunai">Kas tunai</option><option value="bank">Bank</option><option value="hutang">Hutang (bayar nanti)</option></select></label>
            <label class="${lbl}">Tanggal<input type="date" x-model="baru.entry_date" class="${inp} w-full block mt-1"></label>
            <label class="${lbl}">Supplier dan nomor faktur<input type="text" x-model="baru.description" class="${inp} w-full block mt-1"></label>
            <button type="submit" :disabled="sibuk" class="sm:col-span-2 px-4 py-2 rounded-lg text-sm font-semibold text-white bg-brand hover:bg-brand-dark disabled:opacity-50" x-text="sibuk ? 'Menyimpan...' : 'Simpan pembelian'"></button>
          </form>
        </details>
        <div class="flex flex-wrap items-end gap-2 mb-3">
          <label class="text-[11.5px] font-semibold text-muted">Dari<input type="date" x-model="dari" @change="muatBeli()" class="${inp} block mt-1"></label>
          <label class="text-[11.5px] font-semibold text-muted">Sampai<input type="date" x-model="sampai" @change="muatBeli()" class="${inp} block mt-1"></label>
          <p class="ml-auto text-right text-[11.5px] text-muted">Total pembelian<span class="block text-lg font-bold text-ink" x-text="rp(totalBeli())"></span></p>
        </div>
        <div class="${card} overflow-x-auto"><table class="w-full text-sm">
          <thead><tr class="bg-wash text-left text-[11.5px] text-muted"><th class="${th}">Tanggal</th><th class="${th}">Barang</th><th class="${th} text-right">Jumlah</th><th class="${th} text-right">Harga satuan</th><th class="${th} text-right">Total</th><th class="${th}">Dibayar dari</th><th class="${th}">Dicatat oleh</th></tr></thead>
          <tbody class="divide-y divide-slate-50"><template x-for="e in beli" :key="e.id"><tr>
            <td class="px-3 py-2 whitespace-nowrap" x-text="e.entry_date"></td>
            <td class="px-3 py-2 font-semibold text-ink" x-text="namaBarang(e)"></td>
            <td class="px-3 py-2 text-right" x-text="Number(e.qty)"></td>
            <td class="px-3 py-2 text-right whitespace-nowrap" x-text="rp(e.unit_cost)"></td>
            <td class="px-3 py-2 text-right whitespace-nowrap font-semibold" x-text="rp(e.amount)"></td>
            <td class="px-3 py-2 text-muted whitespace-nowrap" x-text="sumber(e.method)"></td>
            <td class="px-3 py-2 text-muted" x-text="(e.created_by_name || '-') + (e.approved_by && e.approved_by !== e.created_by ? ', disetujui ' + e.approved_by_name : '')"></td>
          </tr></template></tbody></table>
          <p x-show="!beli.length" class="p-6 text-center text-sm text-muted">Belum ada pembelian pada tanggal ini.</p>
        </div>
      </div>
    </main>
  </div>`;
}
