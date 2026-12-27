// Tagihan kunjungan klinik: dokter memilih yang ditagih dari katalog POS, lalu
// pasiennya muncul di kasir. Harga dan izinnya ditegakkan server
// (supabase-alur-kunjungan.sql); di sini hanya pilihannya.
import { supabase } from './supabase.js';

const KLINIK = /kasih anugerah prima/i;
export const diKlinik = (tempat) => KLINIK.test(String(tempat || ''));

async function rpc(fn, params) {
  const r = await supabase.rpc(fn, params);
  if (r && !Array.isArray(r) && (r.error || r.code)) return { error: r.message || r.error || 'Gagal menghubungi server.' };
  return { data: r };
}

const rapi = (s) => String(s || '').toLowerCase().replace(/(\d)\s*(mg|mcg|ml|gr|g|iu|%)(?![a-z])/g, '$1$2').replace(/[^a-z0-9.,%]+/g, ' ').trim();

// Obat e-resep dicocokkan ke katalog kalau SEMUA kata nama dan dosisnya ada
// di tepat satu barang. Yang ragu tidak ditebak.
export function cocokkanResep(obat, katalog) {
  const ada = [], tidak = [];
  (obat || []).forEach(o => {
    const kata = rapi([o.drug_name, o.dosage].filter(Boolean).join(' ')).split(' ').filter(Boolean);
    const qty = Number(String(o.quantity || '').replace(',', '.'));
    const pas = o.is_compound || !kata.length ? [] : katalog.filter(k => k.kind === 'obat' && kata.every(w => rapi(k.name).split(' ').includes(w)));
    if (pas.length === 1 && qty > 0) ada.push({ item_id: pas[0].id, qty, with_service: false });
    else tidak.push(o.display_name || o.drug_name || 'Racikan');
  });
  return { ada, tidak };
}

export function tagihanKunjungan() {
  return {
    tgBoleh: false, tgKatalog: [], tgIsi: [], tgCari: '', tgId: null, tgStatus: '', tgErr: '', tgSibuk: false, tgTidakAda: [],
    // awal: tagihan yang sudah ada untuk kunjungan ini (kalau ada).
    async tgMulai(awal) {
      this.tgId = awal ? awal.id : null; this.tgStatus = !awal ? '' : awal.status === 'menunggu' && awal.bill_id ? 'dicicil' : awal.status;
      this.tgIsi = awal ? JSON.parse(JSON.stringify(awal.items || [])) : [];
      this.tgErr = ''; this.tgCari = ''; this.tgTidakAda = [];
      const r = await rpc('kunjungan_katalog', {});
      this.tgBoleh = Array.isArray(r.data);
      this.tgKatalog = r.data && this.tgBoleh ? r.data : [];
      if (r.error && !/hanya untuk dokter/.test(r.error)) this.tgErr = r.error;
    },
    tgTerkunci() { return this.tgStatus === 'lunas' || this.tgStatus === 'dicicil'; },
    tgBarang(id) { return this.tgKatalog.find(k => k.id === id); },
    tgHarga(l) { const b = this.tgBarang(l.item_id); return !b ? 0 : Number(l.with_service && b.service_price != null ? b.service_price : b.price); },
    tgTotal() { return this.tgIsi.reduce((a, l) => a + this.tgHarga(l) * (Number(l.qty) || 0), 0); },
    tgRp(n) { return 'Rp ' + Number(n || 0).toLocaleString('id-ID'); },
    tgAda(id, ws) { return this.tgIsi.some(l => l.item_id === id && !!l.with_service === !!ws); },
    tgPilih(id, ws) {
      this.tgIsi = this.tgAda(id, ws) ? this.tgIsi.filter(l => !(l.item_id === id && !!l.with_service === !!ws)) : this.tgIsi.concat({ item_id: id, qty: 1, with_service: !!ws });
    },
    // Jasa dan tindakan langsung terlihat; vaksin dan obat dicari.
    tgDaftar() {
      const q = this.tgCari.trim().toLowerCase();
      const isi = q ? this.tgKatalog.filter(k => k.name.toLowerCase().includes(q)) : this.tgKatalog.filter(k => ['jasa_dokter', 'tindakan', 'admin'].includes(k.kind));
      return isi.slice(0, 12).flatMap(k => [{ key: k.id, id: k.id, ws: false, name: k.name, harga: k.price }]
        .concat(k.service_price == null ? [] : [{ key: k.id + 's', id: k.id, ws: true, name: k.name + ' + tindakan dokter', harga: k.service_price }]));
    },
    tgDariResep(obat) {
      const r = cocokkanResep(obat, this.tgKatalog);
      r.ada.forEach(l => { this.tgIsi = this.tgIsi.filter(x => x.item_id !== l.item_id).concat(l); });
      this.tgTidakAda = r.tidak;
    },
    // Mengembalikan true kalau tersimpan, atau memang tidak ada yang disimpan.
    async tgSimpan(patientId, recordId) {
      if (!this.tgBoleh || (!this.tgId && !this.tgIsi.length)) return true;
      this.tgErr = '';
      if (String(recordId || '').startsWith('id_')) { this.tgErr = 'Rekam medisnya belum sampai ke server.'; return false; }
      if (this.tgIsi.some(l => !(Number(l.qty) > 0))) { this.tgErr = 'Jumlah harus lebih dari 0.'; return false; }
      this.tgSibuk = true;
      const r = await rpc('kunjungan_tagihan_simpan', { p: { id: this.tgId, patient_id: patientId, medical_record_id: recordId || null, items: this.tgIsi } });
      this.tgSibuk = false;
      if (r.error) { this.tgErr = r.error; return false; }
      this.tgId = r.data.id; this.tgStatus = r.data.status;
      return true;
    },
  };
}

// resep = ekspresi daftar obat e-resep yang sedang ditulis ('' = tidak ada).
export function tagihanIsian(resep = '') {
  return `
    <p x-show="tgStatus === 'lunas'" x-cloak class="text-sm font-semibold text-green-700">Kunjungan ini sudah dibayar di kasir.</p>
    <p x-show="tgStatus === 'dicicil'" x-cloak class="text-sm font-semibold text-orange-800">Kunjungan ini sudah dibayar sebagian di kasir, jadi tagihannya tidak bisa diubah lagi. Tambahan biaya dibuat oleh kasir.</p>
    <div x-show="!tgTerkunci()" class="space-y-3">
      <p x-show="!tgKatalog.length" class="text-sm text-amber-800 bg-amber-50 rounded-xl px-3 py-2">Daftar harga klinik masih kosong. Isi dulu di Kasir (POS), tab Katalog &amp; Stok.</p>
      <div x-show="tgKatalog.length" class="space-y-2">
        <input type="search" x-model="tgCari" @keydown.enter.prevent placeholder="Cari tindakan, vaksin, atau obat" aria-label="Cari yang ditagih" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50">
        <div class="grid sm:grid-cols-2 gap-2">
          <template x-for="k in tgDaftar()" :key="k.key">
            <label class="flex items-center gap-2 px-3 py-2 rounded-xl border cursor-pointer" :class="tgAda(k.id, k.ws) ? 'border-teal-400 bg-teal-50' : 'border-gray-200'">
              <input type="checkbox" data-tagih :checked="tgAda(k.id, k.ws)" @change="tgPilih(k.id, k.ws)" class="w-4 h-4 rounded border-gray-300 text-teal-600">
              <span class="flex-1 min-w-0 text-sm text-gray-800 break-words" x-text="k.name"></span><span class="text-xs text-gray-600 shrink-0" x-text="tgRp(k.harga)"></span>
            </label>
          </template>
        </div>
        <p x-show="tgCari.trim() && !tgDaftar().length" x-cloak class="text-xs text-gray-600">Tidak ada di daftar harga.</p>
        ${resep ? `<button type="button" x-show="${resep}.length" x-cloak @click="tgDariResep(${resep})" class="px-3 py-2 rounded-lg text-xs font-semibold text-purple-700 bg-purple-50">Ambil obat dari e-resep (bila diambil di klinik)</button>` : ''}
        <p x-show="tgTidakAda.length" x-cloak class="text-xs text-amber-800" x-text="'Belum cocok dengan daftar harga, cari sendiri: ' + tgTidakAda.join(', ')"></p>
      </div>
      <div x-show="tgIsi.length" x-cloak data-tagihan-isi class="rounded-xl border border-gray-200 divide-y divide-gray-100">
        <template x-for="l in tgIsi" :key="l.item_id + (l.with_service ? 's' : '')">
          <div class="flex items-center gap-2 px-3 py-2">
            <span class="flex-1 min-w-0 text-sm text-gray-800 break-words" x-text="((tgBarang(l.item_id) || {}).name || 'Tidak dijual lagi') + (l.with_service ? ' + tindakan dokter' : '')"></span>
            <input type="number" min="1" step="any" x-model.number="l.qty" aria-label="Jumlah" class="w-16 px-2 py-1 border border-gray-200 rounded-lg text-sm text-right">
            <span class="w-24 text-right text-sm font-semibold text-gray-800" x-text="tgRp(tgHarga(l) * (Number(l.qty) || 0))"></span>
            <button type="button" @click="tgPilih(l.item_id, l.with_service)" class="px-1 text-gray-500" aria-label="Hapus">&times;</button>
          </div>
        </template>
        <div class="flex justify-between px-3 py-2 text-sm font-bold text-gray-800"><span>Total</span><span x-text="tgRp(tgTotal())"></span></div>
      </div>
    </div>
    <p x-show="tgErr" x-cloak class="text-sm text-red-700" role="alert" x-text="tgErr"></p>`;
}

if (typeof window !== 'undefined') { window.tagihanKunjungan = tagihanKunjungan; window.__diKlinik = diKlinik; }
