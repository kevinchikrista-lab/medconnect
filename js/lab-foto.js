// Foto hasil lab: dipotret dulu, diperiksa, lalu digabung ke rekam medis.
//
// Fotonya selalu masuk antrean (js/antrean-foto.js) lebih dulu, juga yang
// dipotret dari dalam rekam medis. Jadi menutup layar periksa, sinyal putus,
// atau berpindah halaman tidak pernah menghilangkan fotonya. Foto keluar dari
// antrean hanya sesudah hasilnya tersimpan di hasil penunjang pasien.
//
// Pembacanya Edge Function "baca-lab". Bacaannya hanya usulan: dokter melihat
// foto dan angkanya berdampingan sebelum menyimpan. Tanpa fungsi itu pun
// fotonya tetap bisa disimpan, dengan isian yang diketik sendiri.
import { supabase } from './supabase.js';
import { CONFIG } from './config.js';
import { namaBeda } from './foto-resep.js';

const BATAS_WAKTU_MS = 75000;

export async function bacaFotoLab(dataUrl) {
  if (CONFIG.DEMO_MODE) return { error: 'Baca foto hasil lab tidak tersedia di mode demo.' };
  const res = await supabase.invoke('baca-lab', { foto: dataUrl.split(',')[1] }, { timeoutMs: BATAS_WAKTU_MS });
  if (res.status === 404) return { error: 'Pembaca foto hasil lab belum dipasang di server. Fotonya tetap bisa disimpan dengan isian sendiri.' };
  if (res.error && !res.status) return { error: 'Tidak tersambung ke pembaca hasil lab. Periksa internet, lalu coba lagi.' };
  if (res.error) return { error: res.error };
  return { nama: res.nama_pasien || '', jenis: res.jenis || 'lab', judul: res.judul || '', asal: res.asal || '', tanggal: res.tanggal || '', kesan: res.kesan || '', hasil: res.hasil || [] };
}

// ---- Menilai angka terhadap rujukan yang tertulis di lembarnya ---------------
const ANGKA = '\\d+(?:[.,]\\d+)*';
// "150.000" bisa berarti seratus lima puluh ribu atau 150,000. Tidak ditebak:
// angkanya hanya dibandingkan bila semuanya ditulis dengan cara yang sama.
const ribuan = t => /^\d{1,3}([.,]\d{3})+$/.test(t);
const jadiAngka = t => (ribuan(t) ? Number(t.replace(/[.,]/g, '')) : /^\d+([.,]\d+)?$/.test(t) ? Number(t.replace(',', '.')) : NaN);

// 'tinggi' | 'rendah' | 'normal', atau '' bila tidak bisa dinilai dengan pasti
// (rujukan per jenis kelamin, hasil berupa kata, penulisan yang bercampur).
export function nilaiTanda({ value, unit, ref }) {
  const v = String(value == null ? '' : value).trim();
  let r = String(ref || '').trim();
  const s = String(unit || '').trim();
  if (s && r.toLowerCase().endsWith(s.toLowerCase())) r = r.slice(0, -s.length).trim();
  if (!new RegExp('^' + ANGKA + '$').test(v)) return '';
  const rentang = r.match(new RegExp('^(' + ANGKA + ')\\s*(?:-|–|—|s/d|sampai)\\s*(' + ANGKA + ')$', 'i'));
  const batas = r.match(new RegExp('^(<=|>=|≤|≥|<|>)\\s*(' + ANGKA + ')$'));
  const angka = rentang ? [v, rentang[1], rentang[2]] : batas ? [v, batas[2]] : null;
  if (!angka || angka.some(ribuan) !== angka.every(ribuan)) return '';
  const [n, a, b] = angka.map(jadiAngka);
  if (angka.map(jadiAngka).some(isNaN)) return '';
  if (rentang) return a > b ? '' : n < a ? 'rendah' : n > b ? 'tinggi' : 'normal';
  const t = batas[1];
  if (t === '<') return n < a ? 'normal' : 'tinggi';
  if (t === '>') return n > a ? 'normal' : 'rendah';
  return t === '<=' || t === '≤' ? (n <= a ? 'normal' : 'tinggi') : (n >= a ? 'normal' : 'rendah');
}

// Baris yang ragu tidak ikut tercentang: dokternya memilih sendiri sesudah
// membandingkan dengan fotonya. Tanda di lembar yang berlawanan dengan
// angkanya biasanya berarti salah baca.
export function jadiBaris(h) {
  const p = { name: h.nama || '', value: h.nilai || '', unit: h.satuan || '', ref: h.rujukan || '' };
  const hitung = nilaiTanda(p), tertulis = h.tanda || '';
  const ragu = [h.ragu];
  if (!p.name) ragu.push('nama pemeriksaan tidak terbaca');
  if (!p.value) ragu.push('nilainya tidak terbaca');
  if (hitung && ((tertulis && hitung === 'normal') || (['tinggi', 'rendah'].includes(tertulis) && hitung !== tertulis))) ragu.push('tanda di lembarnya tidak cocok dengan angka dan rujukannya');
  const catatan = ragu.filter(Boolean).join('; ');
  return { ...p, flag: tertulis || hitung, ragu: catatan, pakai: !catatan };
}

const KET = { tinggi: 'Tinggi', rendah: 'Rendah', perhatian: 'Perlu perhatian' };
export const ketTanda = p => (KET[p && p.flag] ? ' (' + KET[p.flag] + ')' : '');
export const tidakNormal = p => !!KET[p && p.flag];

// Satu hasil sebagai teks biasa.
export function teksLab(item) {
  const nilai = (item.parameters || []).map(p => [p.name + ':', p.value, p.unit].filter(Boolean).join(' ') + (p.ref ? ' [rujukan ' + p.ref + ']' : '') + ketTanda(p));
  return [[item.test_name, item.result_date, item.source_name].filter(Boolean).join(', '), ...nilai, item.interpretation && 'Kesan: ' + item.interpretation].filter(Boolean).join('\n');
}

const hariLokal = t => new Date(t).toLocaleDateString('en-CA');
function jadiBerkas(dataUrl, nama) {
  const isi = atob(dataUrl.split(',')[1]), b = new Uint8Array(isi.length);
  for (let i = 0; i < isi.length; i++) b[i] = isi.charCodeAt(i);
  return new File([b], nama, { type: 'image/jpeg' });
}
export function isianDari(foto, bacaan) {
  const h = bacaan || {}, hariFoto = hariLokal(foto.dibuat);
  const tanggalSah = h.tanggal && h.tanggal <= hariLokal(Date.now());
  return {
    category: h.jenis || 'lab', sini: false, source_name: h.asal || '', test_name: h.judul || '',
    result_date: tanggalSah ? h.tanggal : hariFoto, tanggalFoto: !tanggalSah,
    interpretation: h.kesan || '', params: (h.hasil || []).map(jadiBaris),
  };
}

const store = () => window.__store;
const antre = () => window.__antreanFoto;
const toast = (a, b) => window.__showToast && window.__showToast(a, b);
// Hasil yang belum tergabung dan masih mungkin milik kunjungan ini.
const HARI_TAWAR = 30;

// Data Alpine layar periksa dan kartunya.
//   cara: 'antrean'   halaman Foto Hasil Lab, pasiennya dipilih di sana
//         'kunjungan' Kunjungan Baru, ditautkan saat rekam medisnya disimpan
//         'rm'        rekam medis yang sudah ada (rekam), langsung ditautkan
//         'pasien'    halaman pasien, rekam medisnya dipilih di layar periksa
window.__labFoto = ({ cara, pasien = '', rekam = '', dokter = '' }) => ({
  labCara: cara, labPasien: pasien, labRekam: rekam, labFotoAntre: [], labDaftar: [], labIkut: {},
  labF: null, labIsian: null, labSibuk: false, labGalat: '', labSimpanFoto: false, labGalatFoto: '', labGiliran: [], labRmId: '', labDaftarRm: [], labSelesai: null,
  labRmTujuan: cara === 'pasien' ? window.__labPilihanRm(pasien, '').daftar : [],
  async labMulai() {
    if (cara === 'kunjungan') window.__labKunjungan = this;
    antre().sinkron(); antre().bacaSemua();
    await Promise.all([this.labMuatFoto(), this.labMuat()]);
  },
  async labMuatFoto() {
    try { this.labFotoAntre = await antre().daftar('lab'); } catch (e) { this.labFotoAntre = []; }
    if (!this.labF) return;
    const kini = this.labFotoAntre.find(f => f.id === this.labF.id);
    if (kini) { this.labF = kini; this.labTuang(); }
    // Sudah dipakai atau dihapus di perangkat lain.
    else if (!this.labSibuk) this.labTutup();
  },
  async labMuat() {
    if (!this.labPasien || cara === 'antrean') return;
    let semua = [];
    try { semua = await store().getLabResults(this.labPasien); } catch (e) { /* daftarnya kosong saja */ }
    const batas = Date.now() - HARI_TAWAR * 864e5, kini = hariLokal(Date.now());
    this.labDaftar = semua.filter(l => (rekam && l.record_id === rekam) || (!l.record_id && Date.parse(l.created_at || '') > batas));
    // Yang dimasukkan hari ini dianggap bagian dari kunjungan ini.
    for (const l of this.labDaftar) if (!(l.id in this.labIkut)) this.labIkut[l.id] = hariLokal(l.created_at) === kini;
  },
  async labPotret(input, rm) {
    const files = Array.from(input.files || []);
    input.value = '';
    if (!files.length) return;
    const masuk = [];
    this.labSimpanFoto = true; this.labGalatFoto = '';
    this.labGalatFoto = await antre().tambah(files, 'lab', id => masuk.push(id)).catch(e => e.message || 'Foto belum tersimpan.');
    this.labSimpanFoto = false;
    await this.labMuatFoto();
    if (cara === 'antrean') return;
    if (cara === 'pasien' && this.labGalatFoto) toast('Foto belum tersimpan', this.labGalatFoto);
    this.labGiliran.push(...masuk.map(id => ({ id, rm })));
    if (!this.labF) this.labLanjut();
  },
  labLanjut() {
    while (this.labGiliran.length) {
      const { id, rm } = this.labGiliran.shift(), f = this.labFotoAntre.find(x => x.id === id);
      if (f) { this.labBuka(f, this.labPasien, rm); return; }
    }
    this.labTutup();
  },
  labBuka(f, pasienId, rm) {
    this.labF = f; this.labPasien = pasienId; this.labIsian = null; this.labGalat = ''; this.labSelesai = null;
    const r = window.__labPilihanRm ? window.__labPilihanRm(pasienId, hariLokal(f.dibuat)) : { daftar: [], hariIni: '' };
    this.labDaftarRm = r.daftar; this.labRmId = rekam || rm || r.hariIni;
    this.labTuang();
  },
  // Isian yang sudah tampil (dan mungkin sudah dibetulkan) tidak ditimpa.
  labTuang() { if (!this.labIsian && (this.labF.hasil || (this.labF.galat && !this.labF.dibaca))) this.labIsian = isianDari(this.labF, this.labF.hasil); },
  labIsiSendiri() { this.labIsian = isianDari(this.labF, null); this.labTambahBaris(); },
  labBacaUlang() { this.labIsian = null; const f = this.labF; this.labF = { ...f, galat: '', dibaca: true }; antre().bacaUlang(f.id); },
  labTambahBaris() { this.labIsian.params.push({ name: '', value: '', unit: '', ref: '', flag: '', ragu: '', pakai: true }); },
  labUbahAngka(p) { p.flag = nilaiTanda(p); },
  labTutup() { this.labF = null; this.labIsian = null; this.labGalat = ''; if (cara !== 'antrean') this.labGiliran = []; },
  get labNama() { return (store().getPatient(this.labPasien) || {}).full_name || ''; },
  get labNamaBeda() { return !!(this.labF && this.labF.hasil && namaBeda(this.labF.hasil.nama, this.labNama)); },
  get labBelum() { return this.labIsian ? this.labIsian.params.filter(p => !p.pakai && (p.name || p.value)).length : 0; },
  // Foto di antrean yang mungkin milik pasien ini.
  get labUntukIni() { return this.labFotoAntre.filter(f => !f.hasil || !namaBeda(f.hasil.nama, this.labNama)); },
  async labHapusFoto(f) { if (confirm('Hapus foto hasil lab ini? Hasilnya belum disimpan.')) await antre().hapus(f.id); },
  async labSimpan() {
    const f = this.labF, i = this.labIsian;
    if (this.labSibuk || !f || !i) return;
    const params = i.params.filter(p => p.pakai && (p.name.trim() || p.value.trim())).map(p => ({ name: p.name.trim(), value: p.value.trim(), unit: p.unit.trim(), ref: p.ref.trim(), flag: p.flag }));
    if (params.some(p => !p.name || !p.value)) { this.labGalat = 'Ada baris yang dicentang tetapi nama atau hasilnya kosong.'; return; }
    if (!i.result_date) { this.labGalat = 'Isi tanggal pemeriksaannya.'; return; }
    if (this.labNamaBeda && !confirm('Nama di foto (' + f.hasil.nama + ') berbeda dengan pasien ini (' + this.labNama + '). Tetap simpan untuk ' + this.labNama + '?')) return;
    this.labSibuk = true; this.labGalat = '';
    const radiologi = i.category === 'radiologi', rm = this.labRmId;
    let r;
    try {
      r = await store().addLabResult({
        patient_id: this.labPasien, doctor_id: dokter, record_id: rm || null, category: i.category,
        test_name: i.test_name.trim() || (radiologi ? 'Hasil Radiologi' : 'Hasil Laboratorium'),
        source_name: i.sini ? null : i.source_name.trim() || (radiologi ? 'Radiologi luar' : 'Lab luar'),
        result_date: i.result_date, parameters: params, interpretation: i.interpretation.trim(), notes: '',
      }, jadiBerkas(f.dataUrl, 'Hasil-' + (radiologi ? 'radiologi' : 'lab') + '-' + i.result_date + '.jpg'));
    } catch (e) { r = { error: e.message || 'kesalahan jaringan' }; }
    if (r.error) { this.labSibuk = false; this.labGalat = 'Belum tersimpan: ' + r.error + ' Fotonya masih ada, tekan Simpan untuk mencoba lagi.'; return; }
    if (cara === 'kunjungan' && r.lab && r.lab.id) this.labIkut[r.lab.id] = true;
    await antre().hapus(f.id).catch(() => {});
    this.labSibuk = false;
    // Lembar berikutnya langsung terbuka; pemberitahuannya hanya akan menutupinya.
    if (!this.labGiliran.length) toast('Hasil lab tersimpan', rm ? 'Sudah digabung ke rekam medis.' : cara === 'kunjungan' ? 'Digabung saat rekam medis ini disimpan.' : 'Belum digabung ke rekam medis.');
    if (cara === 'antrean') { this.labTutup(); this.labSelesai = { id: this.labPasien, nama: this.labNama, rm }; }
    else this.labLanjut();
    await this.labMuat();
    window.dispatchEvent(new Event('lab-berubah'));
  },
  async labGabung(id, rm) {
    if (!rm || this.labSibuk) return;
    this.labSibuk = true;
    const r = await store().tautkanLab(id, rm).catch(e => ({ error: e.message }));
    this.labSibuk = false;
    toast(r.error ? 'Belum tergabung' : 'Tergabung', r.error || 'Hasil lab masuk ke rekam medis.');
    await this.labMuat();
    window.dispatchEvent(new Event('lab-berubah'));
  },
  // Dipanggil Kunjungan Baru sesudah rekam medisnya tersimpan.
  async sambung(recordId) {
    let gagal = 0;
    for (const l of this.labDaftar) if (this.labIkut[l.id] && !l.record_id) {
      const r = await store().tautkanLab(l.id, recordId).catch(e => ({ error: e.message }));
      if (r.error) gagal++;
    }
    if (gagal) toast('Hasil lab belum tergabung', gagal + ' hasil belum masuk ke rekam medis ini. Gabungkan dari tab Penunjang pasien.');
  },
  teks() { return this.labDaftar.filter(l => this.labIkut[l.id]).map(teksLab).join('\n\n'); },
});

// ---- Tampilan ----------------------------------------------------------------
const label = (kelas, isi, input, ubah) => `<label class="${kelas} cursor-pointer inline-flex items-center justify-center gap-1.5">${isi}<input type="file" accept="image/*" ${input} class="sr-only" @change="${ubah}"></label>`;
export const tombolFotoLab = (kelas, rm = '') => label(kelas, '<span class="ms text-[18px]">photo_camera</span><span x-text="labSimpanFoto ? \'Menyimpan...\' : \'Foto Hasil Lab\'"></span>', 'capture="environment"', `labPotret($event.target${rm ? `, '${rm}'` : ''})`)
  + ' ' + label(kelas, 'Dari Galeri', 'multiple', `labPotret($event.target${rm ? `, '${rm}'` : ''})`);

const KOLOM = 'w-full px-2 py-1.5 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-400/50';

// Layar periksa: foto dan isiannya berdampingan.
export function labFotoModal() {
  return `
  <template x-if="labF">
    <div data-periksa-lab role="dialog" aria-modal="true" aria-label="Periksa hasil lab" class="fixed inset-0 z-[60] flex items-center justify-center p-2 sm:p-4 bg-black/50">
      <div class="bg-white rounded-2xl w-full max-w-6xl p-4 sm:p-5 max-h-[96vh] flex flex-col text-left">
        <div class="flex items-start justify-between gap-3 mb-3">
          <div class="min-w-0"><h3 class="font-semibold text-gray-800">Periksa Hasil Lab</h3><p class="text-sm text-gray-600 break-words">Pasien: <b x-text="labNama"></b></p></div>
          <button type="button" @click="labTutup()" :disabled="labSibuk" class="shrink-0 px-3 py-2 rounded-lg text-sm font-medium text-gray-600 border border-gray-200">Nanti Saja</button>
        </div>
        <div class="overflow-y-auto flex-1 min-h-0 grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 content-start">
          <div>
            <button type="button" @click="window.__lihatFotoResep(labF.dataUrl)" class="block w-full"><img :src="labF.dataUrl" alt="Foto hasil lab" class="w-full max-h-[30vh] lg:max-h-[66vh] object-contain rounded-xl bg-slate-100"><span class="block text-xs font-semibold text-teal-700 mt-1.5">Ketuk foto untuk memperbesar</span></button>
          </div>
          <div class="min-w-0">
            <div x-show="!labIsian" class="py-6 text-center">
              <p class="text-sm text-gray-600" role="status">Membaca hasil lab, biasanya kurang dari satu menit...</p>
              <button type="button" @click="labIsiSendiri()" class="mt-3 px-3 py-2 rounded-lg text-sm font-medium text-teal-700 bg-teal-50">Isi Sendiri Tanpa Menunggu</button>
            </div>
            <template x-if="labIsian">
              <div class="space-y-3">
                <div x-show="labF.galat && !labF.hasil" class="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2"><p x-text="labF.galat"></p><button type="button" @click="labBacaUlang()" class="mt-1 font-semibold underline">Baca ulang fotonya</button></div>
                <p x-show="labF.hasil" class="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">Bacaan otomatis bisa salah. Bandingkan setiap angka dengan fotonya sebelum menyimpan.</p>
                <p x-show="labF.hasil && labF.hasil.nama" class="text-xs rounded-xl px-3 py-2 border" :class="labNamaBeda ? 'text-red-700 bg-red-50 border-red-300 font-medium' : 'text-gray-600 bg-gray-50 border-gray-100'">Nama di foto: <b x-text="labF.hasil && labF.hasil.nama"></b><span x-show="labNamaBeda"> berbeda dengan pasien yang dipilih. Pastikan hasilnya tidak tertukar.</span></p>
                <div class="grid sm:grid-cols-2 gap-2">
                  <label class="block text-xs text-gray-600">Nama pemeriksaan<input type="text" x-model="labIsian.test_name" class="${KOLOM} mt-1" placeholder="cth: Darah Lengkap"></label>
                  <label class="block text-xs text-gray-600">Jenis<select x-model="labIsian.category" class="${KOLOM} mt-1"><option value="lab">Laboratorium</option><option value="radiologi">Radiologi</option></select></label>
                  <div class="text-xs text-gray-600"><label class="block">Asal hasil<input type="text" x-model="labIsian.source_name" :disabled="labIsian.sini" class="${KOLOM} mt-1 disabled:bg-gray-100" placeholder="Nama lab, klinik, atau RS"></label><label class="flex items-center gap-1.5 mt-1.5"><input type="checkbox" x-model="labIsian.sini" class="w-4 h-4 rounded border-gray-300 text-teal-600">Dites di klinik ini</label></div>
                  <div class="text-xs text-gray-600"><label class="block">Tanggal pemeriksaan<input type="date" x-model="labIsian.result_date" @change="labIsian.tanggalFoto = false" class="${KOLOM} mt-1"></label><p x-show="labIsian.tanggalFoto" class="mt-1 text-amber-800 font-medium">Tanggal di lembarnya tidak terbaca. Ini tanggal fotonya, tolong periksa.</p></div>
                </div>
                <div class="space-y-2">
                  <div class="flex items-center justify-between gap-2"><p class="text-sm font-semibold text-gray-800">Hasil</p><button type="button" @click="labTambahBaris()" class="px-2 py-1 text-xs font-semibold text-teal-700">+ Tambah baris</button></div>
                  <p x-show="labBelum" class="text-xs font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2" x-text="labBelum + ' baris belum dicentang dan tidak akan disimpan. Bandingkan dengan fotonya, lalu centang.'"></p>
                  <template x-for="(p, i) in labIsian.params" :key="i">
                    <div data-baris-lab class="flex items-start gap-2 border rounded-xl p-2" :class="p.ragu && !p.pakai ? 'border-amber-300 bg-amber-50/60' : 'border-gray-200'">
                      <input type="checkbox" x-model="p.pakai" :aria-label="'Pakai ' + (p.name || 'baris ' + (i + 1))" class="mt-2 w-5 h-5 shrink-0 rounded border-gray-300 text-teal-600">
                      <div class="flex-1 min-w-0">
                        <div class="grid grid-cols-6 sm:grid-cols-12 gap-1.5">
                          <input type="text" x-model="p.name" aria-label="Nama pemeriksaan" placeholder="Pemeriksaan" class="${KOLOM} col-span-6 sm:col-span-3 font-medium">
                          <input type="text" x-model="p.value" @input="labUbahAngka(p)" aria-label="Hasil" placeholder="Hasil" class="${KOLOM} col-span-2 font-semibold" :class="window.__labMerah(p) ? '!text-red-600' : ''">
                          <input type="text" x-model="p.unit" @input="labUbahAngka(p)" aria-label="Satuan" placeholder="Satuan" class="${KOLOM} col-span-2">
                          <input type="text" x-model="p.ref" @input="labUbahAngka(p)" aria-label="Nilai rujukan" placeholder="Rujukan" class="${KOLOM} col-span-2 sm:col-span-3">
                          <select x-model="p.flag" aria-label="Penilaian" class="${KOLOM} col-span-6 sm:col-span-2 !px-1"><option value="">Tidak dinilai</option><option value="normal">Normal</option><option value="tinggi">Tinggi</option><option value="rendah">Rendah</option><option value="perhatian">Perlu perhatian</option></select>
                        </div>
                        <p x-show="p.ragu" class="mt-1 text-xs font-medium text-amber-900" x-text="'Kurang jelas: ' + p.ragu"></p>
                      </div>
                    </div>
                  </template>
                </div>
                <label class="block text-xs text-gray-600">Kesan<textarea x-model="labIsian.interpretation" rows="3" class="${KOLOM} mt-1" placeholder="Kesan yang tertulis di lembarnya, atau catatan Anda"></textarea></label>
                <label x-show="labCara === 'antrean' || labCara === 'pasien'" class="block text-xs text-gray-600">Gabungkan ke rekam medis
                  <select x-model="labRmId" class="${KOLOM} mt-1"><option value="">Belum ada, gabungkan nanti</option><template x-for="k in labDaftarRm" :key="k.id"><option :value="k.id" :selected="k.id === labRmId" x-text="k.label"></option></template></select>
                </label>
                <p x-show="labGalat" role="alert" class="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2 break-words" x-text="labGalat"></p>
              </div>
            </template>
          </div>
        </div>
        <div class="flex items-center justify-between gap-3 pt-3 mt-3 border-t border-gray-100">
          <p class="text-[11px] text-gray-500">Foto dibaca oleh Google Gemini, dan disimpan bersama hasilnya. Pasien bisa melihatnya di akunnya.</p>
          <button type="button" data-simpan-lab @click="labSimpan()" :disabled="!labIsian || labSibuk" class="shrink-0 px-4 py-2.5 rounded-lg text-sm font-medium text-white disabled:opacity-50" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)" x-text="labSibuk ? 'Menyimpan...' : 'Simpan Hasil'"></button>
        </div>
      </div>
    </div>
  </template>`;
}

export const labRingkas = `
        <span class="flex-1 min-w-0">
          <span class="block text-sm font-semibold text-gray-800 break-words" x-text="l.test_name"></span>
          <span class="block text-xs text-gray-600" x-text="[l.result_date, l.source_name ? 'Dari ' + l.source_name : 'Dites di klinik ini'].filter(Boolean).join(' · ')"></span>
          <span class="block text-xs text-gray-700 mt-0.5 break-words"><template x-for="(p, i) in (l.parameters || [])" :key="i"><span class="mr-2 inline-block" :class="window.__labMerah(p) && 'text-red-600 font-semibold'" x-text="p.name + ' ' + p.value + (p.unit ? ' ' + p.unit : '') + window.__labKet(p)"></span></template></span>
          <span x-show="l.interpretation" class="block text-xs text-gray-700 mt-0.5 break-words" x-text="'Kesan: ' + l.interpretation"></span>
        </span>`;
window.__labMerah = tidakNormal;
window.__labKet = ketTanda;

// Kartu di Kunjungan Baru (rekam kosong) dan Edit Rekam Medis. id berasal dari
// database, jadi aman ditulis ke x-data.
export function labKartu({ pasien, rekam = '', dokter = '' }) {
  return `
  <div data-kartu-lab x-data="window.__labFoto({ cara: '${rekam ? 'rm' : 'kunjungan'}', pasien: '${pasien}', rekam: '${rekam}', dokter: '${dokter}' })" x-init="labMulai()" @antrean-foto.window="labMuatFoto()" class="bg-white border border-slate-100 rounded-3xl p-4 mb-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="min-w-0"><h4 class="font-semibold text-gray-800">Hasil Lab</h4><p class="text-xs text-gray-500 mt-0.5">Foto lembar hasilnya, nilainya terbaca sendiri untuk Anda periksa.</p></div>
      <div class="flex flex-wrap gap-2">${tombolFotoLab('px-3 py-2.5 rounded-lg text-sm font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 transition')}</div>
    </div>
    <p x-show="labGalatFoto" x-cloak role="alert" class="mt-2 text-sm text-red-700" x-text="labGalatFoto"></p>
    <template x-for="f in labUntukIni" :key="f.id">
      <div data-foto-menunggu class="mt-3 flex items-center gap-3 p-2.5 rounded-xl bg-amber-50 border border-amber-200">
        <button type="button" aria-label="Perbesar foto" @click="window.__lihatFotoResep(f.dataUrl)" class="shrink-0"><img :src="f.dataUrl" alt="Foto hasil lab" class="w-12 h-14 object-cover rounded-lg bg-slate-100"></button>
        <p class="flex-1 min-w-0 text-xs text-amber-900 break-words"><b class="block text-sm">Foto belum disimpan</b><span x-text="f.hasil ? [f.hasil.nama || 'Nama tidak terbaca', f.hasil.judul].filter(Boolean).join(' · ') : f.galat ? 'Belum terbaca' : 'Sedang dibaca...'"></span></p>
        <button type="button" @click="labBuka(f, labPasien)" class="shrink-0 px-3 py-2 rounded-lg text-xs font-semibold text-white bg-teal-600">Periksa</button>
      </div>
    </template>
    <template x-for="l in labDaftar" :key="l.id">
      ${rekam ? `<div data-hasil-lab class="mt-3 flex items-start gap-3 p-2.5 rounded-xl border border-gray-200">${labRingkas}
        <span x-show="l.record_id" class="shrink-0 px-2 py-1 rounded-full text-xs font-medium bg-green-50 text-green-700">Di rekam medis ini</span>
        <button type="button" x-show="!l.record_id" @click="labGabung(l.id, '${rekam}')" :disabled="labSibuk" class="shrink-0 px-3 py-2 rounded-lg text-xs font-semibold text-white bg-teal-600 disabled:opacity-50">Gabungkan</button>
      </div>` : `<label data-hasil-lab class="mt-3 flex items-start gap-3 p-2.5 rounded-xl border cursor-pointer" :class="labIkut[l.id] ? 'border-teal-200 bg-teal-50/40' : 'border-gray-200'"><input type="checkbox" x-model="labIkut[l.id]" class="mt-0.5 w-5 h-5 shrink-0 rounded border-gray-300 text-teal-600">${labRingkas}</label>`}
    </template>
    ${rekam ? '' : '<p x-show="labDaftar.length" x-cloak class="text-xs text-gray-600 mt-2">Yang dicentang digabung ke rekam medis ini saat disimpan.</p>'}
    ${labFotoModal()}
  </div>`;
}
