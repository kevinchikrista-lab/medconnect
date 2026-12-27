// Saran kode KFA untuk obat yang belum dipetakan: peringatan di form resep dan
// pencarian di halaman Kesiapan SATUSEHAT. Kode tidak pernah dipilih otomatis.
import { store } from './store.js';

const escHtml = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let izin = null, izinUntuk = '';
// Akun yang tidak disambungkan ke SATUSEHAT tidak melihat apa pun. Disimpan per
// akun, supaya izin akun sebelumnya tidak terbawa sesudah ganti login.
function muatIzin() {
  const akun = sessionStorage.getItem('medconnect_user') || '';
  if (!izin || akun !== izinUntuk) {
    izinUntuk = akun;
    izin = (async () => {
      const boleh = await store.bolehSatusehat();
      if (boleh && !store.isianSatusehat.dimuat) await store.muatIsianSatusehat();
      return boleh && store.isianSatusehat.aktif;
    })();
  }
  return izin;
}

const SATUAN = /(\d+(?:[.,]\d+)?)\s*(mg|mcg|µg|gram|g|iu|%)(?![a-z])/i;
export const kekuatan = (teks) => {
  const m = String(teks || '').match(SATUAN);
  return m ? `${m[1].replace(',', '.')} ${m[2].toLowerCase()}` : '';
};
// Kata pencarian: nama tanpa angka, satuan, dan bentuk sediaan.
export const kataCari = (nama) => String(nama || '')
  .replace(new RegExp(SATUAN, 'gi'), ' ')
  .replace(/\b(tab|tablet|kaplet|kapsul|caps?|syr|sirup|syrup|drops?|salep|krim|cream|gel|inj|injeksi)\b\.?/gi, ' ')
  .replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim();

export function urutkanSaran(produk, nama, dosis) {
  const kata = kataCari(nama).toLowerCase().split(' ').filter(Boolean);
  const mau = kekuatan(nama) || kekuatan(dosis);
  const nilai = (p) => {
    const teks = `${p.nama} ${p.dagang}`.toLowerCase();
    return kata.filter(k => teks.includes(k)).length * 10 + (mau && kekuatan(p.nama) === mau ? 100 : 0) + (p.kode.startsWith('93') ? 1 : 0);
  };
  const urut = [...produk].sort((a, b) => nilai(b) - nilai(a) || a.nama.localeCompare(b.nama, 'id', { numeric: true }));
  // Tiap kekuatan diwakili dulu (4, 8, 16 mg), baru pabrik lain. Kalau tidak,
  // satu kekuatan dari banyak pabrik bisa memenuhi seluruh daftar.
  const ada = new Set(), wakil = [], sisa = [];
  const semua = kata.length ? Math.max(0, ...urut.map(p => Math.floor(nilai(p) % 100 / 10))) : 0;
  for (const p of urut) {
    const k = kekuatan(p.nama);
    // Wakil hanya dari yang namanya paling mirip, bukan sekadar beda kekuatan.
    if (ada.has(k) || Math.floor(nilai(p) % 100 / 10) < semua) sisa.push(p); else { ada.add(k); wakil.push(p); }
  }
  const angka = (p) => parseFloat(kekuatan(p.nama)) || 0;
  wakil.sort((a, b) => (kekuatan(b.nama) === mau) - (kekuatan(a.nama) === mau) || angka(a) - angka(b));
  return [...wakil, ...sisa].slice(0, 8)
    .map(p => ({ ...p, cocok: !!mau && kekuatan(p.nama) === mau, beda: !!mau && !!kekuatan(p.nama) && kekuatan(p.nama) !== mau }));
}

window.kfaObat = () => ({
  aktif: false, versi: 0, buka: false, sibuk: false, galat: '', info: '', saran: null, pilihan: null, dicari: '',
  lalu: null, tunda: null, urut: 0,
  async muat() { this.aktif = await muatIzin(); },
  kode(nama) { void this.versi; return store.isianSatusehat.kfa[String(nama || '').trim().toLowerCase()] || ''; },
  perlu(item) { return this.aktif && !item.is_compound && String(item.drug_name || '').trim().length >= 3 && !this.kode(item.drug_name); },
  // Mencari sendiri sesudah berhenti mengetik. Isian yang sudah ada saat form
  // dibuka tidak dicari, supaya membuka resep tidak memanggil KFA.
  ketik(item) {
    const nama = String(item.drug_name || '').trim();
    if (nama === this.lalu) return;
    const pertama = this.lalu === null;
    this.lalu = nama;
    clearTimeout(this.tunda);
    if (!pertama && !item.is_compound && kataCari(nama).length >= 4) this.tunda = setTimeout(() => { if (this.perlu(item)) this.cari(item); }, 1200);
  },
  async cari(item) {
    clearTimeout(this.tunda);
    const n = ++this.urut;
    const nama = String(item.drug_name).trim();
    this.buka = true; this.sibuk = true; this.galat = ''; this.info = ''; this.saran = null; this.pilihan = null; this.dicari = nama;
    const r = await store.cariKfa(item.cari || kataCari(nama));
    if (n !== this.urut) return; // sudah ada pencarian yang lebih baru
    this.sibuk = false;
    if (!r || r.error) { this.galat = (r && r.error) || 'Gagal menghubungi server.'; return; }
    const i = r.info;
    if (i) this.info = `KFA membalas ${i.diterima} produk dari ${i.total}` + (i.contoh?.length ? `, contohnya: ${i.contoh.join('; ')}` : '') + '.';
    this.saran = urutkanSaran(r.produk || [], item.cari || nama, item.dosage);
  },
  // Kode disimpan per nama obat. Nama tanpa kekuatan ("Lameson") di form resep
  // diberi kekuatan produk yang dipilih, supaya 4 mg dan 8 mg tidak tertukar.
  namaSimpan(item) {
    const nama = String(item.drug_name).trim();
    const k = this.pilihan && kekuatan(this.pilihan.nama);
    return item.frequency !== undefined && k && !/\d/.test(nama) ? `${nama} ${k}` : nama;
  },
  async simpan(item) {
    const nama = this.namaSimpan(item);
    this.sibuk = true; this.galat = '';
    const r = await store.simpanIsianSatusehat('kfa', nama, this.pilihan.kode);
    this.sibuk = false;
    if (r.error) { this.galat = r.error; return; }
    if (item.frequency !== undefined) item.drug_name = nama;
    this.buka = false; this.pilihan = null; this.versi++;
    window.dispatchEvent(new CustomEvent('kfa-tersimpan'));
  },
});

// `itemExpr` = ekspresi Alpine untuk baris obatnya.
export function kfaBlok(itemExpr) {
  const i = escHtml(itemExpr);
  return `<div x-data="kfaObat()" x-init="muat()" x-effect="ketik(${i})" data-kfa class="mt-1 text-xs">
    <div x-show="perlu(${i})" x-cloak class="text-amber-800">
      <span>Belum punya kode KFA.</span>
      <button type="button" @click="cari(${i})" :disabled="sibuk" class="ml-1 font-semibold text-teal-700 underline disabled:opacity-50" x-text="sibuk ? 'Mencari, bisa sampai 20 detik...' : 'Cari di KFA'"></button>
      <p x-show="galat" class="mt-1 text-red-700" x-text="galat"></p>
      <template x-if="buka && saran && dicari === String(${i}.drug_name).trim()">
        <div class="mt-1 rounded-lg border border-gray-200 bg-white p-2 text-gray-700">
          <p x-show="!saran.length">Tidak ada yang mirip di KFA. Coba tulis nama generiknya.</p>
          <p x-show="!saran.length && info" class="mt-1 text-[11px] text-gray-500" x-text="info"></p>
          <template x-for="p in saran" :key="p.kode">
            <button type="button" @click="pilihan = p" class="block w-full text-left rounded px-1.5 py-1 hover:bg-teal-50" :class="pilihan?.kode === p.kode ? 'bg-teal-50' : ''">
              <span x-text="p.nama"></span>
              <span class="block text-[11px] text-gray-500"><span x-text="[p.kode, p.pabrik].filter(Boolean).join(' · ')"></span><b x-show="p.cocok" class="text-green-700"> · kekuatan cocok</b><b x-show="p.beda" class="text-red-700"> · kekuatan beda</b></span>
            </button>
          </template>
          <div x-show="pilihan" class="mt-2 border-t border-gray-100 pt-2">
            <p>Kode ini akan dipakai untuk <b>semua</b> resep bernama "<span x-text="pilihan ? namaSimpan(${i}) : ''"></span>". Pastikan kekuatan dan bentuknya sama.</p>
            <button type="button" @click="simpan(${i})" :disabled="sibuk" class="mt-1 px-3 py-1.5 rounded-lg font-medium text-white bg-teal-600 disabled:opacity-50">Simpan kode</button>
          </div>
          <button type="button" @click="buka = false" class="mt-1 text-gray-500 underline">Tutup</button>
        </div>
      </template>
    </div>
    <p x-show="!perlu(${i}) && versi" x-cloak class="text-green-700">Kode KFA tersimpan.</p>
  </div>`;
}
