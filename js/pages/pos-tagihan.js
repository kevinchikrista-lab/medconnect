// ---------------------------------------------------------------------------
// POS: tab Tagihan, pemeriksaan transfer, tutup kas, dan persetujuan opname.
//
// Digabungkan ke window.posApp() di pos.js. Semua aturan (bukti wajib, siapa
// boleh memeriksa, kapan opname menunggu Owner) ditegakkan di server, lihat
// supabase-stok-keuangan.sql; di sini hanya tampilannya.
// ---------------------------------------------------------------------------
import { store } from '../store.js';
import { supabase } from '../supabase.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const BILL_STATUS = { belum: 'Belum bayar', sebagian: 'Sebagian', lunas: 'Lunas', batal: 'Batal' };

// Satu nama per baris; nomor urut di depan ("1. Ahmad") dan baris kosong dibuang.
export function bacaNama(teks) {
  return String(teks || '').split(/\r?\n/).map(x => x.replace(/^\s*\d+\s*[.)-]\s*/, '').trim()).filter(Boolean);
}

// Uang muka diterima hari ini tetapi belum bernota menambah kas hari ini; uang
// muka lama yang hari ini masuk nota mengurangi, karena notanya mencatat penuh.
export function sesuaiUangMuka(payments, day) {
  const per = {};
  (payments || []).forEach(p => {
    const d = (p.paid_date === day ? 1 : 0) - (p.applied_date === day ? 1 : 0);
    if (d) per[p.method] = r2((per[p.method] || 0) + d * Number(p.amount));
  });
  return per;
}

export function tagihanState({ rpc, today, monthStart, isManager, isBilling }) {
  return {
    isBilling, billStatus: BILL_STATUS,
    bills: [], billsLoading: false, billQ: '', billFilter: 'open', billFrom: monthStart(), billTo: today(), billPicked: [],
    billForm: null, billBusy: false, billErr: '', billPay: null, billDetail: null,
    unbilled: [], transfers: [], checkNote: '',
    stockReqs: [], stockReqBusy: false, settings: {},
    cashCount: { counted: '', witness: '', note: '' }, cashCounts: [], countBusy: false, countMsg: '',

    async loadBills() {
      this.billsLoading = true; this.billPicked = [];
      const q = { select: '*,pos_bill_payments(*)', order: 'created_at.desc', limit: 1000 };
      // Yang belum lunas selalu ditampilkan, setua apa pun tanggalnya.
      const [rows, open1, open2] = await Promise.all([
        supabase.select('pos_bills', { ...q, gte: { bill_date: this.billFrom }, lte: { bill_date: this.billTo } }),
        supabase.select('pos_bills', { ...q, eq: { status: 'belum' } }), supabase.select('pos_bills', { ...q, eq: { status: 'sebagian' } }),
      ]);
      const map = new Map();
      [rows, open1, open2].forEach(a => (Array.isArray(a) ? a : []).forEach(b => map.set(b.id, b)));
      this.bills = Array.from(map.values()).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      this.billsLoading = false;
      const d = new Date(); d.setDate(d.getDate() - 14);
      const ub = await rpc('pos_unbilled_vaccinations', { p_from: d.toISOString().slice(0, 10) });
      this.unbilled = Array.isArray(ub.data) ? ub.data : [];
      if (isManager) this.loadTransfers();
    },
    billsShown() {
      const q = this.billQ.trim().toLowerCase();
      return this.bills.filter(b => (this.billFilter === '' || (this.billFilter === 'open' ? ['belum', 'sebagian'].includes(b.status) : b.status === this.billFilter)) &&
        (!q || [b.bill_no, b.customer_name, b.travel_name, b.customer_phone].some(x => String(x || '').toLowerCase().includes(q))));
    },
    billRemain(b) { return ['belum', 'sebagian'].includes(b.status) ? r2(Number(b.total) - Number(b.paid)) : 0; },
    billOpenTotal() { return this.bills.reduce((a, b) => a + this.billRemain(b), 0); },
    billPickedRows() { return this.bills.filter(b => this.billPicked.includes(b.id)); },
    billPickedTotal() { return this.billPickedRows().reduce((a, b) => a + this.billRemain(b), 0); },
    billPickAll() {
      const ids = this.billsShown().filter(b => this.billRemain(b) > 0).map(b => b.id);
      this.billPicked = ids.every(i => this.billPicked.includes(i)) ? [] : ids;
    },
    travelNames() { return Array.from(new Set([...this.bills.map(b => b.travel_name), ...this.discounts.filter(d => d.item_id).map(d => d.name)].filter(Boolean))).sort(); },

    newBill(vax) {
      this.billErr = '';
      this.billForm = {
        travel: '', doctor_id: vax ? (vax.doctor_id || '') : '', names: vax ? vax.patient_name : '', phone: vax ? (vax.phone || '') : '',
        vax: vax || null, patient_id: vax ? vax.patient_id : null, notes: '',
        lines: [{ item_id: '', qty: 1, with_service: true, discount_id: '' }],
      };
    },
    billItems() { return this.items.filter(i => i.active !== false && Number(i.price) + Number(i.service_price || 0) > 0); },
    billItem(l) { return this.items.find(i => i.id === l.item_id) || null; },
    // Diskon yang namanya sama dengan travelnya terpilih sendiri.
    billAutoDiscount() {
      const t = this.billForm.travel.trim().toLowerCase();
      this.billForm.lines.forEach(l => {
        const d = t && l.item_id && this.discountsFor(l.item_id).find(x => String(x.name).trim().toLowerCase() === t);
        l.discount_id = d ? d.id : '';
      });
    },
    billLineTotal(l) {
      const i = this.billItem(l); if (!i) return 0;
      const price = l.with_service && i.service_price != null ? Number(i.service_price) : Number(i.price);
      const d = this.discounts.find(x => x.id === l.discount_id);
      return r2((Number(l.qty) || 0) * (price - Math.min(d ? Number(d.amount) : 0, price)));
    },
    billFormTotal() { return this.billForm ? this.billForm.lines.reduce((a, l) => a + this.billLineTotal(l), 0) : 0; },
    billNames() { return this.billForm ? (this.billForm.vax ? [this.billForm.names] : bacaNama(this.billForm.names)) : []; },
    async saveBill(payNow) {
      const f = this.billForm, names = this.billNames();
      if (!names.length) { this.billErr = 'Isi nama jamaah, satu nama per baris'; return; }
      const lines = f.lines.filter(l => l.item_id);
      if (!lines.length) { this.billErr = 'Pilih vaksin atau layanannya'; return; }
      this.billBusy = true; this.billErr = '';
      // Nama yang persis satu di data pasien disambungkan; yang kembar dibiarkan.
      const cocok = (n) => { const m = (store.data.patients || []).filter(p => String(p.full_name || '').trim().toLowerCase() === n.toLowerCase()); return m.length === 1 ? m[0].id : null; };
      const r = await rpc('pos_bill_create', { p: {
        travel_name: f.travel, doctor_id: f.doctor_id || null, notes: f.notes,
        items: lines.map(l => ({ item_id: l.item_id, qty: Number(l.qty) || 1, with_service: !!l.with_service, discount_id: l.discount_id || null })),
        jamaah: names.map(n => ({ name: n, phone: names.length === 1 ? f.phone : '', patient_id: f.patient_id || cocok(n), vaccination_id: f.vax ? f.vax.vaccination_id : null })),
      } });
      this.billBusy = false;
      if (r.error) { this.billErr = r.error; return; }
      this.billForm = null; this.flash(r.data.count + ' tagihan dibuat');
      await this.loadBills();
      if (payNow) { this.billPicked = r.data.ids; this.openPay(); }
    },

    openPay(b) {
      if (b) this.billPicked = [b.id];
      const rows = this.billPickedRows().filter(x => this.billRemain(x) > 0);
      if (!rows.length) return;
      this.billErr = '';
      this.billPay = { ids: rows.map(x => x.id), names: rows.map(x => x.customer_name), total: this.billPickedTotal(), amount: this.billPickedTotal(), method: 'transfer', reference: '' };
      this.billDetail = null;
    },
    async doPay() {
      const p = this.billPay;
      if (String(p.reference).trim().length < 3) { this.billErr = 'Bukti bayar wajib diisi'; return; }
      if (!(Number(p.amount) > 0)) { this.billErr = 'Isi nominal'; return; }
      this.billBusy = true; this.billErr = '';
      const r = await rpc('pos_bill_pay', { p: { bill_ids: p.ids, method: p.method, reference: p.reference, amount: p.ids.length === 1 ? Number(p.amount) : null } });
      this.billBusy = false;
      if (r.error) { this.billErr = r.error; return; }
      this.billPay = null; this.txList = [];
      this.flash(r.data.lunas ? r.data.lunas + ' tagihan lunas' : 'Pembayaran sebagian tercatat');
      await this.loadBills(); this.loadItems();
    },
    async cancelBill(b) {
      const reason = window.prompt('Alasan membatalkan ' + b.bill_no + ' (' + b.customer_name + ')?' + (Number(b.paid) > 0 ? ' Uang ' + this.rp(b.paid) + ' akan dicatat dikembalikan.' : ''), '');
      if (reason === null) return;
      const r = await rpc('pos_bill_cancel', { p_id: b.id, p_reason: reason });
      if (r.error) { this.flash(r.error, true); return; }
      this.billDetail = null; this.flash('Tagihan dibatalkan'); await this.loadBills();
    },
    printBill(b) { if (b.sale_id) this.print({ id: b.sale_id }, 'thermal'); },

    // ---- transfer besar ----
    async loadTransfers() {
      const r = await rpc('pos_transfers', { p_from: this.billFrom, p_to: this.billTo });
      this.transfers = Array.isArray(r.data) ? r.data : [];
    },
    async checkTransfer(t, ok) {
      let note = '';
      if (!ok) { note = window.prompt('Apa yang tidak cocok dengan mutasi bank?', ''); if (note === null) return; }
      const r = await rpc('pos_transfer_check', { p_date: t.paid_date, p_reference: t.reference, p_ok: ok, p_note: note });
      if (r.error) { this.flash(r.error, true); return; }
      this.flash('Pemeriksaan tercatat'); this.loadTransfers();
    },

    // ---- opname menunggu Owner ----
    async loadStockReqs() {
      if (!isManager) return;
      const [rows, st] = await Promise.all([
        supabase.select('pos_stock_requests', { eq: { status: 'pending' }, order: 'value.desc', limit: 2000 }), supabase.select('pos_settings', {})]);
      this.stockReqs = Array.isArray(rows) ? rows : [];
      this.settings = Object.fromEntries((Array.isArray(st) ? st : []).map(x => [x.key, Number(x.value)]));
    },
    async decideStock(ids, approve) {
      if (ids.length > 1 && !window.confirm((approve ? 'Setujui ' : 'Tolak ') + ids.length + ' penyesuaian stok sekaligus?')) return;
      this.stockReqBusy = true;
      const r = await rpc('pos_stock_decide', { p_ids: ids, p_approve: approve });
      this.stockReqBusy = false;
      if (r.error) { this.flash(r.error, true); return; }
      this.flash(r.data.count + (approve ? ' penyesuaian disetujui' : ' penyesuaian ditolak'));
      this.loadStockReqs(); this.loadItems();
    },
    async saveSetting(key, value) {
      const r = await rpc('pos_set_setting', { p_key: key, p_value: Number(value) || 0 });
      this.flash(r.error || 'Aturan tersimpan', !!r.error); this.loadStockReqs();
    },

    // ---- tutup kas ----
    async loadCounts() {
      if (!isBilling) return;
      const rows = await supabase.select('pos_cash_counts', { order: 'created_at.desc', limit: 30 });
      this.cashCounts = Array.isArray(rows) ? rows : [];
    },
    async saveCount() {
      const c = this.cashCount;
      if (c.counted === '' || c.counted == null) { this.countMsg = 'Isi jumlah uang yang dihitung'; return; }
      this.countBusy = true; this.countMsg = '';
      const r = await rpc('pos_count_cash', { p_counted: Number(c.counted), p_witness: c.witness, p_note: c.note });
      this.countBusy = false;
      if (r.error) { this.countMsg = r.error; return; }
      const d = Number(r.data.diff);
      this.countMsg = 'Menurut sistem ' + this.rp(r.data.expected) + '. ' + (d === 0 ? 'Cocok.' : (d < 0 ? 'Kurang ' : 'Lebih ') + this.rp(Math.abs(d)) + '.');
      this.cashCount = { counted: '', witness: c.witness, note: '' }; this.loadCounts();
    },
    async postDiff(c) {
      if (!window.confirm('Bukukan selisih kas ' + this.rp(c.diff) + '? Kas di neraca akan sama dengan hitungan fisik.')) return;
      const r = await rpc('pos_post_cash_diff', { p_id: c.id });
      this.flash(r.error || 'Selisih dibukukan', !!r.error); this.loadCounts();
    },
  };
}

export function tagihanHtml({ inp, lbl, btnP, btnS, card }) {
  const modal = (cond, body, w = 'max-w-lg') => `<div x-show="${cond}" x-cloak class="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"><div class="bg-white rounded-2xl shadow-2xl w-full ${w} p-5 max-h-[92vh] overflow-y-auto"><template x-if="${cond}"><div>${body}</div></template></div></div>`;
  const err = '<p x-show="billErr" class="mt-3 p-2 rounded-lg bg-red-50 text-red-700 text-sm" x-text="billErr"></p>';
  return `
  <div x-show="tab==='tagihan' && isBilling" x-cloak>
    <div class="flex flex-wrap items-end gap-2 mb-3">
      <button type="button" @click="newBill()" class="${btnP}">+ Tagihan</button>
      <select x-model="billFilter" aria-label="Status tagihan" class="${inp} max-w-[170px]"><option value="open">Belum lunas</option><option value="lunas">Lunas</option><option value="batal">Batal</option><option value="">Semua</option></select>
      <input type="text" x-model="billQ" placeholder="Cari nama, travel, nomor..." class="${inp} max-w-xs">
      <div class="flex flex-wrap items-end gap-2 sm:ml-auto"><div><label class="${lbl}">Dari</label><input type="date" x-model="billFrom" class="${inp}"></div>
      <div><label class="${lbl}">Sampai</label><input type="date" x-model="billTo" class="${inp}"></div>
      <button type="button" @click="loadBills()" class="${btnS}">Tampilkan</button></div>
    </div>
    <div x-show="unbilled.length" class="mb-3 p-3 rounded-xl bg-amber-50 border border-amber-200">
      <p class="text-sm font-semibold text-amber-900" x-text="unbilled.length + ' vaksin dalam 14 hari terakhir belum ditagih'"></p>
      <div class="max-h-44 overflow-y-auto">
      <template x-for="v in unbilled" :key="v.vaccination_id"><div class="mt-1.5 flex items-center justify-between gap-3 text-sm text-amber-900"><span x-text="v.patient_name + ' · ' + v.vaccine + ' · ' + v.date_given"></span><button type="button" @click="newBill(v)" class="shrink-0 text-xs font-semibold underline">Buat tagihan</button></div></template></div>
    </div>
    <div x-show="isManager && transfers.length" class="mb-3 ${card} p-4">
      <p class="font-bold text-ink">Transfer yang harus dicek ke mutasi bank</p>
      <p class="text-[11.5px] text-muted mb-2" x-text="'Di atas ' + rp(settings.transfer_check_min ?? 500000) + '. Pemeriksanya harus bukan yang mencatat pembayaran.'"></p>
      <template x-for="t in transfers" :key="t.paid_date + t.reference"><div class="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 border-t border-slate-50 text-sm">
        <div class="flex-1 min-w-[220px]"><b class="text-ink" x-text="rp(t.amount)"></b> <span class="text-muted" x-text="t.paid_date + ' · bukti ' + t.reference"></span><span class="block text-[11.5px] text-faint" x-text="t.names + ' · dicatat ' + (t.recorded_by || '-')"></span></div>
        <span x-show="t.checked_at" class="text-xs font-semibold" :class="t.check_ok ? 'text-green-700' : 'text-accent-600'" x-text="(t.check_ok ? 'Cocok' : 'Tidak cocok: ' + (t.check_note||'')) + ' · ' + t.checked_by_name"></span>
        <span x-show="!t.can_check && !t.checked_at" class="text-xs text-muted">Menunggu orang lain</span>
        <span x-show="t.can_check && !t.checked_at" class="flex gap-2"><button type="button" @click="checkTransfer(t,true)" class="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-green-700">Cocok</button><button type="button" @click="checkTransfer(t,false)" class="px-3 py-1.5 rounded-lg text-xs font-semibold text-accent-600 border border-slate-200">Tidak cocok</button></span>
      </div></template>
    </div>
    <div class="${card} overflow-x-auto">
      <table class="w-full text-sm">
        <thead><tr class="bg-wash text-left text-[11.5px] text-muted uppercase"><th class="px-3 py-2 w-8"><input type="checkbox" aria-label="Pilih semua" :checked="billPicked.length > 0 && billPicked.length === billsShown().filter(b=>billRemain(b)>0).length" @change="billPickAll()"></th><th class="px-3 py-2">Jamaah / pasien</th><th class="px-3 py-2">Travel</th><th class="px-3 py-2">Layanan</th><th class="px-3 py-2">Status</th><th class="px-3 py-2 text-right">Total</th><th class="px-3 py-2 text-right">Sisa</th></tr></thead>
        <tbody class="divide-y divide-slate-50"><template x-for="b in billsShown()" :key="b.id"><tr class="hover:bg-wash cursor-pointer" @click="billDetail=b">
          <td class="px-3 py-2" @click.stop><input type="checkbox" :aria-label="'Pilih ' + b.customer_name" x-show="billRemain(b)>0" :value="b.id" x-model="billPicked"></td>
          <td class="px-3 py-2"><span class="font-semibold text-ink" x-text="b.customer_name"></span><span class="block text-[11px] text-faint whitespace-nowrap" x-text="b.bill_no + ' · ' + b.bill_date"></span></td>
          <td class="px-3 py-2 text-muted" x-text="b.travel_name || '-'"></td>
          <td class="px-3 py-2 text-muted" x-text="(b.items||[]).map(i=>i.name).join(' + ')"></td>
          <td class="px-3 py-2"><span class="px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap" :class="{belum:'bg-red-50 text-red-700',sebagian:'bg-amber-100 text-amber-800',lunas:'bg-green-100 text-green-800',batal:'bg-slate-100 text-slate-500'}[b.status]" x-text="billStatus[b.status]"></span></td>
          <td class="px-3 py-2 text-right whitespace-nowrap" x-text="rp(b.total)"></td>
          <td class="px-3 py-2 text-right font-bold whitespace-nowrap" x-text="billRemain(b) ? rp(billRemain(b)) : '-'"></td>
        </tr></template></tbody>
      </table>
      <p x-show="billsLoading" class="p-6 text-center text-sm text-faint">Memuat...</p>
      <p x-show="!billsLoading && !billsShown().length" class="p-6 text-center text-sm text-faint">Tidak ada tagihan.</p>
    </div>
    <p class="text-xs text-muted mt-2" x-show="billOpenTotal() > 0" x-text="'Total belum dibayar ' + rp(billOpenTotal())"></p>
    <div x-show="billPicked.length" x-cloak class="sticky bottom-4 mt-3 mx-auto w-fit max-w-full bg-ink text-white rounded-2xl shadow-xl px-4 py-3 flex flex-wrap items-center gap-3"><span class="text-sm" x-text="billPicked.length + ' tagihan · ' + rp(billPickedTotal())"></span><button type="button" @click="openPay()" class="px-4 py-2 rounded-lg text-sm font-bold bg-white text-ink">Catat pembayaran</button></div>

    ${modal('billForm', `
      <p class="text-lg font-bold text-ink" x-text="billForm.vax ? 'Tagihan vaksin ' + billForm.names : 'Tagihan baru'"></p>
      <p x-show="billForm.vax" class="text-sm text-muted" x-text="billForm.vax && (billForm.vax.vaccine + ' · ' + billForm.vax.date_given)"></p>
      <div x-show="!billForm.vax" class="mt-3"><label class="${lbl}">Nama jamaah, satu nama per baris</label><textarea x-model="billForm.names" rows="4" class="${inp}"></textarea><p class="text-[11px] text-muted" x-text="billNames().length + ' orang, masing-masing satu tagihan'"></p></div>
      <div class="grid sm:grid-cols-2 gap-3 mt-2">
        <div><label class="${lbl}">Travel (sales), kosongkan bila umum</label><input type="text" list="bill-travels" x-model="billForm.travel" @change="billAutoDiscount()" class="${inp}"><datalist id="bill-travels"><template x-for="t in travelNames()" :key="t"><option :value="t"></option></template></datalist></div>
        <div><label class="${lbl}">Dokter</label><select x-model="billForm.doctor_id" class="${inp}"><option value="">Tidak diisi</option><template x-for="d in doctorList" :key="d.id"><option :value="d.id" :selected="d.id===billForm.doctor_id" x-text="d.full_name"></option></template></select></div>
      </div>
      <template x-for="(l, li) in billForm.lines" :key="li"><div class="mt-3 p-3 rounded-xl bg-wash">
        <div class="flex gap-2"><select x-model="l.item_id" @change="billAutoDiscount()" aria-label="Layanan" class="${inp} flex-1 min-w-0"><option value="">Pilih vaksin / layanan</option><template x-for="i in billItems()" :key="i.id"><option :value="i.id" x-text="i.name"></option></template></select><input type="number" min="1" x-model.number="l.qty" aria-label="Jumlah" class="${inp} !w-16"><button type="button" x-show="billForm.lines.length>1" @click="billForm.lines.splice(li,1)" class="ms text-faint" aria-label="Hapus layanan">close</button></div>
        <label x-show="billItem(l) && billItem(l).service_price != null" class="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" x-model="l.with_service"> Termasuk tindakan dokter</label>
        <select x-show="l.item_id && discountsFor(l.item_id).length" x-model="l.discount_id" aria-label="Diskon" class="${inp} mt-2"><option value="">Tanpa diskon</option><template x-for="d in discountsFor(l.item_id)" :key="d.id"><option :value="d.id" :selected="d.id===l.discount_id" x-text="d.name + ' (−' + rp(d.amount) + ')'"></option></template></select>
        <p class="mt-1 text-right text-sm font-semibold" x-text="rp(billLineTotal(l))"></p>
      </div></template>
      <button type="button" @click="billForm.lines.push({item_id:'',qty:1,with_service:true,discount_id:''})" class="mt-2 text-[12px] font-semibold text-brand-dark">+ Layanan lain</button>
      <p x-show="!billItems().length" class="mt-2 p-2 rounded-lg bg-amber-50 text-amber-800 text-sm">Katalog belum berisi vaksin atau layanan berharga. Isi dulu di tab Katalog &amp; Stok.</p>
      <div class="mt-3 flex justify-between text-base font-extrabold text-ink"><span x-text="'Per orang' + (billNames().length > 1 ? ' × ' + billNames().length : '')"></span><span x-text="rp(billFormTotal())"></span></div>
      ${err}
      <div class="flex flex-wrap justify-end gap-2 mt-4"><button type="button" @click="billForm=null" class="${btnS}">Tutup</button><button type="button" @click="saveBill(false)" :disabled="billBusy" class="${btnS}">Simpan, bayar nanti</button><button type="button" @click="saveBill(true)" :disabled="billBusy" class="${btnP}">Simpan &amp; bayar</button></div>`)}

    ${modal('billPay', `
      <p class="text-lg font-bold text-ink">Catat pembayaran</p>
      <p class="text-sm text-muted" x-text="billPay.names.slice(0,5).join(', ') + (billPay.names.length>5 ? ' dan ' + (billPay.names.length-5) + ' lainnya' : '')"></p>
      <p class="mt-2 text-2xl font-extrabold text-ink" x-text="rp(billPay.total)"></p>
      <label class="${lbl} mt-3">Cara bayar</label><select x-model="billPay.method" class="${inp}"><option value="transfer">Transfer</option><option value="qris">QRIS</option><option value="debit">Kartu debit</option><option value="tunai">Tunai</option></select>
      <div x-show="billPay.ids.length===1"><label class="${lbl} mt-2">Nominal diterima</label><input type="number" min="0" x-model.number="billPay.amount" class="${inp}"><p class="text-[11px] text-muted mt-1" x-show="Number(billPay.amount) < billPay.total">Kurang dari sisa tagihan: statusnya menjadi Sebagian.</p></div>
      <label class="${lbl} mt-2" x-text="{transfer:'Nomor mutasi / referensi transfer',qris:'Nomor struk QRIS',debit:'Nomor struk debit',tunai:'Nomor catatan kas fisik'}[billPay.method] + ' (wajib)'"></label><input type="text" x-model="billPay.reference" class="${inp}">
      ${err}
      <div class="flex justify-end gap-2 mt-4"><button type="button" @click="billPay=null" class="${btnS}">Tutup</button><button type="button" @click="doPay()" :disabled="billBusy" class="${btnP}" x-text="billBusy ? 'Menyimpan...' : 'Simpan pembayaran'"></button></div>`, 'max-w-sm')}

    ${modal('billDetail', `
      <div class="flex justify-between"><div><p class="text-lg font-bold text-ink" x-text="billDetail.customer_name"></p><p class="text-xs text-muted" x-text="billDetail.bill_no + ' · ' + billDetail.bill_date + ' · dibuat ' + (billDetail.created_by_name||'-')"></p></div><button type="button" @click="billDetail=null" class="ms text-muted" aria-label="Tutup">close</button></div>
      <p x-show="billDetail.status==='batal'" class="mt-2 p-2 rounded-lg bg-slate-100 text-sm" x-text="'Dibatalkan ' + (billDetail.cancelled_by_name||'') + ': ' + (billDetail.cancel_reason||'')"></p>
      <template x-for="(i, n) in billDetail.items" :key="n"><div class="mt-2 flex justify-between text-sm"><span x-text="i.name + ' × ' + i.qty + (i.with_service ? ' + tindakan' : '') + (i.discount_name ? ' (diskon ' + i.discount_name + ')' : '')"></span><b x-text="rp(i.line_total)"></b></div></template>
      <div class="mt-2 border-t pt-2 flex justify-between font-bold"><span>Total</span><span x-text="rp(billDetail.total)"></span></div>
      <template x-for="p in (billDetail.pos_bill_payments||[])" :key="p.id"><div class="mt-1 flex justify-between text-sm text-muted"><span x-text="p.paid_date + ' · ' + methodLabel[p.method] + ' · ' + p.reference + ' · ' + (p.created_by_name||'')"></span><span x-text="rp(p.amount)"></span></div></template>
      <div class="flex flex-wrap justify-end gap-2 mt-4">
        <button type="button" x-show="billRemain(billDetail)>0 && (isOwner || !Number(billDetail.paid))" @click="cancelBill(billDetail)" class="${btnS} !text-accent-600">Batalkan</button>
        <button type="button" x-show="billDetail.sale_id" @click="printBill(billDetail)" class="${btnS}">Cetak struk</button>
        <button type="button" x-show="billRemain(billDetail)>0" @click="openPay(billDetail)" class="${btnP}">Catat pembayaran</button></div>`)}
  </div>`;
}

export function stokAjuanHtml({ inp, btnS, card }) {
  return `
    <div x-show="isManager && (stockReqs.length || isOwner)" x-cloak class="${card} p-4 mb-3">
      <div class="flex flex-wrap items-center gap-2"><p class="font-bold text-ink" x-text="stockReqs.length ? stockReqs.length + ' penyesuaian stok menunggu persetujuan Owner' : 'Tidak ada penyesuaian stok yang menunggu'"></p>
        <span x-show="isOwner && stockReqs.length>1" class="ml-auto flex gap-2"><button type="button" @click="decideStock(stockReqs.map(q=>q.id), true)" :disabled="stockReqBusy" class="${btnS}">Setujui semua</button><button type="button" @click="decideStock(stockReqs.map(q=>q.id), false)" :disabled="stockReqBusy" class="${btnS}">Tolak semua</button></span></div>
      <div class="max-h-60 overflow-y-auto"><template x-for="q in stockReqs" :key="q.id"><div class="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 border-t border-slate-50 text-sm">
        <div class="flex-1 min-w-[200px]"><b class="text-ink" x-text="q.item_name"></b> <span x-text="Number(q.system_qty) + ' → ' + Number(q.actual_qty)"></span><span class="block text-[11.5px] text-faint" x-text="(Number(q.value) ? 'nilai ' + rp(q.value) : 'HPP belum diisi') + ' · ' + (q.requested_by_name||'-') + (q.reason ? ' · ' + q.reason : '')"></span></div>
        <span x-show="isOwner" class="flex gap-3"><button type="button" @click="decideStock([q.id], true)" :disabled="stockReqBusy" class="text-xs font-semibold text-green-700">Setujui</button><button type="button" @click="decideStock([q.id], false)" :disabled="stockReqBusy" class="text-xs font-semibold text-accent-600">Tolak</button></span>
      </div></template></div>
      <div x-show="isOwner" class="mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2 text-[12px] text-muted"><span>Selisih yang boleh tanpa persetujuan, sampai nilai Rp</span><input type="number" min="0" :value="settings.stock_adjust_limit ?? 0" @change="saveSetting('stock_adjust_limit', $event.target.value)" aria-label="Batas nilai penyesuaian stok" class="${inp} !w-32 !py-1"><span>(0 = semua menunggu)</span></div>
    </div>`;
}

export function tutupKasHtml({ inp, lbl, btnP, card }) {
  return `
    <div x-show="isBilling" class="${card} p-4 mt-4">
      <p class="font-bold text-ink">Tutup kas</p>
      <p class="text-[11.5px] text-muted mb-2">Hitung uang di laci berdua, lalu isi hasilnya. Angka menurut sistem baru tampil sesudah disimpan.</p>
      <label class="${lbl}">Uang tunai yang dihitung</label><input type="number" min="0" x-model="cashCount.counted" class="${inp}">
      <label class="${lbl} mt-2">Dihitung bersama</label><input type="text" x-model="cashCount.witness" placeholder="nama orang kedua" class="${inp}">
      <label class="${lbl} mt-2">Catatan</label><input type="text" x-model="cashCount.note" class="${inp}">
      <p x-show="countMsg" class="mt-2 p-2 rounded-lg bg-tint text-sm text-brand-dark" x-text="countMsg"></p>
      <button type="button" @click="saveCount()" :disabled="countBusy" class="${btnP} w-full mt-3">Simpan hitungan</button>
      <template x-for="(c, ci) in cashCounts.slice(0,7)" :key="c.id"><div class="mt-2 pt-2 border-t border-slate-50 text-[12px]">
        <div class="flex justify-between"><span x-text="c.count_date + ' · ' + (c.counted_by_name||'-') + ' & ' + c.witness_name"></span><b :class="Number(c.diff) ? 'text-accent-600' : 'text-green-700'" x-text="Number(c.diff) ? (Number(c.diff)>0?'+':'') + rp(c.diff) : 'Cocok'"></b></div>
        <span x-show="c.posted_at" class="text-faint">Selisih sudah dibukukan</span>
        <button type="button" x-show="isOwner && ci===0 && Number(c.diff) && !c.posted_at" @click="postDiff(c)" class="font-semibold text-brand-dark">Bukukan selisih</button>
      </div></template>
    </div>`;
}
