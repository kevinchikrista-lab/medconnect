// Mencegah isian hilang sebelum disimpan.
//
// Halaman formulir memanggil window.__jaga.pasang(this, {...}) di x-init. Selama
// ada isian yang belum disimpan, pindah menu, tombol kembali, Batal, Keluar,
// dan Muat Ulang ditahan dulu dengan pertanyaan. Formulir rekam medis juga
// ditulis berkala sebagai draft di perangkat ini, jadi tetap ada walaupun
// aplikasinya mati mendadak.
import { sedangMelihat } from './lihat-akun.js';

const KUNCI = 'medconnect_draf_rm';
const JEDA = 2000;
const HARI = t => new Date(t).toLocaleDateString('en-CA');

let aktif = null;      // formulir yang sedang dijaga
let dipilih = '';      // draft yang ditekan Lanjutkan di daftar
let lolosMuat = false; // muat ulang yang sudah disetujui

const akunIni = () => { try { return (JSON.parse(sessionStorage.getItem('medconnect_user')) || {}).id || ''; } catch { return ''; } };
function semua() { try { const d = JSON.parse(localStorage.getItem(KUNCI) || '[]'); return Array.isArray(d) ? d : []; } catch { return []; } }
function tulisSemua(d) { try { localStorage.setItem(KUNCI, JSON.stringify(d)); return true; } catch { return false; } }
export const hapusDraf = id => tulisSemua(semua().filter(d => d.id !== id));
export const daftarDraf = () => semua().filter(d => d.akun === akunIni()).sort((a, b) => b.diubah - a.diubah);

const potret = a => JSON.stringify(a.ambil());

function keadaan(a = aktif) {
  if (!a) return 'bersih';
  if (a.f.saved || a.f.sent || a.f.terkirim) return 'bersih';
  if (a.f.saving || a.f.sending) return 'menyimpan';
  return a.disentuh && potret(a) !== a.dasar ? 'kotor' : 'bersih';
}
const merekam = () => !!(aktif && aktif.suara && window.__suara && window.__suara.merekam());

// Menyamakan draft dengan formulirnya. false = gagal ditulis di perangkat ini.
function tulis() {
  const a = aktif;
  if (!a) return true;
  const k = keadaan(a);
  if (k === 'menyimpan') return true;
  if (k === 'bersih') {
    if (!a.disentuh) a.dasar = potret(a); // isian otomatis yang datang belakangan
    if (a.id && (a.f.saved || a.disentuh)) { hapusDraf(a.id); a.id = ''; a.terakhir = ''; if ('drafJam' in a.f) a.f.drafJam = ''; }
    return true;
  }
  if (!a.draf) return false;
  const isi = potret(a);
  if (isi === a.terakhir) return true;
  if (!a.id) a.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const d = { id: a.id, akun: a.akun, hash: a.hash, versi: a.versi, pasienId: a.pasienId, nama: a.nama, judul: a.judul, diubah: Date.now(), isi: JSON.parse(isi) };
  if (!tulisSemua(semua().filter(x => x.id !== a.id).concat(d))) { a.f.drafJam = ''; a.f.drafGagal = true; return false; }
  a.terakhir = isi;
  a.f.drafGagal = false;
  a.f.drafJam = jam(d.diubah);
  return true;
}
const jam = t => new Date(t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
const tanggal = t => new Date(t).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' });

// f = data Alpine formulirnya; ambil() = isian yang dijaga; isi(d) = menuangkan
// kembali. Tanpa isi, halamannya hanya diberi peringatan, tidak dibuatkan draft.
// Mengembalikan isian draft yang dilanjutkan, atau null.
function pasang(f, { ambil, isi, nama = '', judul = '', pasienId = '', versi = '', suara = false }) {
  if (sedangMelihat()) return null;
  aktif = { f, ambil, nama, judul, pasienId, versi, suara, draf: !!isi, hash: window.location.hash, akun: akunIni(), id: '', terakhir: '', disentuh: false };
  aktif.dasar = potret(aktif);
  let d = null;
  if (isi) {
    const milik = daftarDraf().filter(x => x.hash === window.location.hash);
    // Draft hari lain tidak dituangkan sendiri: bisa jadi pasiennya datang lagi.
    d = milik.find(x => x.id === dipilih) || milik.find(x => HARI(x.diubah) === HARI(Date.now()) && x.versi === versi) || null;
    dipilih = '';
    if (d) {
      isi(JSON.parse(JSON.stringify(d.isi)));
      aktif.id = d.id; aktif.disentuh = true;
      f.drafJam = jam(d.diubah);
      f.drafInfo = `${tanggal(d.diubah)} pukul ${jam(d.diubah)}`;
    }
  }
  if (f.$watch) f.$watch(() => !!(f.saved || f.sent || f.terkirim), v => v && tulis());
  return d && d.isi;
}

const tandai = () => { if (aktif && !aktif.disentuh) { aktif.dasar = potret(aktif); aktif.disentuh = true; } };
// Isian yang datang sendiri (mis. TTV dari perawat) bukan ketikan dokternya.
function otomatis(fn) { const bersih = keadaan() === 'bersih'; fn(); if (aktif && bersih) aktif.dasar = potret(aktif); }
const perluCegah = () => keadaan() !== 'bersih' || merekam();

// Tanya dulu sebelum lanjut(). muat = true untuk muat ulang aplikasi.
function tanya(lanjut, { muat = false, keluar = false } = {}) {
  const lama = document.getElementById('__jaga_draf'); if (lama) lama.remove();
  const a = aktif, k = keadaan(), rek = merekam();
  const el = document.createElement('div');
  el.id = '__jaga_draf';
  el.style.cssText = 'position:fixed;inset:0;z-index:10001;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:16px;font-family:Inter,system-ui,sans-serif';
  const kotak = document.createElement('div');
  kotak.setAttribute('role', 'alertdialog'); kotak.setAttribute('aria-modal', 'true'); kotak.setAttribute('aria-labelledby', '__jaga_judul');
  kotak.style.cssText = 'background:#fff;border-radius:16px;max-width:420px;width:100%;padding:20px;box-shadow:0 20px 60px rgba(0,0,0,.3)';
  const baris = (teks, gaya) => { const p = document.createElement('p'); p.textContent = teks; p.style.cssText = gaya; kotak.appendChild(p); return p; };
  const tutup = () => { el.remove(); document.removeEventListener('keydown', esc); };
  const esc = e => { if (e.key === 'Escape') tutup(); };
  const tombol = (teks, gaya, fn, nama) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = teks; b.dataset.jaga = nama; b.onclick = () => fn(b);
    b.style.cssText = 'display:block;width:100%;margin-top:8px;padding:12px 14px;border-radius:12px;font-size:14px;font-weight:600;cursor:pointer;' + gaya;
    kotak.appendChild(b); return b;
  };
  const UTAMA = 'border:0;color:#fff;background:#155bb8', BIASA = 'border:1px solid #cbd5e1;color:#374151;background:#fff', BAHAYA = 'border:0;color:#b91c1c;background:none';
  const ISI = 'font-size:14px;line-height:1.5;color:#4b5563;margin:0 0 8px';
  const pergi = () => { tutup(); if (aktif === a) aktif = null; if (muat) lolosMuat = true; lanjut(); };
  const tujuan = muat ? 'Muat Ulang' : keluar ? 'Keluar Akun' : 'Pindah';

  const judul = baris(k === 'menyimpan' ? 'Masih menyimpan' : k === 'kotor' ? (a.judul || 'Isian') + ' belum disimpan' : 'Rekaman masih berjalan', 'font-size:17px;font-weight:700;color:#111827;margin:0 0 6px');
  judul.id = '__jaga_judul';
  let awal;
  if (k === 'menyimpan') {
    baris('Tunggu sampai selesai tersimpan, lalu coba lagi.', ISI);
    awal = tombol('Tetap di Sini', UTAMA, tutup, 'tetap');
  } else {
    if (k === 'kotor') baris((a.nama ? 'Pasien: ' + a.nama + '. ' : '') + (a.draf ? 'Simpan sebagai draft supaya bisa dilanjutkan nanti di perangkat ini.' : 'Isian di halaman ini akan hilang kalau Anda ' + (muat ? 'memuat ulang' : 'pindah') + ' sekarang.'), ISI);
    if (rek) baris('Perekaman akan dihentikan. Suara yang sudah terekam bisa diringkas saat Anda membuka lagi pasien ini.', ISI);
    if (a.draf || k !== 'kotor') {
      awal = tombol((k === 'kotor' ? 'Simpan sebagai Draft dan ' : 'Hentikan Rekaman dan ') + tujuan, UTAMA, async b => {
        b.disabled = true;
        if (merekam()) await window.__suara.hentikan();
        // Muat ulang dan keluar mengosongkan memori: rekamannya harus sudah tertulis.
        const suaraAman = !(muat || keluar) || !a.suara || !window.__suara.rawan();
        if (tulis() && suaraAman) return pergi();
        b.remove();
        baris(suaraAman ? 'Draft gagal disimpan karena penyimpanan perangkat ini penuh atau tidak bisa dipakai. Tetap di sini dan simpan dulu.' : 'Rekaman tidak bisa disimpan di perangkat ini. Tetap di sini dan ringkas dulu rekamannya.', ISI + ';color:#b91c1c;font-weight:600;margin-top:10px').setAttribute('role', 'alert');
      }, 'draf');
      tombol('Tetap di Sini', BIASA, tutup, 'tetap');
    } else awal = tombol('Tetap di Sini', UTAMA, tutup, 'tetap');
    if (k === 'kotor') tombol(tujuan + ' Tanpa Menyimpan', BAHAYA, async b => {
      if (!b.dataset.yakin) { b.dataset.yakin = '1'; b.textContent = 'Isian akan dihapus. Tekan sekali lagi bila yakin'; return; }
      if (merekam()) await window.__suara.hentikan();
      if (a.id) hapusDraf(a.id);
      pergi();
    }, 'buang');
  }
  el.appendChild(kotak);
  el.addEventListener('click', e => { if (e.target === el) tutup(); });
  document.addEventListener('keydown', esc);
  document.body.appendChild(el);
  awal.focus();
}

// Untuk aksi yang bukan tautan, misalnya Muat Ulang di pemberitahuan versi baru.
export function sebelumPergi(lanjut, opsi) { if (perluCegah()) tanya(lanjut, opsi); else { tulis(); if (opsi && opsi.muat) lolosMuat = true; lanjut(); } }

// Halaman yang sama digambar ulang: isiannya dititipkan ke draft dulu, supaya
// halaman yang baru mengisinya kembali.
export function sebelumGambarUlang() {
  if (!aktif) return;
  tulis();
  if (window.location.hash === aktif.hash) dipilih = dipilih || aktif.id;
  aktif = null;
}

// Kartu "belum disimpan" di dashboard, Kunjungan Hari Ini, dan halaman pasien.
const kartuData = (pasienId, denganRekaman) => ({
  draf: [], rekaman: [],
  async muat() {
    if (sedangMelihat()) return;
    this.draf = daftarDraf().filter(d => (!pasienId || d.pasienId === pasienId) && !(aktif && aktif.id === d.id))
      .map(d => ({ id: d.id, hash: d.hash, nama: d.nama, ket: `${d.judul}, terakhir diisi ${tanggal(d.diubah)} pukul ${jam(d.diubah)}` }));
    if (!denganRekaman || !window.__suara) return;
    const r = await window.__suara.belumDiringkas().catch(() => []);
    await window.__store.muatAwal;
    this.rekaman = r.filter(x => !pasienId || x.pasien === pasienId).map(x => ({ id: x.id, hash: x.hash, nama: (window.__store.getPatient(x.pasien) || {}).full_name || 'Pasien',
      ket: `Rekaman ${Math.floor(x.detik / 60)} menit ${x.detik % 60} detik belum diringkas, ${tanggal(x.dibuat)} pukul ${jam(x.dibuat)}` }));
  },
  lanjutkan(d) {
    const buka = () => { dipilih = d.id; if (window.location.hash === d.hash) window.__rerender(); else window.location.hash = d.hash; };
    sebelumPergi(buka);
  },
  hapus(d) { if (confirm('Hapus draft ' + d.nama + '? Isinya tidak bisa dikembalikan.')) { hapusDraf(d.id); this.muat(); } },
  async hapusRekaman(d) { if (confirm('Hapus rekaman ' + d.nama + '? Suaranya tidak bisa dikembalikan.')) { await window.__suara.hapusSimpanan(d.id); this.muat(); } },
});

export function kartuDraf({ pasienId = '', rekaman = true, kelas = 'mb-4' } = {}) {
  const baris = (daftar, buka, hapus, label) => `
          <template x-for="d in ${daftar}" :key="d.id">
            <div class="mt-3 pt-3 border-t border-amber-200 flex flex-wrap items-center justify-between gap-2">
              <div class="min-w-0"><p class="text-sm font-semibold text-gray-800 break-words" x-text="d.nama"></p><p class="text-xs text-gray-600" x-text="d.ket"></p></div>
              <div class="flex gap-2">
                <button type="button" @click="${hapus}(d)" class="px-3 py-2 rounded-lg text-xs font-medium text-gray-600 bg-white border border-gray-200">Hapus</button>
                <button type="button" @click="${buka}(d)" class="px-3 py-2 rounded-lg text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700">${label}</button>
              </div>
            </div>
          </template>`;
  return `
        <div data-kartu-draf x-data="window.__kartuDraf('${pasienId}', ${rekaman})" x-init="muat()" x-show="draf.length || rekaman.length" x-cloak class="${kelas} px-4 py-3 rounded-2xl bg-amber-50 border border-amber-200">
          <p class="text-sm font-bold text-amber-900">Belum disimpan</p>
          <p class="text-xs text-amber-900 mt-0.5">Hanya ada di perangkat ini sampai Anda menyimpannya.</p>${baris('draf', 'lanjutkan', 'hapus', 'Lanjutkan')}${baris('rekaman', 'lanjutkan', 'hapusRekaman', 'Buka')}
        </div>`;
}

// Potongan x-data dan tandanya di formulir yang punya draft.
export const drafFormXData = () => `drafInfo: '', drafJam: '', drafGagal: false,
    kosongkanDraf() { if (confirm('Hapus draft ini dan mulai dari formulir kosong?')) window.__jaga.kosongkan(); },`;
export const drafFormInfo = () => `
        <div data-draf-info x-show="drafInfo && !saved" x-cloak class="mb-4 px-4 py-3 rounded-2xl bg-teal-50 border border-teal-200 flex flex-wrap items-center justify-between gap-2" role="status">
          <p class="text-sm text-teal-900"><b>Melanjutkan draft</b> yang terakhir diisi <span x-text="drafInfo"></span>. Belum tersimpan sebagai rekam medis.</p>
          <button type="button" @click="kosongkanDraf()" class="text-xs font-semibold text-teal-900 underline">Hapus draft, mulai kosong</button>
        </div>`;
export const drafFormJam = () => `<p data-draf-jam x-show="(drafJam || drafGagal) && !saved && !saving" x-cloak class="w-full text-right text-xs" :class="drafGagal ? 'text-red-700 font-medium' : 'text-gray-500'" x-text="drafGagal ? 'Draft tidak bisa disimpan di perangkat ini. Segera simpan.' : 'Draft tersimpan otomatis pukul ' + drafJam"></p>`;

if (typeof window !== 'undefined') {
  window.__jaga = { pasang, tandai, otomatis, tulis, keadaan, sebelumPergi,
    kosongkan() { if (aktif && aktif.id) hapusDraf(aktif.id); aktif = null; window.__rerender(); } };
  window.__kartuDraf = kartuData;

  const sentuh = e => { if (aktif && e.target.closest && e.target.closest('#app main')) tandai(); };
  // Fase tangkap: potretnya diambil SEBELUM isian pertama mengubah datanya.
  document.addEventListener('input', sentuh, true);
  document.addEventListener('change', sentuh, true);

  document.addEventListener('click', e => {
    if (!e.target.closest) return;
    const keluar = e.target.closest('[onclick*="sessionStorage.clear"]');
    if (keluar && aktif && !sedangMelihat()) {
      if (!perluCegah()) { tulis(); return; }
      e.preventDefault(); e.stopImmediatePropagation();
      tanya(() => keluar.click(), { keluar: true });
      return;
    }
    const a = e.target.closest('a[href^="#"]');
    if (a && aktif && !e.defaultPrevented && !e.ctrlKey && !e.metaKey && !e.shiftKey && a.target !== '_blank' && a.getAttribute('href') !== window.location.hash && perluCegah()) {
      e.preventDefault();
      const ke = a.getAttribute('href');
      tanya(() => { window.location.hash = ke; });
      return;
    }
    sentuh(e);
  }, true);

  // Tombol kembali dan pindah halaman dari kode: alamatnya dikembalikan dulu,
  // lalu ditanya. Berkas ini dimuat sebelum router, jadi pendengarnya lebih dulu.
  window.addEventListener('hashchange', e => {
    if (!aktif || window.location.hash === aktif.hash) return;
    // Sesinya sudah berakhir: tidak ada yang bisa disimpan, cukup titip draft.
    if (!akunIni() || !perluCegah()) { tulis(); aktif = null; return; }
    const ke = window.location.hash;
    history.pushState(null, '', aktif.hash);
    e.stopImmediatePropagation();
    tanya(() => { window.location.hash = ke; });
  }, true);

  window.addEventListener('beforeunload', e => {
    if (lolosMuat) return;
    tulis();
    if (perluCegah() || (window.__suara && window.__suara.rawan && window.__suara.rawan())) { e.preventDefault(); e.returnValue = ''; }
  });
  window.addEventListener('pagehide', tulis);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { tulis(); if (window.__suara) window.__suara.tulis(); } });
  if (typeof setInterval === 'function' && document.documentElement) setInterval(() => { if (aktif) tulis(); }, JEDA);
}
