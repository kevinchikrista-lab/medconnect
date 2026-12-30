// Foto resep atau hasil lab dulu, dicocokkan dengan pasiennya belakangan (menu
// Resep Cepat dan Foto Hasil Lab).
//
// Foto disimpan dulu di perangkat yang memotret (IndexedDB) supaya tidak hilang
// saat sinyal buruk, lalu dikirim ke tabel resep_foto (supabase-resep-foto.sql)
// supaya muncul di perangkat lain dengan akun yang sama. Foto dari perangkat
// lain hanya dipegang di memori, tidak ditinggal di perangkat ini. Semuanya
// dihapus begitu resepnya terkirim, hasil labnya tersimpan, atau fotonya dihapus.
//
// Jenis fotonya ditandai di awalan id, supaya keduanya memakai tabel yang sama
// tanpa kolom baru.
import { siapkanFotoResep, bacaFotoResep } from './foto-resep.js';
import { bacaFotoLab } from './lab-foto.js';
import { supabase } from './supabase.js';
import { CONFIG } from './config.js';
import { sedangMelihat } from './lihat-akun.js';

const TOKO = 'foto';
let bukaDb = null;
function db() {
  if (!bukaDb) {
    bukaDb = new Promise((ya, tidak) => {
      const r = indexedDB.open('medconnect-antrean-foto', 1);
      r.onupgradeneeded = () => r.result.createObjectStore(TOKO, { keyPath: 'id' });
      r.onsuccess = () => ya(r.result);
      r.onerror = () => tidak(r.error);
    }).catch(e => { bukaDb = null; throw e; });
  }
  return bukaDb;
}
async function jalankan(mode, fn) {
  const d = await db();
  return new Promise((ya, tidak) => {
    const t = d.transaction(TOKO, mode);
    let hasil;
    const r = fn(t.objectStore(TOKO), x => { hasil = x; });
    t.oncomplete = () => ya(hasil === undefined ? r && r.result : hasil);
    t.onerror = t.onabort = () => tidak(t.error);
  });
}
let simpanan = {
  semua: () => jalankan('readonly', s => s.getAll()),
  taruh: x => jalankan('readwrite', s => s.put(x)),
  buang: id => jalankan('readwrite', s => s.delete(id)),
  // Dalam satu transaksi: pembaca dan pengirim bisa menulis bersamaan. false =
  // fotonya sudah tidak ada, dan tidak dihidupkan lagi.
  ubah: (id, isi) => jalankan('readwrite', (s, jawab) => {
    const r = s.get(id);
    r.onsuccess = () => { if (r.result) s.put({ ...r.result, ...isi }); jawab(!!r.result); };
  }),
};
const saring = id => 'resep_foto?id=eq.' + encodeURIComponent(id);
let server = {
  daftar: () => supabase.tabel('GET', 'resep_foto?select=id,dibuat,hasil,galat', null, { timeoutMs: 10000 }),
  foto: id => supabase.tabel('GET', saring(id) + '&select=foto'),
  kirim: f => supabase.tabel('POST', 'resep_foto?select=id', { id: f.id, dibuat: new Date(f.dibuat).toISOString(), foto: f.dataUrl, hasil: f.hasil, galat: f.galat }),
  ubah: (id, isi) => supabase.tabel('PATCH', saring(id) + '&select=id', isi),
  hapus: id => supabase.tabel('DELETE', saring(id) + '&select=id'),
};
const AWALAN_LAB = 'lab-';
const jenisFoto = id => (String(id).startsWith(AWALAN_LAB) ? 'lab' : 'resep');
let pembaca = bacaFotoResep, pembacaLab = bacaFotoLab, penyiap = siapkanFotoResep;
const baca = f => (jenisFoto(f.id) === 'lab' ? pembacaLab : pembaca)(f.dataUrl).catch(e => ({ error: e.message || 'Foto belum terbaca.' }));
let bolehServer = () => !CONFIG.DEMO_MODE && !sedangMelihat() && !!sessionStorage.getItem('sb_token');
// Hanya untuk tools/verify: node tidak punya IndexedDB maupun kanvas.
export function gantiUntukUji(x) {
  simpanan = x.simpanan; pembaca = x.pembaca; pembacaLab = x.pembacaLab || x.pembaca; penyiap = x.penyiap;
  if (x.server) { server = x.server; bolehServer = () => true; }
  jauh = new Map();
}

const akun = () => (JSON.parse(sessionStorage.getItem('medconnect_user') || 'null') || {}).id || '';
// Foto dari perangkat lain, milik jauhAkun.
let jauh = new Map(), jauhAkun = '';
const jauhKini = () => {
  if (jauhAkun !== akun()) { jauh = new Map(); jauhAkun = akun(); }
  return jauh;
};
// Jumlahnya disimpan supaya menu bisa digambar tanpa menunggu.
let hitungan = { akun: '', resep: 0, lab: 0 };
const kabari = async () => {
  try { await semuaFoto(); } catch (e) { /* simpanan tidak tersedia */ }
  if (window.__segarkanAngkaAcc) window.__segarkanAngkaAcc();
  window.dispatchEvent(new Event('antrean-foto'));
};
const jumlah = (jenis = 'resep') => (hitungan.akun === akun() ? hitungan[jenis] : 0);
let sedangDibaca = '', berjalan = null;

const lokal = async () => { const a = akun(); return (await simpanan.semua()).filter(f => f.akun === a); };

// Yang dipotret lebih dulu di atas.
async function semuaFoto() {
  const a = akun(), sini = await lokal().catch(() => []);
  const ada = new Set(sini.map(f => f.id));
  const semua = sini.filter(f => !f.hapus).concat([...jauhKini().values()].filter(f => !ada.has(f.id))).sort((x, y) => x.dibuat - y.dibuat);
  const lab = semua.filter(f => jenisFoto(f.id) === 'lab').length;
  hitungan = { akun: a, resep: semua.length - lab, lab };
  return semua.map(f => ({ ...f, dibaca: f.id === sedangDibaca }));
}
const daftar = async (jenis = 'resep') => (await semuaFoto()).filter(f => jenisFoto(f.id) === jenis);

async function ambil(id) {
  // Bisa jadi sudah dipakai atau dihapus di perangkat lain. Sinyal buruk tidak
  // boleh menahan formulirnya terlalu lama.
  await Promise.race([sinkron(), new Promise(r => setTimeout(r, 4000))]);
  return (await semuaFoto()).find(f => f.id === id) || null;
}

// Mengembalikan pesan galat, atau '' bila semua foto tersimpan.
async function tambah(files, jenis = 'resep', masuk = () => {}) {
  const a = akun();
  let galat = '';
  for (const file of files) {
    const siap = await penyiap(file);
    if (siap.error) { galat = siap.error; continue; }
    const id = (jenis === 'lab' ? AWALAN_LAB : '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    try {
      await simpanan.taruh({ id, akun: a, dibuat: Date.now(), dataUrl: siap.dataUrl, hasil: null, galat: '' });
      masuk(id);
    } catch (e) { galat = 'Foto tidak bisa disimpan di perangkat ini. Kosongkan sebagian memori HP lalu coba lagi.'; break; }
    kabari();
  }
  // Meminta browser tidak membuang simpanan ini saat memori HP menipis.
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* tidak didukung */ }
  sinkron();
  bacaSemua();
  return galat;
}

// Penghapusan dicatat dulu, supaya tetap sampai ke server walau sedang tanpa
// sinyal; tanpa itu fotonya muncul lagi dari server.
async function hapus(id) {
  const f = (await lokal()).find(x => x.id === id);
  if (f && !f.diServer) await simpanan.buang(id);
  else await simpanan.taruh({ id, akun: akun(), dibuat: (f || jauhKini().get(id) || {}).dibuat || Date.now(), dataUrl: '', hasil: null, galat: '', diServer: true, hapus: true });
  jauhKini().delete(id);
  await kabari();
  sinkron();
}

// ---- Menyamakan dengan server ------------------------------------------------
let menyamakan = null, ulangi = false;
function sinkron() {
  if (!bolehServer() || !akun()) return Promise.resolve();
  if (menyamakan) { ulangi = true; return menyamakan; }
  menyamakan = (async () => { do { ulangi = false; await samakan(); } while (ulangi); })()
    .catch(() => {}).finally(() => { menyamakan = null; });
  return menyamakan;
}
async function samakan() {
  const a = akun();
  let berubah = false;
  for (const f of await lokal().catch(() => [])) {
    if (akun() !== a) return;
    if (f.hapus) { if (!(await server.hapus(f.id)).error) await simpanan.buang(f.id); continue; }
    if (!f.diServer) {
      const r = await server.kirim(f);
      // 409: kiriman sebelumnya sampai, hanya jawabannya yang tidak.
      if (r.error && r.status !== 409) { if (!r.status || r.status === 404) break; continue; }
      // Terhapus selagi dikirim.
      if (!(await simpanan.ubah(f.id, { diServer: true }))) await server.hapus(f.id);
      berubah = true;
    }
    if (f.hasilBaru && !(await server.ubah(f.id, { hasil: f.hasil, galat: f.galat })).error) await simpanan.ubah(f.id, { hasilBaru: false });
  }
  const r = await server.daftar();
  if (r.error || akun() !== a) { if (berubah) await kabari(); return; }
  const diServer = new Map(r.rows.map(x => [x.id, x])), j = jauhKini();
  const sini = await lokal().catch(() => []), ada = new Set(sini.map(f => f.id));
  for (const f of sini) {
    const s = diServer.get(f.id);
    // Sudah dipakai atau dihapus di perangkat lain.
    if (f.diServer && !f.hapus && !s) { await simpanan.buang(f.id); berubah = true; }
    else if (s && s.hasil && !f.hasil && !f.hapus) { await simpanan.ubah(f.id, { hasil: s.hasil, galat: '' }); berubah = true; }
  }
  for (const id of [...j.keys()]) if (!diServer.has(id)) { j.delete(id); berubah = true; }
  for (const s of r.rows) {
    if (ada.has(s.id)) continue;
    const lama = j.get(s.id);
    if (lama) {
      if (!lama.hasilBaru && JSON.stringify([lama.hasil, lama.galat]) !== JSON.stringify([s.hasil, s.galat || ''])) { j.set(s.id, { ...lama, hasil: s.hasil, galat: s.galat || '' }); berubah = true; }
      continue;
    }
    const g = await server.foto(s.id);
    if (akun() !== a) return;
    if (!g.error && g.rows[0]) { j.set(s.id, { id: s.id, akun: a, dibuat: Date.parse(s.dibuat), dataUrl: g.rows[0].foto, hasil: s.hasil, galat: s.galat || '', diServer: true, jauh: true }); berubah = true; }
  }
  if (berubah) { await kabari(); bacaSemua(); }
}

// Hasil baca ditulis ke tempat fotonya berada, lalu ke server.
async function catat(f, isi) {
  if (!f.jauh) { await simpanan.ubah(f.id, { ...isi, hasilBaru: true }); sinkron(); return; }
  const j = jauhKini();
  if (!j.has(f.id)) return;
  j.set(f.id, { ...j.get(f.id), ...isi, hasilBaru: true });
  const r = await server.ubah(f.id, isi);
  if (!r.error && j.has(f.id)) j.set(f.id, { ...j.get(f.id), hasilBaru: false });
}

// Satu per satu, supaya kiriman beruntun tidak saling menunggu di sinyal lemah.
function bacaSemua() {
  if (!berjalan) berjalan = putar().catch(() => {}).finally(() => { berjalan = null; sedangDibaca = ''; kabari(); });
  return berjalan;
}
// Foto dari perangkat lain biasanya sedang dibaca di sana; baru dibaca di sini
// kalau sudah lama belum juga terbaca.
const TUNGGU_JAUH = 3 * 60 * 1000;
async function putar() {
  for (;;) {
    const f = (await semuaFoto()).find(x => !x.hasil && !x.galat && (!x.jauh || Date.now() - x.dibuat > TUNGGU_JAUH));
    if (!f) return;
    sedangDibaca = f.id; kabari();
    const r = await baca(f);
    await catat(f, r.error ? { galat: r.error } : { hasil: r, galat: '' });
    sedangDibaca = ''; kabari();
  }
}

async function bacaUlang(id) {
  const f = (await semuaFoto()).find(x => x.id === id);
  if (!f) return;
  sedangDibaca = id; kabari();
  const r = await baca(f);
  await catat(f, r.error ? { galat: r.error } : { hasil: r, galat: '' });
  sedangDibaca = ''; await kabari();
}

export const antreanFoto = { daftar, jumlah, ambil, tambah, hapus, bacaSemua, bacaUlang, sinkron };
window.__antreanFoto = antreanFoto;

// Halaman yang menampilkan foto ikut menyegarkan diri: dipotret di HP, muncul
// di web tanpa memuat ulang.
if (typeof indexedDB !== 'undefined') {
  const segarkan = () => { if (document.visibilityState === 'visible' && /^#\/doctor\/(resep-cepat$|lab-cepat|dashboard|rm-debt|emr\/)/.test(location.hash)) sinkron(); };
  setInterval(segarkan, 20000);
  document.addEventListener('visibilitychange', segarkan);
}
