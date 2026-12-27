// Saran kode KFA untuk obat yang belum dipetakan: peringatan di form resep dan
// pencarian di halaman Kesiapan SATUSEHAT. Kode tidak pernah dipilih otomatis.
import { store } from './store.js';
import { namaKunci } from './nama-obat.js';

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

// Jarak ketik (huruf salah, kurang, lebih, atau tertukar).
function jarak(a, b) {
  const d = [...Array(a.length + 1)].map((_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
// "Mungkin maksud Anda" dari nama yang sudah pernah dipakai di MedConnect.
// `terpakai` = nama di resep, `berkode` = nama yang sudah punya kode KFA.
export function namaMirip(nama, terpakai, berkode = []) {
  const awal = (s) => kataCari(s).toLowerCase().split(' ')[0] || '';
  const ketik = awal(nama);
  if (ketik.length < 4) return [];
  const calon = new Map();
  const tambah = (s, kode) => {
    const teks = String(s || '').replace(/\s+/g, ' ').trim(), k = teks.toLowerCase();
    if (!teks) return;
    const c = calon.get(k) || { teks, kata: awal(teks), jumlah: 0, kode };
    c.jumlah++; calon.set(k, c);
  };
  terpakai.forEach(s => tambah(s, false));
  berkode.forEach(s => { tambah(s, true); const c = calon.get(String(s).trim().toLowerCase()); if (c) c.kode = true; });
  const semua = [...calon.values()];
  // Ejaan yang sudah punya kode atau sudah berulang dipakai dianggap benar.
  const sama = semua.filter(c => c.kata === ketik);
  if (sama.some(c => c.kode) || sama.reduce((n, c) => n + c.jumlah, 0) >= 3) return [];
  const batas = ketik.length >= 8 ? 2 : 1;
  return semua.map(c => ({ ...c, j: jarak(ketik, c.kata) }))
    .filter(c => c.j >= 1 && c.j <= batas && (c.kode || c.jumlah >= 2))
    .sort((a, b) => a.j - b.j || b.kode - a.kode || b.jumlah - a.jumlah)
    .slice(0, 3).map(c => c.teks);
}

const ANGKA_KUAT = /\d+(?:[.,]\d+)?\s*(?:mg|mcg|µg|gram|g|iu|ml|%)(?![a-z])(?:\s*\/\s*(?:\d+(?:[.,]\d+)?\s*)?(?:mg|mcg|µg|ml|g|dosis)(?![a-z]))?/gi;
const hurufAwal = (s) => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|\s)\p{L}/gu, h => h.toUpperCase()) : s);
// Cara menulis resep di sini: Nama Obat berisi merek atau generik saja
// ("Lameson"), kekuatannya di kolom Dosis ("8 mg"). Keduanya disalin apa adanya
// dari nama KFA. `dikenal` = nama yang sudah pernah dipakai di resep.
export function ringkas(p, ketikan = '', dikenal = []) {
  const [depan, ...kurung] = String(p.nama || '').split(' (');
  const pokok = depan.trim();
  const kuat = [...pokok.matchAll(ANGKA_KUAT)].map(m => m[0]);
  const ketik = String(ketikan || '').replace(/\s+/g, ' ').trim();
  const kecil = ketik.toLowerCase();
  const diKurung = kurung.join(' (').split(/[(),]/).map(s => s.trim()).filter(Boolean);
  const awal = kataCari(ketik).toLowerCase().split(' ')[0] || '';
  const merek = String(p.dagang || '').trim() || (awal.length >= 4 && !pokok.toLowerCase().includes(awal) && diKurung.find(s => s.toLowerCase().startsWith(awal))) || '';
  const generik = pokok.split(/\s+\d/)[0].trim();
  // Nama yang sudah diketik utuh dipertahankan; potongan ("kenal") dilengkapi.
  const utuh = kecil && !/\d/.test(kecil) && (dikenal.some(n => String(n).trim().toLowerCase() === kecil)
    || ` ${merek} ${generik} `.toLowerCase().includes(` ${kecil} `));
  const nama = utuh ? ketik : hurufAwal(merek || generik);
  return { nama: nama.replace(/^\p{Ll}/u, h => h.toUpperCase()), dosis: kuat.join(' / ') };
}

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
  lalu: null, tunda: null, urut: 0, kataLain: '', namaBaru: '', dosisBaru: '',
  async muat() { this.aktif = await muatIzin(); },
  kode(item) { void this.versi; return store.isianSatusehat.kfa[namaKunci(item.drug_name, item.dosage).toLowerCase()] || ''; },
  perlu(item) { return this.aktif && !item.is_compound && String(item.drug_name || '').trim().length >= 3 && !this.kode(item); },
  mirip(item) {
    void this.versi;
    if (!this.aktif || item.is_compound || item.frequency === undefined || this.kode(item)) return [];
    return namaMirip(item.drug_name, (store.data.prescription_items || []).filter(o => !o.is_compound).map(o => o.drug_name), Object.keys(store.isianSatusehat.kfa || {}));
  },
  // Mencari sendiri sesudah berhenti mengetik. Isian yang sudah ada saat form
  // dibuka tidak dicari, supaya membuka resep tidak memanggil KFA.
  ketik(item) {
    const nama = String(item.drug_name || '').trim();
    if (nama === this.lalu) return;
    const pertama = this.lalu === null;
    this.lalu = nama; this.kataLain = '';
    clearTimeout(this.tunda);
    if (!pertama && !item.is_compound && kataCari(nama).length >= 4) this.tunda = setTimeout(() => { if (this.perlu(item)) this.cari(item); }, 1200);
  },
  // `lain` = kata yang diketik dokter (mis. nama generik); kodenya tetap disimpan
  // atas nama obat di resep.
  async cari(item, lain = '') {
    clearTimeout(this.tunda);
    const n = ++this.urut;
    const nama = String(item.drug_name).trim();
    this.buka = true; this.sibuk = true; this.galat = ''; this.info = ''; this.saran = null; this.pilihan = null; this.dicari = nama;
    const kata = lain || item.cari || kataCari(nama);
    let r = await store.cariKfa(kata);
    // Nama panjang sering tidak ketemu ("kenalog ora base"), jadi coba kata pertamanya.
    const awal = kata.split(' ')[0];
    if (n === this.urut && !lain && awal !== kata && awal.length >= 3 && r && !r.error && !r.produk?.length) r = await store.cariKfa(awal);
    if (n !== this.urut) return; // sudah ada pencarian yang lebih baru
    this.sibuk = false;
    if (!r || r.error) { this.galat = (r && r.error) || 'Gagal menghubungi server.'; return; }
    const i = r.info;
    if (i) this.info = `KFA membalas ${i.diterima} produk dari ${i.total}` + (i.contoh?.length ? `, contohnya: ${i.contoh.join('; ')}` : '') + '.';
    this.saran = urutkanSaran(r.produk || [], lain ? `${lain} ${kekuatan(nama)}` : item.cari || nama, item.dosage);
  },
  pilih(item, p) {
    this.pilihan = p;
    if (item.frequency === undefined) return;
    const r = ringkas(p, item.drug_name, (store.data.prescription_items || []).map(o => o.drug_name));
    this.namaBaru = r.nama;
    this.dosisBaru = String(item.dosage || '').trim() || r.dosis;
  },
  // Kode disimpan per nama + dosis (lihat nama-obat.js).
  namaSimpan(item) {
    if (item.frequency === undefined) return String(item.drug_name).trim();
    return namaKunci(this.namaBaru.trim() || item.drug_name, this.dosisBaru);
  },
  // Dosis satu angka yang berbeda dari produknya tidak boleh disimpan.
  tidakCocok(item) {
    if (item.frequency === undefined || !this.pilihan) return false;
    const satu = (s) => (String(s).match(ANGKA_KUAT) || []).length === 1 && !/\d\s*\/\s*\d+\s*(mg|mcg)/i.test(s);
    const tulis = `${this.namaBaru} ${this.dosisBaru}`, produk = this.pilihan.nama.split(' (')[0];
    return satu(tulis) && satu(produk) && kekuatan(tulis) !== kekuatan(produk) && !!kekuatan(tulis) && !!kekuatan(produk);
  },
  // Obat yang pernah diresepkan, supaya tidak perlu mengetik lengkap.
  pernah(item) {
    const ketik = String(item.drug_name || '').trim().toLowerCase();
    if (item.is_compound || item.frequency === undefined || ketik.length < 3) return [];
    const ada = new Map();
    for (const o of store.data.prescription_items || []) {
      const nama = String(o.drug_name || '').replace(/\s+/g, ' ').trim();
      if (o.is_compound || !nama.toLowerCase().startsWith(ketik)) continue;
      const dosis = String(o.dosage || '').trim();
      const k = namaKunci(nama, dosis).toLowerCase();
      const e = ada.get(k) || { k, nama: hurufAwal(nama), dosis, jumlah: 0 };
      e.jumlah++; ada.set(k, e);
    }
    // Yang sedang terisi persis tidak ditawarkan lagi.
    ada.delete(namaKunci(item.drug_name, item.dosage).toLowerCase());
    if (!String(item.dosage || '').trim()) return [...ada.values()].sort((a, b) => b.jumlah - a.jumlah).slice(0, 4);
    return [];
  },
  pakai(item, m) { item.drug_name = m.nama; if (m.dosis) item.dosage = m.dosis; },
  async simpan(item) {
    const nama = this.namaSimpan(item);
    this.sibuk = true; this.galat = '';
    const r = await store.simpanIsianSatusehat('kfa', nama, this.pilihan.kode);
    this.sibuk = false;
    if (r.error) { this.galat = r.error; return; }
    if (item.frequency !== undefined) {
      // Nama dan dosis ditulis terpisah, seperti biasanya di resep.
      const tulis = this.namaBaru.trim() || String(item.drug_name).trim();
      item.dosage = this.dosisBaru.trim();
      item.drug_name = tulis;
    }
    this.buka = false; this.pilihan = null; this.versi++;
    window.dispatchEvent(new CustomEvent('kfa-tersimpan'));
  },
});

// `itemExpr` = ekspresi Alpine untuk baris obatnya.
export function kfaBlok(itemExpr) {
  const i = escHtml(itemExpr);
  return `<div x-data="kfaObat()" x-init="muat()" x-effect="ketik(${i})" data-kfa class="mt-1 text-xs">
    <p x-show="mirip(${i}).length" x-cloak class="mb-1 text-gray-600">Mungkin maksud Anda:
      <template x-for="m in mirip(${i})" :key="m"><button type="button" @click="${i}.drug_name = m" class="ml-1 font-semibold text-teal-700 underline" x-text="m + '?'"></button></template>
    </p>
    <p x-show="pernah(${i}).length" x-cloak class="mb-1 text-gray-600">Pernah dipakai:
      <template x-for="m in pernah(${i})" :key="m.k"><button type="button" @click="pakai(${i}, m)" class="mr-2 font-semibold text-teal-700 underline" x-text="m.nama + (m.dosis ? ' ' + m.dosis : '')"></button></template>
    </p>
    <div x-show="perlu(${i})" x-cloak class="text-amber-800">
      <span>Belum punya kode KFA.</span>
      <button type="button" @click="cari(${i})" :disabled="sibuk" class="ml-1 font-semibold text-teal-700 underline disabled:opacity-50" x-text="sibuk ? 'Mencari, bisa sampai 20 detik...' : 'Cari di KFA'"></button>
      <p x-show="galat" class="mt-1 text-red-700" x-text="galat"></p>
      <template x-if="buka && saran && dicari === String(${i}.drug_name).trim()">
        <div class="mt-1 rounded-lg border border-gray-200 bg-white p-2 text-gray-700">
          <p x-show="!saran.length">Tidak ada yang mirip di KFA. Cari dengan nama generik (zat aktifnya) di bawah ini.</p>
          <p x-show="!saran.length && info" class="mt-1 text-[11px] text-gray-500" x-text="info"></p>
          <template x-for="p in saran" :key="p.kode">
            <button type="button" @click="pilih(${i}, p)" class="block w-full text-left rounded px-1.5 py-1 hover:bg-teal-50" :class="pilihan?.kode === p.kode ? 'bg-teal-50' : ''">
              <span x-text="p.nama"></span>
              <span class="block text-[11px] text-gray-500"><span x-text="[p.kode, p.pabrik].filter(Boolean).join(' · ')"></span><b x-show="p.cocok" class="text-green-700"> · kekuatan cocok</b><b x-show="p.beda" class="text-red-700"> · kekuatan beda</b></span>
            </button>
          </template>
          <div class="mt-2 flex gap-1">
            <input type="text" x-model="kataLain" @keydown.enter.prevent="kataLain.trim().length >= 3 && cari(${i}, kataLain.trim())" placeholder="Cari nama lain, mis. generiknya" class="min-w-0 flex-1 px-2 py-1.5 border border-gray-200 rounded">
            <button type="button" @click="cari(${i}, kataLain.trim())" :disabled="sibuk || kataLain.trim().length < 3" class="px-3 py-1.5 rounded-lg font-medium text-teal-700 border border-teal-600 disabled:opacity-50">Cari</button>
          </div>
          <div x-show="pilihan" class="mt-2 border-t border-gray-100 pt-2">
            <label x-show="${i}.frequency !== undefined" class="block mb-1">Nama di resep (boleh diringkas)
              <input type="text" x-model="namaBaru" @keydown.enter.prevent class="mt-0.5 block w-full px-2 py-1.5 border border-gray-200 rounded text-sm"></label>
            <label x-show="${i}.frequency !== undefined" class="block mb-1">Dosis
              <input type="text" x-model="dosisBaru" @keydown.enter.prevent class="mt-0.5 block w-full px-2 py-1.5 border border-gray-200 rounded text-sm"></label>
            <p x-show="tidakCocok(${i})" class="mb-1 text-red-700">Dosisnya beda dengan obat yang dipilih. Perbaiki dulu atau pilih obat lain.</p>
            <p>Kode ini akan dipakai untuk <b>semua</b> resep bernama "<span x-text="pilihan ? namaSimpan(${i}) : ''"></span>". Pastikan kekuatan dan bentuknya sama.</p>
            <button type="button" @click="simpan(${i})" :disabled="sibuk || tidakCocok(${i})" class="mt-1 px-3 py-1.5 rounded-lg font-medium text-white bg-teal-600 disabled:opacity-50">Simpan kode</button>
          </div>
          <button type="button" @click="buka = false" class="mt-1 text-gray-500 underline">Tutup</button>
        </div>
      </template>
    </div>
    <p x-show="!perlu(${i}) && versi" x-cloak class="text-green-700">Kode KFA tersimpan.</p>
  </div>`;
}
