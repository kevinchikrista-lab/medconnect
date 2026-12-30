// BUAT SURAT SEHAT (#/surat): untuk akun staf mana pun yang memeriksa tanda
// vital. Rekam medis pasien tidak ditampilkan di sini. Suratnya draft sampai
// dokter meng-ACC. Batas kasir ditegakkan server
// (supabase-surat-staf.sql).
import { store } from '../store.js';
import { CONFIG } from '../config.js';
import { labelUsia } from '../usia.js';
import { denganSapaWa } from '../wa.js';
import { createSKD } from '../skd.js';
import { kolomDiagnosisSehat, namaPemeriksa } from '../diagnosis-sehat.js';

export const PERAN_SURAT = ['owner', 'superadmin', 'manager', 'kasir'];

export function suratApp() {
  const me = JSON.parse(sessionStorage.getItem('medconnect_user') || 'null') || {};
  const d = new Date();
  const hariIni = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const kosong = () => ({ letter_date: hariIni, birth_date: '', gender: '', address: '', tekanan_darah: '', nadi: '', berat_badan: '', tinggi_badan: '',
    golongan_darah: '', buta_warna: '', keperluan: '', diagnosis_rm: '', ttv_oleh: namaPemeriksa(), kesimpulan: 'SEHAT FISIK DAN MENTAL' });
  return {
    userId: me.id || '', rumah: me.role === 'kasir' ? '#/staf' : '#/admin/dashboard',
    dokters: (store.data.doctors || []).filter(x => x.full_name).map(x => ({ id: x.id, full_name: x.full_name, sip_number: x.sip_number || '' })),
    cari: '', hasil: [], mencari: false, pasien: null, baru: false, np: {}, skd: kosong(), dokterId: '',
    sibuk: false, err: '', daftar: [], memuat: true,
    async init() { await this.muat(); },
    async muat() {
      this.daftar = (await store.getSKDCreatedBy(this.userId)).filter(s => String(s.perihal).toUpperCase() === 'SEHAT').slice(0, 50);
      this.memuat = false;
    },
    async cariPasien() {
      const q = this.cari.trim();
      if (q.length < 3) { this.hasil = []; return; }
      this.mencari = true;
      const r = await store.cariPasienSurat(q);
      if (q !== this.cari.trim()) return;
      this.mencari = false;
      this.err = r.error || ''; this.hasil = r.error ? [] : r;
    },
    pilih(p) {
      this.pasien = p; this.hasil = []; this.baru = false; this.err = '';
      Object.assign(this.skd, { birth_date: String(p.birth_date || '').slice(0, 10), gender: p.gender || '', address: p.address || '', golongan_darah: p.blood_type || '' });
    },
    ganti() { this.pasien = null; this.cari = ''; this.skd = kosong(); },
    bukaBaru() { this.np = { full_name: this.cari.trim(), nik: '', phone: '', birth_date: '', gender: '', address: '' }; this.baru = true; this.err = ''; },
    async simpanBaru(yakin) {
      if (this.sibuk) return;
      this.err = '';
      if (!this.np.full_name.trim() || !this.np.birth_date || !this.np.gender) { this.err = 'Isi nama, tanggal lahir, dan jenis kelamin.'; return; }
      this.sibuk = true;
      const r = await store.createPatientByStaff({ ...this.np, confirmSameName: !!yakin }, { byUserId: this.userId, via: me.role });
      this.sibuk = false;
      if (r.success) return this.pilih(r.patient);
      if (r.needConfirm && !yakin && window.confirm(r.error + '\n\nTetap daftarkan sebagai pasien baru?')) return this.simpanBaru(true);
      this.err = r.error || 'Pasien gagal didaftarkan.';
    },
    async kirim() {
      if (this.sibuk) return;
      const s = this.skd, doc = this.dokters.find(x => x.id === this.dokterId);
      const td = String(s.tekanan_darah).trim().replace(/\s/g, '');
      this.err = !this.pasien ? 'Pilih pasiennya dulu.'
        : !s.birth_date || !s.gender ? 'Isi tanggal lahir dan jenis kelamin.'
        : !/^\d{2,3}\/\d{2,3}$/.test(td) ? 'Isi tekanan darah, contoh 120/80.'
        : !(Number(s.nadi) > 0) ? 'Isi nadi dengan angka.'
        : !String(s.berat_badan).trim() || !String(s.tinggi_badan).trim() ? 'Isi berat dan tinggi badan.'
        : !s.ttv_oleh.trim() ? 'Isi nama yang memeriksa tanda vital.'
        : !s.keperluan.trim() ? 'Isi keperluan surat.'
        : !doc ? 'Pilih dokter yang akan meng-ACC.' : '';
      if (this.err) return;
      this.sibuk = true;
      try {
        const siap = await store.siapkanPasienSurat(this.pasien, { birth_date: s.birth_date, gender: s.gender, address: s.address });
        if (siap.error) { this.err = siap.error; return; }
        const cert = await createSKD({ ...s, tekanan_darah: td, patientId: this.pasien.id, type: 'sehat', status: 'pending', approvalDoctorId: doc.id, createdBy: this.userId, doctor: doc });
        // Tanpa id dari server suratnya hanya ada di perangkat ini, jadi dokter
        // tidak akan pernah melihatnya.
        if (!cert || (!CONFIG.DEMO_MODE && /^(id_|local-)/.test(String(cert.id)))) {
          store.data.certificates = (store.data.certificates || []).filter(c => !cert || c.id !== cert.id);
          this.err = 'Surat belum tersimpan di server. Periksa internet, lalu coba lagi.'; return;
        }
        this.ganti(); await this.muat();
        window.__showToast && window.__showToast('Surat dikirim', 'Menunggu ACC ' + doc.full_name + '.');
      } catch (e) { this.err = 'Surat gagal dikirim: ' + e.message; } finally { this.sibuk = false; }
    },
    status(s) { return (s.details && s.details.approval && s.details.approval.status) || 'approved'; },
    label(s) { return { pending: 'Menunggu ACC', rejected: 'Ditolak', cancelled: 'Dibatalkan' }[this.status(s)] || 'Sah'; },
    warna(s) { return { pending: 'bg-amber-100 text-amber-800', rejected: 'bg-red-100 text-red-700', cancelled: 'bg-slate-100 text-slate-600' }[this.status(s)] || 'bg-green-100 text-green-700'; },
    cetak(s) { window.__printSKD(s.id); },
    lahir(p) { return store.formatTglLahir(p.birth_date, p.birth_date_estimated) || '-'; },
  };
}

const inp = 'w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white';
const lbl = 'block text-xs text-gray-600 mb-1';
const isi = (label, model, extra = '') => `<label class="block"><span class="${lbl}">${label}</span><input x-model="${model}" ${extra || 'type="text"'} class="${inp}"></label>`;
const pilih = (label, model, opsi) => `<label class="block"><span class="${lbl}">${label}</span><select x-model="${model}" class="${inp}"><option value="">Pilih</option>${opsi.map(o => `<option>${o}</option>`).join('')}</select></label>`;

export function suratPage() {
  return `
  <div x-data="suratApp()" class="min-h-screen bg-wash">
    <header class="sticky top-0 z-30 bg-white border-b border-slate-100">
      <div class="px-4 h-[60px] flex items-center gap-3 max-w-3xl mx-auto">
        <a :href="rumah" class="px-3 py-2 rounded-lg text-sm font-semibold text-muted border border-slate-200">Kembali</a>
        <h1 class="text-base font-bold text-ink">Buat Surat Sehat</h1>
      </div>
    </header>
    <main class="p-4 max-w-3xl mx-auto space-y-4">
      <section class="bg-white border border-slate-100 rounded-2xl p-4">
        <h2 class="text-sm font-bold text-ink mb-2">Pasien</h2>
        <div x-show="pasien" x-cloak class="flex items-center justify-between gap-3">
          <div class="min-w-0"><p class="text-sm font-semibold text-ink break-words" x-text="pasien && pasien.full_name"></p>
            <p class="text-xs text-muted" x-text="pasien ? 'Lahir ' + lahir(pasien) + (pasien.rm_number ? ' · RM ' + pasien.rm_number : '') : ''"></p></div>
          <button type="button" @click="ganti()" class="px-3 py-2 rounded-lg text-xs font-semibold border border-slate-200 text-gray-600 shrink-0">Ganti</button>
        </div>
        <div x-show="!pasien && !baru">
          <input data-cari type="search" x-model="cari" @input.debounce.350ms="cariPasien()" placeholder="Cari nama, no. HP, atau no. RM" aria-label="Cari pasien" class="${inp}">
          <p x-show="mencari" x-cloak class="text-xs text-muted mt-2">Mencari...</p>
          <div class="divide-y divide-slate-100 mt-1">
            <template x-for="p in hasil" :key="p.id"><button type="button" data-hasil @click="pilih(p)" class="w-full text-left py-2.5 hover:bg-wash">
              <span class="block text-sm font-semibold text-ink" x-text="p.full_name"></span>
              <span class="block text-xs text-muted" x-text="'Lahir ' + lahir(p) + (p.phone ? ' · ' + p.phone : '') + (p.rm_number ? ' · RM ' + p.rm_number : '')"></span></button></template>
          </div>
          <button type="button" x-show="cari.trim().length > 2 && !mencari" x-cloak @click="bukaBaru()" class="mt-2 px-3 py-2 rounded-lg text-xs font-semibold text-teal-700 bg-teal-50">Pasien belum terdaftar</button>
        </div>
        <div x-show="baru" x-cloak class="grid sm:grid-cols-2 gap-3">
          ${isi('Nama lengkap', 'np.full_name')}${isi('NIK (boleh kosong)', 'np.nik', 'type="text" inputmode="numeric"')}
          <label class="block"><span class="${lbl}">Tanggal lahir</span><span class="flex flex-wrap items-center gap-x-2 gap-y-1"><input x-model="np.birth_date" type="date" class="${inp.replace('w-full', 'flex-1 min-w-[8.5rem]')}">${labelUsia('np.birth_date')}</span></label>${pilih('Jenis kelamin', 'np.gender', ['Laki-laki', 'Perempuan'])}
          <label class="block"><span class="${lbl}">No. HP</span>${denganSapaWa('np', `<input x-model="np.phone" type="tel" class="${inp}">`)}</label>${isi('Alamat', 'np.address')}
          <div class="sm:col-span-2 flex gap-2"><button type="button" @click="simpanBaru()" :disabled="sibuk" class="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-teal-600 disabled:opacity-50">Daftarkan</button>
            <button type="button" @click="baru = false" class="px-4 py-2 rounded-lg text-sm text-gray-600 border border-slate-200">Batal</button></div>
        </div>
        <p x-show="err && !pasien" x-cloak class="text-sm text-red-600 mt-2" x-text="err"></p>
      </section>

      <section x-show="pasien" x-cloak class="bg-white border border-slate-100 rounded-2xl p-4 space-y-4">
        <div><h2 class="text-sm font-bold text-ink mb-2">Tanda vital</h2>
          <div class="grid grid-cols-2 gap-3">
            ${isi('Tekanan darah (mmHg)', 'skd.tekanan_darah', 'type="text" placeholder="120/80"')}${isi('Nadi (x/menit)', 'skd.nadi', 'type="text" inputmode="numeric"')}
            ${isi('Berat badan (kg)', 'skd.berat_badan', 'type="text" inputmode="decimal"')}${isi('Tinggi badan (cm)', 'skd.tinggi_badan', 'type="text" inputmode="decimal"')}
            ${pilih('Golongan darah', 'skd.golongan_darah', ['A', 'B', 'AB', 'O'])}${pilih('Buta warna', 'skd.buta_warna', ['Normal', 'Buta warna parsial (defisiensi merah-hijau)', 'Buta warna total'])}
          </div></div>
        <div class="space-y-3"><h2 class="text-sm font-bold text-ink">Isi surat</h2>
          <div class="grid grid-cols-2 gap-3">${isi('Tanggal lahir', 'skd.birth_date', 'type="date"')}${pilih('Jenis kelamin', 'skd.gender', ['Laki-laki', 'Perempuan'])}</div>
          ${isi('Alamat', 'skd.address')}
          ${isi('Dipergunakan untuk', 'skd.keperluan', 'type="text" placeholder="cth: Melamar pekerjaan"')}${kolomDiagnosisSehat()}
          <label class="block"><span class="${lbl}">Dokter yang meng-ACC</span><select data-dokter x-model="dokterId" class="${inp}"><option value="">Pilih dokter</option><template x-for="x in dokters" :key="x.id"><option :value="x.id" x-text="x.full_name"></option></template></select></label>
        </div>
        <p x-show="err" x-cloak class="text-sm text-red-600" x-text="err"></p>
        <button type="button" data-kirim @click="kirim()" :disabled="sibuk" class="w-full px-4 py-3 rounded-lg text-sm font-semibold text-white bg-teal-600 disabled:opacity-50" x-text="sibuk ? 'Mengirim...' : 'Kirim ke Dokter untuk ACC'"></button>
      </section>

      <section class="bg-white border border-slate-100 rounded-2xl p-4">
        <h2 class="text-sm font-bold text-ink mb-1">Surat yang Anda susun</h2>
        <p x-show="!memuat && !daftar.length" x-cloak class="text-sm text-muted">Belum ada.</p>
        <div class="divide-y divide-slate-100"><template x-for="s in daftar" :key="s.id"><div class="py-2.5 flex items-start justify-between gap-3">
          <div class="min-w-0"><p class="text-sm font-semibold text-ink break-words" x-text="s.patient_name"></p>
            <p class="text-xs text-muted" x-text="s.cert_number + ' · ' + s.doctor_name"></p>
            <p x-show="status(s) === 'rejected'" class="text-xs text-red-600" x-text="'Alasan: ' + ((s.details.approval || {}).reject_reason || '-')"></p></div>
          <div class="text-right shrink-0"><span class="inline-block px-2 py-0.5 rounded-full text-xs font-medium" :class="warna(s)" x-text="label(s)"></span>
            <button type="button" x-show="status(s) === 'approved'" @click="cetak(s)" class="block mt-1.5 ml-auto px-3 py-1.5 rounded-lg text-xs font-semibold text-teal-700 bg-teal-50">Cetak</button></div>
        </div></template></div>
      </section>
    </main>
  </div>`;
}

// Beranda akun kasir: POS dan surat sehat adalah dua pekerjaan yang terpisah.
export function berandaStaf() {
  const kartu = (href, judul, ket) => `<a href="${href}" class="block bg-white border border-slate-100 rounded-2xl p-5 hover:border-teal-300">
        <span class="block text-base font-bold text-ink">${judul}</span><span class="block text-sm text-muted mt-1">${ket}</span></a>`;
  return `
  <div class="min-h-screen bg-wash">
    <header class="bg-white border-b border-slate-100"><div class="px-4 h-[60px] flex items-center justify-between max-w-3xl mx-auto">
      <img src="assets/logos/medconnect-logo.svg" alt="${CONFIG.APP_NAME}" class="h-7 w-auto">
      <button type="button" onclick="sessionStorage.clear();window.location.hash='/login';window.dispatchEvent(new CustomEvent('auth-changed'))" class="px-3 py-2 rounded-lg text-sm font-semibold text-muted border border-slate-200">Keluar</button>
    </div></header>
    <main class="p-4 max-w-3xl mx-auto grid sm:grid-cols-2 gap-4">
      ${kartu('#/admin/kunjungan', 'Terima Pasien', 'Pasien biasa atau umroh: daftarkan kedatangan, isi tanda vital, dan pantau statusnya.')}
      ${kartu('#/surat', 'Buat Surat Sehat', 'Isi tanda vital pasien, lalu kirim ke dokter untuk ACC.')}
      ${kartu('#/poscashier', 'Kasir (POS)', 'Penjualan, pembayaran, dan struk.')}
      ${kartu('#/admin/patients', 'Data Pasien', 'Cari pasien dan betulkan data dirinya.')}
    </main>
  </div>`;
}
