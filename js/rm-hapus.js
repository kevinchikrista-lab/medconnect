// Hapus kewajiban rekam medis: tombol, kotak konfirmasi, dan usulan yang
// menunggu pemilik klinik. Dipakai halaman dokter dan admin. Yang menentukan
// siapa boleh apa adalah server (supabase-rm-hapus.sql); di sini hanya tampilannya.
import { store } from './store.js';

// Tiga jenis kewajiban: resep, surat, dan pasien yang datang tanpa rekam medis.
export const RM_JENIS = { rx: 'Resep', skd: 'Surat', datang: 'Kunjungan' };
if (typeof window !== 'undefined') window.__rmJenis = RM_JENIS;

const pemilik = () => store._peranSesi() === 'owner';

// ambil: fungsi yang menghasilkan daftar kewajiban halaman itu.
export function rmHapusXData(ambil) {
  window.__rmAmbil = ambil;
  window.__rmHutang = ambil();
  window.__rmUsulan = store.rmUsulanHapus();
  return `
    hutang: window.__rmHutang || [], usulan: window.__rmUsulan || [], pemilik: ${pemilik()},
    dlg: null, alasan: '', hapusSibuk: false, hapusGalat: '',
    segarkan() { this.hutang = window.__rmAmbil(); this.usulan = window.__store.rmUsulanHapus(); },
    jenis: '', dokterDipilih: '',
    get milikDokter() { return this.dokterDipilih ? this.hutang.filter(h => h.dokter === this.dokterDipilih) : this.hutang; },
    get tampil() { return this.jenis ? this.milikDokter.filter(h => h.kind === this.jenis) : this.milikDokter; },
    get perDokter() { const n = {}; this.hutang.forEach(h => { if (h.dokter) n[h.dokter] = (n[h.dokter] || 0) + 1; }); return Object.keys(n).sort((a, b) => n[b] - n[a]).map(nama => ({ nama, jumlah: n[nama] })); },
    async muatHapus() { await Promise.all([window.__store.loadRmHapus(), window.__store.loadSurat(), window.__store.loadKedatangan()]); this.segarkan(); },
    bukaHapus(h) { this.dlg = h; this.alasan = ''; this.hapusGalat = ''; },
    get dariUsulan() { return !!(this.dlg && this.dlg.hapus && this.dlg.hapus.status === 'usul'); },
    get sudahDilayani() { return !!this.dlg && this.dlg.kind === 'rx' && ['preparing', 'ready', 'delivering', 'completed'].includes(this.dlg.status_resep); },
    async kirimHapus() {
      if (this.hapusSibuk || (!this.pemilik && !this.alasan.trim())) return;
      this.hapusSibuk = true; this.hapusGalat = '';
      const h = this.dlg, s = window.__store;
      const r = this.pemilik ? await s.hapusKewajibanRm(h.kind, h.id, this.alasan) : await s.usulHapusKewajibanRm(h.kind, h.id, this.alasan);
      this.hapusSibuk = false;
      if (r.error) { this.hapusGalat = r.error; return; }
      this.dlg = null; this.segarkan();
      window.__showToast && window.__showToast(this.pemilik ? 'Terhapus' : 'Usulan terkirim', this.pemilik ? h.label + ' sudah dihapus.' : 'Menunggu persetujuan pemilik klinik.');
    },
    async tolakHapus(u) {
      if (this.hapusSibuk) return;
      this.hapusSibuk = true;
      const r = await window.__store.tolakHapusKewajibanRm(u.kind, u.id);
      this.hapusSibuk = false; this.segarkan();
      window.__showToast && window.__showToast(r.error ? 'Gagal' : 'Usulan ditolak', r.error || u.label + ' tetap ada di daftar.');
    },`;
}

// Saringan Semua / Resep / Surat: suratnya bisa puluhan dan menenggelamkan resep.
export function rmJenisPilihan() {
  const tombol = (nilai, nama) => `<button type="button" data-jenis="${nilai}" @click="jenis = '${nilai}'" :class="jenis === '${nilai}' ? 'bg-teal-600 text-white border-teal-600' : 'bg-white text-gray-600 border-gray-200'" class="px-3 py-1.5 rounded-full text-xs font-semibold border transition"><span>${nama}</span> <span x-text="${nilai ? `milikDokter.filter(h => h.kind === '${nilai}').length` : 'milikDokter.length'}"></span></button>`;
  return `<div x-show="hutang.length" class="flex gap-2 flex-wrap mb-3">${tombol('', 'Semua')}${tombol('rx', 'Resep')}${tombol('skd', 'Surat')}${tombol('datang', 'Kunjungan')}</div>`;
}

// Halaman admin: kewajiban dilihat per dokter yang melayani.
export function rmDokterPilihan() {
  const kelas = "px-3 py-1.5 rounded-full text-xs font-semibold border transition";
  return `<div data-per-dokter x-show="perDokter.length > 1" x-cloak class="flex gap-2 flex-wrap mb-2">
          <button type="button" @click="dokterDipilih = ''" :class="!dokterDipilih ? 'bg-ink text-white border-ink' : 'bg-white text-gray-600 border-gray-200'" class="${kelas}">Semua dokter</button>
          <template x-for="d in perDokter" :key="d.nama"><button type="button" @click="dokterDipilih = d.nama" :class="dokterDipilih === d.nama ? 'bg-ink text-white border-ink' : 'bg-white text-gray-600 border-gray-200'" class="${kelas}" x-text="d.nama + ' ' + d.jumlah"></button></template>
        </div>`;
}

// Tombol pada satu kewajiban (variabel h di dalam x-for).
export function rmHapusTombol() {
  return `<button type="button" data-hapus x-show="!h.hapus || h.hapus.status !== 'usul'" @click="bukaHapus(h)" class="px-3 py-1.5 rounded-lg text-xs font-medium text-red-700 border border-red-200 bg-white hover:bg-red-50 transition shrink-0" x-text="pemilik ? 'Hapus' : 'Usul Hapus'"></button>`;
}

export function rmHapusStatus() {
  return `<p x-show="h.hapus && (h.hapus.status === 'usul' || !pemilik)" x-cloak class="text-[11.5px] font-semibold text-amber-800 mt-1 break-words" x-text="h.hapus && (h.hapus.status === 'usul' ? 'Diusulkan hapus, menunggu pemilik klinik. Alasan: ' + h.hapus.alasan : 'Usulan hapus ditolak pemilik klinik.')"></p>`;
}

export function rmUsulanKotak() {
  if (!pemilik()) return '';
  return `
        <div data-usulan x-show="usulan.length" x-cloak class="mb-5 bg-amber-50 border-2 border-amber-200 rounded-3xl p-4">
          <p class="text-sm font-bold text-amber-900">Usulan hapus menunggu keputusan Anda (<span x-text="usulan.length"></span>)</p>
          <template x-for="u in usulan" :key="u.kind + ':' + u.id">
            <div class="mt-3 pt-3 border-t border-amber-200 flex items-start justify-between gap-3 flex-wrap">
              <div class="min-w-[200px] flex-1">
                <p class="text-sm font-semibold text-gray-800" x-text="u.patient_name"></p>
                <p class="text-xs text-gray-600 break-words" x-text="[u.label, u.tanggal, u.dokter].filter(Boolean).join(' · ')"></p>
                <p class="text-xs text-amber-900 mt-0.5 break-words" x-text="'Diusulkan ' + (u.hapus.oleh || 'staf') + ': ' + u.hapus.alasan"></p>
              </div>
              <div class="flex gap-2 shrink-0">
                <button type="button" @click="tolakHapus(u)" :disabled="hapusSibuk" class="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-700 bg-white border border-gray-200 disabled:opacity-50">Tolak</button>
                <button type="button" @click="bukaHapus(u)" :disabled="hapusSibuk" class="px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-red-600 disabled:opacity-50">Setujui Hapus</button>
              </div>
            </div>
          </template>
        </div>`;
}

export function rmHapusDialog() {
  return `
    <template x-if="dlg">
      <div class="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" @click.self="!hapusSibuk && (dlg = null)">
        <div data-dialog-hapus class="bg-white rounded-3xl p-5 w-full max-w-md max-h-[90vh] overflow-y-auto">
          <h3 class="text-lg font-bold text-gray-800" x-text="!pemilik ? 'Usulkan penghapusan?' : (dariUsulan ? 'Setujui dan hapus?' : 'Hapus kewajiban ini?')"></h3>
          <p class="text-sm font-semibold text-gray-800 mt-2 break-words" x-text="dlg.patient_name"></p>
          <p class="text-xs text-gray-500 break-words" x-text="dlg.label + ' · ' + dlg.tanggal"></p>
          <div class="mt-3 px-3 py-2.5 rounded-xl bg-red-50 border border-red-200 text-[12.5px] text-red-800 leading-relaxed">
            <p x-show="dlg.kind === 'rx'"><b>Resepnya ikut terhapus permanen</b><span x-text="pemilik ? ' dan juga hilang dari apotek. Tidak bisa dibatalkan dari aplikasi.' : ' dan hilang dari apotek kalau pemilik klinik menyetujui.'"></span></p>
            <p x-show="dlg.kind === 'skd'">Hanya kewajibannya yang hilang dari daftar. Suratnya tetap ada dan QR-nya tetap bisa diperiksa.</p>
            <p x-show="dlg.kind === 'datang'">Hanya kewajibannya yang hilang dari daftar, misalnya karena pasiennya tidak jadi diperiksa. Catatan kedatangannya tetap ada.</p>
            <p x-show="sudahDilayani" class="mt-1.5 font-semibold" x-text="'Perhatian: resep ini ' + (dlg.status_resep === 'completed' ? 'sudah selesai dilayani apotek' : 'sedang dilayani apotek') + '. Stok obat tidak ikut berubah.'"></p>
          </div>
          <label class="block text-xs text-gray-500 mt-3 mb-1" x-text="pemilik ? 'Alasan (boleh kosong)' : 'Alasan *'"></label>
          <textarea x-model="alasan" rows="2" maxlength="300" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm resize-none focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="Misalnya: resep ganda, salah pasien"></textarea>
          <p x-show="hapusGalat" x-cloak class="text-xs font-semibold text-red-600 mt-2" x-text="hapusGalat"></p>
          <div class="flex gap-2 justify-end mt-4">
            <button type="button" @click="dlg = null" :disabled="hapusSibuk" class="px-4 py-2 rounded-lg text-sm font-medium text-gray-600 border border-gray-200">Batal</button>
            <button type="button" data-ya-hapus @click="kirimHapus()" :disabled="hapusSibuk || (!pemilik && !alasan.trim())" class="px-4 py-2 rounded-lg text-sm font-medium text-white bg-red-600 disabled:opacity-50" x-text="hapusSibuk ? 'Memproses...' : (!pemilik ? 'Kirim Usulan' : (dlg.kind === 'rx' ? 'Ya, Hapus Permanen' : 'Ya, Hapus'))"></button>
          </div>
        </div>
      </div>
    </template>`;
}
