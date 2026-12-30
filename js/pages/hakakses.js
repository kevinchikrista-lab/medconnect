// HAK AKSES (#/admin/hak-akses) — hanya pemilik klinik.
//
// Mengubah peran dan menonaktifkan akun staf. Halaman ini hanya tampilannya:
// yang menolak selain owner adalah trigger guard_profile_role di server
// (supabase-role-manager.sql). Akun pasien tidak ditampilkan di sini.
import { store } from '../store.js';
import { adminSidebar, adminHeader } from './admin.js';

const PERAN = [
  ['owner', 'Owner', 'Akses penuh dan semua persetujuan'],
  ['superadmin', 'Admin', 'Pasien, kunjungan, POS, dan semua menu admin, kecuali SATUSEHAT dan mengubah akun'],
  ['manager', 'Manager', 'Operasional: stok, jadwal, pendaftaran, rekap, umroh, POS'],
  ['kasir', 'Admin (terbatas)', 'Hanya menerima pasien, TTV, surat sehat, dan POS'],
  ['apoteker', 'Apoteker', 'Apoteker klinik: stok, mencatat dan menyetujui pembelian'],
  ['pharmacy', 'Apotek', 'Apotek rekanan: menerima resep'],
  ['doctor', 'Dokter', 'Rekam medis dan resep'],
];

// Dokter dan apotek punya baris data sendiri (SIP, tempat praktik). Tanpa baris
// itu akunnya tidak bisa bekerja, jadi perannya hanya ditawarkan kalau datanya
// sudah ada; selain itu buat akunnya lewat Manajemen User.
export function peranTersedia(user) {
  const punya = {
    doctor: (store.data.doctors || []).some(d => d.user_id === user.id),
    pharmacy: (store.data.pharmacies || []).some(p => p.user_id === user.id),
  };
  return PERAN.filter(([id]) => id === user.role || punya[id] !== false).map(([id, label]) => ({ id, label }));
}

export function hakAksesData() {
  const me = JSON.parse(sessionStorage.getItem('medconnect_user') || 'null');
  const muat = () => store.getUsers().filter(u => u.role !== 'patient').map(u => ({
    id: u.id, email: u.no_email ? '' : u.email, role: u.role, aktif: u.is_active !== false,
    nama: (u.profile && (u.profile.full_name || u.profile.name)) || u.full_name || u.email,
    peran: peranTersedia(u), bisaLihat: store.bisaLihatTampilan(u), saya: !!me && me.id === u.id,
  })).sort((a, b) => PERAN.findIndex(p => p[0] === a.role) - PERAN.findIndex(p => p[0] === b.role) || a.nama.localeCompare(b.nama));
  return {
    sideOpen: window.innerWidth > 1024,
    users: muat(), sibuk: '', pesan: '', gagal: false,
    label(id) { return (PERAN.find(p => p[0] === id) || [id, id])[1]; },
    async simpan(u, patch, berhasil) {
      this.sibuk = u.id; this.pesan = '';
      const r = await store.updateUserAccess(u.id, patch);
      this.sibuk = ''; this.gagal = !!r.error;
      this.pesan = r.error ? 'Gagal: ' + r.error : berhasil;
      this.users = muat();
    },
    async ubahPeran(u, role, el) {
      if (role === u.role) return;
      if (!confirm('Ubah peran ' + u.nama + ' dari ' + this.label(u.role) + ' menjadi ' + this.label(role) + '?')) { el.value = u.role; return; }
      await this.simpan(u, { role }, 'Peran ' + u.nama + ' sekarang ' + this.label(role) + '. Minta orangnya keluar lalu masuk lagi.');
      // Kalau ditolak, pilihannya dikembalikan ke peran yang sebenarnya.
      if (this.gagal) el.value = u.role;
    },
    async lihat(u) {
      this.sibuk = u.id; this.pesan = '';
      const r = await store.lihatTampilan(u.id);
      if (r.error) { this.sibuk = ''; this.gagal = true; this.pesan = 'Tampilan ' + u.nama + ' belum bisa dibuka: ' + r.error; }
    },
    async ubahAktif(u) {
      if (!confirm((u.aktif ? 'Nonaktifkan' : 'Aktifkan lagi') + ' akun ' + u.nama + '?')) return;
      await this.simpan(u, { is_active: !u.aktif }, 'Akun ' + u.nama + (u.aktif ? ' dinonaktifkan.' : ' aktif lagi.'));
    },
  };
}

export function adminHakAkses() {
  return `
  <div x-data="hakAksesData()" class="min-h-screen bg-wash">
    ${adminSidebar('hakakses')}
    <div class="transition-all duration-300" :class="sideOpen ? 'lg:ml-64' : 'ml-0'">
      ${adminHeader()}
      <main class="p-4 lg:p-6 max-w-5xl mx-auto">
        <h2 class="text-xl font-bold text-gray-800">Hak Akses</h2>
        <p class="text-sm text-gray-500 mt-1 mb-4">Hanya owner yang bisa membuka halaman ini. Email dan password diatur di <a href="#/admin/users" class="text-teal-600 font-semibold hover:underline">Manajemen User</a>. Tombol Lihat Tampilan membuka aplikasi seperti yang dilihat akun itu, tanpa bisa mengubah apa pun.</p>
        <p x-show="pesan" x-cloak role="status" class="mb-4 p-3 rounded-xl text-sm" :class="gagal ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'" x-text="pesan"></p>
        <div class="bg-white border border-slate-100 rounded-3xl divide-y divide-gray-50">
          <template x-for="u in users" :key="u.id + u.role + u.aktif">
            <div class="p-4 flex flex-wrap items-center gap-3">
              <div class="flex-1 min-w-[180px]">
                <p class="text-sm font-semibold text-gray-800"><span x-text="u.nama"></span> <span x-show="u.saya" class="text-xs font-normal text-gray-400">(Anda)</span></p>
                <p class="text-xs text-gray-500 break-all" x-text="u.email || 'Tanpa email, belum bisa login'"></p>
              </div>
              <select :aria-label="'Peran ' + u.nama" :disabled="sibuk === u.id || u.saya" @change="ubahPeran(u, $event.target.value, $event.target)" class="px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white disabled:opacity-60">
                <template x-for="p in u.peran" :key="p.id"><option :value="p.id" :selected="p.id === u.role" x-text="p.label"></option></template>
              </select>
              <span class="w-full sm:w-20 text-xs font-medium" :class="u.aktif ? 'text-green-700' : 'text-red-700'" x-text="u.aktif ? 'Aktif' : 'Nonaktif'"></span>
              <button type="button" :disabled="sibuk === u.id || !u.bisaLihat" @click="lihat(u)" :aria-label="'Lihat tampilan ' + u.nama" class="px-3 py-2 rounded-lg text-xs font-semibold text-teal-700 bg-teal-50 hover:bg-teal-100 disabled:opacity-40">Lihat Tampilan</button>
              <button type="button" :disabled="sibuk === u.id || u.saya" @click="ubahAktif(u)" class="w-28 px-3 py-2 rounded-lg text-xs font-semibold disabled:opacity-40" :class="u.aktif ? 'text-red-700 bg-red-50 hover:bg-red-100' : 'text-green-700 bg-green-50 hover:bg-green-100'" x-text="u.aktif ? 'Nonaktifkan' : 'Aktifkan'"></button>
            </div>
          </template>
        </div>
        <h3 class="text-sm font-bold text-gray-700 mt-6 mb-2">Arti tiap peran</h3>
        <dl class="bg-white border border-slate-100 rounded-3xl p-4 space-y-1.5 text-sm">
          ${PERAN.map(([, label, arti]) => `<div class="flex gap-3"><dt class="w-28 shrink-0 font-semibold text-gray-700">${label}</dt><dd class="text-gray-500">${arti}</dd></div>`).join('')}
        </dl>
      </main>
    </div>
  </div>`;
}
