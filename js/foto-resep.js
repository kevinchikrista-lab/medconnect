import { supabase } from './supabase.js';
import { CONFIG } from './config.js';
import { pisahTeksResep } from './teks-resep.js';

// Foto resep -> isian obat. Dipakai Kunjungan Baru dan Kirim E-Resep (dokter) dan Susun Resep
// (apotek). Teks resep yang ditempel (js/teks-resep.js) memakai layar yang sama. Pembaca foto: Edge Function "baca-resep". Hasilnya SELALU lewat layar
// pemeriksaan dulu, tidak pernah langsung masuk ke resep.

// Tulisan tangan masih terbaca di ukuran ini, dan kirimannya tetap ringan
// untuk sinyal HP.
const SISI_MAKS = 2000;
// Lebih lama dari batas waktu di Edge Function, supaya pesan darinya sempat tiba.
const BATAS_WAKTU_MS = 75000;

// Foto kamera HP bisa di atas 10 MB dan rotasinya dititipkan di EXIF.
// Digambar ulang ke kanvas: kecil, tegak, dan EXIF (termasuk lokasi) hilang.
async function kecilkan(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const skala = Math.min(1, SISI_MAKS / Math.max(img.naturalWidth, img.naturalHeight));
    const kanvas = document.createElement('canvas');
    kanvas.width = Math.round(img.naturalWidth * skala);
    kanvas.height = Math.round(img.naturalHeight * skala);
    const ctx = kanvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, kanvas.width, kanvas.height);
    ctx.drawImage(img, 0, 0, kanvas.width, kanvas.height);
    return kanvas.toDataURL('image/jpeg', 0.85);
  } finally { URL.revokeObjectURL(url); }
}

export async function siapkanFotoResep(file) {
  try { return { dataUrl: await kecilkan(file) }; }
  catch (e) { return { error: 'Foto ini tidak bisa dibuka. Pakai foto berformat JPG atau PNG.' }; }
}

export async function bacaFotoResep(dataUrl) {
  if (CONFIG.DEMO_MODE) return { error: 'Baca foto resep tidak tersedia di mode demo.' };
  const res = await supabase.invoke('baca-resep', { foto: dataUrl.split(',')[1] }, { timeoutMs: BATAS_WAKTU_MS });
  if (res.status === 404) return { error: 'Fitur baca foto resep belum diaktifkan di server. Hubungi pengelola aplikasi.' };
  if (res.error && !res.status) return { error: 'Tidak tersambung ke pembaca resep. Periksa internet Anda lalu coba lagi.' };
  if (res.error) return { error: res.error };
  return { nama: res.nama_pasien || '', catatan: res.catatan || '', obat: (res.obat || []).map(tandai) };
}

export function bacaTeksResep(teks) {
  const { nama, catatan, obat, biaya, peringatan } = pisahTeksResep(teks);
  // Teks berisi dua pasien: tidak ada yang boleh ikut tanpa dipilih sendiri.
  return { nama, catatan, peringatan, biaya: peringatan ? biaya.map(b => ({ ...b, dokter: false })) : biaya, obat: obat.map(tandai).map(o => (peringatan ? { ...o, dipilih: false } : o)) };
}

// Komposisi racikan: satu bahan per baris, jumlahnya ditulis "No. V".
// Koma yang bukan pemisah bahan dibiarkan: desimal (0,5 mg), isi kurung, dan
// yang diikuti takaran atau jumlah (16 mg, no V).
export function susunKomposisi(teks) {
  return String(teks || '')
    .replace(/\s*(?:[,;]|\s\+)(?!\s*(?:\d|no\b))(?![^(]*\))\s*/gi, '\n')
    .replace(/\bno\b\.?\s*([ivxlc]+|\d+)\b/gi, (_, n) => 'No. ' + n.toUpperCase())
    .split('\n').map(b => b.trim()).filter(Boolean).join('\n');
}

const satuanBawaan = o => (o.is_compound ? 'Puyer' : 'Tablet');

// Yang ragu atau tanpa nama tidak ikut tercentang: orangnya harus memilih
// sendiri setelah membandingkan dengan fotonya.
function tandai(mentah) {
  const o = { ...mentah, compound_details: susunKomposisi(mentah.compound_details) };
  const kurang = [];
  if (!o.drug_name) kurang.push('nama obat');
  if (!o.is_compound && !o.dosage) kurang.push('dosis');
  if (o.is_compound && !o.compound_details) kurang.push('komposisi');
  if (!o.quantity) kurang.push('jumlah');
  if (!o.unit) kurang.push('satuan (diisi ' + satuanBawaan(o) + ')');
  if (!o.frequency && !o.instructions) kurang.push('aturan pakai');
  return { ...o, kurang: kurang.join(', '), dipilih: !!o.drug_name && !o.ragu };
}

// Satuan tidak punya pilihan kosong di formulir, jadi memakai bawaannya; layar
// pemeriksaan sudah menyebutnya belum terbaca. Aturan yang tidak ada di
// dropdown tertulis lengkap di Instruksi.
export function jadiItemResep(o) {
  return {
    drug_name: o.drug_name, dosage: o.is_compound ? '' : o.dosage, quantity: o.quantity,
    unit: o.unit || satuanBawaan(o),
    frequency: o.frequency || (o.instructions ? 'Sesuai petunjuk dokter' : ''),
    time: o.time, duration: o.duration, instructions: o.instructions,
    is_compound: o.is_compound, compound_details: o.compound_details, display_name: '',
  };
}

// Nama di foto vs pasien yang sedang dibuka. Tulisan tangan sering menyingkat
// nama, jadi satu kata yang sama sudah dianggap cocok.
export function namaBeda(diFoto, pasien) {
  const kata = s => String(s || '').toLowerCase().split(/[^a-z]+/).filter(k => k.length >= 3);
  const a = kata(diFoto), b = kata(pasien);
  return a.length > 0 && b.length > 0 && !a.some(k => b.includes(k));
}

// Foto utuh selayar penuh. Diketuk: diperbesar dan bisa digeser; diketuk lagi:
// kembali utuh.
window.__lihatFotoResep = url => {
  const el = document.createElement('div');
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Foto resep'); el.dataset.fotoPenuh = '';
  el.style.cssText = 'position:fixed;inset:0;z-index:9990;background:#000;overflow:auto;-webkit-overflow-scrolling:touch';
  const img = document.createElement('img');
  img.src = url; img.alt = 'Foto resep';
  let besar = false;
  const atur = () => { img.style.cssText = besar ? 'display:block;width:250%;max-width:none;height:auto;cursor:zoom-out' : 'display:block;width:100%;height:100%;object-fit:contain;cursor:zoom-in'; };
  img.onclick = e => {
    const k = img.getBoundingClientRect(), x = (e.clientX - k.left) / k.width, y = (e.clientY - k.top) / k.height;
    besar = !besar; atur();
    if (besar) { el.scrollLeft = x * img.offsetWidth - el.clientWidth / 2; el.scrollTop = y * img.offsetHeight - el.clientHeight / 2; }
  };
  atur();
  const tutup = document.createElement('button');
  tutup.type = 'button'; tutup.textContent = 'Tutup';
  tutup.style.cssText = 'position:fixed;right:12px;top:calc(12px + env(safe-area-inset-top, 0px));padding:10px 16px;border-radius:12px;background:#fff;color:#12203a;font-weight:600;font-size:14px';
  const pergi = () => { el.remove(); window.removeEventListener('hashchange', pergi); document.removeEventListener('keydown', esc); };
  const esc = e => { if (e.key === 'Escape') pergi(); };
  tutup.onclick = pergi;
  window.addEventListener('hashchange', pergi); document.addEventListener('keydown', esc);
  el.append(img, tutup);
  document.body.appendChild(el);
};

window.__fotoResep = { siapkan: siapkanFotoResep, baca: bacaFotoResep, bacaTeks: bacaTeksResep, jadiItem: jadiItemResep, namaBeda };

// Potongan x-data. daftar = jalur ke array obat di formulirnya, pasien =
// ekspresi nama pasien yang dipilih, catatan = jalur ke catatan formulirnya.
// jasa = formulirnya punya serviceFeeEnabled/serviceFee (Jasa Dokter).
// Tidak boleh memuat tanda kutip ganda (lihat tools/check-xdata.mjs).
export function fotoResepXData({ daftar, pasien, catatan, jasa = false }) {
  return `
    fotoOpen: false, fotoSibuk: false, fotoErr: '', fotoUrl: '', fotoObat: [], fotoNama: '', fotoCatatan: '', fotoKe: 0,
    // Terisi bila fotonya dari antrean Resep Cepat (js/antrean-foto.js).
    fotoAntre: '',
    teksMode: false, teksResep: '', teksPeringatan: '', teksNama: '', fotoBiaya: [],
    fotoRp(n) { return 'Rp' + Number(n).toLocaleString('id-ID'); },
    get fotoNamaBeda() { return window.__fotoResep.namaBeda(this.fotoNama, ${pasien}); },
    async pilihFoto(input) {
      const file = input.files && input.files[0];
      input.value = '';
      if (!file) return;
      // Foto lain bisa dipilih sebelum yang ini selesai dibaca; jawaban yang
      // terlambat tidak boleh menimpa yang baru.
      const ke = ++this.fotoKe;
      this.teksMode = false; this.teksPeringatan = '';
      this.fotoOpen = true; this.fotoSibuk = true; this.fotoErr = ''; this.fotoUrl = ''; this.fotoObat = []; this.fotoBiaya = []; this.fotoNama = ''; this.fotoCatatan = '';
      const siap = await window.__fotoResep.siapkan(file);
      if (ke !== this.fotoKe) return;
      if (siap.error) { this.fotoErr = siap.error; this.fotoSibuk = false; return; }
      this.fotoUrl = siap.dataUrl;
      const res = await window.__fotoResep.baca(siap.dataUrl);
      if (ke !== this.fotoKe) return;
      this.fotoSibuk = false;
      if (res.error) { this.fotoErr = res.error; return; }
      this.fotoObat = res.obat; this.fotoNama = res.nama; this.fotoCatatan = res.catatan;
    },
    async bukaFotoAntre(f) {
      const ke = ++this.fotoKe;
      this.teksMode = false; this.teksPeringatan = '';
      this.fotoAntre = f.id; this.fotoUrl = f.dataUrl; this.fotoErr = ''; this.fotoObat = []; this.fotoBiaya = []; this.fotoNama = ''; this.fotoCatatan = '';
      this.fotoSibuk = !f.hasil; this.fotoOpen = true;
      const res = f.hasil || await window.__fotoResep.baca(f.dataUrl);
      if (ke !== this.fotoKe) return;
      this.fotoSibuk = false;
      if (res.error) { this.fotoErr = res.error; return; }
      this.fotoObat = JSON.parse(JSON.stringify(res.obat)); this.fotoNama = res.nama; this.fotoCatatan = res.catatan;
    },
    // teks & nama terisi bila sudah diketik di halaman depan Resep Cepat.
    bukaTeks(teks, nama) {
      this.fotoKe++;
      this.teksMode = true; this.teksResep = teks || ''; this.teksNama = nama || '';
      this.fotoSibuk = false; this.fotoErr = ''; this.fotoUrl = '';
      this.pisahTeks();
      this.fotoOpen = true;
      if (!teks) this.$nextTick(() => this.$refs.teksResep && this.$refs.teksResep.focus());
    },
    pisahTeks() {
      const res = window.__fotoResep.bacaTeks(this.teksResep);
      this.fotoObat = res.obat; this.fotoBiaya = res.biaya; this.fotoNama = res.nama || this.teksNama; this.fotoCatatan = res.catatan; this.teksPeringatan = res.peringatan;
    },
    tutupFoto() { this.fotoKe++; this.fotoOpen = false; this.fotoSibuk = false; this.fotoUrl = ''; },
    pakaiFoto() {
      const terpilih = this.fotoObat.filter(o => o.dipilih).map(o => window.__fotoResep.jadiItem(o));
      if (!terpilih.length) return;
      const lama = ${daftar}.filter(i => i.drug_name || i.compound_details);
      ${daftar} = lama.concat(terpilih);
      const jasa = this.fotoBiaya.filter(b => ${jasa ? 'b.dokter' : 'false'});
      ${jasa ? `if (jasa.length) { this.serviceFeeEnabled = true; this.serviceFee = String(jasa.reduce((t, b) => t + b.nominal, 0)); }` : ''}
      const lain = this.fotoBiaya.filter(b => !jasa.includes(b)).map(b => b.nama + ' ' + this.fotoRp(b.nominal)).join(', ');
      ${catatan} = [${catatan}, this.fotoCatatan, lain && 'Biaya lain: ' + lain].filter(Boolean).join(' | ');
      this.tutupFoto();
      window.__showToast && window.__showToast('Obat dimasukkan', terpilih.length + ' obat dari ' + (this.teksMode ? 'teks' : 'foto') + '. Periksa lagi sebelum mengirim.');
    },`;
}

// Tanpa atribut capture: HP menawarkan kamera ATAU galeri.
const tombolFoto = (kelas, judul) =>
  `<label class="${kelas} cursor-pointer inline-flex items-center gap-1.5"><span class="ms text-[17px]">photo_camera</span>${judul}<input type="file" accept="image/*" class="sr-only" @change="pilihFoto($event.target)"></label>`;

export function fotoResepTombol(kelas) {
  return `${tombolFoto(kelas, 'Foto Resep')}
            <button type="button" @click="bukaTeks()" class="${kelas} inline-flex items-center gap-1.5"><span class="ms text-[17px]">content_paste</span>Tempel Teks</button>`;
}

export function fotoResepModal(pasien) {
  return `
        <div x-show="fotoOpen" x-cloak class="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50" data-foto-resep>
          <div class="bg-white rounded-2xl w-full max-w-4xl p-5 max-h-[92vh] flex flex-col">
            <div class="flex items-center justify-between mb-3">
              <h3 class="font-semibold text-gray-800" x-text="teksMode ? 'Periksa Teks Resep' : 'Periksa Hasil Baca Resep'"></h3>
              <button type="button" @click="tutupFoto()" aria-label="Tutup" class="text-gray-400 hover:text-gray-700 text-xl leading-none">&times;</button>
            </div>
            <div class="overflow-y-auto flex-1 grid md:grid-cols-2 gap-4">
              <div x-show="teksMode">
                <textarea x-ref="teksResep" x-model="teksResep" @input="pisahTeks()" rows="12" aria-label="Teks resep" class="w-full h-[34vh] md:h-[62vh] px-3 py-2 border border-gray-200 rounded-xl text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-400/50 resize-none" placeholder="Tempel seluruh resep di sini, cth:&#10;&#10;Loratadine tab 10 mg No. V&#10;Ambroxol tab 30 mg No. X&#10;mfla da in caps No. XV&#10;S 3 dd caps I (batuk)&#10;&#10;Paracetamol tab 500 mg No. X&#10;S 3 dd tab I (bila demam)&#10;&#10;Jasa dokter 50.000"></textarea>
                <p class="text-[11px] text-gray-400 mt-1">Teks dipisahkan di perangkat ini, tidak dikirim ke AI.</p>
              </div>
              <div x-show="!teksMode">
                <button type="button" x-show="fotoUrl" @click="window.__lihatFotoResep(fotoUrl)" class="block w-full"><img :src="fotoUrl" alt="Foto resep" class="w-full max-h-[45vh] md:max-h-[68vh] object-contain rounded-xl bg-slate-100"><span class="block text-xs font-semibold text-teal-700 mt-1.5">Ketuk foto untuk memperbesar</span></button>
                <p class="text-[11px] text-gray-400 mt-1" x-text="'Foto dibaca oleh Google Gemini dan ' + (fotoAntre ? 'disimpan sampai resepnya dikirim.' : 'tidak disimpan di MedConnect.')"></p>
              </div>
              <div>
                <p x-show="fotoSibuk" class="text-sm text-gray-500 py-6 text-center">Membaca resep, biasanya kurang dari satu menit...</p>
                <p x-show="fotoErr" class="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2.5" x-text="fotoErr"></p>
                <p x-show="teksMode && !fotoObat.length" class="text-sm text-gray-500 py-6 text-center">Obatnya muncul di sini setelah teks resep ditempel.</p>
                <div x-show="fotoObat.length" class="space-y-2">
                  <p x-show="teksPeringatan" class="text-xs text-red-700 bg-red-50 border border-red-300 font-medium rounded-xl px-3 py-2" x-text="teksPeringatan"></p>
                  <p class="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">Bacaan otomatis bisa salah. Bandingkan nama obat, dosis, dan jumlahnya dengan resep aslinya sebelum dimasukkan.</p>
                  <p x-show="fotoNama" class="text-xs rounded-xl px-3 py-2 border" :class="fotoNamaBeda ? 'text-red-700 bg-red-50 border-red-300 font-medium' : 'text-gray-600 bg-gray-50 border-gray-100'">Nama di resep: <b x-text="fotoNama"></b><span x-show="fotoNamaBeda"> berbeda dengan pasien yang dipilih (<span x-text="${pasien}"></span>). Pastikan resepnya tidak tertukar.</span></p>
                  <template x-for="(o, i) in fotoObat" :key="i">
                    <label class="flex items-start gap-2 border rounded-xl p-2.5 cursor-pointer" :class="o.ragu || !o.drug_name ? 'border-amber-300 bg-amber-50/50' : 'border-gray-200'">
                      <input type="checkbox" x-model="o.dipilih" :disabled="!o.drug_name" class="mt-0.5 w-4 h-4 rounded border-gray-300 text-teal-600">
                      <span class="flex-1 min-w-0 text-xs text-gray-600 space-y-0.5 break-words">
                        <span class="block text-sm font-semibold text-gray-800" x-text="[o.drug_name || 'Nama obat tidak terbaca', o.dosage].filter(Boolean).join(' ')"></span>
                        <span x-show="o.is_compound" class="block text-purple-700 whitespace-pre-line" x-text="o.compound_details"></span>
                        <span class="block" x-text="[[o.quantity, o.unit].filter(Boolean).join(' '), o.frequency, o.time, o.duration, o.instructions].filter(Boolean).join(' · ')"></span>
                        <span class="block text-gray-400" x-text="'Tertulis: ' + o.tulisan_asli"></span>
                        <span x-show="o.ragu" class="block text-amber-800 font-medium" x-text="'Kurang jelas: ' + o.ragu"></span>
                        <span x-show="o.kurang" class="block text-amber-800" x-text="'Belum terbaca: ' + o.kurang"></span>
                      </span>
                    </label>
                  </template>
                  <div x-show="fotoBiaya.length" data-biaya class="text-xs text-gray-700 bg-gray-50 border border-gray-100 rounded-xl px-3 py-2 space-y-0.5">
                    <template x-for="(b, i) in fotoBiaya" :key="i"><p class="flex justify-between gap-2"><span x-text="b.nama"></span><b x-text="fotoRp(b.nominal)"></b></p></template>
                  </div>
                  <p x-show="fotoCatatan" class="text-xs text-gray-600">Catatan: <span x-text="fotoCatatan"></span></p>
                </div>
              </div>
            </div>
            <div class="flex flex-wrap gap-2 justify-end pt-3 mt-3 border-t border-gray-100">
              <span x-show="!teksMode">${tombolFoto('px-4 py-2 rounded-lg text-sm text-gray-600 border border-gray-200', 'Foto Ulang')}</span>
              <button type="button" @click="pakaiFoto()" :disabled="!fotoObat.some(o => o.dipilih)" class="px-4 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-50" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)">Masukkan yang Dicentang</button>
            </div>
          </div>
        </div>`;
}
