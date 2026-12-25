// Tanda "pasien saya" / "pasien dokter lain" di daftar dan halaman pasien.
import { store } from './store.js';

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const namaDokter = (id) => {
  const n = String((store.getDoctor(id) || {}).full_name || '').trim();
  return !n ? 'dokter lain' : (/^dr/i.test(n) ? n : 'dr. ' + n);
};

// doctorId kosong untuk akun yang bukan dokter: hanya nama dokternya yang tampil.
export function tandaPasien(doctorId) {
  const peta = store.dokterPerPasien();
  const lihat = (patientId) => {
    const semua = Array.from(peta.get(patientId) || []);
    const saya = !!doctorId && semua.includes(doctorId);
    return { saya, lain: semua.filter(id => id !== doctorId).map(namaDokter), kelompok: saya ? 'saya' : (semua.length ? 'lain' : 'belum') };
  };
  const chip = (patientId) => {
    const t = lihat(patientId);
    const lain = esc(t.lain.join(', '));
    if (t.saya) {
      return `<span class="inline-block px-2 py-0.5 rounded-lg text-[11px] font-bold text-white bg-green-600">Pasien saya</span>${lain ? ` <span class="text-[11px] text-gray-500">juga ${lain}</span>` : ''}`;
    }
    if (lain) return `<span class="inline-block px-2 py-0.5 rounded-lg text-[11px] font-semibold text-amber-800 bg-amber-100">Pasien ${lain}</span>`;
    return '<span class="inline-block px-2 py-0.5 rounded-lg text-[11px] font-medium text-gray-500 bg-gray-100">Belum ditangani</span>';
  };
  const garis = (patientId) => ({ saya: '#16a34a', lain: '#fbbf24', belum: 'transparent' })[lihat(patientId).kelompok];
  // Tombol saringan; halaman pemakainya menyediakan `kelompok` di x-data.
  const saringan = (patients) => {
    const n = { saya: 0, lain: 0, belum: 0 };
    patients.forEach(p => { n[lihat(p.id).kelompok]++; });
    const tombol = [['', 'Semua', patients.length], ...(doctorId ? [['saya', 'Pasien saya', n.saya], ['lain', 'Pasien dokter lain', n.lain]] : []), ['belum', 'Belum ditangani', n.belum]];
    return `<div class="flex flex-wrap gap-2 mb-4">${tombol.map(([k, label, jml]) =>
      `<button type="button" @click="kelompok = '${k}'" :aria-pressed="kelompok === '${k}'" class="px-3 py-1.5 rounded-full text-xs font-semibold border" :class="kelompok === '${k}' ? 'bg-teal-700 text-white border-teal-700' : 'bg-white text-gray-600 border-gray-200'">${label} (${jml})</button>`).join('')}</div>`;
  };
  return { lihat, chip, garis, saringan };
}
