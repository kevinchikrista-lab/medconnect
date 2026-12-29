// Rekaman suara yang belum selesai diringkas, disimpan sementara di perangkat
// ini (IndexedDB) selagi merekam. Tanpa ini rekaman hanya hidup di memori:
// aplikasi tertutup atau dimuat ulang berarti rekamannya hilang.
// Dihapus begitu ringkasannya masuk ke formulir, atau dihapus dokternya.
const UMUR_MAKS = 7 * 24 * 3600 * 1000;
let bukaDb = null;
function db() {
  if (!bukaDb) {
    bukaDb = new Promise((ya, tidak) => {
      const r = indexedDB.open('medconnect-rekaman', 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('rekaman', { keyPath: 'id' });
        r.result.createObjectStore('potongan', { keyPath: ['id', 'urut'] });
      };
      r.onsuccess = () => ya(r.result);
      r.onerror = () => tidak(r.error);
    }).catch(e => { bukaDb = null; throw e; });
  }
  return bukaDb;
}
async function jalankan(mode, fn) {
  const d = await db();
  return new Promise((ya, tidak) => {
    const t = d.transaction(['rekaman', 'potongan'], mode);
    const r = fn(t.objectStore('rekaman'), t.objectStore('potongan'));
    t.oncomplete = () => ya(r && r.result);
    t.onerror = t.onabort = () => tidak(t.error);
  });
}
// Semua potongan milik satu rekaman: [id] sampai [id, []].
const milik = id => IDBKeyRange.bound([id], [id, []]);

// info: { id, akun, pasien, hash, jenis, detik, dibuat }. isi = ArrayBuffer.
export const taruhPotongan = (info, urut, isi) => jalankan('readwrite', (rek, pot) => { pot.put({ id: info.id, urut, isi }); return rek.put(info); });
export const hapusRekaman = id => jalankan('readwrite', (rek, pot) => { pot.delete(milik(id)); return rek.delete(id); });
export async function daftarRekaman(akun) {
  const semua = await jalankan('readonly', rek => rek.getAll());
  const basi = semua.filter(x => Date.now() - x.dibuat > UMUR_MAKS);
  for (const x of basi) await hapusRekaman(x.id);
  return semua.filter(x => x.akun === akun && !basi.includes(x)).sort((a, b) => a.dibuat - b.dibuat);
}
export async function ambilSuara(info) {
  const p = await jalankan('readonly', (_, pot) => pot.getAll(milik(info.id)));
  return new Blob(p.map(x => x.isi), { type: (info.jenis || '').split(';')[0] || 'audio/webm' });
}
