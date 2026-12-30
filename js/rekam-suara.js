// Rekam percakapan dokter-pasien, kirim ke Edge Function ringkas-suara, lalu
// tuangkan ringkasannya ke formulir Kunjungan Baru yang BELUM disimpan.
//
// Perekamnya hidup di modul ini, bukan di x-data halaman: kalau halamannya
// digambar ulang, rekaman yang sedang berjalan tidak ikut hilang. Potongannya
// juga ditulis ke perangkat selagi merekam (js/simpanan-rekaman.js), supaya
// aplikasi yang tertutup atau dimuat ulang tidak menghilangkannya.
import { CONFIG } from './config.js';
import { supabase } from './supabase.js';
import { sedangMelihat } from './lihat-akun.js';
import { saranXData, saranCard } from './saran-konsultasi.js';
import { taruhPotongan, hapusRekaman, daftarRekaman, ambilSuara } from './simpanan-rekaman.js';

const MAKS_DETIK = 60 * 60;
const MAKS_BYTE = 38 * 1024 * 1024; // di server batasnya 40 MB
const TANDA_VITAL = { td: 'TD', nadi: 'Nadi', suhu: 'Suhu', rr: 'RR', spo2: 'SpO2', bb: 'BB', tb: 'TB' };

const kosong = () => ({
  status: 'siap', // siap | izin | merekam | jeda | memproses | gagal
  pasien: '', hash: '', detik: 0, pesan: '', galat: '', bisaUlang: false,
});
const SIBUK = ['izin', 'merekam', 'jeda', 'memproses'];
let sesi = kosong();
let potongan = [], jenis = '', blob = null, hasilTertunda = null;
let perekam = null, aliran = null, jam = null, kunciLayar = null;
let pendengar = null, putaran = 0;
// Rekaman yang sedang dipegang, dan sampai mana ia sudah tertulis di perangkat.
let info = null, tertulis = 0, urut = 0, antreTulis = Promise.resolve(), aman = false;

const akunIni = () => { try { return (JSON.parse(sessionStorage.getItem('medconnect_user')) || {}).id || ''; } catch { return ''; } };
const bisaSimpan = () => typeof indexedDB !== 'undefined' && !sedangMelihat();

// Menulis potongan yang belum tertulis. aman = false: ada yang gagal ditulis,
// jadi rekamannya hanya ada di memori.
function tulis() {
  if (!info) return antreTulis;
  const ini = info, baru = potongan.slice(tertulis);
  if (!baru.length) return antreTulis;
  tertulis = potongan.length;
  const ke = urut++, isiInfo = { ...ini, detik: sesi.detik, jenis };
  antreTulis = antreTulis.then(async () => {
    try { await taruhPotongan(isiInfo, ke, await new Blob(baru).arrayBuffer()); }
    catch (e) { if (info === ini) { aman = false; info = null; } hapusRekaman(ini.id).catch(() => {}); console.warn('Rekaman tidak bisa disimpan di perangkat ini', e); }
  });
  return antreTulis;
}
function buangSimpanan() {
  const x = info; info = null;
  if (x) antreTulis = antreTulis.then(() => hapusRekaman(x.id)).catch(() => {});
  return antreTulis;
}

function kabari() { if (pendengar) pendengar.status({ ...sesi }); }
function ubah(isi) { Object.assign(sesi, isi); kabari(); }

function lepasMikrofon() {
  clearInterval(jam); jam = null;
  if (aliran) aliran.getTracks().forEach(t => { t.onended = t.onmute = t.onunmute = null; t.stop(); });
  if (kunciLayar) kunciLayar.release().catch(() => {});
  aliran = null; kunciLayar = null; perekam = null;
}

// Layar iPhone yang terkunci menghentikan rekaman, jadi layarnya dijaga menyala.
async function jagaLayar() {
  try {
    const k = await navigator.wakeLock.request('screen');
    if (perekam) kunciLayar = k; else k.release();
  } catch { /* tidak didukung */ }
}

function pilihJenis() {
  return ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'].find(j => MediaRecorder.isTypeSupported(j)) || '';
}

async function mulai(pasien) {
  // Rekaman pasien lain yang belum selesai boleh diganti; dokternya sudah diperingatkan.
  if (sesi.pasien === pasien && SIBUK.includes(sesi.status)) return;
  if (!navigator.mediaDevices || !window.MediaRecorder) { ubah({ galat: 'Browser ini tidak bisa merekam suara. Pakai Chrome atau Safari versi terbaru.' }); return; }
  lepas();
  const ini = ++putaran;
  ubah({ pasien, hash: location.hash, status: 'izin' });
  let a;
  try {
    a = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    if (ini !== putaran) return;
    ubah({ status: 'siap', galat: e.name === 'NotAllowedError' ? 'Mikrofon belum diizinkan. Izinkan mikrofon untuk myprima.id di pengaturan browser, lalu coba lagi.'
      : e.name === 'NotFoundError' ? 'Mikrofon tidak ditemukan di perangkat ini.' : 'Mikrofon tidak bisa dipakai. Tutup aplikasi lain yang sedang memakainya, lalu coba lagi.' });
    return;
  }
  // Dokternya sudah pindah halaman selagi browser menanyakan izin.
  if (ini !== putaran || location.hash !== sesi.hash) {
    a.getTracks().forEach(t => t.stop());
    if (ini === putaran) lepas();
    return;
  }
  aliran = a;
  const tipe = pilihJenis();
  // Suara orang cukup 32 kbps: 30 menit sekitar 7 MB, ringan lewat data seluler.
  try {
    perekam = new MediaRecorder(a, { ...(tipe ? { mimeType: tipe } : {}), audioBitsPerSecond: 32000 });
    perekam.start(1000);
  } catch {
    lepasMikrofon();
    ubah({ status: 'siap', galat: 'Perekam suara gagal dijalankan. Muat ulang halaman, lalu coba lagi.' });
    return;
  }
  jenis = perekam.mimeType || tipe;
  if (bisaSimpan()) { info = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), akun: akunIni(), pasien, hash: sesi.hash, dibuat: Date.now() }; aman = true; }
  perekam.ondataavailable = e => { if (e.data && e.data.size) potongan.push(e.data); };
  a.getAudioTracks().forEach(t => {
    t.onmute = () => ubah({ pesan: 'Mikrofon terputus sementara, mungkin karena telepon masuk.' });
    t.onunmute = () => ubah({ pesan: '' });
    t.onended = () => berhenti('Mikrofon terputus. Bagian yang sudah terekam masih ada.');
  });
  jam = setInterval(() => {
    if (sesi.status !== 'merekam') return;
    ubah({ detik: sesi.detik + 1 });
    if (sesi.detik % 5 === 0) tulis();
    if (sesi.detik >= MAKS_DETIK || potongan.reduce((n, p) => n + p.size, 0) >= MAKS_BYTE) berhenti('Rekaman dihentikan karena sudah mencapai batas panjang.');
  }, 1000);
  ubah({ status: 'merekam' });
  jagaLayar();
}

function jeda() {
  if (!perekam) return;
  if (sesi.status === 'merekam') { perekam.pause(); ubah({ status: 'jeda' }); tulis(); }
  else if (sesi.status === 'jeda') { perekam.resume(); ubah({ status: 'merekam' }); }
}

// Berhenti merekam tanpa mengirim. Rekamannya tetap ada untuk diringkas nanti.
async function berhenti(alasan) {
  const p = perekam;
  if (!p) return;
  perekam = null;
  if (p.state !== 'inactive') await new Promise(r => { p.onstop = r; p.stop(); });
  lepasMikrofon();
  blob = new Blob(potongan, { type: jenis.split(';')[0] || 'audio/webm' });
  tulis();
  potongan = []; tertulis = 0;
  ubah({ status: 'gagal', galat: alasan || '', pesan: '', bisaUlang: blob.size > 0 });
  await antreTulis;
}

async function selesai() { if (perekam) { await berhenti(); await kirim(); } }

async function kirim() {
  if (!blob || sesi.status === 'memproses') return;
  const ini = putaran;
  ubah({ status: 'memproses', galat: '' });
  const r = CONFIG.DEMO_MODE ? { error: 'Rekaman suara tidak tersedia di mode demo.' }
    : await supabase.invokeBerkas('ringkas-suara', blob, { timeoutMs: 240000 });
  if (ini !== putaran) return;
  if (r.error || !r.hasil) { ubah({ status: 'gagal', galat: r.error || 'Ringkasan tidak diterima. Coba lagi.' }); return; }
  if (!r.hasil.terdengar_percakapan) { ubah({ status: 'gagal', galat: 'Tidak ada percakapan yang terdengar di rekaman ini. Periksa mikrofonnya, lalu rekam lagi.' }); return; }
  blob = null;
  ubah({ status: 'siap', detik: 0, bisaUlang: false });
  if (pendengar) pendengar.hasil(r.hasil); else hasilTertunda = r.hasil;
}

// Rekaman pasien ini sampai detik ini, tanpa menghentikan perekamnya.
function cuplikan(pasien) {
  if (sesi.pasien !== pasien) return null;
  const b = blob || (potongan.length ? new Blob(potongan, { type: jenis.split(';')[0] || 'audio/webm' }) : null);
  return b && b.size ? { suara: b, detik: sesi.detik } : null;
}

// Rekaman dibuang atas permintaan dokternya: simpanannya ikut dihapus.
function buang() {
  const pasien = sesi.pasien;
  buangSimpanan().then(() => muatSimpanan(pasien));
  lepas();
}

// Hanya melepas dari memori. Yang sudah tertulis di perangkat tetap ada dan
// muncul lagi di halaman pasiennya.
function lepas() {
  putaran++;
  const p = perekam;
  if (p && p.state !== 'inactive') { p.ondataavailable = null; p.stop(); }
  lepasMikrofon();
  potongan = []; blob = null; hasilTertunda = null;
  info = null; tertulis = 0; urut = 0; aman = false;
  sesi = kosong();
  kabari();
}

// Rekaman pasien ini yang tertinggal di perangkat, misalnya karena aplikasinya
// tertutup sebelum diringkas.
async function muatSimpanan(pasien) {
  if (!pasien || !bisaSimpan() || perekam || hasilTertunda || SIBUK.includes(sesi.status)) return;
  if (blob && (sesi.pasien === pasien || !aman)) return;
  const ini = putaran, akun = akunIni();
  try {
    await antreTulis;
    const x = (await daftarRekaman(akun)).find(d => d.pasien === pasien);
    const suara = x && await ambilSuara(x);
    if (!suara || !suara.size || ini !== putaran || SIBUK.includes(sesi.status) || !pendengar || pendengar.pasien !== pasien) return;
    lepas();
    info = x; aman = true; blob = suara; jenis = x.jenis;
    ubah({ pasien, hash: location.hash, status: 'gagal', detik: x.detik, bisaUlang: true, galat: 'Rekaman ini belum diringkas dan masih tersimpan di perangkat ini.' });
  } catch (e) { console.warn('Simpanan rekaman tidak terbaca', e); }
}

// Rekaman akun ini yang belum diringkas, untuk daftar di dashboard.
async function belumDiringkas() {
  if (!bisaSimpan()) return [];
  await antreTulis;
  const yangDipakai = info && SIBUK.includes(sesi.status) ? info.id : '';
  return (await daftarRekaman(akunIni())).filter(x => x.id !== yangDipakai);
}

// Dipanggil saat halaman Kunjungan Baru dibuka. Rekaman pasien lain tidak
// pernah ditampilkan atau dituangkan di sini.
function pasang(pasien, onStatus, onHasil) {
  const punyaIni = s => (s.pasien === pasien ? s : { ...kosong(), adaLain: !!(blob || perekam || hasilTertunda) && !aman });
  // Suaranya baru dihapus sesudah ringkasannya masuk formulir DAN draftnya tertulis.
  const tuangkan = h => { if (onHasil(h) === false) return; buangSimpanan().then(() => muatSimpanan(pasien)); };
  pendengar = { pasien, hash: location.hash, status: s => onStatus(punyaIni(s)), hasil: h => { if (sesi.pasien === pasien) tuangkan(h); else hasilTertunda = h; } };
  kabari();
  if (hasilTertunda && sesi.pasien === pasien) { const h = hasilTertunda; hasilTertunda = null; tuangkan(h); }
  else muatSimpanan(pasien);
}

const rapikan = v => (v == null ? '' : String(v).trim());

// f = data formulir Kunjungan Baru. Yang sudah diisi dokter tidak ditimpa:
// teks bebas ditambahkan di bawahnya, sisanya dibiarkan dan dilaporkan.
function tuang(f, h) {
  const terisi = [], cek = [];
  const sambung = (lama, baru) => (rapikan(lama) ? rapikan(lama) + '\n' + baru : baru);

  const anamnesis = rapikan(h.anamnesis);
  if (anamnesis) { f.form.anamnesis = sambung(f.form.anamnesis, anamnesis); terisi.push('Anamnesis'); }

  let vital = false;
  for (const [k, label] of Object.entries(TANDA_VITAL)) {
    const v = rapikan((h.tanda_vital || {})[k]).replace(',', '.');
    if (!v) continue;
    if (!(k === 'td' ? /^\d{2,3}\/\d{2,3}$/ : /^\d+(\.\d+)?$/).test(v)) { cek.push(`${label} terdengar "${v}", isi sendiri bila benar.`); continue; }
    const lama = rapikan(f.form.vital_signs[k]);
    if (!lama) { f.form.vital_signs[k] = v; vital = true; }
    else if (lama !== v) cek.push(`${label} terdengar ${v}, tetapi di formulir sudah ${lama}.`);
  }
  if (vital) terisi.push('Tanda vital');

  let fisik = false;
  for (const p of h.pemeriksaan_fisik || []) {
    const temuan = rapikan(p.temuan), s = f.pe[p.sistem];
    if (!s) { if (temuan) { f.peOther = sambung(f.peOther, temuan).replace(/\n/g, '; '); fisik = true; } continue; }
    if (!p.normal && !temuan) continue;
    if (s.normal || s.abn) {
      if (!(p.normal && s.normal) && temuan !== rapikan(s.detail)) {
        const nama = (f.peSystems.find(x => x.key === p.sistem) || {}).label || p.sistem;
        cek.push(`${nama} terdengar ${p.normal ? 'normal' : '"' + temuan + '"'}, tetapi di formulir sudah diisi.`);
      }
      continue;
    }
    // Disimpan satu baris per sistem, jadi temuannya tidak boleh berbaris-baris.
    if (p.normal) s.normal = true; else { s.abn = true; s.detail = temuan.replace(/\s*\n\s*/g, '; '); }
    fisik = true;
  }
  if (fisik) terisi.push('Pemeriksaan fisik');

  // Kodenya hanya dipakai bila ada di daftar klinik, dan namanya diambil dari
  // daftar itu, supaya kode yang meleset kelihatan dari nama yang tidak cocok.
  const cari = d => {
    const kode = rapikan(d && d.kode).toUpperCase();
    return kode ? (window.__icd10 || []).find(x => x.code === kode) : null;
  };
  const utama = h.diagnosis_utama || {}, namaUtama = rapikan(utama.nama);
  if (namaUtama) {
    const item = cari(utama);
    if (rapikan(f.form.diagnosis)) {
      if (!item || !f.form.diagnosis.startsWith(item.code)) cek.push(`Diagnosis terdengar "${namaUtama}", tetapi di formulir sudah diisi.`);
    } else if (item) {
      f.selectICD(item, 1); terisi.push('Diagnosis utama');
      cek.push(`Diagnosis "${namaUtama}" dipasangkan ke ${item.code} - ${item.name_id}. Pastikan kodenya tepat.`);
    } else { f.icdSearch = namaUtama; cek.push(`Diagnosis "${namaUtama}" belum punya kode yang cocok. Pilih sendiri di kolom Diagnosis Utama.`); }
  }
  let tambahan = false;
  for (const d of h.diagnosis_tambahan || []) {
    const nama = rapikan(d.nama), item = cari(d);
    if (!nama || (item && f.form.diagnosis.startsWith(item.code))) continue;
    const nilai = item ? item.code + ' - ' + item.name_id : nama.replace(/;/g, ',');
    if (f.secondaries.includes(nilai)) continue;
    f.secondaries.push(nilai); tambahan = true;
    cek.push(item ? `Diagnosis tambahan "${nama}" dipasangkan ke ${nilai}. Pastikan kodenya tepat.` : `Diagnosis tambahan "${nama}" ditulis tanpa kode ICD-10.`);
  }
  if (tambahan) terisi.push('Diagnosis tambahan');

  const terapi = rapikan(h.terapi_non_obat);
  if (terapi) { f.form.therapy = sambung(f.form.therapy, terapi); terisi.push('Terapi non-farmakologis'); }

  const hari = parseInt(h.kontrol_dalam_hari, 10) || 0;
  if (hari > 0 && !f.form.follow_up_date) {
    const [y, b, t] = f.visitDate.split('-').map(Number);
    f.form.follow_up_date = new Date(Date.UTC(y, b - 1, t + hari)).toISOString().slice(0, 10);
    terisi.push('Jadwal kontrol');
  }
  if (rapikan(h.kontrol_catatan) && !rapikan(f.form.follow_up_notes)) f.form.follow_up_notes = rapikan(h.kontrol_catatan);

  // Alergi dan riwayat menempel pada pasien. Ditambahkan ke yang sudah ada,
  // dan kotaknya dibuka supaya terlihat sebelum ikut tersimpan.
  const tambah = (lama, baru) => {
    const ada = f.riwDaftar(lama);
    const baruSaja = (baru || []).map(s => rapikan(s).replace(/[,;]+/g, ' ')).filter(s => s && !ada.some(a => a.toLowerCase() === s.toLowerCase()));
    return baruSaja.length ? [...ada, ...baruSaja].join(', ') : null;
  };
  if (f.riw.memuat) { if ((h.alergi_obat || []).length || (h.riwayat_penyakit || []).length) cek.push('Terdengar alergi atau riwayat penyakit, tetapi riwayat pasien belum selesai dimuat. Isi sendiri.'); }
  else {
    const alergi = tambah(f.riw.alergi, h.alergi_obat);
    if (alergi) { f.riw.alergi = alergi; f.riw.edit = true; terisi.push('Alergi obat'); }
    const penyakit = f.riw.galatMuat ? null : tambah(f.riw.penyakit, h.riwayat_penyakit);
    if (penyakit) { f.riw.penyakit = penyakit; f.riw.edit = true; terisi.push('Riwayat penyakit'); }
  }

  return { terisi, cek: [...cek, ...(h.perlu_dicek || []).map(rapikan).filter(Boolean)] };
}

if (typeof window !== 'undefined') {
  window.__suara = { mulai, jeda, selesai, kirim, buang, pasang, tuang, cuplikan, belumDiringkas, tulis,
    hapusSimpanan: id => (info && info.id === id ? (buang(), antreTulis) : hapusRekaman(id)),
    merekam: () => !!perekam,
    // Hanya di memori: hilang kalau aplikasinya ditutup.
    rawan: () => !!perekam || (!!blob && !aman),
    hentikan: () => berhenti('Rekaman dihentikan karena Anda meninggalkan halaman ini.') };
  window.addEventListener('hashchange', () => {
    if (!sessionStorage.getItem('medconnect_user')) { pendengar = null; berhenti().then(lepas); return; }
    // Alpine bisa memasang halaman baru SEBELUM baris ini jalan, jadi yang
    // dilepas hanya pendengar milik halaman yang sudah ditinggalkan. Kalau yang
    // baru ikut terlepas, mikrofon menyala tanpa ada tandanya di layar.
    if (pendengar && pendengar.hash !== location.hash) pendengar = null;
    // Mikrofon tidak boleh tetap menyala di halaman lain.
    if (perekam && location.hash !== sesi.hash) berhenti('Rekaman dihentikan karena Anda membuka halaman lain.');
  });
  // HP bisa mematikan aplikasi yang ada di latar tanpa memberi tahu.
  window.addEventListener('pagehide', tulis);
}

export function suaraXData(patientId) {
  return `suara: { status: 'siap', detik: 0, pesan: '', galat: '', bisaUlang: false, adaLain: false }, suaraTanya: false, suaraHasil: null,
    get suaraSibuk() { return ['izin', 'merekam', 'jeda', 'memproses'].includes(this.suara.status); },
    get suaraJam() { const d = this.suara.detik; return String(Math.floor(d / 60)).padStart(2, '0') + ':' + String(d % 60).padStart(2, '0'); },
    pasangSuara() { window.__suara.pasang('${patientId}', s => { this.suara = s; this.saranBerkala(); }, h => { window.__jaga.tandai(); this.suaraHasil = window.__suara.tuang(this, h); const aman = window.__jaga.tulis(); this.mintaSaran(true); return aman; }); },
    mulaiSuara() { this.suaraTanya = false; this.rekamanMenahan = false; this.suaraHasil = null; this.saranDetik = 0; window.__suara.mulai('${patientId}'); },
    buangSuara() { if (confirm('Hapus rekaman ini? Isinya tidak bisa dikembalikan.')) window.__suara.buang(); },
    ${saranXData(patientId)}`;
}

export function suaraCard() {
  const utama = 'px-4 py-2.5 rounded-lg text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 transition';
  const biasa = 'px-4 py-2.5 rounded-lg text-sm font-medium text-gray-700 bg-white border border-gray-200 hover:bg-gray-50 transition';
  return `
  <div data-rekam-suara x-show="visitType !== 'vaccination' && !saved" class="bg-white border border-slate-100 rounded-3xl p-4 mb-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="min-w-0">
        <h4 class="font-semibold text-gray-800">Isi dari Rekaman Suara</h4>
        <p x-show="suara.status === 'siap' && !suaraTanya" class="text-xs text-gray-500 mt-0.5">Rekam percakapan dengan pasien. Ucapkan juga hasil pemeriksaan dan diagnosisnya.</p>
        <p x-show="suara.status === 'izin'" x-cloak class="text-sm text-gray-600 mt-0.5" role="status">Menunggu izin mikrofon. Tekan Izinkan (Allow) bila browser bertanya.</p>
        <p x-show="suara.status === 'merekam'" x-cloak class="text-sm text-red-700 font-medium mt-0.5 flex items-center gap-2"><span class="w-2.5 h-2.5 rounded-full bg-red-600 animate-pulse"></span>Merekam <span class="tabular-nums" x-text="suaraJam"></span></p>
        <p x-show="suara.status === 'jeda'" x-cloak class="text-sm text-gray-600 font-medium mt-0.5">Dijeda di <span class="tabular-nums" x-text="suaraJam"></span></p>
        <p x-show="suara.status === 'memproses'" x-cloak class="text-sm text-gray-600 mt-0.5" role="status">Meringkas rekaman, bisa sampai 2 menit.</p>
        <p x-show="suara.status === 'gagal'" x-cloak class="text-sm text-gray-600 mt-0.5">Rekaman <span class="tabular-nums" x-text="suaraJam"></span> belum diringkas.</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button type="button" x-show="suara.status === 'siap' && !suaraTanya" @click="suaraTanya = true" class="${utama}" x-text="suaraHasil ? 'Rekam Lagi' : 'Mulai Rekam'"></button>
        <button type="button" x-show="suara.status === 'merekam' || suara.status === 'jeda'" x-cloak @click="window.__suara.jeda()" class="${biasa}" x-text="suara.status === 'jeda' ? 'Lanjutkan' : 'Jeda'"></button>
        <button type="button" x-show="suara.status === 'merekam' || suara.status === 'jeda'" x-cloak @click="window.__suara.selesai()" class="${utama}">Selesai &amp; Isi Formulir</button>
        <button type="button" x-show="suara.status === 'gagal'" x-cloak @click="buangSuara()" class="${biasa}">Hapus Rekaman</button>
        <button type="button" x-show="suara.status === 'gagal' && suara.bisaUlang" x-cloak @click="window.__suara.kirim()" class="${utama}">Ringkas Rekaman</button>
      </div>
    </div>
    <div x-show="suaraTanya && suara.status === 'siap'" x-cloak class="mt-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
      <p class="text-sm font-medium text-gray-800">Pasien sudah setuju percakapannya direkam?</p>
      <p class="text-xs text-gray-600 mt-1">Suaranya dikirim ke Google Gemini untuk diringkas dan dibuatkan saran, bersama umur, isian formulir, hasil lab, dan riwayatnya tanpa nama. Suaranya tidak disimpan di server MedConnect. Selama belum diringkas, rekamannya disimpan sementara di perangkat ini.</p>
      <p x-show="suara.adaLain" class="text-xs font-medium text-amber-800 mt-1">Rekaman pasien lain yang belum diringkas akan terhapus.</p>
      <div class="flex flex-wrap gap-2 mt-3">
        <button type="button" @click="mulaiSuara()" class="${utama}">Sudah Setuju, Rekam</button>
        <button type="button" @click="suaraTanya = false" class="${biasa}">Batal</button>
      </div>
    </div>
    <p data-rekaman-menahan x-show="rekamanMenahan && suaraSibuk" x-cloak class="mt-2 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-sm font-medium text-red-700" role="alert" x-text="suara.status === 'memproses' ? 'Rekam medis belum disimpan. Tunggu ringkasannya selesai, lalu tekan Simpan lagi.' : 'Rekam medis belum disimpan karena rekamannya belum selesai. Tekan Selesai & Isi Formulir dulu.'"></p>
    <p x-show="suara.pesan" x-cloak class="mt-2 text-xs font-medium text-amber-800" x-text="suara.pesan"></p>
    <p x-show="suara.galat" x-cloak class="mt-2 text-sm font-medium text-red-700" role="alert" x-text="suara.galat"></p>
    <template x-if="suaraHasil">
      <div class="mt-3 p-3 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900" role="status">
        <p class="font-medium" x-text="suaraHasil.terisi.length ? 'Terisi otomatis: ' + suaraHasil.terisi.join(', ') + '.' : 'Tidak ada kolom yang bisa diisi dari rekaman ini.'"></p>
        <p x-show="suaraHasil.terisi.length" class="text-xs mt-1">Ringkasan ini dibuat AI dan bisa keliru. Periksa semua kolomnya sebelum menekan Simpan Rekam Medis.</p>
        <ul x-show="suaraHasil.cek.length" class="list-disc pl-5 mt-2 space-y-1 text-xs">
          <template x-for="(c, i) in suaraHasil.cek" :key="i"><li x-text="c"></li></template>
        </ul>
      </div>
    </template>
  </div>
  ${saranCard()}`;
}
