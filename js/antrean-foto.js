// Foto resep dulu, dicocokkan dengan pasiennya belakangan (menu Resep Cepat).
//
// Fotonya tersimpan di perangkat yang memotret (IndexedDB), per akun, sampai
// resepnya terkirim atau fotonya dihapus. Tidak ada yang dikirim ke server
// selain ke pembaca foto yang sama dengan tombol Foto Resep.
import { siapkanFotoResep, bacaFotoResep } from './foto-resep.js';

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
    const t = d.transaction(TOKO, mode), r = fn(t.objectStore(TOKO));
    t.oncomplete = () => ya(r.result);
    t.onerror = t.onabort = () => tidak(t.error || r.error);
  });
}
let simpanan = {
  semua: () => jalankan('readonly', s => s.getAll()),
  ambil: id => jalankan('readonly', s => s.get(id)),
  taruh: x => jalankan('readwrite', s => s.put(x)),
  buang: id => jalankan('readwrite', s => s.delete(id)),
};
let pembaca = bacaFotoResep, penyiap = siapkanFotoResep;
// Hanya untuk tools/verify: node tidak punya IndexedDB maupun kanvas.
export function gantiUntukUji(x) { simpanan = x.simpanan; pembaca = x.pembaca; penyiap = x.penyiap; }

const akun = () => (JSON.parse(sessionStorage.getItem('medconnect_user') || 'null') || {}).id || '';
// Jumlahnya disimpan supaya menu bisa digambar tanpa menunggu.
let hitungan = { akun: '', n: 0 };
const kabari = async () => {
  try { await daftar(); } catch (e) { /* simpanan tidak tersedia */ }
  if (window.__segarkanAngkaAcc) window.__segarkanAngkaAcc();
  window.dispatchEvent(new Event('antrean-foto'));
};
const jumlah = () => (hitungan.akun === akun() ? hitungan.n : 0);
let sedangDibaca = '', berjalan = null;

// Yang dipotret lebih dulu di atas.
async function daftar() {
  const a = akun();
  const milik = (await simpanan.semua()).filter(f => f.akun === a).sort((x, y) => x.dibuat - y.dibuat);
  hitungan = { akun: a, n: milik.length };
  return milik.map(f => ({ ...f, dibaca: f.id === sedangDibaca }));
}

async function ambil(id) {
  const f = await simpanan.ambil(id);
  return f && f.akun === akun() ? f : null;
}

// Mengembalikan pesan galat, atau '' bila semua foto tersimpan.
async function tambah(files) {
  const a = akun();
  let galat = '';
  for (const file of files) {
    const siap = await penyiap(file);
    if (siap.error) { galat = siap.error; continue; }
    try {
      await simpanan.taruh({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), akun: a, dibuat: Date.now(), dataUrl: siap.dataUrl, hasil: null, galat: '' });
    } catch (e) { galat = 'Foto tidak bisa disimpan di perangkat ini. Kosongkan sebagian memori HP lalu coba lagi.'; break; }
    kabari();
  }
  // Meminta browser tidak membuang simpanan ini saat memori HP menipis.
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* tidak didukung */ }
  bacaSemua();
  return galat;
}

async function hapus(id) { await simpanan.buang(id); await kabari(); }

// Satu per satu, supaya kiriman beruntun tidak saling menunggu di sinyal lemah.
function bacaSemua() {
  if (!berjalan) berjalan = putar().catch(() => {}).finally(() => { berjalan = null; sedangDibaca = ''; kabari(); });
  return berjalan;
}
async function putar() {
  for (;;) {
    const f = (await daftar()).find(x => !x.hasil && !x.galat);
    if (!f) return;
    sedangDibaca = f.id; kabari();
    const r = await pembaca(f.dataUrl).catch(e => ({ error: e.message || 'Foto belum terbaca.' }));
    // Bisa saja sudah dihapus selagi dibaca.
    const kini = await simpanan.ambil(f.id);
    if (kini) await simpanan.taruh({ ...kini, ...(r.error ? { galat: r.error } : { hasil: r }) });
    sedangDibaca = ''; kabari();
  }
}

async function bacaUlang(id) {
  const f = await ambil(id);
  if (!f) return;
  await simpanan.taruh({ ...f, galat: '', hasil: null });
  return bacaSemua();
}

export const antreanFoto = { daftar, jumlah, ambil, tambah, hapus, bacaSemua, bacaUlang };
window.__antreanFoto = antreanFoto;
