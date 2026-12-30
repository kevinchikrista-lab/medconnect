import { kolomDiagnosisSehat, pilihanDiagnosisSehat } from '../diagnosis-sehat.js';
import { tandaPasien } from '../tanda-pasien.js';
import { store } from '../store.js';
import { CONFIG } from '../config.js';
import { fotoResepXData, fotoResepTombol, fotoResepModal } from '../foto-resep.js';
import '../resep.js';
import '../antrean-foto.js';
import { labKartu, labFotoModal, labRingkas, tombolFotoLab } from '../lab-foto.js';
import { ICD10 } from '../icd10.js';
import { waButton, waHref, waKontrolMsg, waVaksinMsg, waSentBadge, apptResponseBadge, waSapaMsg, waHariIniMsg, waMsgB64, denganSapaWa } from '../wa.js';
import { calendarTasksSetup, calendarTasksXData, calendarTasksBlock } from './tasks.js';
import { jadwalXData, jadwalBody } from './jadwal.js';
import { vaxAnakXData, vaxAnakBody } from './vaksin.js';
import { saranPasienDropdown } from '../saran-pasien.js';
import { kolomTanggalLahir } from '../usia.js';
import { suaraXData, suaraCard } from '../rekam-suara.js';
import { kurangXData, wajib, wajibKet, OBAT_MERAH } from '../kolom-kurang.js';
import { kfaBlok } from '../kfa.js';
import { kartuDraf, drafFormXData, drafFormInfo, drafFormJam } from '../jaga-draf.js';
import '../paspor.js';
import { tagihanIsian } from '../tagihan-kunjungan.js';
import { rmHapusXData, rmHapusTombol, rmHapusStatus, rmUsulanKotak, rmHapusDialog, rmJenisPilihan, RM_JENIS } from '../rm-hapus.js';
import { produkVaksin, kunciKfaVaksin, kunciBatch } from '../vaksin-satusehat.js';
import { keAngka, LAB_PANEL, KELOMPOK, teksRujukan, susunHasil, kalimatNarkoba, CATATAN_NARKOBA } from '../lab-panel.js';

function getDoctor() {
  const user = JSON.parse(sessionStorage.getItem('medconnect_user'));
  return store.getDoctorByUserId(user?.id);
}

function formatDate(d) {
  if (!d) return '-';
  const date = new Date(d);
  return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

// Nama harinya ikut disebut: itu yang membantu mengingat kunjungannya.
export function tanggalHari(d) {
  if (!d) return '-';
  const t = new Date(String(d).slice(0, 10) + 'T00:00:00');
  return isNaN(t) ? String(d) : t.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

// 'Konsultasi sebelumnya' pada kewajiban rekam medis: teks biasa, belum di-escape.
function teksKunjunganSebelum(patientId, tanggal) {
  const r = store.kunjunganSebelum(patientId, tanggal);
  if (!r) return 'belum ada yang tercatat';
  const hari = String(r.visit_date).slice(0, 10);
  return tanggalHari(hari) + (hari === tanggal ? ' (hari yang sama)' : '') + (r.diagnosis ? ', ' + r.diagnosis : '');
}

// ---------------------------------------------------------------------------
// PRIVASI REKAM MEDIS
//
// Seorang dokter hanya membuka rekam medis pasien yang ia tangani. Yang
// menentukan bukan halaman ini melainkan store.recordAccess() — satu pintu
// yang juga dipakai layar lain, supaya halaman baru yang ditambahkan nanti
// tidak lupa memeriksanya dengan caranya sendiri.
// ---------------------------------------------------------------------------
function aksesRM(patientId) {
  const user = JSON.parse(sessionStorage.getItem('medconnect_user') || 'null');
  return store.recordAccess(user, patientId) || { boleh: false, alasan: '' };
}

// Layar penolakan. Sesudah daftar pasien dibuka untuk seluruh dokter, layar
// ini TIDAK lagi muncul bagi dokter mana pun — yang tersisa hanya peran yang
// memang tidak berurusan dengan isi rekam medis (apotek, atau akun pasien yang
// mengetik alamat halaman dokter langsung).
//
// Formulir "buka akses & tulis alasan" ikut dibuang bersama penyaringannya:
// pintu darurat hanya berarti kalau ada pintu yang terkunci, dan sekarang
// tidak ada.
function rmTerkunci(patient) {
  const doc = getDoctor();
  const q = (s) => String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;').replace(/[\r\n]+/g, ' ');
  return `
  <div x-data="{ sideOpen: window.innerWidth > 1024 }" class="min-h-screen bg-wash">
    ${doctorSidebar('emr')}
    <div class="transition-all duration-300" :class="sideOpen ? 'lg:ml-64' : 'ml-0'">
      ${doctorHeader(doc)}
      <main class="p-4 lg:p-6 max-w-2xl mx-auto">
        <div class="bg-white rounded-2xl border border-slate-100 p-6">
          <div class="w-12 h-12 rounded-xl bg-slate-100 flex items-center justify-center mb-4"><span class="ms text-[26px] text-slate-500">lock</span></div>
          <h2 class="text-lg font-bold text-ink">Rekam medis ${q(patient.full_name || 'pasien ini')} tertutup untuk akun ini</h2>
          <p class="text-[12.5px] text-muted leading-relaxed mt-1.5">Isi rekam medis hanya terbuka untuk dokter dan pengelola klinik. Akun apotek melihat resepnya saja.</p>
          <div class="mt-4 flex gap-2">
            <a href="#/doctor/patients" class="flex-1 text-center px-4 py-2.5 rounded-xl text-sm font-semibold text-slate-700 bg-slate-100">Kembali ke daftar pasien</a>
          </div>
        </div>
      </main>
    </div>
  </div>`;
}

// new Date().toISOString().split('T')[0] reads the UTC date — WIB is
// UTC+7, so from local midnight to 7am that's still "yesterday" in UTC,
// which is why a record entered right after midnight local time didn't
// show up under "today" for the rest of that actual day.
function todayLocal() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function calculateAge(birthDate) {
  if (!birthDate) return null;
  const today = new Date();
  const bd = new Date(birthDate);
  let age = today.getFullYear() - bd.getFullYear();
  const m = today.getMonth() - bd.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < bd.getDate())) age--;
  return age;
}

// ---- Pemeriksaan Fisik (SOAP "Objective") --------------------------------
// The exam state is passed to Alpine via globals (window.__peState etc.) rather
// than embedded in the x-data string, so free-text findings with quotes or
// newlines can't break the attribute (same approach as the record editor).
//
// To avoid a schema migration (and the deploy-ordering hazard where the code
// ships before a new column exists, which would fail every record insert), the
// structured exam is stored ONLY as the compiled summary in the existing
// `examination` text field and parsed back here on edit. Format per line:
//   "<System>: DBN"  (normal)  |  "<System>: <finding>"  (abnormal)
//   "Lain-lain: <catatan>"  (free text)
function buildPeState(record) {
  const systems = CONFIG.PHYSICAL_EXAM_SYSTEMS || [];
  const state = {};
  const labelToKey = {};
  systems.forEach(s => { state[s.key] = { normal: false, abn: false, detail: '' }; labelToKey[s.label] = s.key; });
  const others = [];
  const text = (record && record.examination) || '';
  text.split('\n').forEach(line => {
    if (!line.trim()) return;
    const idx = line.indexOf(':');
    if (idx === -1) { others.push(line.trim()); return; }
    const label = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    if (label === 'Lain-lain') { if (val) others.push(val); return; }
    const key = labelToKey[label];
    if (!key) { others.push(line.trim()); return; }
    if (val.toUpperCase() === 'DBN') state[key].normal = true;
    else if (val) { state[key].abn = true; state[key].detail = val; }
  });
  return { state, other: others.join('; ') };
}

// x-data fragment (methods + refs to the globals) shared by the new & edit forms.
function physicalExamXData() {
  return `pe: JSON.parse(JSON.stringify(window.__peState || {})), peOther: (window.__peOtherInit || ''), peSystems: (window.__peSystems || []),
    peAllNormal() { this.peSystems.forEach(s => { this.pe[s.key].normal = true; this.pe[s.key].abn = false; }); },
    peToggleNormal(k) { this.pe[k].normal = !this.pe[k].normal; if (this.pe[k].normal) this.pe[k].abn = false; },
    peSetAbn(k) { this.pe[k].abn = !this.pe[k].abn; if (this.pe[k].abn) this.pe[k].normal = false; },
    peCompile() { const parts = []; this.peSystems.forEach(s => { const v = this.pe[s.key]; if (v.abn && (v.detail||'').trim()) parts.push(s.label + ': ' + v.detail.trim()); else if (v.normal) parts.push(s.label + ': DBN'); }); if ((this.peOther||'').trim()) parts.push('Lain-lain: ' + this.peOther.trim()); return parts.join(String.fromCharCode(10)); },`;
}

// The card HTML, shared by both forms. Relies on the x-data fragment above.
function physicalExamCard() {
  return `<div class="bg-white border border-slate-100 rounded-3xl p-4">
    <div class="flex items-center justify-between mb-3 flex-wrap gap-2">
      <h4 class="font-semibold text-gray-800 flex items-center gap-2"><svg class="w-4 h-4 text-teal-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"/></svg> Pemeriksaan Fisik (Objektif) <span class="text-xs font-normal text-gray-400">— opsional</span></h4>
      <button type="button" @click="peAllNormal()" class="text-xs px-3 py-1.5 rounded-lg bg-teal-50 text-teal-700 border border-teal-200 hover:bg-teal-100 transition font-medium">Semua Dalam Batas Normal</button>
    </div>
    <div class="space-y-2">
      <template x-for="sys in peSystems" :key="sys.key">
        <div class="border border-gray-100 rounded-lg p-2.5" :class="(pe[sys.key].normal || pe[sys.key].abn) ? 'bg-gray-50/60' : ''">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="text-sm font-medium text-gray-700 flex-1 min-w-[120px]" x-text="sys.label"></span>
            <button type="button" @click="peToggleNormal(sys.key)" class="text-xs px-2.5 py-1 rounded-lg border transition" :class="pe[sys.key].normal ? 'bg-teal-600 text-white border-teal-600' : 'text-gray-500 border-gray-200 hover:border-teal-300'">DBN</button>
            <button type="button" @click="peSetAbn(sys.key)" class="text-xs px-2.5 py-1 rounded-lg border transition" :class="pe[sys.key].abn ? 'bg-amber-700 text-white border-amber-700' : 'text-gray-500 border-gray-200 hover:border-amber-300'">Ada kelainan</button>
          </div>
          <div x-show="pe[sys.key].abn" x-cloak class="mt-2">
            <input type="text" x-model="pe[sys.key].detail" class="w-full px-2.5 py-1.5 border border-amber-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-amber-400/40" placeholder="Deskripsi temuan (mis. ronki basah basal bilateral)...">
          </div>
        </div>
      </template>
    </div>
    <div class="mt-3">
      <label class="block text-xs text-gray-500 mb-1">Pemeriksaan lain / catatan</label>
      <textarea x-model="peOther" rows="2" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50 resize-none" placeholder="Temuan lain yang belum tercakup di atas..."></textarea>
    </div>
  </div>`;
}

// Escape a value for safe interpolation into rendered HTML text — a stray '<'
// in free-text patient data (name, allergies, address) would otherwise break the
// surrounding markup and can make later controls unclickable.
function escHtml(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Escape for a single-quoted JS string sitting inside a (double-quoted) x-data /
// x-if attribute — handles backslash, both quote types, and newlines. Without
// this, a patient whose name/NIK contains a quote breaks the whole page's Alpine.
function qAttr(s) {
  return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;').replace(/[\r\n]+/g, ' ');
}

// ---- Riwayat pasien (alergi obat & riwayat penyakit) ----------------------
// Melekat pada pasien, bukan pada kunjungan. Teks bebas dipisah koma; tombol
// cepat hanya menambah/menghapus potongan teks itu, jadi keduanya selalu sama.
const RIWAYAT_CEPAT = ['Darah tinggi', 'Kencing manis', 'Kolesterol', 'Jantung', 'Stroke', 'Asma', 'Maag', 'Ginjal'];

// Potongan x-data. Alerginya dibaca dari store saat dijalankan, tidak ditulis
// ke dalam atribut, supaya tanda kutip di teksnya tidak merusak halaman.
function riwayatXData(patientId) {
  return `
    riw: { alergi: '', penyakit: '', awalAlergi: '', awalPenyakit: '', edit: false, memuat: true, sibuk: false, galat: '', galatMuat: '' },
    riwDaftar(teks) { return String(teks || '').split(/[,;]/).map(s => s.trim()).filter((s, i, d) => s && s !== '-' && d.indexOf(s) === i); },
    get riwBerubah() { return this.riw.alergi.trim() !== this.riw.awalAlergi || this.riw.penyakit.trim() !== this.riw.awalPenyakit; },
    riwAda(nama) { return this.riwDaftar(this.riw.penyakit).some(s => s.toLowerCase() === nama.toLowerCase()); },
    riwToggle(nama) {
      const d = this.riwDaftar(this.riw.penyakit);
      this.riw.penyakit = (this.riwAda(nama) ? d.filter(s => s.toLowerCase() !== nama.toLowerCase()) : [...d, nama]).join(', ');
    },
    async muatRiwayat() {
      const p = window.__store.getPatient('${patientId}') || {};
      const a = String(p.allergies || '').trim();
      this.riw.alergi = this.riw.awalAlergi = a === '-' ? '' : a;
      const r = await window.__store.loadPatientHistory('${patientId}');
      if (r.error) this.riw.galatMuat = r.error;
      else this.riw.penyakit = this.riw.awalPenyakit = r.conditions.trim();
      this.riw.memuat = false;
      this.riw.edit = !this.riw.awalAlergi && !this.riw.awalPenyakit;
    },
    async simpanRiwayat() {
      if (this.riw.sibuk || !this.riwBerubah) return true;
      this.riw.sibuk = true; this.riw.galat = '';
      const alergi = this.riw.alergi.trim(), penyakit = this.riw.penyakit.trim();
      let r = { success: true };
      if (alergi !== this.riw.awalAlergi) {
        r = await window.__store.savePatientHistory('${patientId}', { allergies: alergi });
        if (!r.error) this.riw.awalAlergi = alergi;
      }
      if (!r.error && penyakit !== this.riw.awalPenyakit) {
        r = await window.__store.savePatientHistory('${patientId}', { conditions: penyakit });
        if (!r.error) this.riw.awalPenyakit = penyakit;
      }
      this.riw.sibuk = false;
      if (r.error) { this.riw.galat = r.error; return false; }
      this.riw.edit = false;
      return true;
    },`;
}

// Ringkasan sekilas: alergi merah, riwayat penyakit kuning.
function riwayatRingkas() {
  return `
    <template x-for="a in riwDaftar(riw.awalAlergi)" :key="'a-' + a"><span class="px-3 py-1.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-bold" x-text="'Alergi: ' + a"></span></template>
    <template x-for="s in riwDaftar(riw.awalPenyakit)" :key="'s-' + s"><span class="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold" x-text="s"></span></template>
    <span x-show="!riw.memuat && !riw.awalAlergi" x-cloak class="px-3 py-1.5 rounded-lg bg-slate-50 text-slate-500 text-xs font-medium">Alergi: belum dicatat</span>
    <span x-show="!riw.memuat && !riw.awalPenyakit && !riw.galatMuat" x-cloak class="px-3 py-1.5 rounded-lg bg-slate-50 text-slate-500 text-xs font-medium">Riwayat penyakit: belum dicatat</span>
    <span x-show="riw.galatMuat" x-cloak class="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-medium" x-text="riw.galatMuat"></span>`;
}

function riwayatCard(tombol = 'Simpan Rekam Medis') {
  return `
  <div data-riwayat class="mt-4 pt-4 border-t border-slate-100">
    <div class="flex items-start justify-between gap-3">
      <div class="flex flex-wrap gap-2">${riwayatRingkas()}</div>
      <button type="button" x-show="!riw.edit && !riw.memuat" x-cloak @click="riw.edit = true" class="px-3 py-1.5 rounded-lg text-xs font-medium text-teal-700 bg-teal-50 border border-teal-200 hover:bg-teal-100 transition flex-shrink-0">Ubah Riwayat</button>
    </div>
    <div x-show="riw.edit" x-cloak class="mt-3 grid lg:grid-cols-2 gap-3">
      <div>
        <label class="block text-xs text-gray-500 mb-1">Riwayat alergi obat</label>
        <input type="text" x-model="riw.alergi" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-300/50" placeholder="cth: Amoxicillin, Ibuprofen">
        <p class="text-[11px] text-gray-400 mt-1">Tulis nama obatnya, pisahkan dengan koma. Dipakai untuk peringatan di e-resep.</p>
      </div>
      <div>
        <label class="block text-xs text-gray-500 mb-1">Riwayat penyakit</label>
        <input type="text" x-model="riw.penyakit" :disabled="!!riw.galatMuat" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50 disabled:bg-gray-50" placeholder="cth: Darah tinggi, operasi usus buntu 2020">
        <div x-show="!riw.galatMuat" class="flex flex-wrap gap-1.5 mt-1.5">
          ${RIWAYAT_CEPAT.map(n => `<button type="button" @click="riwToggle('${n}')" class="px-2.5 py-1 rounded-full text-[11px] font-medium border transition" :class="riwAda('${n}') ? 'bg-amber-700 text-white border-amber-700' : 'bg-white text-gray-600 border-gray-200 hover:border-amber-300'">${n}</button>`).join('')}
        </div>
      </div>
      <div class="lg:col-span-2 flex flex-wrap items-center gap-3">
        <button type="button" @click="simpanRiwayat()" :disabled="riw.sibuk || !riwBerubah" class="px-4 py-2 rounded-lg text-xs font-medium text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-50" x-text="riw.sibuk ? 'Menyimpan...' : 'Simpan Riwayat'"></button>
        <span class="text-[11px] text-gray-400">Ikut tersimpan saat Anda menekan ${tombol}, dan muncul lagi di kunjungan berikutnya.</span>
      </div>
    </div>
    <p x-show="riw.galat" x-cloak class="mt-2 text-xs font-medium text-red-700" x-text="riw.galat"></p>
  </div>`;
}

// ---- Persetujuan SATUSEHAT -------------------------------------------------
// Kalimat centangnya diambil apa adanya dari SOP Kemenkes. Tidak tampil untuk
// akun yang tidak disambungkan ke SATUSEHAT.
window.persetujuanSatusehat = (patientId) => ({
  boleh: false, catatan: null, galat: '', sibuk: false, centang: false, oleh: 'pasien',
  async muat() {
    const r = await window.__store.muatPersetujuanSatusehat(patientId);
    this.boleh = r.boleh; this.catatan = r.catatan || null; this.galat = r.error || '';
  },
  get berlaku() { return !!this.catatan && this.catatan.agreed; },
  tanggal() { return this.catatan ? new Date(this.catatan.created_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }) : ''; },
  async catat(setuju) {
    if (this.sibuk || (setuju && !this.centang)) return;
    if (!setuju && !confirm('Catat bahwa pasien menarik persetujuan SATUSEHAT?')) return;
    this.sibuk = true; this.galat = '';
    const r = await window.__store.catatPersetujuanSatusehat(patientId, setuju, setuju ? this.oleh : this.catatan.signed_by);
    this.sibuk = false;
    if (r.error) this.galat = r.error;
    else { this.catatan = r.catatan; this.centang = false; }
  },
});

function persetujuanCard(patientId) {
  return `
  <div x-data="persetujuanSatusehat('${patientId}')" x-init="muat()" x-show="boleh" x-cloak data-persetujuan class="bg-white border border-slate-100 rounded-3xl p-4 mb-6">
    <h3 class="text-sm font-bold text-gray-800">Persetujuan SATUSEHAT</h3>
    <div x-show="berlaku" class="mt-1 flex flex-wrap items-center justify-between gap-2">
      <p class="text-xs text-green-700"><span class="font-semibold">Sudah disetujui</span> <span x-text="(catatan?.signed_by === 'wali' ? 'wali pasien' : 'pasien') + ', ' + tanggal() + '. Disaksikan ' + (catatan?.witness_name || '-') + '.'"></span></p>
      <button type="button" @click="catat(false)" :disabled="sibuk" class="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-600 bg-white border border-gray-200 hover:bg-gray-50 disabled:opacity-50">Pasien menarik persetujuan</button>
    </div>
    <div x-show="!berlaku && !(galat && !catatan && !centang)" class="mt-1">
      <p x-show="catatan" class="text-xs text-amber-800 mb-2" x-text="'Persetujuan ditarik pada ' + tanggal() + '.'"></p>
      <label class="flex items-start gap-2 text-[13px] text-gray-700 cursor-pointer">
        <input type="checkbox" x-model="centang" class="mt-0.5 w-4 h-4 accent-teal-600">
        <span>Saya menjamin bahwa pasien sudah membaca dan menandatangani form consent pembukaan data dari SATUSEHAT</span>
      </label>
      <div class="mt-2 flex flex-wrap items-center gap-3 text-xs text-gray-600">
        <span>Ditandatangani oleh</span>
        <label class="flex items-center gap-1.5"><input type="radio" value="pasien" x-model="oleh" class="accent-teal-600"> Pasien</label>
        <label class="flex items-center gap-1.5"><input type="radio" value="wali" x-model="oleh" class="accent-teal-600"> Wali</label>
        <button type="button" @click="catat(true)" :disabled="sibuk || !centang" class="px-4 py-2 rounded-lg text-xs font-medium text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-50" x-text="sibuk ? 'Menyimpan...' : 'Simpan Persetujuan'"></button>
      </div>
    </div>
    <p x-show="galat" class="mt-2 text-xs font-medium text-red-700" x-text="galat"></p>
  </div>`;
}

// ---- Kirim rekam medis ke SATUSEHAT -----------------------------------------
// Dicampurkan ke x-data tiap kartu rekam medis. Statusnya dimuat sekali per
// pasien, dipakai bersama oleh semua kartunya.
let kirimanPasien = null;
window.kirimSatusehat = (recordId, doctorId) => ({
  ssBoleh: false, ssKiriman: null, ssCek: null, ssAkun: '', ssSibuk: '', ssGalat: '',
  async ssMuat() {
    const r = await kirimanPasien;
    if (!r) return;
    this.ssBoleh = r.dokter.includes(doctorId);
    this.ssKiriman = r.kiriman[recordId] || null;
  },
  // Metode, bukan getter: objek ini disebar (...) ke x-data dan getter akan beku.
  ssTerkirim() { return !!this.ssKiriman && this.ssKiriman.status === 'terkirim'; },
  ssWaktu() { return this.ssTerkirim() ? new Date(this.ssKiriman.sent_at).toLocaleString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''; },
  async ssJalan(aksi) {
    if (this.ssSibuk) return;
    this.ssSibuk = aksi; this.ssGalat = '';
    const r = await window.__store.satusehatRekam(recordId, aksi, this.ssAkun);
    this.ssSibuk = '';
    if (!r || r.error) { this.ssGalat = (r && r.error) || 'Gagal menghubungi server.'; return; }
    if (r.terkirim) { this.ssKiriman = r.kiriman; this.ssCek = null; } else { this.ssCek = r; this.ssAkun = r.dipilih || ''; }
  },
});

function kirimSatusehatBlok() {
  return `
  <div x-show="ssBoleh" x-cloak data-kirim-satusehat class="mt-4 pt-4 border-t border-gray-100">
    <h4 class="font-semibold text-gray-700 mb-2 text-sm">SATUSEHAT</h4>
    <div x-show="ssTerkirim()">
      <p class="text-xs text-green-700"><span class="font-semibold">Sudah terkirim</span> <span x-text="ssWaktu()"></span></p>
      <p class="text-[11px] text-gray-500 mt-0.5 break-all" x-text="'Nomor kunjungan: ' + (ssKiriman?.encounter_id || '-')"></p>
      <p class="text-[11px] text-gray-500 mt-0.5">Perubahan rekam medis sesudah ini tidak ikut terkirim.</p>
    </div>
    <div x-show="!ssTerkirim()">
      <p x-show="ssKiriman?.status === 'gagal' && !ssGalat" class="text-xs text-red-700 mb-2" x-text="'Pengiriman terakhir gagal: ' + (ssKiriman?.error || '')"></p>
      <button x-show="!ssCek" type="button" @click="ssJalan('periksa')" :disabled="!!ssSibuk" class="px-3 py-1.5 rounded-lg text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 transition disabled:opacity-50" x-text="ssSibuk ? 'Memeriksa...' : 'Kirim ke SATUSEHAT'"></button>
      <template x-if="ssCek">
        <div class="bg-white border border-gray-200 rounded-xl p-3 text-xs text-gray-700">
          <p class="font-semibold text-gray-800 mb-1.5">Periksa dulu sebelum dikirim</p>
          <fieldset x-show="ssCek.pilihan?.length" class="mb-2 p-2 rounded-lg bg-slate-50">
            <legend class="font-semibold text-gray-700">Dilayani atas nama</legend>
            <template x-for="p in (ssCek.pilihan || [])" :key="p.nilai">
              <label class="flex items-center gap-2 py-0.5 cursor-pointer"><input type="radio" :value="p.nilai" x-model="ssAkun" @change="ssJalan('periksa')" :disabled="!!ssSibuk" class="accent-teal-600"><span x-text="p.nama"></span></label>
            </template>
          </fieldset>
          <dl class="grid grid-cols-[5.5rem_1fr] gap-x-2 gap-y-1">
            <dt class="text-gray-500">Pasien</dt><dd x-text="ssCek.isi.pasien"></dd>
            <dt class="text-gray-500">Dokter</dt><dd x-text="ssCek.isi.dokter"></dd>
            <dt class="text-gray-500">Kunjungan</dt><dd x-text="ssCek.isi.tanggal + ', ' + (ssCek.isi.tempat || '-')"></dd>
            <dt class="text-gray-500">Diagnosis</dt><dd x-text="ssCek.isi.diagnosis.join('; ') || '-'"></dd>
            <dt class="text-gray-500">Obat</dt><dd x-text="ssCek.isi.obat.join('; ') || 'tidak ada yang dikirim'"></dd>
            <dt x-show="ssCek.isi.vaksin?.length" class="text-gray-500">Vaksin</dt><dd x-show="ssCek.isi.vaksin?.length" x-text="(ssCek.isi.vaksin || []).join('; ')"></dd>
          </dl>
          <div x-show="ssCek.kurang.length" class="mt-2 p-2 rounded-lg bg-red-50 text-red-700">
            <p class="font-semibold">Belum bisa dikirim</p>
            <ul class="list-disc pl-4"><template x-for="t in ssCek.kurang" :key="t"><li x-text="t"></li></template></ul>
          </div>
          <div x-show="ssCek.catatan.length" class="mt-2 p-2 rounded-lg bg-amber-50 text-amber-800">
            <ul class="list-disc pl-4"><template x-for="t in ssCek.catatan" :key="t"><li x-text="t"></li></template></ul>
            <a x-show="window.__store.bolehSimpanKfa() && ssCek.catatan.some(t => t.includes('KFA'))" href="#/admin/satusehat" class="inline-block mt-1 font-semibold underline">Cari kode KFA-nya di Kesiapan SATUSEHAT</a>
          </div>
          <p x-show="!ssCek.kurang.length && !ssCek.aktif" class="mt-2 p-2 rounded-lg bg-slate-100 text-slate-700">Datanya sudah lengkap, tetapi pengiriman data asli belum diaktifkan. Belum ada yang dikirim.</p>
          <div class="mt-3 flex flex-wrap gap-2">
            <button x-show="!ssCek.kurang.length && ssCek.aktif" type="button" @click="ssJalan('kirim')" :disabled="!!ssSibuk" class="px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-50" x-text="ssSibuk === 'kirim' ? 'Mengirim...' : 'Sudah benar, kirim'"></button>
            <button x-show="ssCek.kurang.length" type="button" @click="ssJalan('periksa')" :disabled="!!ssSibuk" class="px-3 py-1.5 rounded-lg text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 disabled:opacity-50" x-text="ssSibuk ? 'Memeriksa...' : 'Periksa lagi'"></button>
            <button type="button" @click="ssCek = null; ssGalat = ''" :disabled="!!ssSibuk" class="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-600 border border-gray-200 hover:bg-gray-50 disabled:opacity-50">Tutup</button>
          </div>
        </div>
      </template>
      <p x-show="ssGalat" class="mt-2 text-xs font-medium text-red-700" x-text="ssGalat"></p>
    </div>
  </div>`;
}

// Secondary diagnoses are stored in the single existing `diagnosis_secondary`
// text column joined by '; ' — so multiple entries need NO database migration.
// Parse the stored text back into an array (handles legacy single values too).
function parseSecondaries(text) {
  return String(text || '').split(/;\s*|\n/).map(s => s.trim()).filter(Boolean);
}
if (typeof window !== 'undefined') window.__parseSecondaries = parseSecondaries;

// Pencarian ICD-10 dan "Tambahkan ke Daftar Klinik", dipakai kunjungan baru,
// edit rekam medis, dan e-resep. which: 1 = diagnosis utama, 2 = tambahan.
function icdMethods() {
  return `searchICD(q, which) {
      if (!q || q.length < 2) { if(which===2){this.icdResults2=[];this.icdOpen2=false}else{this.icdResults=[];this.icdOpen=false}; this.icdKosong=''; return; }
      const s = q.toLowerCase();
      const results = (window.__icd10||[]).filter(d => d.code.toLowerCase().includes(s) || d.name.toLowerCase().includes(s) || d.name_id.toLowerCase().includes(s)).slice(0, 8);
      // Daftar bawaan bukan ICD-10 utuh, jadi tidak ketemu adalah keadaan yang
      // WAJAR dan harus punya jalan keluar — bukan jalan buntu yang memaksa
      // dokter mengetik diagnosis tanpa kode.
      this.icdKosong = results.length ? '' : q.trim();
      if(which===2){this.icdResults2=results;this.icdOpen2=true}else{this.icdResults=results;this.icdOpen=true};
    },
    icdKosong: '', icdKodeBaru: '', icdNamaBaru: '', icdGalat: '', icdSibuk: false,
    siapkanIcdBaru() {
      // Yang diketik dokter bisa berupa kode ('G40.9') atau nama ('Epilepsi').
      // Dibedakan supaya kotak isiannya sudah terisi sebagian, bukan kosong
      // lagi setelah ia baru saja mengetik.
      const t = (this.icdKosong || '').trim();
      if (/^[A-Za-z][0-9]{2}(\.[0-9]{1,2})?$/.test(t)) { this.icdKodeBaru = t.toUpperCase(); this.icdNamaBaru = ''; }
      else { this.icdKodeBaru = ''; this.icdNamaBaru = t; }
      this.icdGalat = '';
    },
    async simpanIcdBaru(which) {
      if (this.icdSibuk) return;
      this.icdSibuk = true; this.icdGalat = '';
      const r = await window.__store.addCustomIcd(this.icdKodeBaru, this.icdNamaBaru);
      this.icdSibuk = false;
      if (r && r.error) { this.icdGalat = r.error; return; }
      window.__icd10 = window.__store.icdAll(window.__icd10);
      this.icdKosong = ''; this.icdKodeBaru = ''; this.icdNamaBaru = '';
      this.selectICD(r.item, which || 1);
      window.__showToast && window.__showToast('Kode ditambahkan', r.item.code + ' kini tersedia untuk seluruh klinik.');
    },
    selectICD(item, which) {
      const val = item.code + ' - ' + item.name_id;
      if(which===2){ if(!this.secondaries.includes(val)) this.secondaries.push(val); this.icdSearch2=''; this.icdResults2=[]; this.icdOpen2=false; }
      else {
        this.form.diagnosis=val; this.icdSearch=val; this.icdOpen=false;
        // Kodenya disimpan TERPISAH, bukan cuma menempel di depan teksnya.
        // Kode yang hanya ada sebagai awalan teks akan hilang begitu ada yang
        // menyunting kalimatnya, dan tidak pernah ada sama sekali kalau
        // diagnosisnya diketik dengan tangan. SATUSEHAT (resource Condition)
        // dan klaim BPJS sama-sama menuntut kodenya, bukan kalimatnya.
        this.form.diagnosis_code = item.code;
      }
    },
    // Diagnosis yang diketik tangan tidak punya kode. Dibiarkan kosong, BUKAN
    // ditebak dari kalimatnya — tebakan kode diagnosis yang salah lebih
    // berbahaya daripada kode yang kosong, karena yang kosong kelihatan.
    ketikDiagnosis() {
      const p = window.__store.pisahDiagnosis(this.form.diagnosis);
      this.form.diagnosis_code = p.code;
    },`;
}

// x-data methods shared by the new & edit EMR forms. Expects `secondaries` (array),
// `icdSearch2`, `icdResults2`, `icdOpen2`, and `selectICD` to exist on the scope.
function secondaryDxMethods() {
  return `addSecondary() { const v=(this.icdSearch2||'').trim(); if(!v) return; if(!this.secondaries.includes(v)) this.secondaries.push(v); this.icdSearch2=''; this.icdResults2=[]; this.icdOpen2=false; },
    removeSecondary(i) { this.secondaries.splice(i,1); },`;
}

// Isi daftar saran bila kodenya tidak ketemu: kode baru untuk daftar klinik.
function icdBaruBox(which) {
  return `<!-- Tidak ketemu bukan jalan buntu. Daftar bawaan
             bukan ICD-10 utuh, jadi kode yang hilang ditambahkan
             di sini juga — sekali, lalu tersedia untuk seluruh
             klinik. -->
        <template x-if="icdKosong">
          <div class="p-3 border-t border-slate-100 bg-slate-50">
            <p class="text-[11.5px] text-slate-600">Tidak ada kode yang cocok dengan <b x-text="icdKosong"></b>.</p>
            <div class="grid grid-cols-[110px_1fr] gap-2 mt-2">
              <input type="text" x-model="icdKodeBaru" @focus="!icdKodeBaru && !icdNamaBaru && siapkanIcdBaru()" placeholder="G40.9"
                class="px-2 py-1.5 border border-slate-200 rounded-lg text-[12.5px] font-mono uppercase">
              <input type="text" x-model="icdNamaBaru" @focus="!icdKodeBaru && !icdNamaBaru && siapkanIcdBaru()" placeholder="Nama diagnosis"
                class="px-2 py-1.5 border border-slate-200 rounded-lg text-[12.5px]">
            </div>
            <p x-show="icdGalat" x-cloak class="mt-1.5 text-[11px] text-red-700" x-text="icdGalat"></p>
            <button type="button" @mousedown.prevent="simpanIcdBaru(${which})" :disabled="icdSibuk"
              class="mt-2 w-full px-3 py-1.5 rounded-lg text-[12px] font-semibold text-white ${which === 2 ? 'bg-blue-600 hover:bg-blue-700' : 'bg-teal-600 hover:bg-teal-700'} disabled:opacity-50">Tambahkan ke Daftar Klinik</button>
            <p class="mt-1 text-[10.5px] text-slate-400">Periksa dulu kodenya dengan buku ICD-10 bila akan dipakai untuk klaim.</p>
          </div>
        </template>`;
}

// The secondary-diagnosis UI: search + "Tambah" button + a removable chip list.
function secondaryDxCard() {
  return `<label class="block text-xs text-gray-500 mt-3 mb-1">Diagnosis Lain / Sekunder (ICD-10) <span class="text-gray-500">boleh lebih dari satu</span></label>
    <div class="relative" @click.away="icdOpen2=false">
      <div class="flex gap-2">
        <input type="text" x-model="icdSearch2" @input="searchICD(icdSearch2,2)" @focus="searchICD(icdSearch2,2)" @keydown.enter.prevent="addSecondary()" class="flex-1 min-w-0 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="Cari ICD-10 lalu pilih, atau ketik lalu Tambah...">
        <button type="button" @click="addSecondary()" class="px-3 py-2 rounded-lg text-sm font-medium text-white bg-blue-500 hover:bg-blue-600 whitespace-nowrap flex-shrink-0">+ Tambah</button>
      </div>
      <div x-show="icdOpen2" x-cloak class="absolute z-20 w-full mt-1 bg-white border border-gray-200 rounded-xl shadow-lg max-h-56 overflow-y-auto">
        <template x-for="item in icdResults2" :key="item.code">
          <button type="button" @mousedown.prevent="selectICD(item,2)" class="w-full text-left px-3 py-2.5 hover:bg-teal-50 transition border-b border-gray-50">
            <div class="flex items-center gap-2"><span class="px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 text-xs font-mono font-bold flex-shrink-0" x-text="item.code"></span><span class="text-sm text-gray-800" x-text="item.name_id"></span></div>
          </button>
        </template>

        ${icdBaruBox(2)}
      </div>
    </div>
    <div class="mt-2 space-y-1.5">
      <template x-for="(s, i) in secondaries" :key="i">
        <div class="px-3 py-2 rounded-lg bg-blue-50 border border-blue-200 text-sm text-blue-800 flex items-center gap-2">
          <span x-text="s"></span>
          <button type="button" @click="removeSecondary(i)" class="ml-auto text-blue-400 hover:text-blue-700 flex-shrink-0"><svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg></button>
        </div>
      </template>
    </div>`;
}

// Kartu di Kirim E-Resep: diagnosis tambahan langsung ditulis ke rekam medis
// kunjungannya, supaya dokter tidak perlu keluar dari resep yang sedang diisi.
// Data awalnya lewat window, bukan ditulis ke x-data, supaya tanda kutip aman.
function rxDiagnosisCard(record) {
  window.__icd10 = store.icdAll(ICD10);
  window.__rxDx = record.diagnosis_secondary || '';
  return `
        <div data-diagnosis-tambahan class="bg-white border border-slate-100 rounded-3xl p-4 mb-4" x-data="{
    secondaries: window.__parseSecondaries(window.__rxDx), dxTersimpan: window.__parseSecondaries(window.__rxDx).join('; '),
    dxSibuk: false, dxGalat: '', dxPesan: '',
    icdSearch2: '', icdResults2: [], icdOpen2: false,
    ${icdMethods()}
    ${secondaryDxMethods()}
    async simpanDx() {
      if (this.dxSibuk || this.secondaries.join('; ') === this.dxTersimpan) return;
      this.dxSibuk = true; this.dxGalat = ''; this.dxPesan = '';
      // Diulang bila daftarnya berubah lagi selagi menunggu server.
      while (this.secondaries.join('; ') !== this.dxTersimpan) {
        const teks = this.secondaries.join('; ');
        const r = await window.__store.saveSecondaryDiagnoses('${record.id}', teks);
        if (r.error) {
          this.dxGalat = r.error;
          this.secondaries = window.__parseSecondaries(this.dxTersimpan);
          break;
        }
        this.dxTersimpan = teks; this.dxPesan = 'Tersimpan ke rekam medis.';
      }
      this.dxSibuk = false;
    }
  }" x-init="$watch('secondaries', () => simpanDx())">
          <h4 class="font-semibold text-gray-800">Tambah Diagnosis</h4>
          <p class="text-xs text-gray-500 mt-0.5">Langsung tersimpan ke rekam medis kunjungan ini.</p>
          ${secondaryDxCard()}
          <p class="mt-2 text-xs text-gray-500" x-show="dxSibuk" x-cloak>Menyimpan...</p>
          <p class="mt-2 text-xs text-gray-600" x-show="!dxSibuk && dxPesan" x-cloak x-text="dxPesan"></p>
          <p class="mt-2 text-xs font-medium text-red-700" x-show="dxGalat" x-cloak x-text="dxGalat"></p>
        </div>`;
}

// Shared "Riwayat Rekam Medis" reference panel — a dropdown to pick an old
// visit plus a read-only summary, used on the Kunjungan Baru page so the
// doctor can check prior records without leaving the form. All values render
// via x-text (Alpine-escaped), so free text in old notes can't break anything.
function oldRecordsPanelInner() {
  return `
    <select x-model="selectedOldId" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50 mb-3">
      <option value="">— Pilih kunjungan lama —</option>
      <template x-for="r in oldRecords" :key="r.id">
        <option :value="r.id" x-text="fmtOldDate(r.visit_date) + ' — ' + (r.diagnosis || 'tanpa diagnosis')"></option>
      </template>
    </select>
    <p x-show="oldRecords.length===0" class="text-xs text-gray-400">Belum ada riwayat kunjungan sebelumnya.</p>
    <template x-if="selectedOld">
      <div class="space-y-2.5 text-sm border-t border-gray-100 pt-3">
        <div><p class="text-xs text-gray-400 font-medium">Diagnosis</p><p class="text-gray-800" x-text="selectedOld.diagnosis || '-'"></p><p x-show="selectedOld.diagnosis_secondary" class="text-xs text-gray-500 mt-0.5" x-text="'Sekunder: ' + selectedOld.diagnosis_secondary"></p></div>
        <div x-show="selectedOld.anamnesis"><p class="text-xs text-gray-400 font-medium">Anamnesis</p><p class="text-gray-700 whitespace-pre-line" x-text="selectedOld.anamnesis"></p></div>
        <div x-show="selectedOld.examination"><p class="text-xs text-gray-400 font-medium">Pemeriksaan Fisik</p><p class="text-gray-700 whitespace-pre-line" x-text="selectedOld.examination"></p></div>
        <div x-show="Object.values(selectedOld.vital_signs||{}).some(v=>v)">
          <p class="text-xs text-gray-400 font-medium mb-1">Vital Signs</p>
          <div class="flex flex-wrap gap-1.5">
            <template x-for="(v,k) in selectedOld.vital_signs" :key="k"><span x-show="v" class="px-1.5 py-0.5 rounded bg-gray-50 border border-gray-200 text-xs text-gray-600" x-text="k.toUpperCase()+': '+v"></span></template>
          </div>
        </div>
        <div x-show="selectedOld.therapy"><p class="text-xs text-gray-400 font-medium">Terapi Non-Farmakologis</p><p class="text-gray-700 whitespace-pre-line" x-text="selectedOld.therapy"></p></div>
        <div x-show="(selectedOld.prescriptions || []).length > 0">
          <p class="text-xs text-gray-400 font-medium mb-1">Terapi Farmakologis (E-Resep)</p>
          <template x-for="rx in (selectedOld.prescriptions || [])" :key="rx.rx_number">
            <div class="bg-gray-50 border border-gray-200 rounded-lg p-2 mb-1.5">
              <p class="text-xs font-medium text-gray-700" x-text="(rx.rx_number || '(tanpa nomor)') + (rx.pharmacy_name ? ' — ' + rx.pharmacy_name : '') + ' · ' + rx.status_label"></p>
              <template x-for="(i, idx) in rx.items" :key="idx">
                <p class="text-xs text-gray-600 mt-0.5 whitespace-pre-line" x-text="'• ' + (i.is_compound ? (i.display_name + ' (Racikan): ' + i.compound_details) : (i.drug_name + ' ' + i.dosage)) + ' — ' + i.frequency + ' ' + i.time + ' (' + i.quantity + ' ' + i.unit + ')'"></p>
              </template>
            </div>
          </template>
        </div>
        <div x-show="selectedOld.follow_up_date"><p class="text-xs text-gray-400 font-medium">Kontrol Berikutnya</p><p class="text-gray-700" x-text="fmtOldDate(selectedOld.follow_up_date) + (selectedOld.follow_up_notes ? ' — '+selectedOld.follow_up_notes : '')"></p></div>
        <div x-show="selectedOld.notes"><p class="text-xs text-gray-400 font-medium">Catatan</p><p class="text-gray-700 whitespace-pre-line" x-text="selectedOld.notes"></p></div>
      </div>
    </template>`;
}

// ---- Tanggung jawab dokter di dashboard -------------------------------------
// Kewajiban RM dan kunjungan yang belum dikirim ke SATUSEHAT, keduanya hanya
// milik dokter yang membuka. Kotak SATUSEHAT hanya untuk dokter yang disambungkan.
window.tanggungJawab = (docId) => ({
  hutang: window.__store.rmDebtsForDoctor(docId), siap: false,
  ss: { boleh: false, daftar: [], terlambat: 0, error: '' },
  async muat() {
    const s = window.__store;
    await s.muatAwal;
    await Promise.all([s.loadRmHapus(), s.loadSurat(), s.loadKedatangan()]);
    this.hutang = s.rmDebtsForDoctor(docId);
    this.siap = true;
    this.ss = await s.satusehatTanggungan(docId);
  },
  jumlah(k) { return this.hutang.filter(h => h.kind === k).length; },
  rincian() { return ['rx', 'skd', 'datang'].filter(k => this.jumlah(k)).map(k => this.jumlah(k) + ' ' + window.__rmJenis[k].toLowerCase()).join(' · '); },
  tgl(d) { return window.__tanggalHari(d); },
  siapKirim() { return this.ss.daftar.filter(d => !d.kurang.length).length; },
});

function tanggungJawabBlok(doc) {
  window.__tanggalHari = tanggalHari;
  return `
        <section data-tanggung-jawab x-data="tanggungJawab('${doc?.id || ''}')" x-init="muat()" class="grid gap-6 mb-6" :class="ss.boleh && 'lg:grid-cols-2'">
          <div data-dash-rm class="bg-white border border-slate-100 rounded-3xl min-w-0">
            <div class="p-4 border-b border-gray-100 flex justify-between items-start gap-3">
              <div class="min-w-0"><h3 class="font-semibold text-gray-800">Kewajiban RM <span x-show="hutang.length" x-cloak class="ml-1 px-2 py-0.5 rounded-full bg-[#ff5436] text-white text-xs font-bold" x-text="hutang.length"></span></h3>
                <p x-show="hutang.length" x-cloak class="text-xs text-gray-500 mt-0.5" x-text="'Pasien Anda yang belum ada rekam medisnya: ' + rincian()"></p></div>
              <a href="#/doctor/rm-debt" class="text-xs text-teal-600 hover:text-teal-700 shrink-0">Lihat Semua</a>
            </div>
            <p x-show="!hutang.length" x-cloak class="p-4 text-sm text-center" :class="siap ? 'text-green-700 font-semibold' : 'text-gray-400'" x-text="siap ? 'Semua pasien Anda sudah ada rekam medisnya.' : 'Memuat...'"></p>
            <div class="divide-y divide-gray-50">
              <template x-for="h in hutang.slice(0, 5)" :key="h.kind + ':' + h.id">
                <div class="p-4 flex items-center justify-between gap-3">
                  <div class="min-w-0"><p class="font-medium text-gray-800 text-sm truncate" x-text="h.patient_name"></p><p class="text-xs text-gray-500 truncate" x-text="tgl(h.date) + ' · ' + h.label"></p></div>
                  <a :href="'#/doctor/emr/' + h.patient_id + '/new/' + h.kind + '/' + h.id" class="px-3 py-1.5 rounded-lg text-xs font-medium text-white whitespace-nowrap shrink-0" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)">Isi RM</a>
                </div>
              </template>
            </div>
          </div>
          <div data-dash-satusehat x-show="ss.boleh" x-cloak class="bg-white border border-slate-100 rounded-3xl min-w-0">
            <div class="p-4 border-b border-gray-100 flex justify-between items-start gap-3">
              <div class="min-w-0"><h3 class="font-semibold text-gray-800">Belum dikirim ke SATUSEHAT <span x-show="ss.daftar.length" class="ml-1 px-2 py-0.5 rounded-full bg-[#ff5436] text-white text-xs font-bold" x-text="ss.daftar.length"></span></h3>
                <p x-show="ss.daftar.length" class="text-xs text-gray-500 mt-0.5" x-text="'30 hari terakhir: ' + siapKirim() + ' siap diperiksa dan dikirim, ' + (ss.daftar.length - siapKirim()) + ' perlu dilengkapi'"></p></div>
              <a href="#/doctor/satusehat-vaksin" class="text-xs text-teal-600 hover:text-teal-700 shrink-0">Vaksinasi</a>
            </div>
            <p x-show="ss.error" class="p-4 text-xs font-medium text-red-700" x-text="ss.error"></p>
            <p x-show="!ss.error && !ss.daftar.length" class="p-4 text-sm text-center text-green-700 font-semibold">Tidak ada kunjungan klinik yang tertinggal.</p>
            <div class="divide-y divide-gray-50" x-data="{ semua: false }">
              <template x-for="d in (semua ? ss.daftar : ss.daftar.slice(0, 5))" :key="d.id">
                <a :href="'#/doctor/emr/' + d.patient_id" class="p-4 flex items-center justify-between gap-3 hover:bg-gray-50 transition">
                  <span class="min-w-0"><span class="block font-medium text-gray-800 text-sm truncate" x-text="d.pasien"></span><span class="block text-xs text-gray-500 truncate" x-text="tgl(d.visit_date) + (d.diagnosis ? ' · ' + d.diagnosis : '')"></span>
                    <span class="flex flex-wrap gap-1 mt-1">
                      <span x-show="d.gagal" class="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-red-50 text-red-700">Pengiriman gagal</span>
                      <span x-show="!d.kurang.length && !d.gagal" class="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-green-50 text-green-700">Siap diperiksa</span>
                      <template x-for="t in d.kurang" :key="t"><span class="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-amber-50 text-amber-800" x-text="'Belum ada: ' + t"></span></template>
                    </span></span>
                  <span class="ms text-[20px] text-slate-300 shrink-0">chevron_right</span>
                </a>
              </template>
              <button type="button" x-show="ss.daftar.length > 5" @click="semua = !semua" class="w-full p-3 text-xs font-semibold text-teal-700" x-text="semua ? 'Tampilkan 5 saja' : 'Tampilkan semua (' + ss.daftar.length + ')'"></button>
            </div>
            <p x-show="ss.terlambat" class="px-4 py-3 border-t border-gray-100 text-xs text-gray-500" x-text="ss.terlambat + ' kunjungan lain tidak bisa dikirim karena rekam medisnya ditulis di hari yang berbeda. Isi rekam medis di hari yang sama supaya bisa terkirim.'"></p>
          </div>
        </section>`;
}

// PR dokter: foto resep yang belum dicocokkan dan resep yang belum punya rekam
// medis. Disebut di dashboard dan Kewajiban RM supaya tidak perlu diingat.
window.__prResep = (docId, denganResep) => ({
  foto: window.__antreanFoto.jumlah(), lab: window.__antreanFoto.jumlah('lab'), resep: 0,
  async muat() {
    try { this.foto = (await window.__antreanFoto.daftar()).length; } catch (e) { this.foto = 0; }
    this.lab = window.__antreanFoto.jumlah('lab');
    this.hitungResep();
    await window.__store.muatAwal;
    this.hitungResep();
  },
  hitungResep() { this.resep = denganResep ? window.__store.rmDebtsForDoctor(docId).filter(h => h.kind === 'rx').length : 0; },
});

function prResepBlok(doc, denganResep) {
  return `
        <div data-pr-resep x-data="window.__prResep('${doc?.id || ''}', ${!!denganResep})" x-init="muat(); window.__antreanFoto.sinkron()" @antrean-foto.window="muat()" x-show="foto + lab + resep > 0" x-cloak class="mb-6 px-4 py-3 rounded-2xl bg-amber-50 border-2 border-amber-200">
          <p class="text-sm font-bold text-amber-900">PR Anda: rekam medis yang belum diisi</p>
          <div x-show="foto" class="mt-2 flex items-center justify-between gap-3">
            <p class="text-sm text-amber-900"><b x-text="foto"></b> foto resep belum dicocokkan dengan pasien</p>
            <a href="#/doctor/resep-cepat" class="px-3 py-2 rounded-lg text-xs font-semibold text-white bg-teal-600 shrink-0">Cocokkan</a>
          </div>
          <div x-show="lab" class="mt-2 flex items-center justify-between gap-3">
            <p class="text-sm text-amber-900"><b x-text="lab"></b> foto hasil lab belum disimpan ke pasiennya</p>
            <a href="#/doctor/lab-cepat" class="px-3 py-2 rounded-lg text-xs font-semibold text-white bg-teal-600 shrink-0">Cocokkan</a>
          </div>
          <div x-show="resep" class="mt-2 flex items-center justify-between gap-3">
            <p class="text-sm text-amber-900"><b x-text="resep"></b> resep belum digabung ke rekam medis</p>
            <a href="#/doctor/rm-debt" class="px-3 py-2 rounded-lg text-xs font-semibold text-white bg-teal-600 shrink-0">Isi RM</a>
          </div>
        </div>`;
}

export function doctorDashboard() {
  const doc = getDoctor();
  const user = JSON.parse(sessionStorage.getItem('medconnect_user'));
  const today = todayLocal();
  const kunjungan = store.kunjunganHariIni({ doctorId: doc?.id });
  const prescriptions = store.getPrescriptionsByDoctor(doc?.id);
  const waiting = kunjungan.filter(k => k.status === 'menunggu').length;
  const completed = kunjungan.filter(k => k.status === 'selesai').length;
  const upcoming = store.data.appointments.filter(a => a.doctor_id === doc?.id && a.date > today && a.status === 'scheduled').slice(0, 5);

  // Halaman ini digambar dari cache; datanya disegarkan sesudah tampil, dan
  // digambar ulang hanya kalau memang ada yang berubah.
  const sidik = () => JSON.stringify(store.kunjunganHariIni({ doctorId: doc?.id }).map(k => [k, (store.getPatient(k.patient_id) || {}).full_name]));
  window.__segarkanDashboard = async () => {
    const semula = sidik();
    await store.muatKunjunganHariIni();
    if (sidik() !== semula && window.location.hash.startsWith('#/doctor/dashboard')) window.__rerender();
  };

  return `
  <div x-data="{ sideOpen: window.innerWidth > 1024 }" x-init="window.__segarkanDashboard()" class="min-h-screen bg-wash">
    ${doctorSidebar('dashboard')}
    <div class="transition-all duration-300" :class="sideOpen ? 'lg:ml-64' : 'ml-0'">
      ${doctorHeader(doc)}
      <main class="p-4 lg:p-6 max-w-7xl mx-auto">
        <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-2xl font-bold text-gray-800">Selamat Datang, ${doc?.full_name || 'Dokter'}</h2>
            <p class="text-gray-500 text-sm">${new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
          </div>
          ${tombolResepCepat('#/doctor/resep-cepat')}
        </div>
        ${kartuDraf({ kelas: 'mb-6' })}
        ${prResepBlok(doc, true)}
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <div class="bg-white rounded-xl p-4 border border-slate-100 shadow-sm hover:shadow-md transition"><div class="flex items-center gap-3"><div class="w-10 h-10 rounded-lg bg-brand flex items-center justify-center"><span class="ms text-[22px] text-white">groups</span></div><div><p class="text-2xl font-bold text-ink">${kunjungan.length}</p><p class="text-xs text-faint">Pasien Hari Ini</p></div></div></div>
          <div class="bg-white rounded-xl p-4 border border-slate-100 shadow-sm hover:shadow-md transition"><div class="flex items-center gap-3"><div class="w-10 h-10 rounded-lg flex items-center justify-center" style="background:#e0a112"><span class="ms text-[22px] text-white">schedule</span></div><div><p class="text-2xl font-bold text-ink">${waiting}</p><p class="text-xs text-faint">Antrean Aktif</p></div></div></div>
          <div class="bg-white rounded-xl p-4 border border-slate-100 shadow-sm hover:shadow-md transition"><div class="flex items-center gap-3"><div class="w-10 h-10 rounded-lg flex items-center justify-center" style="background:#1f9d63"><span class="ms text-[22px] text-white">task_alt</span></div><div><p class="text-2xl font-bold text-ink">${completed}</p><p class="text-xs text-faint">Selesai Hari Ini</p></div></div></div>
          <div class="bg-white rounded-xl p-4 border border-slate-100 shadow-sm hover:shadow-md transition"><div class="flex items-center gap-3"><div class="w-10 h-10 rounded-lg flex items-center justify-center" style="background:#7b52c4"><span class="ms text-[22px] text-white">prescriptions</span></div><div><p class="text-2xl font-bold text-ink">${prescriptions.length}</p><p class="text-xs text-faint">Resep Terkirim</p></div></div></div>
        </div>
        ${tanggungJawabBlok(doc)}
        <div class="grid lg:grid-cols-2 gap-6">
          <div class="bg-white border border-slate-100 rounded-3xl min-w-0">
            <div class="p-4 border-b border-gray-100 flex justify-between items-center"><h3 class="font-semibold text-gray-800">Kunjungan Pasien Hari Ini</h3><a href="#/doctor/kunjungan" class="text-xs text-teal-600 hover:text-teal-700">Lihat Semua</a></div>
            <div class="divide-y divide-gray-50">
              ${kunjungan.length === 0 ? '<p class="p-4 text-gray-400 text-sm text-center">Belum ada kunjungan hari ini</p>' : kunjungan.map(k => {
                const patient = store.getPatient(k.patient_id);
                const selesai = k.status === 'selesai';
                const st = store.statusKunjungan(k);
                const waToday = k.time_slot && !selesai ? waButton(patient?.phone, waHariIniMsg(patient?.full_name, k.time_slot, k.queue_number), 'WA', { patientId: k.patient_id }) : '';
                return `<div class="p-4 hover:bg-gray-50 transition flex items-center justify-between gap-2">
                  <a href="#/doctor/emr/${k.patient_id}" class="flex items-center gap-3 min-w-0">
                    <div class="w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)">${k.queue_number || '-'}</div>
                    <div class="min-w-0"><p class="font-medium text-gray-800 text-sm truncate">${escHtml(patient?.full_name || 'Pasien')}</p><p class="text-xs text-gray-500 truncate">${escHtml([k.time_slot, k.notes].filter(Boolean).join(' — '))}</p></div>
                  </a>
                  <div class="flex items-center gap-2 shrink-0">
                    <span class="px-2 py-1 rounded-full text-xs font-medium ${st.kelas}">${st.label}</span>
                    ${waToday}
                    ${selesai ? '' : `<a href="#/doctor/emr/${k.patient_id}/new${k.rx_id ? '/rx/' + k.rx_id : ''}" class="px-3 py-1.5 rounded-lg text-xs font-medium text-white whitespace-nowrap" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)">${k.rx_id ? 'Isi RM' : 'Mulai'}</a>`}
                  </div>
                </div>`;
              }).join('')}
            </div>
          </div>
          <div class="bg-white border border-slate-100 rounded-3xl min-w-0">
            <div class="p-4 border-b border-gray-100 flex justify-between items-center"><h3 class="font-semibold text-gray-800">Kontrol Ulang Mendatang</h3><a href="#/doctor/calendar" class="text-xs text-teal-600 hover:text-teal-700">Kalender</a></div>
            <div class="divide-y divide-gray-50">
              ${upcoming.length === 0 ? '<p class="p-4 text-gray-400 text-sm text-center">Tidak ada jadwal mendatang</p>' : upcoming.map(apt => {
                const patient = store.getPatient(apt.patient_id);
                const confirmUrl = window.location.origin + '/#/konfirmasi/' + apt.id;
                const wa = waButton(patient?.phone, waKontrolMsg(patient?.full_name, formatDate(apt.date) + (apt.time_slot ? ' jam ' + apt.time_slot : ''), apt.notes, confirmUrl), 'Ingatkan', { logTable: 'appointments', logId: apt.id, patientId: apt.patient_id });
                return `<div class="p-4 hover:bg-gray-50 transition flex items-center justify-between gap-2">
                  <div class="flex items-center gap-3 min-w-0">
                    <div class="w-10 h-10 rounded-lg bg-blue-50 flex items-center justify-center flex-shrink-0"><span class="text-blue-600 text-xs font-bold text-center leading-tight">${new Date(apt.date).getDate()}<br>${new Date(apt.date).toLocaleDateString('id-ID',{month:'short'})}</span></div>
                    <div class="min-w-0"><p class="font-medium text-gray-800 text-sm truncate">${patient?.full_name || 'N/A'}</p><p class="text-xs text-gray-500 truncate">${apt.notes || 'Kontrol ulang'}${apt.time_slot ? ' • '+apt.time_slot : ''}</p><div class="flex items-center gap-2 flex-wrap mt-0.5">${apptResponseBadge(apt.patient_response, apt.proposed_date)}${waSentBadge(apt.wa_reminder_count, apt.wa_last_sent_at)}</div></div>
                  </div>
                  ${wa || `<span class="text-xs text-gray-300">no HP</span>`}
                </div>`;
              }).join('')}
            </div>
          </div>
        </div>
      </main>
    </div>
  </div>`;
}

export function doctorPatients() {
  const doc = getDoctor();
  // Isinya sudah disaring server: dokter lain hanya menerima pasiennya sendiri
  // (supabase-dokter-batas.sql).
  const patients = store.getPatients();
  const tanda = tandaPasien(doc && doc.id);
  // Editable snapshot keyed by id — the modal looks patients up by id (safe:
  // no free-text embedded in attributes), avoiding the special-char break.
  window.__patientsForEdit = patients.map(p => ({ id: p.id, full_name: p.full_name || '', nik: p.nik || '', bpjs_number: p.bpjs_number || '', birth_date: p.birth_date || '', birth_date_estimated: !!p.birth_date_estimated, gender: p.gender || '', phone: p.phone || '', address: p.address || '', blood_type: p.blood_type || '', allergies: p.allergies || '', family_name: p.family_name || '', family_phone: p.family_phone || '', family_relation: p.family_relation || '' }));
  return `
  <div x-data="{ sideOpen: window.innerWidth > 1024, search: '', showNewForm: false,
    kelompok: '',
    newPatient: { full_name:'',nik:'',bpjs_number:'',birth_date:'',gender:'',phone:'',address:'',blood_type:'',allergies:'',family_name:'',family_phone:'',family_relation:'',email:'',password:'pasien123' },
    regSaving: false, regMsg: '', regMsgErr: false,
    saran: [], saranOpen: false, regKonfirmasi: false, regKembarId: '',
    cariSaran(buka) {
      this.saran = window.__store.findSimilarPatients({ full_name: this.newPatient.full_name, birth_date: this.newPatient.birth_date, birth_date_estimated: this.newPatient.birth_date_estimated, gender: this.newPatient.gender, phone: this.newPatient.phone, nik: this.newPatient.nik });
      if (buka) this.saranOpen = this.saran.length > 0;
      this.regKonfirmasi = false; this.regKembarId = '';
    },
    async registerPatient() {
      this.regSaving = true; this.regMsg = ''; this.regMsgErr = false;
      const hadEmail = !!(this.newPatient.email && this.newPatient.email.trim());
      try {
        const r = await window.__store.register({ ...this.newPatient, confirmSameName: this.regKonfirmasi });
        if (r && r.error) {
          this.regMsg = r.error; this.regMsgErr = true; this.regSaving = false;
          this.regKembarId = (r.existing && r.existing.id) || '';
          if (r.needConfirm) this.regKonfirmasi = true;
          return;
        }
        window.__showToast && window.__showToast('Pasien tersimpan', hadEmail ? 'Pasien berhasil didaftarkan (tersimpan di cloud).' : 'Pasien didaftarkan tanpa email. Admin bisa menambahkan email nanti untuk login.');
        this.newPatient = { full_name:'',nik:'',bpjs_number:'',birth_date:'',gender:'',phone:'',address:'',blood_type:'',allergies:'',family_name:'',family_phone:'',family_relation:'',email:'',password:'pasien123' };
        this.showNewForm = false; this.regSaving = false; this.saran = []; this.saranOpen = false; this.regKonfirmasi = false; this.regKembarId = '';
        setTimeout(function(){ window.__rerender && window.__rerender(); }, 200);
      } catch (e) {
        this.regMsg = 'Terjadi kesalahan tak terduga: ' + (e && e.message ? e.message : e);
        this.regMsgErr = true; this.regSaving = false;
      }
    },
    editPatient: null, savingEdit: false, editMsg: '',
    startEdit(id) { const p = (window.__patientsForEdit||[]).find(x=>x.id===id); this.editPatient = p ? JSON.parse(JSON.stringify(p)) : null; this.editMsg=''; },
    async saveEdit() {
      if (!this.editPatient || !this.editPatient.full_name.trim()) { this.editMsg='Nama lengkap wajib diisi.'; return; }
      this.savingEdit = true;
      const r = await window.__store.updatePatientProfile(this.editPatient.id, this.editPatient);
      this.savingEdit = false;
      if (r && r.error) { this.editMsg = r.error; return; }
      const g = (window.__patientsForEdit||[]).find(x=>x.id===this.editPatient.id); if (g) Object.assign(g, this.editPatient);
      this.editPatient = null;
      window.__showToast && window.__showToast('Tersimpan', 'Data pasien diperbarui.');
      setTimeout(function(){ window.__rerender && window.__rerender(); }, 150);
    }
  }" class="min-h-screen bg-wash">
    ${doctorSidebar('patients')}
    <div class="transition-all duration-300" :class="sideOpen ? 'lg:ml-64' : 'ml-0'">
      ${doctorHeader(doc)}
      <main class="p-4 lg:p-6 max-w-7xl mx-auto">
        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
          <div>
            <h2 class="text-xl font-bold text-gray-800">Pasien Klinik</h2>
            <p class="text-[12px] text-muted mt-0.5">${patients.length} pasien</p>
          </div>
          <div class="flex gap-2">
            <div class="relative flex-1"><svg class="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg><input type="text" x-model="search" class="w-full pl-9 pr-4 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="Cari nama, NIK, telepon..."></div>
            <button @click="showNewForm = !showNewForm" class="px-4 py-2 rounded-lg text-sm font-medium text-white whitespace-nowrap" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)">+ Pasien Baru</button>
          </div>
        </div>
        <div x-show="showNewForm" x-cloak class="bg-white border border-slate-100 rounded-3xl p-6 mb-6">
          <h3 class="font-semibold text-gray-800 mb-4">Registrasi Pasien Baru</h3>
          <div x-show="regMsg" x-cloak class="mb-3 p-2 rounded-lg text-sm" :class="regMsgErr ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'">
            <span x-text="regMsg"></span>
            <a x-show="regKembarId" x-cloak :href="'#/doctor/emr/' + regKembarId" class="ml-1 font-semibold underline">Buka profil pasien yang sudah ada &rarr;</a>
          </div>
          <form @submit.prevent="registerPatient()">
            <div class="grid grid-cols-2 lg:grid-cols-3 gap-3 mb-4">
              <div class="relative"><label class="block text-xs text-gray-600 mb-1">Nama Lengkap *</label><input type="text" x-model="newPatient.full_name" @input.debounce.250ms="cariSaran(true)" @focus="saranOpen = saran.length > 0" @keydown.escape="saranOpen=false" autocomplete="off" required class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50">${saranPasienDropdown('#/doctor/emr/')}</div>
              <div><label class="block text-xs text-gray-600 mb-1">NIK <span class="text-gray-400">(opsional)</span></label><input type="text" x-model="newPatient.nik" @change="cariSaran(false)" maxlength="16" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
              ${store.kolomBpjsAktif() ? `<div><label class="block text-xs text-gray-600 mb-1">Nomor BPJS</label><input type="text" inputmode="numeric" x-model="newPatient.bpjs_number" maxlength="16" placeholder="13 angka" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>` : ''}
              ${kolomTanggalLahir('newPatient', { ubah: 'cariSaran(false)', opsional: true })}
              <div><label class="block text-xs text-gray-600 mb-1">Jenis Kelamin</label><select x-model="newPatient.gender" @change="cariSaran(false)" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"><option value="">Pilih</option><option>Laki-laki</option><option>Perempuan</option></select></div>
              <div><label class="block text-xs text-gray-600 mb-1">Telepon</label>${denganSapaWa('newPatient', `<input type="tel" x-model="newPatient.phone" @change="cariSaran(false)" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50">`)}</div>
              <div><label class="block text-xs text-gray-600 mb-1">Email <span class="text-gray-400">(opsional)</span></label><input type="email" x-model="newPatient.email" placeholder="Kosongkan jika tanpa login" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
              <div class="col-span-2"><label class="block text-xs text-gray-600 mb-1">Alamat</label><input type="text" x-model="newPatient.address" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
              <div><label class="block text-xs text-gray-600 mb-1">Gol. Darah</label><select x-model="newPatient.blood_type" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"><option value="">-</option><option>A</option><option>B</option><option>AB</option><option>O</option></select></div>
              <div class="col-span-2 lg:col-span-3 pt-2 border-t border-gray-100"><p class="text-xs font-semibold text-gray-600">Kontak Keluarga / Wali <span class="font-normal text-gray-400">— untuk pasien anak, lansia, atau yang tidak memegang HP sendiri</span></p></div>
              <div><label class="block text-xs text-gray-600 mb-1">Nama Keluarga / Wali</label><input type="text" x-model="newPatient.family_name" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
              <div><label class="block text-xs text-gray-600 mb-1">No. HP Keluarga</label><input type="tel" x-model="newPatient.family_phone" placeholder="0812..." class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
              <div><label class="block text-xs text-gray-600 mb-1">Hubungan dengan Pasien</label><select x-model="newPatient.family_relation" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"><option value="">Pilih</option>${(CONFIG.FAMILY_RELATIONS||[]).map(r=>`<option>${r}</option>`).join('')}</select></div>
            </div>
            <div class="flex gap-2"><button type="submit" :disabled="regSaving" class="px-4 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-50" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)"><span x-text="regSaving ? 'Menyimpan...' : (regKonfirmasi ? 'Tetap simpan sebagai pasien baru' : 'Simpan')"></span></button><button type="button" @click="showNewForm=false" class="px-4 py-2 rounded-lg text-sm font-medium text-gray-600 border border-gray-200">Batal</button></div>
          </form>
        </div>
        ${tanda.saringan(patients)}
        <div class="bg-white border border-slate-100 rounded-3xl overflow-hidden">
          <div class="overflow-x-auto">
            <table class="w-full">
              <thead><tr class="bg-gray-50 border-b border-gray-100"><th class="text-left text-xs font-semibold text-gray-500 uppercase px-4 py-3">Nama</th><th class="text-left text-xs font-semibold text-gray-500 uppercase px-4 py-3 hidden sm:table-cell">NIK</th><th class="text-left text-xs font-semibold text-gray-500 uppercase px-4 py-3 hidden md:table-cell">Gender</th><th class="text-left text-xs font-semibold text-gray-500 uppercase px-4 py-3 hidden lg:table-cell">Telepon</th><th class="text-left text-xs font-semibold text-gray-500 uppercase px-4 py-3">Aksi</th></tr></thead>
              <tbody class="divide-y divide-gray-50">
                ${patients.map(p => `
                <template x-if="(!kelompok || kelompok === '${tanda.lihat(p.id).kelompok}') && (!search || window.__store.patientMatches(window.__store.getPatient('${p.id}'), search))">
                  <tr class="hover:bg-gray-50 transition" style="box-shadow:inset 4px 0 0 ${tanda.garis(p.id)}">
                    <td class="px-4 py-3"><div class="flex items-center gap-3"><div class="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)">${escHtml((p.full_name||'').split(' ').map(n=>n[0]).join('').slice(0,2))}</div><div><p class="font-medium text-gray-800 text-sm">${escHtml(p.full_name)}</p><p class="my-0.5">${tanda.chip(p.id)}</p><p class="text-xs text-gray-400">${p.blood_type ? 'Gol. '+escHtml(p.blood_type) : ''} ${p.allergies && p.allergies !== '-' ? '| Alergi: '+escHtml(p.allergies) : ''}</p></div></div></td>
                    <td class="px-4 py-3 text-sm text-gray-600 hidden sm:table-cell">${escHtml(p.nik)}</td>
                    <td class="px-4 py-3 text-sm text-gray-600 hidden md:table-cell">${escHtml(p.gender)}</td>
                    <td class="px-4 py-3 text-sm text-gray-600 hidden lg:table-cell">${escHtml(p.phone)}</td>
                    <td class="px-4 py-3"><div class="flex gap-1 items-center flex-wrap"><a href="#/doctor/emr/${p.id}" class="px-2 py-1 rounded text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 transition">Rekam Medis</a><a href="#/doctor/emr/${p.id}/new" class="px-2 py-1 rounded text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 transition">+ Kunjungan</a><a href="#/doctor/resep-cepat/${p.id}" class="px-2 py-1 rounded text-xs font-medium text-purple-700 bg-purple-50 hover:bg-purple-100 transition">Resep Cepat</a><button @click="startEdit('${p.id}')" class="px-2 py-1 rounded text-xs font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 transition">Edit</button>${waButton(p.phone, waSapaMsg(p.full_name), 'WA', { patientId: p.id })}</div></td>
                  </tr>
                </template>`).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <!-- Modal Edit Data Pasien -->
        <div x-show="editPatient" x-cloak class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" @click.self="editPatient=null">
          <div class="bg-white rounded-3xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto">
            <div class="flex items-center justify-between mb-4">
              <h3 class="font-semibold text-gray-800">Edit Data Pasien</h3>
              <button @click="editPatient=null" class="text-gray-400 hover:text-gray-700"><svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg></button>
            </div>
            <template x-if="editPatient">
              <div>
                <div x-show="editMsg" class="mb-3 p-2 rounded-lg bg-red-50 text-red-700 text-sm" x-text="editMsg"></div>
                <div class="grid grid-cols-2 gap-3">
                  <div class="col-span-2"><label class="block text-xs text-gray-600 mb-1">Nama Lengkap *</label><input type="text" x-model="editPatient.full_name" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
                  <div><label class="block text-xs text-gray-600 mb-1">NIK</label><input type="text" x-model="editPatient.nik" maxlength="16" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
                  ${store.kolomBpjsAktif() ? `<div><label class="block text-xs text-gray-600 mb-1">Nomor BPJS</label><input type="text" inputmode="numeric" x-model="editPatient.bpjs_number" maxlength="16" placeholder="13 angka" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>` : ''}
                  ${kolomTanggalLahir('editPatient')}
                  <div><label class="block text-xs text-gray-600 mb-1">Jenis Kelamin</label><select x-model="editPatient.gender" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"><option value="">Pilih</option><option>Laki-laki</option><option>Perempuan</option></select></div>
                  <div><label class="block text-xs text-gray-600 mb-1">Telepon</label>${denganSapaWa('editPatient', `<input type="tel" x-model="editPatient.phone" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50">`)}</div>
                  <div class="col-span-2"><label class="block text-xs text-gray-600 mb-1">Alamat</label><input type="text" x-model="editPatient.address" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
                  <div><label class="block text-xs text-gray-600 mb-1">Gol. Darah</label><select x-model="editPatient.blood_type" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"><option value="">-</option><option>A</option><option>B</option><option>AB</option><option>O</option></select></div>
                  <div><label class="block text-xs text-gray-600 mb-1">Alergi</label><input type="text" x-model="editPatient.allergies" placeholder="- bila tidak ada" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
                  <div class="col-span-2 pt-2 border-t border-gray-100"><p class="text-xs font-semibold text-gray-600">Kontak Keluarga / Wali</p></div>
                  <div class="col-span-2"><label class="block text-xs text-gray-600 mb-1">Nama Keluarga / Wali</label><input type="text" x-model="editPatient.family_name" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
                  <div><label class="block text-xs text-gray-600 mb-1">No. HP Keluarga</label><input type="tel" x-model="editPatient.family_phone" placeholder="0812..." class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
                  <div><label class="block text-xs text-gray-600 mb-1">Hubungan dgn Pasien</label><select x-model="editPatient.family_relation" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"><option value="">Pilih</option>${(CONFIG.FAMILY_RELATIONS||[]).map(r=>`<option>${r}</option>`).join('')}</select></div>
                </div>
                <div class="flex gap-2 mt-5">
                  <button @click="saveEdit()" :disabled="savingEdit" class="px-4 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-50" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)"><span x-text="savingEdit ? 'Menyimpan...' : 'Simpan Perubahan'"></span></button>
                  <button @click="editPatient=null" class="px-4 py-2 rounded-lg text-sm font-medium text-gray-600 border border-gray-200">Batal</button>
                </div>
              </div>
            </template>
          </div>
        </div>
      </main>
    </div>
  </div>`;
}

export function doctorEMR(params) {
  const doc = getDoctor();
  const patient = store.getPatient(params.patientId);
  if (!patient) return `<div class="min-h-screen flex items-center justify-center"><p class="text-gray-500">Pasien tidak ditemukan</p></div>`;
  // Diperiksa SEBELUM satu pun baris rekam medis dibaca — bukan sesudahnya
  // lalu disembunyikan di tampilan, karena data yang sudah masuk ke halaman
  // tetap bisa dibaca dari sumber halamannya.
  const akses = aksesRM(params.patientId);
  if (!akses.boleh) return rmTerkunci(patient);
  const records = store.getRecords(params.patientId);
  const vaccinations = store.getVaccinations(params.patientId);
  kirimanPasien = store.muatKirimanSatusehat(params.patientId);

  // Prefill the Surat Keterangan form from the latest visit's vital signs +
  // diagnosis, so the doctor rarely has to retype anything (all still editable).
  const q = (s) => String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;').replace(/[\r\n]+/g, ' ');
  // Katalog pemeriksaan + penolongnya dibuka lewat window, bukan disalin ke
  // dalam atribut x-data: namanya memuat tanda kurung dan garis miring, dan
  // satu tanda kutip ganda di dalam x-data akan memotong atributnya.
  window.__labPanel = LAB_PANEL.map(t => ({ key: t.key, nama: t.nama, kelompok: t.kelompok,
    jenis: t.jenis, satuan: t.satuan || '', pilihan: t.pilihan || [], catatan: t.catatan || '' }));
  window.__labKelompok = KELOMPOK;
  window.__labRujukan = (key, gender) => teksRujukan(LAB_PANEL.find(t => t.key === key), gender);
  window.__labSusun = (pilihan, gender) => susunHasil(pilihan, gender);
  window.__labAngka = (nilai) => keAngka(nilai);
  window.__labKalimatNarkoba = (items) => kalimatNarkoba(items);
  window.__labCatatanNarkoba = CATATAN_NARKOBA;

  const latestVs = (records[0] && records[0].vital_signs) || {};
  const skdPrefill = {
    no_rm: q(patient.rm_number || ''),
    bb: q(latestVs.bb || ''), tb: q(latestVs.tb || ''), td: q(latestVs.td || ''), nadi: q(latestVs.nadi || ''),
    diagnosis: q(records[0] && records[0].diagnosis || ''), today: todayLocal(),
    birth_date: patient.birth_date || '', gender: q(patient.gender || ''), address: q(patient.address || ''),
    golongan_darah: q(patient.blood_type || ''),
  };

  return `
  <div x-data="{ sideOpen: window.innerWidth > 1024, activeTab: 'records',
    kedatangan: null,
    async cekKedatangan() { try { this.kedatangan = await window.__store.fetchCheckinForPatientToday('${patient.id}'); } catch (e) { this.kedatangan = null; } },
    skdOpen: false, skdType: 'sehat',
    // KUNJUNGAN YANG MENDASARI SURAT INI. Surat keterangan sakit tanpa rekam
    // medis adalah pernyataan tentang pemeriksaan yang tidak ada catatannya —
    // dan itu yang pertama dicari saat suratnya dipertanyakan. Diisi saat
    // surat dibuka DARI kartu kunjungan; kosong bila dibuka dari tombol umum
    // di atas, dan surat itu langsung masuk daftar Kewajiban RM.
    skdRecordId: '',
    skd: { no_rm: '${skdPrefill.no_rm}', letter_date: '${skdPrefill.today}',
      birth_date: '${skdPrefill.birth_date}', gender: '${skdPrefill.gender}', address: '${skdPrefill.address}',
      berat_badan: '${skdPrefill.bb}', tinggi_badan: '${skdPrefill.tb}', tekanan_darah: '${skdPrefill.td}', nadi: '${skdPrefill.nadi}',
      golongan_darah: '${skdPrefill.golongan_darah}', buta_warna: '',
      keperluan: '', diagnosis_rm: '', ttv_oleh: window.__namaPemeriksa(), kesimpulan: 'SEHAT FISIK DAN MENTAL',
      diagnosis: '${skdPrefill.diagnosis}', rest_days: '', from_date: '${skdPrefill.today}', to_date: '',
      tujuan_faskes: '', tujuan_dokter: '', anamnesis: '', pemeriksaan: '', penunjang: '',
      terapi: '', alasan: '', harapan: 'Mohon pemeriksaan dan penanganan lebih lanjut sesuai kompetensi.',
      icd10: '', suhu: '', rr: '',
      lab_keperluan: '', lab_metode: '', lab_catatan: '' },

    // ---- Surat hasil pemeriksaan -----------------------------------------
    // Dicentang dulu, baru diisi hasilnya. Yang dicentang tanpa diisi TIDAK
    // ikut tercetak: barisnya yang kosong akan terbaca sebagai 'diperiksa,
    // hasilnya tidak ada', padahal yang benar adalah belum diperiksa.
    labPilih: {},
    labHasil: {},
    labRujukan: {},
    labPanel: window.__labPanel || [],
    labKelompok: window.__labKelompok || [],
    labCentang(key) {
      this.labPilih[key] = !this.labPilih[key];
      if (!this.labPilih[key]) { this.labHasil[key] = ''; return; }
      // Rujukan bawaan diisikan supaya bisa langsung disunting kalau reagen
      // kliniknya berbeda — bukan disembunyikan lalu tercetak diam-diam.
      if (!this.labRujukan[key]) this.labRujukan[key] = window.__labRujukan(key, this.skd.gender);
    },
    labTerpilih() { return this.labPanel.filter(t => this.labPilih[t.key]); },
    get labJumlah() { return this.labTerpilih().length; },
    // Yang sudah dicentang DAN sudah ada hasilnya — inilah yang akan tercetak.
    labSiap() {
      return this.labTerpilih().filter(t => String(this.labHasil[t.key] || '').trim()).length;
    },
    labSusun() {
      return window.__labSusun(this.labTerpilih().map(t => ({
        key: t.key, hasil: this.labHasil[t.key], rujukan: this.labRujukan[t.key],
      })), this.skd.gender);
    },
    // Tanda H / L / * dihitung dari nilai yang sedang diketik, jadi kelainannya
    // terlihat SEBELUM suratnya terbit — bukan baru ketahuan sesudah dicetak.
    labTanda(key) {
      const it = window.__labSusun([{ key, hasil: this.labHasil[key], rujukan: this.labRujukan[key] }], this.skd.gender)[0];
      return it ? it.tanda : '';
    },
    get labKesimpulan() {
      if (this.skdType !== 'narkoba') return '';
      return window.__labKalimatNarkoba(this.labSusun());
    },
    // Membuka formulir surat DARI sebuah kunjungan: isinya diambil dari
    // kunjungan itu, bukan dari kunjungan terakhir. Rujukan yang memuat
    // anamnesis kunjungan lain lebih berbahaya daripada rujukan yang kosong.
    suratDari(rec, jenis) {
      this.skdRecordId = rec.id || '';
      this.skdType = jenis;
      const v = rec.vital_signs || {};
      this.skd.diagnosis = rec.diagnosis || '';
      this.skd.anamnesis = rec.anamnesis || '';
      this.skd.pemeriksaan = rec.examination || '';
      this.skd.terapi = rec.therapy || '';
      this.skd.icd10 = rec.icd10_code || '';
      this.skd.berat_badan = v.bb || ''; this.skd.tinggi_badan = v.tb || '';
      this.skd.tekanan_darah = v.td || ''; this.skd.nadi = v.nadi || '';
      this.skd.suhu = v.suhu || ''; this.skd.rr = v.rr || '';
      if (jenis === 'sakit') { this.skd.from_date = rec.visit_date || this.skd.from_date; this.syncSuratDate(); }
      this.skdOpen = true;
    },
    // Tombol umum di atas halaman: tidak terikat kunjungan mana pun.
    suratLepas() { this.skdRecordId = ''; this.skdType = 'sehat'; this.skdOpen = true; },
    submitSKD() {
      // Merge the identity fields back into the patient record (and persist)
      // so they're saved for next time, then print the letter. The RM number is
      // assigned automatically by the system (see ensureRmNumber), not typed.
      window.__store.updatePatientProfile('${patient.id}', { birth_date: this.skd.birth_date, gender: this.skd.gender, address: this.skd.address });
      const surat = { patientId: '${patient.id}', type: this.skdType, recordId: this.skdRecordId, ...this.skd };
      if (this.skdType === 'lab' || this.skdType === 'narkoba') {
        const items = this.labSusun();
        // Surat hasil pemeriksaan tanpa satu pun hasil adalah surat yang
        // menyatakan sesuatu yang tidak dikerjakan. Ditahan di sini, bukan
        // dibiarkan terbit lalu ketahuan sesudah dicetak.
        if (!items.length) { alert('Belum ada pemeriksaan yang dicentang DAN diisi hasilnya. Surat hasil pemeriksaan tidak bisa diterbitkan tanpa hasil.'); return; }
        surat.lab_items = items;
        if (this.skdType === 'narkoba') {
          surat.lab_kesimpulan = this.labKesimpulan;
          // Kalimat penapisan SELALU ikut. Dokter boleh menambahkan catatan
          // sendiri, tapi tidak menghilangkan yang ini: surat yang menyimpulkan
          // tanpa menyebut batas pemeriksaannya menyatakan lebih daripada yang
          // bisa dibuktikan alatnya.
          surat.lab_catatan = [window.__labCatatanNarkoba, String(this.skd.lab_catatan || '').trim()].filter(Boolean).join(' ');
        }
      }
      // Surat sehat yang diterbitkan dokter sendiri: sama seperti saat di-ACC.
      const buatRm = this.skdType === 'sehat' && !this.skdRecordId;
      Promise.resolve(window.__generateSKD(surat)).then(async function(cert) {
        if (!buatRm || !cert || !cert.id) return;
        const r = await window.__store.rmDariSuratSehat(cert.id);
        window.__showToast && window.__showToast(r.error ? 'RM belum dibuat' : 'RM dibuat', r.error ? r.error + ' Suratnya ada di Kewajiban RM.' : 'Diisi dari surat sehat ini.');
      });
      this.skdOpen = false;
      this.skdRecordId = '';
      setTimeout(() => this.loadSKD && this.loadSKD(), 600);
    },
    labList: [], labLoading: true, labOpen: false, labFile: null, labSaving: false,
    labKosong() { return { category: 'lab', luar: false, source_name: '', test_name: '', result_date: '${skdPrefill.today}', interpretation: '', notes: '', params: [{name:'',value:'',unit:'',ref:''}], gula: 'gds', cepat: { gula: '', asam_urat: '', kolesterol: '' } }; },
    lab: { category: 'lab', luar: false, source_name: '', test_name: '', result_date: '', interpretation: '', notes: '', params: [], gula: 'gds', cepat: {} },
    // Tes strip yang dikerjakan di klinik: satuan dan nilai rujukannya dari
    // katalog (js/lab-panel.js), bukan diketik ulang.
    labTes: [['gula', 'Gula darah'], ['asam_urat', 'Asam urat'], ['kolesterol', 'Kolesterol total']],
    labCepat(k) {
      const isi = String(this.lab.cepat[k] || '').trim();
      return isi ? (window.__labSusun([{ key: k === 'gula' ? this.lab.gula : k, hasil: isi }], '${q(patient.gender || '')}')[0] || null) : null;
    },
    labKet(k) {
      const isi = String(this.lab.cepat[k] || '').trim();
      if (!isi) return '';
      if (window.__labAngka(isi) === null) return 'Isi dengan angka';
      const r = this.labCepat(k);
      if (!r || !r.status) return 'Isi jenis kelamin pasien untuk menilai';
      return { normal: 'Normal', tinggi: 'Tinggi', rendah: 'Rendah' }[r.status] + ' (rujukan ' + r.rujukan + ')';
    },
    async loadLab() { try { this.labList = await window.__store.getLabResults('${patient.id}'); } catch(e) { this.labList = []; } this.labLoading = false; },
    labAddParam() { this.lab.params.push({name:'',value:'',unit:'',ref:''}); },
    resetLab() { this.lab = this.labKosong(); this.labFile = null; },
    bukaTambahLab() { this.resetLab(); this.labOpen = true; },
    async submitLab() {
      if (this.labSaving) return;
      const pakaiCepat = !this.lab.luar && this.lab.category === 'lab';
      const terisi = pakaiCepat ? this.labTes.filter(t => String(this.lab.cepat[t[0]] || '').trim()) : [];
      const salah = terisi.find(t => window.__labAngka(this.lab.cepat[t[0]]) === null);
      if (salah) { alert('Hasil ' + salah[1] + ' harus berupa angka.'); return; }
      const params = terisi.map(t => { const r = this.labCepat(t[0]); return { name: r.nama, value: r.hasil, unit: r.satuan, ref: r.rujukan, flag: r.status }; })
        .concat(this.lab.params.filter(p => (p.name||'').trim() || (p.value||'').trim()));
      const nama = this.lab.test_name.trim() || terisi.map(t => t[1]).join(', ');
      if (!nama) { alert(pakaiCepat ? 'Isi minimal satu hasil, atau nama pemeriksaannya.' : 'Isi nama pemeriksaan dulu.'); return; }
      if (this.lab.luar && !this.lab.source_name.trim()) { alert('Isi nama klinik, rumah sakit, atau lab asalnya.'); return; }
      if (!params.length && !this.labFile && !this.lab.interpretation.trim()) { alert('Isi hasilnya, atau unggah berkasnya.'); return; }
      this.labSaving = true;
      const res = await window.__store.addLabResult({ patient_id:'${patient.id}', doctor_id:'${doc?.id}', category:this.lab.category, test_name: nama, source_name: this.lab.luar ? this.lab.source_name.trim() : null, result_date:this.lab.result_date, parameters: params, interpretation:this.lab.interpretation, notes:this.lab.notes }, this.labFile);
      this.labSaving = false;
      if (res.error) { alert('Gagal menyimpan: ' + res.error); return; }
      this.labOpen = false; this.resetLab(); this.loadLab();
    },
    // Berkas dibuka DI DALAM halaman, bukan di tab baru.
    //
    // Sebelumnya window.open dipanggil SESUDAH await — dan peramban memblokir
    // jendela yang dibuka bukan langsung dari klik, jadi berkasnya tidak
    // pernah terbuka sama sekali. Penampil di halaman sekaligus menghapus
    // masalah itu: tidak ada jendela baru yang perlu diizinkan.
    labViewOpen: false, labViewUrl: '', labViewName: '', labViewErr: '', labViewLoading: false,
    labIsImage(nama) { return /\.(png|jpe?g|gif|webp|bmp|heic)$/i.test(String(nama || '')); },
    async viewLabFile(item) {
      this.labViewOpen = true;
      this.labViewLoading = true;
      this.labViewErr = '';
      this.labViewUrl = '';
      this.labViewName = (item && (item.file_name || item.test_name)) || 'Berkas';
      try {
        const url = await window.__store.getLabFileUrl(item && item.file_path);
        if (url) this.labViewUrl = url;
        else this.labViewErr = 'Berkas tidak bisa dibuka. Pastikan supabase-lab-results.sql sudah dijalankan (tabel & bucket lab-files), lalu unggah ulang berkasnya.';
      } catch (e) {
        this.labViewErr = (e && e.message) || 'Berkas tidak bisa dibuka.';
      }
      this.labViewLoading = false;
    },
    async delLab(item) { if (!confirm('Hapus hasil penunjang ini?')) return; await window.__store.deleteLabResult(item.id, item.file_path); this.loadLab(); },
    skdList: [], skdLoading: true,
    // Surat sakit bertanggal sesuai hari pertama sakitnya, bukan hari
    // pencetakannya — lihat js/skd.js. Disetel di sini juga supaya yang
    // terlihat di layar sama dengan yang nanti tercetak.
    syncSuratDate() { if (this.skdType !== 'sehat' && this.skd.from_date) this.skd.letter_date = this.skd.from_date; },
    ${riwayatXData(patient.id)}
    async loadSKD() { try { this.skdList = await window.__store.getSKDForPatient('${patient.id}'); } catch(e) { this.skdList = []; } this.skdLoading = false; },
    skdStat(s) { return (s.details && s.details.approval && s.details.approval.status) || 'approved'; },
    async cancelSKD(id) {
      const s = (this.skdList || []).find(x => x.id === id);
      const nomor = s ? s.cert_number : '';
      if (!confirm('Batalkan surat ' + (nomor || 'ini') + '?\\n\\nNomor surat ini akan dianggap DIBATALKAN, dan saat QR-nya dipindai akan tampil “Dibatalkan / Tidak Valid”.')) return;
      const r = await window.__store.cancelSKD(id);
      if (r && r.error) { window.__showToast && window.__showToast('Gagal', r.error); return; }
      window.__showToast && window.__showToast('Dibatalkan', 'Surat ' + (nomor || '') + ' telah dibatalkan.');
      await this.loadSKD();
    }
  }" x-init="loadLab(); loadSKD(); cekKedatangan(); muatRiwayat(); if (!skd.no_rm) window.__store.ensureRmNumber('${patient.id}').then(rm => { skd.no_rm = rm; })" class="min-h-screen bg-wash">
    ${doctorSidebar('emr')}
    <div class="transition-all duration-300" :class="sideOpen ? 'lg:ml-64' : 'ml-0'">
      ${doctorHeader(doc)}
      <main x-data="window.__labFoto({ cara: 'pasien', pasien: '${patient.id}', dokter: '${doc?.id || ''}' })" x-init="labMulai()" @antrean-foto.window="labMuatFoto()" @lab-berubah.window="loadLab()" class="p-4 lg:p-6 max-w-7xl mx-auto">
        ${labFotoModal()}
        <div class="flex items-center gap-2 mb-4 text-sm text-gray-500"><a href="#/doctor/patients" class="hover:text-teal-600 transition">Pasien</a><span>/</span><span class="text-gray-800 font-medium">${escHtml(patient.full_name)}</span></div>
        <div class="bg-white border border-slate-100 rounded-3xl p-4 mb-6">
          <div class="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div class="flex items-center gap-4">
              <div class="w-14 h-14 rounded-xl flex items-center justify-center text-lg font-bold text-white" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)">${escHtml(patient.full_name.split(' ').map(n=>n[0]).join('').slice(0,2))}</div>
              <div>
                <h2 class="text-lg font-bold text-gray-800">${escHtml(patient.full_name)}</h2>
                <p class="my-0.5">${tandaPasien(doc && doc.id).chip(patient.id)}</p>
                <p class="text-sm text-gray-500">${escHtml(patient.gender)}, ${patient.birth_date ? Math.floor((Date.now()-new Date(patient.birth_date))/(365.25*24*60*60*1000)) + ' thn' + (patient.birth_date_estimated ? ' (perkiraan)' : '') : '-'} | NIK: ${escHtml(patient.nik)}</p>
              </div>
            </div>
            <div class="flex flex-wrap gap-3 text-xs">
              <span class="px-3 py-1.5 rounded-lg bg-red-50 text-red-700 font-medium">Gol. Darah: ${escHtml(patient.blood_type || '-')}</span>
              ${riwayatRingkas()}
              <span class="px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 font-medium">Telp: ${escHtml(patient.phone || '-')}</span>
              ${patient.family_phone || patient.family_name ? `<span class="px-3 py-1.5 rounded-lg bg-violet-50 text-violet-700 font-medium">Keluarga: ${escHtml(patient.family_name || '-')}${patient.family_relation ? ' (' + escHtml(patient.family_relation) + ')' : ''}${patient.family_phone ? ' — ' + escHtml(patient.family_phone) : ''}</span>` : ''}
            </div>
          </div>
        </div>
        ${persetujuanCard(patient.id)}
        <div class="flex flex-wrap gap-2 mb-4">
          <button @click="activeTab='records'" :class="activeTab==='records' ? 'bg-teal-600 text-white' : 'bg-white text-gray-600 border border-gray-200'" class="px-4 py-2 rounded-lg text-sm font-medium transition">Rekam Medis (${records.length})</button>
          <button @click="activeTab='vaccinations'" :class="activeTab==='vaccinations' ? 'bg-teal-600 text-white' : 'bg-white text-gray-600 border border-gray-200'" class="px-4 py-2 rounded-lg text-sm font-medium transition">Vaksinasi (${vaccinations.length})</button>
          <button @click="activeTab='penunjang'" :class="activeTab==='penunjang' ? 'bg-teal-600 text-white' : 'bg-white text-gray-600 border border-gray-200'" class="px-4 py-2 rounded-lg text-sm font-medium transition">Penunjang (<span x-text="labList.length"></span>)</button>
          <button @click="activeTab='surat'" :class="activeTab==='surat' ? 'bg-teal-600 text-white' : 'bg-white text-gray-600 border border-gray-200'" class="px-4 py-2 rounded-lg text-sm font-medium transition">Surat (<span x-text="skdList.length"></span>)</button>
          <span class="ml-auto flex items-center gap-2">
            <span x-show="kedatangan" x-cloak class="px-2.5 py-1 rounded-full text-[11px] font-bold" :class="kedatangan && kedatangan.payment_type === 'bpjs' ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-700'" x-text="kedatangan && kedatangan.payment_type === 'bpjs' ? 'Kunjungan BPJS' : 'Kunjungan Umum'"></span>
            ${waButton(patient.phone, waSapaMsg(patient.full_name), 'WhatsApp', { patientId: patient.id })}
          </span>
          <button @click="suratLepas()" class="px-4 py-2 rounded-lg text-sm font-medium text-teal-700 bg-teal-50 border border-teal-200 hover:bg-teal-100 transition">Surat Keterangan</button>
          ${tombolResepCepat('#/doctor/resep-cepat/' + patient.id)}
          <a href="#/doctor/emr/${patient.id}/new" class="px-4 py-2 rounded-lg text-sm font-medium text-white" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)">+ Kunjungan Baru</a>
        </div>
        <div x-show="activeTab==='records'">
          ${kartuDraf({ pasienId: patient.id })}
          ${kartuResepLepas(patient.id, doc?.id)}
          ${records.length === 0 ? '<div class="bg-white rounded-xl border border-gray-100 p-8 text-center text-gray-400">Belum ada rekam medis</div>' :
          records.map(r => {
            const doctor = store.getDoctor(r.doctor_id);
            const rxList = store.getPrescriptionsByRecord(r.id);
            const suratList = store.getCertificatesByRecord(r.id);
            // Dikirim ke suratDari() lewat window, bukan ditulis ke dalam
            // atribut x-data: isinya teks bebas dari rekam medis, dan satu
            // tanda kutip ganda di dalam x-data memutus atributnya sehingga
            // Alpine mati untuk seluruh halaman.
            window.__recForSurat = window.__recForSurat || {};
            window.__recForSurat[r.id] = {
              id: r.id, visit_date: r.visit_date || '', diagnosis: r.diagnosis || '',
              anamnesis: r.anamnesis || '', examination: r.examination || '',
              therapy: r.therapy || '', icd10_code: r.icd10_code || '',
              vital_signs: r.vital_signs || {},
            };
            const drafRx = store.getRxDraft(r.id);
            return `<div class="bg-white border border-slate-100 rounded-3xl mb-4 overflow-hidden" x-data="{ open: false, ...kirimSatusehat('${r.id}', '${r.doctor_id || ''}') }" x-init="ssMuat()">
              <div class="p-4 cursor-pointer hover:bg-gray-50 transition flex items-center justify-between" @click="open=!open">
                <div class="flex items-center gap-3"><div class="w-10 h-10 rounded-lg bg-teal-50 flex items-center justify-center"><svg class="w-5 h-5 text-teal-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg></div><div><p class="font-medium text-gray-800">${formatDate(r.visit_date)}</p><p class="text-sm text-gray-500">${r.diagnosis} — ${doctor?.full_name || ''}</p></div></div>
                <div class="flex items-center gap-2"><span x-show="ssTerkirim()" x-cloak class="px-2 py-1 rounded text-xs font-medium bg-green-50 text-green-700">SATUSEHAT terkirim</span>${drafRx ? '<span class="px-2 py-1 rounded text-xs font-medium bg-amber-100 text-amber-800">Resep belum selesai</span>' : ''}${r.follow_up_date ? `<span class="px-2 py-1 rounded text-xs bg-blue-50 text-blue-700">Kontrol: ${formatDate(r.follow_up_date)}</span>` : ''}<svg class="w-5 h-5 text-gray-400 transition" :class="open && 'rotate-180'" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/></svg></div>
              </div>
              <div x-show="open" x-cloak class="border-t border-gray-100 p-4 bg-gray-50/50">
                <div class="grid lg:grid-cols-2 gap-4 text-sm">
                  <div><h4 class="font-semibold text-gray-700 mb-1">Anamnesis</h4><p class="text-gray-600">${r.anamnesis}</p></div>
                  <div><h4 class="font-semibold text-gray-700 mb-1">Pemeriksaan Fisik</h4><p class="text-gray-600 whitespace-pre-line">${r.examination || '-'}</p>${r.vital_signs ? `<div class="flex flex-wrap gap-2 mt-2">${Object.entries(r.vital_signs).map(([k,v])=>`<span class="px-2 py-1 rounded bg-white border border-gray-200 text-xs">${k.toUpperCase()}: ${v}</span>`).join('')}</div>` : ''}</div>
                  <div><h4 class="font-semibold text-gray-700 mb-1">Diagnosis</h4><p class="text-gray-600 font-medium">${r.diagnosis}</p>${r.diagnosis_secondary ? `<p class="text-gray-500 text-xs mt-1">Sekunder: ${r.diagnosis_secondary}</p>` : ''}</div>
                  <div><h4 class="font-semibold text-gray-700 mb-1">Terapi Non-Farmakologis</h4><p class="text-gray-600">${r.therapy || '-'}</p></div>
                </div>
                ${r.follow_up_date ? `<div class="mt-4 pt-4 border-t border-gray-100"><div class="flex items-start justify-between gap-2 flex-wrap"><div><h4 class="font-semibold text-gray-700 mb-1 text-sm">Jadwal Kontrol Ulang</h4><p class="text-sm text-blue-700 font-medium">${formatDate(r.follow_up_date)}</p>${r.follow_up_notes ? `<p class="text-sm text-gray-500 mt-0.5">${r.follow_up_notes}</p>` : ''}${waSentBadge(r.wa_reminder_count, r.wa_last_sent_at)}</div><div>${waButton(patient.phone, waKontrolMsg(patient.full_name, formatDate(r.follow_up_date), r.follow_up_notes), 'Ingatkan via WA', { logTable: 'medical_records', logId: r.id })}</div></div></div>` : ''}
                <div data-lab-rm class="mt-4 pt-4 border-t border-gray-100">
                  <div class="flex flex-wrap items-center justify-between gap-2 mb-2"><h4 class="font-semibold text-gray-700 text-sm">Hasil Penunjang</h4><span class="flex flex-wrap gap-2">${tombolFotoLab('px-3 py-1.5 rounded-lg text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 transition', r.id)}</span></div>
                  <p x-show="!labList.some(l => l.record_id === '${r.id}')" class="text-sm text-gray-400">Belum ada hasil lab atau radiologi di kunjungan ini</p>
                  <template x-for="l in labList.filter(x => x.record_id === '${r.id}')" :key="l.id">
                    <div class="bg-white border border-gray-100 rounded-xl p-3 mb-2 flex items-start gap-3">${labRingkas}<button type="button" x-show="l.file_path" @click="viewLabFile(l)" class="shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 transition">Lihat Foto</button></div>
                  </template>
                </div>
                <div class="mt-4 pt-4 border-t border-gray-100">
                  <h4 class="font-semibold text-gray-700 mb-2 text-sm">Terapi Farmakologis (E-Resep)</h4>
                  ${drafRx ? drafResepKartu(drafRx, 'Obat kunjungan ini') : ''}
                  ${rxList.length === 0 ? (drafRx ? '' : '<p class="text-sm text-gray-600">Status resep: tidak ada resep</p>') : rxList.map(rx => {
                    const rxPharmacy = store.getPharmacy(rx.pharmacy_id);
                    const rxItems = store.getPrescriptionItems(rx.id);
                    const statusColors = { sent:'bg-blue-100 text-blue-700', preparing:'bg-amber-100 text-amber-700', ready:'bg-green-100 text-green-700', delivering:'bg-blue-100 text-blue-700', completed:'bg-green-100 text-green-700', rejected:'bg-red-100 text-red-700' };
                    return `<div class="bg-white border border-gray-100 rounded-xl p-3 mb-2">
                      <div class="flex items-center justify-between mb-1.5">
                        <span class="text-sm font-medium text-gray-800">${rx.rx_number} — ${rx.rx_target === 'luar' ? 'Resep luar, ditebus pasien sendiri' : (rxPharmacy?.name || 'N/A')}</span>
                        <span class="px-2 py-0.5 rounded-full text-xs font-medium ${rx.rx_target === 'luar' && rx.status !== 'cancelled' ? 'bg-amber-100 text-amber-700' : (statusColors[rx.status] || 'bg-gray-100')}">${rx.rx_target === 'luar' && rx.status !== 'cancelled' ? 'Resep Luar' : (CONFIG.PRESCRIPTION_STATUS_LABELS[rx.status] || rx.status)}</span>
                      </div>
                      ${rx.status === 'rejected' && rx.reject_reason ? `<p class="text-xs text-red-600 mb-1">Ditolak: ${escHtml(rx.reject_reason)}</p>` : ''}
                      <div class="space-y-1.5">${rxItems.map(i => i.is_compound ? `
                        <div class="rounded-lg border border-purple-200 bg-purple-50/60 p-2">
                          <p class="text-xs font-semibold text-purple-700 mb-1">${i.display_name || i.drug_name} (Racikan)</p>
                          <p class="text-xs text-gray-700 whitespace-pre-line leading-relaxed">${(i.compound_details || '-').trim()}</p>
                          <p class="text-xs text-gray-500 mt-1">${i.frequency||''} ${i.time||''} (${i.quantity||'-'} ${i.unit||''})</p>
                        </div>` : `<p class="text-xs text-gray-600">• ${escHtml(i.drug_name)} ${escHtml(i.dosage||'')} — ${escHtml(i.frequency||'')} ${escHtml(i.time||'')} (${escHtml(String(i.quantity||'-'))} ${escHtml(i.unit||'')})</p>`).join('')}</div>
                    </div>`;
                  }).join('')}
                </div>
                <!-- SURAT YANG SUDAH TERBIT DARI KUNJUNGAN INI. Ditampilkan
                     di sini, bukan hanya di tab Surat, supaya dokter tidak
                     menerbitkan surat sakit kedua hanya karena yang pertama
                     tidak terlihat di layar yang sedang dibukanya. -->
                <div class="mt-4 pt-4 border-t border-gray-100">
                  <h4 class="font-semibold text-gray-700 mb-2 text-sm">Surat dari Kunjungan Ini</h4>
                  ${suratList.length === 0
                    ? '<p class="text-sm text-gray-400">Belum ada surat diterbitkan dari kunjungan ini</p>'
                    : `<div class="space-y-1.5">${suratList.map(c => {
                        const st = (c.details && c.details.approval && c.details.approval.status) || 'approved';
                        const warna = st === 'approved' ? 'bg-green-100 text-green-700' : (st === 'rejected' ? 'bg-red-100 text-red-700' : (st === 'cancelled' ? 'bg-slate-200 text-slate-600' : 'bg-orange-100 text-orange-700'));
                        const label = { approved: 'Sah', pending: 'Menunggu ACC', rejected: 'Ditolak', cancelled: 'Dibatalkan' }[st] || st;
                        const jenis = store.suratJenisLabel(c);
                        const jw = jenis === 'Rujukan' ? 'bg-indigo-100 text-indigo-700' : (jenis === 'Sehat' ? 'bg-teal-100 text-teal-700' : 'bg-amber-100 text-amber-700');
                        return `<div class="bg-white border border-gray-100 rounded-xl p-2.5 flex items-center justify-between gap-2 flex-wrap">
                          <div class="min-w-0">
                            <div class="flex items-center gap-1.5 flex-wrap">
                              <span class="px-2 py-0.5 rounded-full text-xs font-medium ${jw}">Surat ${jenis}</span>
                              <span class="px-2 py-0.5 rounded-full text-xs font-medium ${warna}">${label}</span>
                            </div>
                            <p class="text-xs text-gray-500 mt-0.5">No. ${escHtml(c.cert_number || '-')}</p>
                          </div>
                          <button onclick="window.__printSKD('${c.id}')" class="px-3 py-1.5 rounded-lg text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 transition shrink-0">${st === 'approved' ? 'Cetak Ulang' : 'Lihat'}</button>${st === 'approved' ? `<button onclick="window.__batalkanSKD('${c.id}', function(){ window.__rerender && window.__rerender() })" class="px-3 py-1.5 rounded-lg text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 transition shrink-0">Batalkan</button>` : ''}
                        </div>`;
                      }).join('')}</div>`}
                </div>

                ${kirimSatusehatBlok()}

                <!-- TITIK BERANGKAT. Surat & resep lahir DARI kunjungan, bukan
                     berdiri sendiri lalu ditagih rekam medisnya belakangan —
                     tombol-tombol ini yang membuat urutan itu menjadi jalan
                     yang paling mudah, bukan sekadar yang dianjurkan. -->
                <div class="mt-4 pt-4 border-t border-gray-100">
                  <p class="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-2">Terbitkan dari kunjungan ini</p>
                  <div class="flex gap-2 flex-wrap">
                    <a href="#/doctor/prescriptions/new/${r.id}" class="px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-purple-600 hover:bg-purple-700 transition inline-flex items-center gap-1"><span class="ms text-[15px]">prescriptions</span>Kirim E-Resep</a>
                    <button @click="suratDari(window.__recForSurat['${r.id}'], 'sehat')" class="px-3 py-1.5 rounded-lg text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 transition">Surat Sehat</button>
                    <button @click="suratDari(window.__recForSurat['${r.id}'], 'sakit')" class="px-3 py-1.5 rounded-lg text-xs font-medium text-amber-700 bg-amber-50 hover:bg-amber-100 transition">Surat Sakit</button>
                    <button @click="suratDari(window.__recForSurat['${r.id}'], 'rujukan')" class="px-3 py-1.5 rounded-lg text-xs font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 transition inline-flex items-center gap-1"><span class="ms text-[15px]">forward_to_inbox</span>Surat Rujukan</button>
                  </div>
                </div>

                <div class="flex gap-2 mt-4 pt-4 border-t border-gray-100 flex-wrap"><a href="#/doctor/emr/edit/${r.id}" class="px-3 py-1.5 rounded-lg text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 transition">Edit Rekam Medis</a><button onclick="window.__hapusRekam('${r.id}', '${qAttr(formatDate(r.visit_date))}')" class="px-3 py-1.5 rounded-lg text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 transition ml-auto">Hapus Kunjungan</button></div>
              </div>
            </div>`;
          }).join('')}
        </div>
        <div x-show="activeTab==='vaccinations'" x-cloak>
          ${vaccinations.length === 0 ? '<div class="bg-white rounded-xl border border-gray-100 p-8 text-center text-gray-400">Belum ada data vaksinasi</div>' :
          (() => {
            const grouped = {};
            vaccinations.forEach(v => { if (!grouped[v.vaccine_name]) grouped[v.vaccine_name] = []; grouped[v.vaccine_name].push(v); });
            return Object.entries(grouped).map(([name, doses]) => `
              <div class="bg-white border border-slate-100 rounded-3xl p-4 mb-4">
                <div class="flex items-center justify-between mb-3"><h4 class="font-semibold text-gray-800">${name}${doses[0]?.vaccine_brand ? ' ('+doses[0].vaccine_brand+')' : ''}</h4><span class="text-xs text-gray-400">${doses[0]?.vax_mode === 'booster' ? 'Booster' : 'Seri '+doses.filter(d=>d.date_given).length+'/'+doses[0]?.total_doses}</span></div>
                <div class="space-y-3">
                  ${doses.map(d => `<div x-data="{editing:false}">
                  <div class="flex items-center gap-3 p-3 rounded-lg ${d.date_given ? 'bg-green-50' : 'bg-gray-50'}">
                    <div class="w-8 h-8 rounded-full flex items-center justify-center ${d.date_given ? 'bg-green-500' : 'bg-gray-300'} text-white text-xs font-bold">${d.dose_number}</div>
                    <div class="flex-1">
                      <p class="text-sm font-medium text-gray-800">Dosis ${d.dose_number}/${d.total_doses} ${d.date_given ? '— Selesai' : '— Terjadwal'}${d.vaccine_brand ? ' | '+d.vaccine_brand : ''}</p>
                      <p class="text-xs text-gray-500">${d.date_given ? formatDate(d.date_given) + (d.batch_number ? ' | Batch: '+d.batch_number : '') + (d.location ? ' | '+d.location : '') : 'Jadwal: ' + formatDate(d.next_dose_date)}</p>
                      ${d.date_given && d.vax_mode === 'booster' && d.next_dose_date ? `<p class="text-xs text-amber-700">Booster berikutnya: ${formatDate(d.next_dose_date)}</p>` : ''}
                    </div>
                    <div class="flex gap-1">
                      <button @click="editing=!editing" class="px-2 py-1 rounded text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 transition">Edit / Ubah Tanggal</button>
                      <button onclick="if(confirm('Hapus data vaksinasi dosis ini?')){window.__store.deleteVaccination('${d.id}'); setTimeout(function(){ window.__rerender && window.__rerender() }, 150)}" class="px-2 py-1 rounded text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 transition">Hapus</button>
                    </div>
                  </div>
                  <template x-if="editing"><div class="ml-11 mt-2 p-3 rounded-lg bg-blue-50 border border-blue-200 text-sm" x-data="{
                    ef: { dose_number: ${d.dose_number}, total_doses: ${d.total_doses}, vaccine_brand:'${qAttr(d.vaccine_brand)}', batch_number:'${qAttr(d.batch_number)}', location:'${qAttr(d.location)}', date_given:'${String(d.date_given||'').slice(0,10)}', next_dose_date:'${String(d.next_dose_date||'').slice(0,10)}' },
                    info: window.__store.vaxJadwalSeri('${d.id}'),
                    jadwal: window.__store.vaxJadwalSeri('${d.id}').jadwal,
                    pola: window.__store.vaxPolaDariId('${d.id}'),
                    isiOtomatis() { this.jadwal = window.__store.vaxRencanaSeri('${d.id}', { date_given: this.ef.date_given, total_doses: this.ef.total_doses }); },
                    saving: false,
                    // Jadwal dosis yang belum diberikan milik SERI, disimpan
                    // di dosis terakhir. Kalau total dosis dosis terakhir
                    // diubah di sini, daftar tanggalnya ikut menyesuaikan.
                    susunJadwal() {
                      if (this.info.isBooster || this.info.lastId !== '${d.id}') return;
                      const lama = this.jadwal;
                      const ke = Number(this.ef.dose_number) || 1, total = Number(this.ef.total_doses) || 1;
                      const baru = [];
                      for (let n = ke + 1; n <= total; n++) { const l = lama.find(j => j.dose === n); baru.push({ dose: n, date: l ? l.date : '' }); }
                      this.jadwal = baru;
                    },
                    async saveVax() {
                      if (this.saving) return;
                      if (!this.ef.date_given) { window.__showToast && window.__showToast('Gagal', 'Tanggal pemberian wajib diisi.'); return; }
                      this.saving = true;
                      const kirim = { ...this.ef };
                      if (!this.info.isBooster) delete kirim.next_dose_date;
                      let r = await window.__store.updateVaccination('${d.id}', kirim);
                      if (!(r && r.error) && !this.info.isBooster) r = await window.__store.simpanJadwalSeri('${d.id}', this.jadwal);
                      this.saving = false;
                      if (r && r.error) { window.__showToast && window.__showToast('Gagal', r.error); return; }
                      this.editing = false;
                      window.__showToast && window.__showToast('Tersimpan', 'Data vaksinasi diperbarui.');
                      setTimeout(function(){ window.__rerender && window.__rerender() }, 150);
                    }
                  }">
                    <p class="text-xs font-semibold text-blue-700 mb-2">Edit Vaksinasi</p>
                    <div class="grid grid-cols-2 lg:grid-cols-4 gap-2">
                      <div><label class="block text-xs text-gray-500 mb-1">Dosis Ke-</label><input type="number" x-model.number="ef.dose_number" @change="susunJadwal()" min="1" class="w-full px-2 py-1.5 border border-blue-200 rounded text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-400/50"></div>
                      <div><label class="block text-xs text-gray-500 mb-1">Total Dosis</label><input type="number" x-model.number="ef.total_doses" @change="susunJadwal()" min="1" class="w-full px-2 py-1.5 border border-blue-200 rounded text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-400/50"></div>
                      <div><label class="block text-xs text-gray-500 mb-1">Merk</label><input type="text" x-model="ef.vaccine_brand" class="w-full px-2 py-1.5 border border-blue-200 rounded text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-400/50"></div>
                      <div><label class="block text-xs text-gray-500 mb-1">Batch</label><input type="text" x-model="ef.batch_number" class="w-full px-2 py-1.5 border border-blue-200 rounded text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-400/50"></div>
                      <div><label class="block text-xs text-gray-500 mb-1">Tanggal Pemberian</label><input type="date" x-model="ef.date_given" class="w-full px-2 py-1.5 border border-blue-200 rounded text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-400/50"></div>
                      <div x-show="info.isBooster"><label class="block text-xs text-gray-500 mb-1">Jadwal Booster Berikutnya</label><input type="date" x-model="ef.next_dose_date" class="w-full px-2 py-1.5 border border-blue-200 rounded text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-400/50"></div>
                      <div><label class="block text-xs text-gray-500 mb-1">Lokasi</label><input type="text" x-model="ef.location" class="w-full px-2 py-1.5 border border-blue-200 rounded text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-400/50"></div>
                      <div class="flex items-end gap-1">
                        <button @click="saveVax()" :disabled="saving" class="px-3 py-1.5 rounded text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 transition flex-1 disabled:opacity-50" x-text="saving ? 'Menyimpan...' : 'Simpan'">Simpan</button>
                        <button @click="editing=false" class="px-3 py-1.5 rounded text-xs font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 transition">Batal</button>
                      </div>
                    </div>
                    <div x-show="!info.isBooster && jadwal.length" class="mt-3 pt-3 border-t border-blue-200">
                      <div class="flex items-center justify-between gap-2 mb-2 flex-wrap">
                        <p class="text-xs font-semibold text-blue-700">Jadwal dosis selanjutnya</p>
                        <button type="button" x-show="pola" @click="isiOtomatis()" class="px-2 py-1 rounded text-[11px] font-medium text-blue-700 bg-white border border-blue-200 hover:bg-blue-100" x-text="'Isi otomatis (bulan ' + (pola ? pola.bulan.join(', ') : '') + ')'"></button>
                      </div>
                      <div class="grid grid-cols-2 lg:grid-cols-4 gap-2">
                        <template x-for="j in jadwal" :key="j.dose">
                          <div><label class="block text-xs text-gray-500 mb-1" x-text="'Tanggal Dosis ke-' + j.dose"></label><input type="date" x-model="j.date" class="w-full px-2 py-1.5 border border-blue-200 rounded text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-400/50"></div>
                        </template>
                      </div>
                      <p class="text-[11px] text-gray-500 mt-1">Berlaku untuk seluruh seri vaksin ini. Kosongkan bila belum dijadwalkan.</p>
                    </div>
                  </div></template>
                  </div>
                  `).join('')}
                  ${(() => {
                    // dose_number/total_doses kadang tersimpan sebagai STRING
                    // (x-model pada <input type="number"> tanpa modifier
                    // .number menghasilkan string, bukan angka) -- dipaksa
                    // jadi angka di sini SEKALI di depan, supaya perbandingan
                    // ">"/pencocokan Set di bawah tidak diam-diam salah
                    // (mis. Set.has(3) tidak pernah cocok dengan '3' yang
                    // tersimpan sebagai string, sehingga dosis yang sudah
                    // diberikan tetap dianggap "belum tercatat").
                    const dosesN = doses.map(d => ({ ...d, dose_number: Number(d.dose_number) || 0, total_doses: Number(d.total_doses) || 1 }));
                    // Dosis TERAKHIR yang sudah diberikan ditentukan dari
                    // dose_number TERBESAR -- BUKAN elemen terakhir array
                    // (yang urutannya mengikuti date_given via getVaccinations,
                    // dan bisa salah kalau ada dosis yang tanggal pemberiannya
                    // tercatat tidak berurutan, mis. salah ketik tanggal dosis
                    // pertama jadi lebih baru dari dosis kedua).
                    const lastDose = dosesN.reduce((max, d) => (d.dose_number > max.dose_number ? d : max), dosesN[0]);
                    const totalD = Math.max(1, ...dosesN.map(d => d.total_doses));
                    const isBooster = doses[0]?.vax_mode === 'booster';
                    const brand = lastDose.vaccine_brand || '';
                    const activeLocs = store.getLocationNames();
                    const loc = lastDose.location || activeLocs[0];
                    const boosterInterval = doses[0]?.booster_interval_months || 12;
                    // Tempat dosis sebelumnya ikut jadi opsi walau sudah dihapus
                    // dari master, supaya nilai awal select-nya tetap cocok.
                    const locations = (loc && !activeLocs.includes(loc)) ? [loc].concat(activeLocs) : activeLocs;

                    // Booster tidak berhenti di angka tetap -- selalu SATU slot
                    // "berikutnya", ditentukan dari next_dose_date dosis
                    // terakhir. Seri (bukan booster) sebaliknya: SEMUA nomor
                    // dosis yang belum tercatat ditampilkan, masing-masing
                    // sebagai kartu terpisah -- bukan cuma satu "dosis
                    // berikutnya" yang mengasumsikan pengisiannya selalu
                    // berurutan. Dokter sering baru sempat mencatat dosis
                    // belakangan (mis. dosis 3 dicatat duluan, dosis 1 & 2
                    // menyusul dari riwayat orang tua/kartu KIA) -- dengan
                    // cuma satu slot "next" dihitung dari dosis tertinggi,
                    // dosis yang bolong di TENGAH tidak pernah punya jalan
                    // untuk diisi.
                    let slots;
                    if (isBooster) {
                      slots = lastDose.next_dose_date ? [{ doseNum: lastDose.dose_number + 1, scheduledDate: lastDose.next_dose_date }] : [];
                    } else {
                      const sudahAda = new Set(dosesN.map(d => d.dose_number));
                      // Tanggal tiap dosis yang belum diberikan (dosis 2, 3, ...)
                      // dari jadwal seri -- lihat store.vaxJadwalSeri.
                      const jadwalSeri = store.vaxJadwalSeri(lastDose.id, totalD).jadwal;
                      slots = [];
                      for (let n = 1; n <= totalD; n++) {
                        if (sudahAda.has(n)) continue;
                        // Jadwal cuma bermakna untuk slot yang persis satu
                        // sesudah dosis tertinggi yang sudah diberikan --
                        // dosis yang bolong di tengah (backfill) tidak pernah
                        // punya next_dose_date yang mengacu ke situ.
                        const sch = n > lastDose.dose_number ? jadwalSeri.find(j => j.dose === n) : null;
                        slots.push({ doseNum: n, scheduledDate: sch ? sch.date : '' });
                      }
                    }
                    if (!slots.length) return '';

                    return slots.map(({ doseNum, scheduledDate }) => {
                      const label = isBooster ? 'Berikan Booster' : `Berikan Dosis ${doseNum}/${totalD}`;
                      const judulSlot = isBooster ? 'Booster Berikutnya' : ('Dosis ' + (doseNum === 1 ? 'Pertama' : 'ke-'+doseNum) + ' (' + doseNum + '/' + totalD + ')');
                      return `<div class="p-3 rounded-lg bg-amber-50 border border-amber-200" x-data="{showForm:false}">
                      <div class="flex items-center gap-3">
                        <div class="w-8 h-8 rounded-full flex items-center justify-center bg-amber-400 text-white text-xs font-bold">${isBooster ? '→' : doseNum}</div>
                        <div class="flex-1">
                          <p class="text-sm font-medium text-amber-800">${judulSlot}</p>
                          <p class="text-xs text-amber-600">${scheduledDate ? 'Jadwal: ' + formatDate(scheduledDate) : 'Belum tercatat'}</p>
                        </div>
                        <button @click="showForm=!showForm" class="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-amber-500 hover:bg-amber-600 transition">${label}</button>
                      </div>
                      <template x-if="showForm">
                        <div class="mt-3 p-4 rounded-lg bg-white border border-amber-200" x-data="{
                          af: {
                            vaccine_name: '${qAttr(name)}',
                            vaccine_brand: '${qAttr(brand)}',
                            vax_mode: '${isBooster ? 'booster' : 'series'}',
                            dose_number: ${doseNum},
                            total_doses: ${totalD},
                            batch_number: '',
                            date_given: new Date().toLocaleDateString('en-CA'),
                            next_dose_date: '',
                            location: '${qAttr(loc)}',
                            ${isBooster ? 'booster_interval_months: '+boosterInterval+',' : ''}
                            notes: '',
                            // Dosis yang diberikan di tempat lain (puskesmas/
                            // klinik lain) -- bukan sesuatu yang kami
                            // saksikan/lakukan sendiri, jadi ditandai
                            // terpisah (approval_status:'external') dan
                            // TIDAK ikut membuat kunjungan rekam medis di
                            // klinik ini (lihat saveDose). Tempatnya diisi
                            // bebas (bukan dipilih dari daftar tempat
                            // praktik SENDIRI), dan Batch Number tidak
                            // diwajibkan karena sering tidak diketahui dari
                            // laporan orang tua/kartu KIA.
                            external: false
                          },
                          saving: false,
                          // Tanggal dosis-dosis sesudah dosis ini. Diisi dari
                          // jadwal seri yang sudah ada, atau otomatis dari
                          // pola vaksinnya (mis. Hepatitis B bulan 0-1-6).
                          jadwal: [],
                          init() { ${isBooster ? '' : 'this.susunJadwal(false);'} },
                          get pola() { return ${isBooster ? 'null' : "window.__store.vaxPola(this.af.vaccine_name, this.af.vaccine_brand)"}; },
                          susunJadwal(timpa) {
                            ${isBooster ? 'return;' : ''}
                            this.jadwal = window.__store.vaxRencana({ ...this.af, patient_id: '${params.patientId}', seriVaxId: '${lastDose.id}', lama: this.jadwal, timpa: timpa });
                          },
                          toggleExternal() {
                            this.af.external = !this.af.external;
                            this.af.location = this.af.external ? '' : '${qAttr(loc)}';
                          },
                          saveDose() {
                            this.saving = true;
                            const self = this;
                            ${isBooster ? `
                            const given = new Date(self.af.date_given);
                            const next = new Date(given);
                            next.setMonth(next.getMonth() + ${boosterInterval});
                            self.af.next_dose_date = next.toLocaleDateString('en-CA');
                            ` : `
                            self.af.dose_schedule = self.jadwal.map(j => ({ dose: j.dose, date: j.date }));
                            self.af.next_dose_date = self.jadwal.length ? self.jadwal[0].date : '';
                            `}
                            setTimeout(function() {
                              const eksternal = self.af.external;
                              const vaxPayload = { patient_id: '${params.patientId}', ...self.af };
                              delete vaxPayload.external;
                              if (eksternal) {
                                vaxPayload.administered_by = '';
                                vaxPayload.approval_status = 'external';
                                vaxPayload.vax_source = 'luar';
                                vaxPayload.notes = (self.af.notes ? self.af.notes + ' | ' : '') + 'Diberikan di tempat lain: ' + self.af.location + '. Dicatat atas keterangan pasien/wali.';
                              } else {
                                vaxPayload.administered_by = '${getDoctor()?.id}';
                              }
                              window.__store.createVaccination(vaxPayload);
                              // Dosis di tempat lain BUKAN kunjungan di klinik ini --
                              // tidak dibuatkan rekam medis kunjungan, supaya tidak
                              // seolah-olah dokter di sini yang memeriksa/menyuntik.
                              if (!eksternal) {
                                window.__store.createRecord({
                                  patient_id: '${params.patientId}',
                                  doctor_id: '${getDoctor()?.id}',
                                  visit_type: 'vaccination',
                                  visit_date: self.af.date_given,
                                  location: self.af.location,
                                  anamnesis: 'Vaksinasi ' + self.af.vaccine_name + ' ' + self.af.vaccine_brand + ' Dosis ' + self.af.dose_number,
                                  diagnosis: 'Vaksinasi ' + self.af.vaccine_name,
                                  therapy: 'Pemberian vaksin ' + self.af.vaccine_brand + ' dosis ' + self.af.dose_number + ${isBooster ? "''" : "'/' + self.af.total_doses"},
                                  vital_signs: {},
                                  follow_up_date: self.af.next_dose_date,
                                  follow_up_notes: '${isBooster ? 'Booster berikutnya' : 'Vaksin dosis berikutnya'}',
                                  notes: 'Batch: ' + (self.af.batch_number || '-')
                                });
                              }
                              self.saving = false;
                              setTimeout(function(){ window.__rerender && window.__rerender() }, 150);
                            }, 400);
                          }
                        }">
                          <p class="text-sm font-semibold text-amber-800 mb-3" x-text="'💉 ' + (af.vax_mode === 'booster' ? 'Berikan Booster' : 'Berikan Dosis ' + af.dose_number + '/' + af.total_doses) + (af.external ? ' (di tempat lain)' : '')"></p>
                          <label class="flex items-center gap-2 text-xs text-blue-800 bg-blue-50 border border-blue-200 rounded-lg px-2.5 py-2 mb-2.5 cursor-pointer">
                            <input type="checkbox" :checked="af.external" @change="toggleExternal()" class="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-400/50">
                            <span>Diberikan di <b>tempat lain</b> (puskesmas/klinik lain, bukan di sini)</span>
                          </label>
                          <div class="grid grid-cols-2 lg:grid-cols-3 gap-2">
                            <div><label class="block text-xs text-gray-500 mb-1">Vaksin</label><input type="text" x-model="af.vaccine_name" class="w-full px-2 py-1.5 border border-gray-200 rounded text-sm bg-gray-50" readonly></div>
                            <div><label class="block text-xs text-gray-500 mb-1">Merk</label><input type="text" x-model="af.vaccine_brand" class="w-full px-2 py-1.5 border border-gray-200 rounded text-sm focus:outline-none focus:ring-2 focus:ring-amber-400/50"></div>
                            <!-- Nomor dosis & total dosis TERISI OTOMATIS dari
                                 slot yang diklik, tapi tetap bisa disunting --
                                 kalau deteksi otomatisnya meleset, dokter
                                 tinggal betulkan angkanya sendiri sebelum
                                 menyimpan.
                            -->
                            <div><label class="block text-xs text-gray-500 mb-1">Dosis Ke- *</label><input type="number" x-model.number="af.dose_number" @change="susunJadwal(false)" min="1" class="w-full px-2 py-1.5 border border-amber-300 rounded text-sm bg-amber-50 focus:outline-none focus:ring-2 focus:ring-amber-400/50"></div>
                            ${!isBooster ? `<div><label class="block text-xs text-gray-500 mb-1">Total Dosis *</label><input type="number" x-model.number="af.total_doses" @change="susunJadwal(false)" min="1" class="w-full px-2 py-1.5 border border-amber-300 rounded text-sm bg-amber-50 focus:outline-none focus:ring-2 focus:ring-amber-400/50"></div>` : ''}
                            <div><label class="block text-xs text-gray-500 mb-1">Tanggal Pemberian *</label><input type="date" x-model="af.date_given" @change="susunJadwal(!!pola)" class="w-full px-2 py-1.5 border border-amber-300 rounded text-sm bg-amber-50 focus:outline-none focus:ring-2 focus:ring-amber-400/50"></div>
                            <div><label class="block text-xs text-gray-500 mb-1" x-text="af.external ? 'Batch Number (kalau tahu)' : 'Batch Number *'"></label><input type="text" x-model="af.batch_number" class="w-full px-2 py-1.5 border border-gray-200 rounded text-sm focus:outline-none focus:ring-2 focus:ring-amber-400/50" placeholder="Batch no."></div>
                            <template x-if="!af.external"><div><label class="block text-xs text-gray-500 mb-1">Lokasi</label><select x-model="af.location" class="w-full px-2 py-1.5 border border-gray-200 rounded text-sm focus:outline-none focus:ring-2 focus:ring-amber-400/50">${locations.map(l=>`<option>${l}</option>`).join('')}</select></div></template>
                            <template x-if="af.external"><div><label class="block text-xs text-gray-500 mb-1">Tempat Vaksinasi (Puskesmas/Klinik Lain) *</label><input type="text" x-model="af.location" class="w-full px-2 py-1.5 border border-blue-300 rounded text-sm bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-400/50" placeholder="Nama puskesmas/klinik..."></div></template>

                            <div class="col-span-2"><label class="block text-xs text-gray-500 mb-1">Catatan KIPI</label><input type="text" x-model="af.notes" class="w-full px-2 py-1.5 border border-gray-200 rounded text-sm focus:outline-none focus:ring-2 focus:ring-amber-400/50" placeholder="Opsional"></div>
                          </div>
                          ${!isBooster ? `<div x-show="jadwal.length" class="mt-3 p-3 rounded-lg bg-blue-50 border border-blue-100">
                            <div class="flex items-center justify-between gap-2 mb-2 flex-wrap">
                              <p class="text-xs font-semibold text-blue-700">Jadwal dosis selanjutnya</p>
                              <button type="button" x-show="pola" @click="susunJadwal(true)" class="px-2 py-1 rounded text-[11px] font-medium text-blue-700 bg-white border border-blue-200 hover:bg-blue-100" x-text="'Isi otomatis (bulan ' + (pola ? pola.bulan.join(', ') : '') + ')'"></button>
                            </div>
                            <div class="grid grid-cols-2 lg:grid-cols-3 gap-2">
                              <template x-for="j in jadwal" :key="j.dose">
                                <div><label class="block text-xs text-gray-500 mb-1" x-text="'Tanggal Dosis ke-' + j.dose"></label><input type="date" x-model="j.date" class="w-full px-2 py-1.5 border border-blue-200 rounded text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-400/50"></div>
                              </template>
                            </div>
                          </div>` : ''}
                          <div class="flex gap-2 mt-3">
                            <button @click="saveDose()" :disabled="saving || !af.date_given.trim() || !af.location.trim() || (!af.external && !af.batch_number)" class="px-4 py-2 rounded-lg text-xs font-semibold text-white disabled:opacity-50 bg-amber-500 hover:bg-amber-600 transition"><span x-show="!saving">Simpan & Catat Vaksinasi</span><span x-show="saving" x-cloak>Menyimpan...</span></button>
                            <button @click="showForm=false" class="px-4 py-2 rounded-lg text-xs font-medium text-gray-600 border border-gray-200">Batal</button>
                          </div>
                        </div>
                      </template>
                    </div>`;
                    }).join('');
                  })()}
                </div>
              </div>`).join('');
          })()}
        </div>

        <!-- PENUNJANG (Lab & Radiologi) -->
        <div x-show="activeTab==='penunjang'" x-cloak>
          <div class="flex flex-wrap justify-end gap-2 mb-3">
            ${tombolFotoLab('px-4 py-2 rounded-lg text-sm font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 transition')}
            <button @click="bukaTambahLab()" class="px-4 py-2 rounded-lg text-sm font-medium text-white" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)">+ Tambah Hasil Penunjang</button>
          </div>
          <div x-show="labLoading" class="bg-white rounded-3xl border border-slate-100 p-8 text-center text-gray-400 text-sm">Memuat...</div>
          <template x-if="!labLoading && labList.length===0"><div class="bg-white rounded-3xl border border-slate-100 p-8 text-center text-gray-400 text-sm">Belum ada hasil lab / radiologi</div></template>
          <div class="space-y-3">
            <template x-for="item in labList" :key="item.id">
              <div class="bg-white border border-slate-100 rounded-3xl p-4">
                <div class="flex items-start justify-between gap-2 flex-wrap">
                  <div>
                    <div class="flex items-center gap-2">
                      <span class="px-2 py-0.5 rounded-full text-xs font-medium" :class="item.category==='radiologi' ? 'bg-indigo-100 text-indigo-700' : 'bg-teal-100 text-teal-700'" x-text="item.category==='radiologi' ? 'Radiologi' : 'Laboratorium'"></span>
                      <span class="font-semibold text-gray-800" x-text="item.test_name"></span>
                    </div>
                    <p class="text-xs text-gray-500 mt-0.5" x-text="(item.result_date || '') + ' · ' + (item.source_name ? 'Dari ' + item.source_name : 'Dites di klinik ini')"></p>
                    <p x-show="item.file_name" x-cloak class="text-[11px] text-blue-600 mt-0.5 flex items-center gap-1"><span class="ms text-[13px]">attach_file</span><span x-text="item.file_name"></span></p>
                  </div>
                  <div class="flex gap-2">
                    <button x-show="item.file_path" @click="viewLabFile(item)" class="px-3 py-1.5 rounded-lg text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 transition flex items-center gap-1"><span class="ms text-[14px]">description</span>Baca Berkas</button>
                    <button @click="delLab(item)" class="px-3 py-1.5 rounded-lg text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 transition">Hapus</button>
                  </div>
                </div>
                <div x-show="item.parameters && item.parameters.length" class="mt-3 overflow-x-auto">
                  <table class="w-full text-sm">
                    <thead><tr class="text-xs text-gray-400 text-left"><th class="py-1 pr-3 font-medium">Parameter</th><th class="py-1 pr-3 font-medium">Hasil</th><th class="py-1 pr-3 font-medium">Satuan</th><th class="py-1 font-medium">Rujukan</th></tr></thead>
                    <tbody>
                      <template x-for="(p,pi) in item.parameters" :key="pi">
                        <tr class="border-t border-gray-50"><td class="py-1 pr-3 text-gray-700" x-text="p.name"></td><td class="py-1 pr-3 font-semibold" :class="window.__labMerah(p) ? 'text-red-600' : 'text-gray-800'" x-text="p.value + window.__labKet(p)"></td><td class="py-1 pr-3 text-gray-500" x-text="p.unit"></td><td class="py-1 text-gray-500" x-text="p.ref"></td></tr>
                      </template>
                    </tbody>
                  </table>
                </div>
                <p x-show="item.interpretation" class="mt-2 text-sm text-gray-700"><span class="font-semibold">Kesan/Interpretasi:</span> <span x-text="item.interpretation"></span></p>
                <p x-show="item.notes" class="mt-1 text-xs text-gray-500" x-text="'Catatan: '+item.notes"></p>
                <div x-show="!item.record_id && labRmTujuan.length" class="mt-3 flex flex-wrap items-center gap-2" x-data="{ rm: '' }">
                  <span class="text-xs font-medium text-amber-800">Belum tergabung ke rekam medis</span>
                  <select x-model="rm" aria-label="Pilih rekam medis" class="flex-1 min-w-[180px] px-2 py-1.5 border border-gray-200 rounded-lg text-xs bg-white"><option value="">Pilih rekam medis...</option><template x-for="k in labRmTujuan" :key="k.id"><option :value="k.id" x-text="k.label"></option></template></select>
                  <button type="button" @click="labGabung(item.id, rm)" :disabled="!rm || labSibuk" class="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-teal-600 disabled:opacity-50">Gabungkan</button>
                </div>
              </div>
            </template>
          </div>
        </div>

        <!-- SURAT KETERANGAN (daftar + edit) -->
        <div x-show="activeTab==='surat'" x-cloak>
          <div class="flex justify-end mb-3">
            <button @click="suratLepas()" class="px-4 py-2 rounded-lg text-sm font-medium text-white" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)">+ Buat Surat Keterangan</button>
          </div>
          <div x-show="skdLoading" class="bg-white rounded-3xl border border-slate-100 p-8 text-center text-gray-400 text-sm">Memuat surat...</div>
          <template x-if="!skdLoading && skdList.length===0"><div class="bg-white rounded-3xl border border-slate-100 p-8 text-center text-gray-400 text-sm">Belum ada surat keterangan untuk pasien ini.</div></template>
          <div class="space-y-2">
            <template x-for="s in skdList" :key="s.id">
              <div class="bg-white border border-slate-100 rounded-2xl p-3 flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <div class="flex items-center gap-2 flex-wrap">
                    <span class="px-2 py-0.5 rounded-full text-xs font-medium" :class="((s.perihal||'')==='RUJUKAN')?'bg-indigo-100 text-indigo-700':(((s.perihal||'')==='SEHAT')?'bg-teal-100 text-teal-700':'bg-amber-100 text-amber-700')" x-text="'Surat '+((s.perihal||'').charAt(0)+(s.perihal||'').slice(1).toLowerCase())"></span>
                    <!-- Surat tanpa rekam medis ditandai DI DAFTARNYA, bukan
                         hanya di halaman Kewajiban RM: yang membuka daftar ini
                         adalah orang yang sedang memeriksa suratnya. -->
                    <span x-show="!s.record_id && !(s.details && s.details.record_id)" x-cloak class="px-2 py-0.5 rounded-full text-xs font-medium bg-slate-800 text-white" title="Surat ini belum tertaut ke kunjungan mana pun">tanpa RM</span>
                    <span class="px-2 py-0.5 rounded-full text-xs font-medium" :class="{ 'bg-green-100 text-green-700': skdStat(s)==='approved', 'bg-orange-100 text-orange-700': skdStat(s)==='pending', 'bg-red-100 text-red-700': skdStat(s)==='rejected', 'bg-slate-200 text-slate-600': skdStat(s)==='cancelled' }" x-text="({ approved:'Sah', pending:'Menunggu ACC', rejected:'Ditolak', cancelled:'Dibatalkan' })[skdStat(s)]"></span>
                  </div>
                  <p class="text-sm font-medium text-gray-800 mt-1" x-text="'No. '+s.cert_number"></p>
                  <p class="text-xs text-gray-500" x-text="'Dokter: '+(s.doctor_name||'-')"></p>
                </div>
                <div class="flex items-center gap-2">
                  <button @click="window.__editSKD(s.id, () => loadSKD())" class="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 transition">Edit</button>
                  <button @click="window.__printSKD(s.id)" class="px-3 py-1.5 rounded-lg text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 transition" x-text="skdStat(s)==='approved' ? 'Cetak Ulang' : 'Lihat'"></button>
                  <button x-show="skdStat(s)==='approved'" @click="cancelSKD(s.id)" class="px-3 py-1.5 rounded-lg text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 transition">Batalkan</button>
                </div>
              </div>
            </template>
          </div>
        </div>

        <!-- Penampil berkas penunjang. Dibuka di dalam halaman supaya hasil lab
             bisa langsung dibaca tanpa berpindah tab — dan tanpa berurusan
             dengan pemblokir popup. -->
        <div x-show="labViewOpen" x-cloak class="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/70" @click.self="labViewOpen=false" @keydown.escape.window="labViewOpen=false">
          <div class="bg-white rounded-2xl shadow-xl w-full max-w-5xl h-[92vh] flex flex-col overflow-hidden">
            <div class="px-4 py-3 border-b border-slate-100 flex items-center gap-3">
              <span class="ms text-[20px] text-blue-600">description</span>
              <p class="font-semibold text-gray-800 text-sm truncate flex-1" x-text="labViewName"></p>
              <a :href="labViewUrl" x-show="labViewUrl" x-cloak target="_blank" rel="noopener" class="px-3 py-1.5 rounded-lg text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 transition">Buka di tab baru</a>
              <a :href="labViewUrl" :download="labViewName" x-show="labViewUrl" x-cloak class="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 transition">Unduh</a>
              <button @click="labViewOpen=false" class="w-8 h-8 rounded-lg hover:bg-slate-100 text-gray-400 hover:text-gray-700 flex items-center justify-center"><span class="ms text-[20px]">close</span></button>
            </div>
            <div class="flex-1 min-h-0 bg-slate-100">
              <div x-show="labViewLoading" class="h-full flex items-center justify-center text-sm text-gray-500">Membuka berkas...</div>
              <div x-show="labViewErr" x-cloak class="h-full flex items-center justify-center p-8">
                <p class="text-sm text-red-700 bg-red-50 border border-red-100 rounded-xl p-4 max-w-lg leading-relaxed" x-text="labViewErr"></p>
              </div>
              <template x-if="labViewUrl && labIsImage(labViewName)">
                <div class="h-full overflow-auto p-3 flex items-start justify-center"><img :src="labViewUrl" :alt="labViewName" class="max-w-full rounded-lg shadow"></div>
              </template>
              <template x-if="labViewUrl && !labIsImage(labViewName)">
                <iframe :src="labViewUrl" class="w-full h-full border-0" title="Hasil penunjang"></iframe>
              </template>
            </div>
          </div>
        </div>

        <!-- Modal tambah hasil penunjang -->
        <div x-show="labOpen" x-cloak class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50" @click.self="labOpen=false">
          <div class="bg-white rounded-2xl shadow-xl w-full max-w-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div class="flex items-center justify-between mb-4"><h3 class="text-lg font-bold text-gray-800">Tambah Hasil Penunjang</h3><button @click="labOpen=false" class="text-gray-400 hover:text-gray-600 text-xl leading-none">&times;</button></div>
            <div class="grid grid-cols-2 gap-2 mb-3">
              <button type="button" @click="lab.luar=false" :aria-pressed="!lab.luar" class="px-3 py-2 rounded-xl text-sm font-semibold border" :class="!lab.luar ? 'bg-teal-700 text-white border-teal-700' : 'bg-white text-gray-600 border-gray-200'">Dites di klinik ini</button>
              <button type="button" @click="lab.luar=true" :aria-pressed="lab.luar" class="px-3 py-2 rounded-xl text-sm font-semibold border" :class="lab.luar ? 'bg-teal-700 text-white border-teal-700' : 'bg-white text-gray-600 border-gray-200'">Dari klinik / lab lain</button>
            </div>
            <div x-show="lab.luar" class="mb-3"><label class="block text-xs text-gray-600 mb-1">Asal hasil *</label><input type="text" x-model="lab.source_name" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="Nama klinik, rumah sakit, atau lab"></div>
            <div x-show="!lab.luar && lab.category==='lab'" class="mb-4 p-3 rounded-xl bg-teal-50/50 border border-teal-100 space-y-2">
              <p class="text-xs font-semibold text-gray-700">Tes cepat (mg/dL), isi yang diperiksa saja</p>
              <template x-for="t in labTes" :key="t[0]">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="text-sm text-gray-700 w-32" x-text="t[1]"></span>
                  <input type="text" inputmode="decimal" x-model="lab.cepat[t[0]]" :aria-label="t[1]" class="w-20 px-2 py-1.5 border border-gray-200 rounded text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-400/50">
                  <select x-show="t[0]==='gula'" x-model="lab.gula" aria-label="Jenis gula darah" class="px-2 py-1.5 border border-gray-200 rounded text-sm bg-white"><option value="gds">Sewaktu</option><option value="gdp">Puasa</option><option value="gd2pp">2 jam sesudah makan</option></select>
                  <span class="text-xs font-semibold" :class="labKet(t[0]).startsWith('Normal') ? 'text-green-700' : 'text-red-600'" x-text="labKet(t[0])"></span>
                </div>
              </template>
            </div>
            <div class="grid grid-cols-2 gap-3 mb-3">
              <div><label class="block text-xs text-gray-600 mb-1">Jenis</label><select x-model="lab.category" @change="if (lab.category === 'radiologi') lab.luar = true" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"><option value="lab">Laboratorium</option><option value="radiologi">Radiologi</option></select></div>
              <div><label class="block text-xs text-gray-600 mb-1">Tanggal</label><input type="date" x-model="lab.result_date" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
              <div class="col-span-2"><label class="block text-xs text-gray-600 mb-1">Nama Pemeriksaan <span x-text="!lab.luar && lab.category==='lab' ? '(boleh kosong untuk tes cepat)' : '*'"></span></label><input type="text" x-model="lab.test_name" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="cth: Darah Lengkap, Rontgen Thorax PA"></div>
            </div>
            <div class="mb-3">
              <div class="flex items-center justify-between mb-1"><label class="block text-xs text-gray-600">Hasil lain (isi manual, opsional)</label><button type="button" @click="labAddParam()" class="text-xs text-teal-600 font-medium">+ Tambah baris</button></div>
              <div class="space-y-2">
                <template x-for="(p,pi) in lab.params" :key="pi">
                  <div class="grid grid-cols-12 gap-2 items-center">
                    <input type="text" x-model="p.name" placeholder="Parameter (mis. Hb)" class="col-span-4 px-2 py-1.5 border border-gray-200 rounded text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50">
                    <input type="text" x-model="p.value" placeholder="Nilai" class="col-span-3 px-2 py-1.5 border border-gray-200 rounded text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50">
                    <input type="text" x-model="p.unit" placeholder="Satuan" class="col-span-2 px-2 py-1.5 border border-gray-200 rounded text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50">
                    <input type="text" x-model="p.ref" placeholder="Rujukan" class="col-span-2 px-2 py-1.5 border border-gray-200 rounded text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50">
                    <button type="button" @click="lab.params.splice(pi,1)" x-show="lab.params.length>1" class="col-span-1 text-red-400 hover:text-red-600 text-sm">✕</button>
                  </div>
                </template>
              </div>
            </div>
            <div class="mb-3"><label class="block text-xs text-gray-600 mb-1">Kesan / Interpretasi</label><textarea x-model="lab.interpretation" rows="2" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm resize-none focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="cth: Cor & pulmo dalam batas normal / kesan hasil lab..."></textarea></div>
            <div class="mb-3">
              <label class="block text-xs text-gray-600 mb-1">Upload Berkas (PDF/gambar, opsional)</label>
              <input type="file" accept=".pdf,image/*" @change="labFile = $event.target.files[0]" class="w-full text-sm text-gray-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-teal-50 file:text-teal-700 file:text-sm file:font-medium">
              <p x-show="labFile" x-cloak class="text-xs text-gray-500 mt-1" x-text="labFile ? 'Terpilih: '+labFile.name : ''"></p>
            </div>
            <div class="flex gap-2 justify-end mt-5">
              <button @click="labOpen=false" class="px-4 py-2 rounded-lg text-sm text-gray-600 border border-gray-200">Batal</button>
              <button @click="submitLab()" :disabled="labSaving" class="px-4 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-50" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)"><span x-show="!labSaving">Simpan Hasil</span><span x-show="labSaving" x-cloak>Menyimpan...</span></button>
            </div>
          </div>
        </div>

        <!-- Surat Keterangan Dokter (SKD) modal -->
        <div x-show="skdOpen" x-cloak class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50" @click.self="skdOpen=false">
          <div class="bg-white rounded-2xl shadow-xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto">
            <div class="flex items-center justify-between mb-4">
              <h3 class="text-lg font-bold text-gray-800">Terbitkan Surat Keterangan</h3>
              <button @click="skdOpen=false" class="text-gray-400 hover:text-gray-600 text-xl leading-none">&times;</button>
            </div>
            <p class="text-xs text-gray-500 mb-4">Untuk pasien: <span class="font-medium text-gray-700">${patient.full_name}</span>. Data terisi otomatis dari kunjungan terakhir &mdash; silakan periksa & edit sebelum cetak.</p>

            <div class="flex gap-2 mb-3 flex-wrap">
              <button @click="skdType='sehat'" :class="skdType==='sehat' ? 'bg-teal-600 text-white' : 'bg-gray-100 text-gray-600'" class="flex-1 min-w-[140px] px-3 py-2 rounded-lg text-sm font-medium transition">Keterangan Sehat</button>
              <button @click="skdType='sakit'; syncSuratDate()" :class="skdType==='sakit' ? 'bg-teal-600 text-white' : 'bg-gray-100 text-gray-600'" class="flex-1 min-w-[140px] px-3 py-2 rounded-lg text-sm font-medium transition">Keterangan Sakit</button>
              <button @click="skdType='rujukan'" :class="skdType==='rujukan' ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-600'" class="flex-1 min-w-[140px] px-3 py-2 rounded-lg text-sm font-medium transition">Surat Rujukan</button>
              <button @click="skdType='lab'" :class="skdType==='lab' ? 'bg-purple-600 text-white' : 'bg-gray-100 text-gray-600'" class="flex-1 min-w-[140px] px-3 py-2 rounded-lg text-sm font-medium transition">Hasil Laboratorium</button>
              <button @click="skdType='narkoba'" :class="skdType==='narkoba' ? 'bg-purple-700 text-white' : 'bg-gray-100 text-gray-600'" class="flex-1 min-w-[140px] px-3 py-2 rounded-lg text-sm font-medium transition">Bebas Narkoba</button>
            </div>

            <!-- KUNJUNGAN YANG MENDASARI SURAT INI. Ditampilkan apa adanya,
                 termasuk saat kosong: surat keterangan sakit tanpa rekam medis
                 adalah pernyataan tentang pemeriksaan yang tidak ada
                 catatannya, dan itu harus terlihat SEBELUM dicetak, bukan baru
                 ketahuan saat suratnya dipertanyakan. -->
            <div class="mb-4 px-3 py-2 rounded-lg border text-[11.5px] leading-relaxed"
                 :class="skdRecordId ? 'bg-teal-50 border-teal-200 text-teal-900' : 'bg-amber-50 border-amber-200 text-amber-900'">
              <template x-if="skdRecordId">
                <span>Surat ini akan tertaut ke kunjungan yang Anda pilih. Rekam medisnya sudah ada.</span>
              </template>
              <template x-if="!skdRecordId">
                <span><b>Belum tertaut kunjungan.</b> Surat tetap bisa terbit, tapi akan masuk daftar <b>Kewajiban RM</b> Anda sampai ditautkan ke sebuah kunjungan. Untuk menautkannya sejak awal, tutup jendela ini lalu tekan tombol surat pada kartu kunjungannya.</span>
              </template>
            </div>

            <div class="grid grid-cols-2 gap-3 mb-3">
              <div><label class="block text-xs text-gray-600 mb-1">No. RM <span class="text-gray-400">(otomatis)</span></label><input type="text" x-model="skd.no_rm" readonly class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-gray-50 text-gray-600 focus:outline-none" placeholder="Dibuat otomatis oleh sistem"></div>
              <div><label class="block text-xs text-gray-600 mb-1">Tanggal Surat</label><input type="date" x-model="skd.letter_date" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
            </div>
            <div class="p-3 mb-3 rounded-lg bg-gray-50 border border-gray-100">
              <p class="text-xs font-semibold text-gray-500 mb-2">Data Pasien <span class="font-normal text-gray-400">(otomatis tersimpan ke data pasien)</span></p>
              <div class="grid grid-cols-2 gap-3">
                <div><label class="block text-xs text-gray-600 mb-1">Tanggal Lahir</label><input type="date" x-model="skd.birth_date" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
                <div><label class="block text-xs text-gray-600 mb-1">Jenis Kelamin</label><select x-model="skd.gender" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"><option value="">Pilih</option><option>Laki-laki</option><option>Perempuan</option></select></div>
                <div class="col-span-2"><label class="block text-xs text-gray-600 mb-1">Alamat</label><input type="text" x-model="skd.address" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="Alamat pasien"></div>
              </div>
            </div>

            <!-- Sehat -->
            <div x-show="skdType==='sehat'" class="space-y-3">
              <div class="grid grid-cols-2 gap-3">
                <div><label class="block text-xs text-gray-600 mb-1">Berat Badan (KG)</label><input type="text" x-model="skd.berat_badan" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
                <div><label class="block text-xs text-gray-600 mb-1">Tinggi Badan (CM)</label><input type="text" x-model="skd.tinggi_badan" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
                <div><label class="block text-xs text-gray-600 mb-1">Tekanan Darah (MMHG)</label><input type="text" x-model="skd.tekanan_darah" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="120/80"></div>
                <div><label class="block text-xs text-gray-600 mb-1">Nadi (X/MIN)</label><input type="text" x-model="skd.nadi" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
                <div><label class="block text-xs text-gray-600 mb-1">Golongan Darah</label><select x-model="skd.golongan_darah" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"><option value="">&mdash; pilih &mdash;</option><option>A</option><option>B</option><option>AB</option><option>O</option></select></div>
                <div><label class="block text-xs text-gray-600 mb-1">Pemeriksaan Buta Warna</label><select x-model="skd.buta_warna" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"><option value="">&mdash; pilih &mdash;</option><option>Normal</option><option>Buta warna parsial (defisiensi merah-hijau)</option><option>Buta warna total</option></select></div>
              </div>
              <div><label class="block text-xs text-gray-600 mb-1">Dipergunakan untuk</label><input type="text" x-model="skd.keperluan" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="cth: Melamar pekerjaan"></div>${kolomDiagnosisSehat()}
              <div><label class="block text-xs text-gray-600 mb-1">Kesimpulan</label><input type="text" x-model="skd.kesimpulan" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
            </div>

            <!-- Sakit -->
            <div x-show="skdType==='sakit'" x-cloak class="space-y-3">
              <div><label class="block text-xs text-gray-600 mb-1">Diagnosis</label><input type="text" x-model="skd.diagnosis" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="cth: Febris"></div>
              <div class="grid grid-cols-3 gap-3">
                <div><label class="block text-xs text-gray-600 mb-1">Istirahat (hari)</label><input type="number" min="1" x-model="skd.rest_days" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
                <div><label class="block text-xs text-gray-600 mb-1">Dari Tanggal</label><input type="date" x-model="skd.from_date" @change="syncSuratDate()" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div><p class="text-[11px] text-teal-700 mt-1 sm:col-span-3" x-show="skdType==='sakit' && skd.from_date" x-cloak>Tanggal surat mengikuti hari pertama sakit (<span x-text="skd.from_date"></span>) &mdash; supaya tanggal suratnya tidak jatuh sesudah izin yang diterangkannya.</p>
                <div><label class="block text-xs text-gray-600 mb-1">Hingga Tanggal</label><input type="date" x-model="skd.to_date" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
              </div>
            </div>

            <!-- SURAT HASIL PEMERIKSAAN. Dicentang dulu, baru diisi hasilnya.
                 Nilai rujukannya ikut tampil dan bisa disunting: rentangnya
                 bergantung reagen yang dipakai, dan yang tercetak harus
                 rentang alat klinik ini, bukan angka umum. -->
            <div x-show="skdType==='lab' || skdType==='narkoba'" x-cloak class="space-y-3">
              <div class="p-3 rounded-lg bg-purple-50 border border-purple-100">
                <p class="text-[11.5px] text-purple-900 leading-relaxed">
                  Centang pemeriksaan yang <b>benar-benar dikerjakan</b>, lalu isi hasilnya.
                  Yang dicentang tanpa hasil tidak ikut tercetak &mdash; baris kosong pada surat
                  terbaca sebagai &ldquo;diperiksa, hasilnya tidak ada&rdquo;.
                </p>
                <p class="text-[11.5px] text-purple-800 mt-1.5" x-show="!skd.gender" x-cloak>
                  <b>Jenis kelamin pasien belum terisi.</b> Asam urat, Hb, kreatinin, dan HDL
                  punya rentang berbeda untuk laki-laki dan perempuan &mdash; tanpa itu,
                  nilai rujukannya tidak bisa ditentukan dan dikosongkan.
                </p>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div><label class="block text-xs text-gray-600 mb-1">Metode / keterangan pemeriksaan</label>
                  <input type="text" x-model="skd.lab_metode" placeholder="Mis. rapid test, stik, atau nama alat"
                    class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-400/50"></div>
                <div><label class="block text-xs text-gray-600 mb-1">Dipergunakan untuk</label>
                  <input type="text" x-model="skd.lab_keperluan" placeholder="Mis. melamar pekerjaan"
                    class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-400/50"></div>
              </div>

              <template x-for="kel in labKelompok" :key="kel">
                <div x-show="labPanel.some(t => t.kelompok === kel)">
                  <p class="text-[11px] font-bold uppercase tracking-wide text-slate-500 mt-2 mb-1" x-text="kel"></p>
                  <div class="rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                    <template x-for="t in labPanel.filter(x => x.kelompok === kel)" :key="t.key">
                      <div class="p-2.5" :class="labPilih[t.key] ? 'bg-purple-50/40' : 'bg-white'">
                        <label class="flex items-start gap-2.5 cursor-pointer">
                          <input type="checkbox" :checked="labPilih[t.key]" @change="labCentang(t.key)"
                            class="mt-0.5 w-4 h-4 rounded border-slate-300 text-purple-600">
                          <span class="min-w-0 flex-1">
                            <span class="text-[13px] font-medium text-slate-800" x-text="t.nama"></span>
                            <span class="text-[11px] text-slate-400" x-show="t.catatan" x-cloak x-text="' \u00b7 ' + t.catatan"></span>
                          </span>
                        </label>
                        <div x-show="labPilih[t.key]" x-cloak class="mt-2 ml-6.5 pl-1 flex flex-wrap items-end gap-2">
                          <div x-show="t.jenis === 'angka'" class="flex items-end gap-1.5">
                            <div>
                              <label class="block text-[10.5px] text-gray-500 mb-0.5">Hasil</label>
                              <input type="text" inputmode="decimal" :value="labHasil[t.key] || ''" @input="labHasil[t.key] = $event.target.value"
                                class="w-24 px-2.5 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-400/50">
                            </div>
                            <span class="text-[12px] text-slate-500 pb-2" x-text="t.satuan"></span>
                          </div>
                          <div x-show="t.jenis === 'pilihan'">
                            <label class="block text-[10.5px] text-gray-500 mb-0.5">Hasil</label>
                            <select :value="labHasil[t.key] || ''" @change="labHasil[t.key] = $event.target.value"
                              class="px-2.5 py-1.5 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-400/50">
                              <option value="">&mdash; pilih &mdash;</option>
                              <template x-for="p in t.pilihan" :key="p"><option :value="p" x-text="p"></option></template>
                            </select>
                          </div>
                          <div>
                            <label class="block text-[10.5px] text-gray-500 mb-0.5">Nilai rujukan</label>
                            <input type="text" :value="labRujukan[t.key] || ''" @input="labRujukan[t.key] = $event.target.value"
                              class="w-32 px-2.5 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-400/50">
                          </div>
                          <!-- Kelainannya terlihat SEBELUM suratnya terbit,
                               bukan baru ketahuan sesudah dicetak. -->
                          <span x-show="labTanda(t.key)" x-cloak
                            class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-50 text-red-700 mb-1.5"
                            x-text="labTanda(t.key) === 'H' ? 'di atas rujukan' : (labTanda(t.key) === 'L' ? 'di bawah rujukan' : 'perlu perhatian')"></span>
                        </div>
                      </div>
                    </template>
                  </div>
                </div>
              </template>

              <div x-show="skdType==='narkoba'" x-cloak class="p-3 rounded-lg bg-amber-50 border border-amber-200">
                <p class="text-[12px] font-bold text-amber-900">Kesimpulan surat</p>
                <p class="text-[13px] font-semibold text-amber-900 mt-0.5" x-text="labKesimpulan || 'Belum ada golongan narkoba yang dicentang dan diisi hasilnya.'"></p>
                <p class="text-[11px] text-amber-800 leading-relaxed mt-1.5">
                  Kalimat penapisan ikut tercetak pada suratnya. Rapid test urin adalah
                  pemeriksaan skrining: hasil positif perlu konfirmasi laboratorium rujukan,
                  dan hasil negatif tidak meniadakan pemakaian di luar rentang waktu deteksi.
                </p>
              </div>

              <div>
                <label class="block text-xs text-gray-600 mb-1">Catatan tambahan pada surat (opsional)</label>
                <textarea x-model="skd.lab_catatan" rows="2" placeholder="Mis. pasien dianjurkan kontrol ulang 2 minggu"
                  class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-400/50 resize-none"></textarea>
              </div>

              <p class="text-[11.5px] text-slate-500" x-text="labSiap() + ' dari ' + labJumlah + ' pemeriksaan yang dicentang sudah ada hasilnya.'"></p>
            </div>

            <!-- Rujukan. Empat kelompok, mengikuti apa yang benar-benar
                 dibaca dokter penerima: ke mana ditujukan, apa yang sudah
                 diketahui, apa yang sudah dikerjakan, dan apa yang diharapkan.
                 Rujukan tanpa kelompok ketiga membuat dokter penerima
                 mengulang dari nol — termasuk mengulang obat yang sudah
                 masuk. -->
            <div x-show="skdType==='rujukan'" x-cloak class="space-y-3">
              <div class="p-3 rounded-lg bg-indigo-50 border border-indigo-100">
                <p class="text-xs font-semibold text-indigo-900 mb-2">Tujuan Rujukan</p>
                <div class="grid sm:grid-cols-2 gap-3">
                  <div><label class="block text-xs text-gray-600 mb-1">Fasilitas / Rumah Sakit</label><input type="text" x-model="skd.tujuan_faskes" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-400/50" placeholder="cth: RSUD Sultan Syarif Mohamad Alkadrie"></div>
                  <div><label class="block text-xs text-gray-600 mb-1">Kepada (dokter / bagian)</label><input type="text" x-model="skd.tujuan_dokter" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-400/50" placeholder="cth: TS dr. Sp.PD"></div>
                </div>
              </div>

              <div><label class="block text-xs text-gray-600 mb-1">Anamnesis</label><textarea x-model="skd.anamnesis" rows="2" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50 resize-none" placeholder="Keluhan utama & perjalanan penyakit"></textarea></div>

              <div>
                <p class="text-xs text-gray-600 mb-1">Tanda Vital <span class="text-gray-400">(yang kosong tidak ikut dicetak)</span></p>
                <div class="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  <input type="text" x-model="skd.tekanan_darah" class="px-2 py-2 border border-gray-200 rounded-lg text-sm" placeholder="TD">
                  <input type="text" x-model="skd.nadi" class="px-2 py-2 border border-gray-200 rounded-lg text-sm" placeholder="Nadi">
                  <input type="text" x-model="skd.rr" class="px-2 py-2 border border-gray-200 rounded-lg text-sm" placeholder="RR">
                  <input type="text" x-model="skd.suhu" class="px-2 py-2 border border-gray-200 rounded-lg text-sm" placeholder="Suhu">
                  <input type="text" x-model="skd.berat_badan" class="px-2 py-2 border border-gray-200 rounded-lg text-sm" placeholder="BB">
                  <input type="text" x-model="skd.tinggi_badan" class="px-2 py-2 border border-gray-200 rounded-lg text-sm" placeholder="TB">
                </div>
              </div>

              <div><label class="block text-xs text-gray-600 mb-1">Pemeriksaan Fisik</label><textarea x-model="skd.pemeriksaan" rows="2" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50 resize-none" placeholder="Temuan pemeriksaan"></textarea></div>
              <div><label class="block text-xs text-gray-600 mb-1">Pemeriksaan Penunjang <span class="text-gray-400">(bila ada)</span></label><textarea x-model="skd.penunjang" rows="2" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50 resize-none" placeholder="cth: Hb 9,2 g/dL; Rontgen thorax: infiltrat lapang paru kanan"></textarea></div>

              <div class="grid sm:grid-cols-3 gap-3">
                <div class="sm:col-span-2"><label class="block text-xs text-gray-600 mb-1">Diagnosis Kerja</label><input type="text" x-model="skd.diagnosis" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="cth: Anemia gravis suspek perdarahan saluran cerna"></div>
                <div><label class="block text-xs text-gray-600 mb-1">Kode ICD-10</label><input type="text" x-model="skd.icd10" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="cth: D50.0"></div>
              </div>

              <div><label class="block text-xs text-gray-600 mb-1">Terapi yang Sudah Diberikan</label><textarea x-model="skd.terapi" rows="2" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50 resize-none" placeholder="Obat & tindakan yang sudah dikerjakan sebelum dirujuk"></textarea></div>
              <div><label class="block text-xs text-gray-600 mb-1">Alasan Rujukan</label><textarea x-model="skd.alasan" rows="2" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50 resize-none" placeholder="cth: Keterbatasan sarana pemeriksaan endoskopi"></textarea></div>
              <div><label class="block text-xs text-gray-600 mb-1">Harapan Kami</label><input type="text" x-model="skd.harapan" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
            </div>

            <div class="flex gap-2 justify-end mt-5">
              <button @click="skdOpen=false" class="px-4 py-2 rounded-lg text-sm text-gray-600 border border-gray-200">Batal</button>
              <button @click="submitSKD()" class="px-4 py-2 rounded-lg text-sm font-medium text-white" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)">Buat &amp; Cetak Surat</button>
            </div>
          </div>
        </div>
      </main>
    </div>
  </div>`;
}

// Home care: tempatnya tidak menentukan dilayani atas nama siapa, jadi pemilik
// klinik memilihnya saat mengisi kunjungan. Hanya muncul untuk akun Owner.
function akunIniPemilik() {
  return JSON.parse(sessionStorage.getItem('medconnect_user') || '{}')?.role === 'owner';
}
function pilihAtasNama(syarat, kelas = '') {
  if (!akunIniPemilik()) return '';
  return `
            <fieldset x-show="${syarat}" x-cloak data-atas-nama class="${kelas}">
              <legend class="block text-xs text-gray-500 mb-1">Dilayani atas nama (SATUSEHAT)</legend>
              <div class="flex flex-wrap gap-4 text-sm text-gray-700">
                <label class="flex items-center gap-2 cursor-pointer"><input type="radio" value="klinik" x-model="akunSs" class="accent-teal-600"> Klinik</label>
                <label class="flex items-center gap-2 cursor-pointer"><input type="radio" value="praktik" x-model="akunSs" class="accent-teal-600"> Praktik mandiri</label>
              </div>
            </fieldset>`;
}

export function doctorEMRNew(params) {
  const doc = getDoctor();
  const patient = store.getPatient(params.patientId);
  if (!patient) return '<div class="p-8 text-center text-gray-500">Pasien tidak ditemukan</div>';
  // Halaman ini menampilkan panel rujukan berisi kunjungan-kunjungan lama,
  // jadi ia sama terbukanya dengan halaman rekam medis dan dijaga sama.
  if (!aksesRM(params.patientId).boleh) return rmTerkunci(patient);
  const locations = store.getLocationNames();
  window.__icd10 = store.icdAll(ICD10);
  window.__peSystems = CONFIG.PHYSICAL_EXAM_SYSTEMS || [];
  window.__peState = buildPeState(null).state;
  window.__peOtherInit = '';
  // Alamat yang sudah dikenal untuk pasien ini (alamat utama + alamat
  // tambahan dari kunjungan Home Care sebelumnya) -- dipakai untuk mengisi
  // otomatis & memilih cepat kolom alamat Home Care di bawah, bukan
  // mengetik ulang tiap kunjungan.
  window.__homeCareAddrChoices = store.getPatientAddresses(patient.id);
  // Old visits for the reference panel — passed via a global (not embedded in
  // x-data) so free text (anamnesis/therapy/notes) can never break the page.
  // Bila halaman ini dibuka dari daftar Kewajiban Rekam Medis, resep/surat
  // yang sedang dilunasi ikut dibawa supaya tautannya terpasang begitu rekam
  // medisnya tersimpan — bukan menyisakan pekerjaan kedua yang mudah terlupa.
  // Resep Cepat yang ditulis hari ini dikenali sendiri, dari pintu mana pun
  // halaman ini dibuka; '/new/terpisah/0' untuk kunjungan yang memang lain.
  const daftarHutang = store.rmDebtsForVisit(doc && doc.id, patient.id, params.debtKind, params.debtId);
  const hutangIni = daftarHutang[0] || null;
  window.__rmDebt = daftarHutang.map(h => ({ kind: h.kind, id: h.id }));
  // Rekam medis yang diisi belakangan tetap bertanggal hari resep/suratnya dibuat.
  const tanggalAwal = (hutangIni && hutangIni.date) || todayLocal();
  // Dibuka lewat Kunjungan Baru biasa: resep/surat lama yang belum punya rekam
  // medis ditawarkan, satu tombol per tanggal.
  const hutangLama = params.debtKind || !doc ? [] : store.rmDebtsForDoctor(doc.id)
    .filter(h => h.patient_id === patient.id && !daftarHutang.some(x => x.id === h.id))
    .filter((h, i, a) => h.kind !== 'rx' || a.findIndex(x => x.kind === 'rx' && x.date === h.date) === i);
  const oldRecords = store.getRecords(patient.id);
  window.__oldRecords = oldRecords.map(r => ({
    id: r.id, visit_date: r.visit_date || '', diagnosis: r.diagnosis || '', diagnosis_secondary: r.diagnosis_secondary || '', anamnesis: r.anamnesis || '',
    examination: r.examination || '', therapy: r.therapy || '', follow_up_date: r.follow_up_date || '',
    follow_up_notes: r.follow_up_notes || '', notes: r.notes || '',
    vital_signs: r.vital_signs || {},
    // Terapi non-farmakologis (di atas) cuma kalimat bebas -- obat yang
    // sungguhan diresepkan hidup di e-resep, tabel terpisah. Tanpa ini,
    // panel "Riwayat Rekam Medis" yang dibaca dokter sebelum memutuskan
    // terapi kunjungan baru tidak pernah menyebut obat apa yang sudah
    // pernah diberikan.
    prescriptions: store.getPrescriptionsByRecord(r.id).map(rx => ({
      rx_number: rx.rx_number || '', pharmacy_name: (store.getPharmacy(rx.pharmacy_id) || {}).name || '',
      status_label: CONFIG.PRESCRIPTION_STATUS_LABELS[rx.status] || rx.status || '',
      items: store.getPrescriptionItems(rx.id).map(i => ({
        drug_name: i.drug_name || '', display_name: i.display_name || i.drug_name || '',
        dosage: i.dosage || '', frequency: i.frequency || '', time: i.time || '',
        quantity: i.quantity || '', unit: i.unit || '', is_compound: !!i.is_compound,
        compound_details: i.compound_details || '',
      })),
    })),
  }));
  // Resep yang sedang dilunasi sudah berisi obat kunjungan ini; isian kedua
  // hanya mengundang resep ganda.
  const resepSudahAda = !!hutangIni && hutangIni.kind === 'rx';
  const asalTanggal = hutangIni ? ({ rx: 'resep', skd: 'surat', datang: 'kedatangan' })[hutangIni.kind] : '';
  rxSetup(doc, patient, locations[0]);
  // Dua tombol simpan (atas & bawah): formulirnya panjang dan resepnya di ujung.
  const tombolSimpan = `<button type="button" data-simpan @click="belumLengkap() || (rxIsi.length ? kirimOpen = true : saveRecord())" :disabled="saving || saved" class="px-4 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-50" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)"><span x-show="!saving && !saved" x-text="!rxIsi.length ? 'Simpan Rekam Medis' : 'Simpan dan Kirim E-Resep'"></span><span x-show="saving" x-cloak>Menyimpan...</span><span x-show="saved" x-cloak>Tersimpan!</span></button>`;
  return `
  <div x-data="{
    sideOpen: window.innerWidth > 1024,
    visitType: 'consultation',
    visitDate: '${tanggalAwal}',
    form: { anamnesis:'', examination:'', diagnosis:'', diagnosis_code:'', diagnosis_secondary:'', therapy:'', follow_up_date:'', follow_up_notes:'', vital_signs: {td:'',nadi:'',suhu:'',rr:'',spo2:'',bb:'',tb:''}, notes:'', location:'${locations[0]}', location_detail:'', visit_type:'consultation' },
    homeCareAddrChoices: window.__homeCareAddrChoices || [],
    akunSs: '',
    akunUntuk(lokasi) { return lokasi === 'Home Care' && this.akunSs ? { satusehat_akun: this.akunSs } : {}; },
    // Begitu Lokasi diganti ke Home Care, kolom alamatnya diisi otomatis
    // dengan alamat pasien yang sudah dikenal (bukan dibiarkan kosong) --
    // tapi HANYA kalau dokter belum mengetik apa pun di situ, supaya
    // gonta-ganti pilihan Lokasi tidak menimpa alamat yang sudah diketik.
    onLokasiBerubah() {
      if (this.form.location === 'Home Care' && !this.form.location_detail) this.form.location_detail = this.homeCareAddrChoices[0] || '';
      this.kopIkutTempat(this.form.location);
    },
    ${physicalExamXData()}
    icdSearch: '', icdResults: [], icdOpen: false, icdSearch2: '', icdResults2: [], icdOpen2: false, secondaries: [],
    ${icdMethods()}
    ${secondaryDxMethods()}
    vaxForm: { vaccine_name:'', vaccine_brand:'', vax_mode:'series', dose_number:1, total_doses:1, batch_number:'', dose_schedule:[], booster_interval_months:12, next_dose_date:'', location:'${locations[0]}', notes:'' },
    ${drafFormXData()}
    simpanGalat: '', vaksinTercatat: false,
    saving: false, saved: false, hutangRm: window.__rmDebt || [], tautGalat: '', resepSudahAda: ${resepSudahAda},
    updateDoseSchedule() {
      const currentDose = parseInt(this.vaxForm.dose_number) || 1;
      const totalDoses = parseInt(this.vaxForm.total_doses) || 1;
      if (this.vaxForm.vax_mode === 'series' && totalDoses > 1) {
        // Tanggal yang sudah diketik dipertahankan; yang kosong diisi
        // otomatis dari pola vaksinnya (mis. Hepatitis B bulan 0-1-6).
        const newSchedule = window.__store.vaxRencana({ ...this.vaxForm, patient_id: '${patient.id}', date_given: this.visitDate,
          dose_number: currentDose, total_doses: totalDoses, lama: this.vaxForm.dose_schedule || [] });
        this.vaxForm.dose_schedule = newSchedule;
        this.vaxForm.next_dose_date = newSchedule.length > 0 ? newSchedule[0].date : '';
      } else {
        this.vaxForm.dose_schedule = [];
      }
    },
    get vaxPola() { return this.vaxForm.vax_mode === 'series' ? window.__store.vaxPola(this.vaxForm.vaccine_name, this.vaxForm.vaccine_brand) : null; },
    // Nama/merk vaksin dikenali (mis. Hepatitis B) → total dosis & tanggal
    // dosis berikutnya langsung terisi. Tetap bisa diubah sebelum disimpan.
    cekPolaVaksin() {
      const p = this.vaxPola;
      if (!p) return;
      if ((parseInt(this.vaxForm.total_doses) || 1) < p.bulan.length) this.vaxForm.total_doses = p.bulan.length;
      this.updateDoseSchedule();
    },
    isiOtomatisVax() {
      this.vaxForm.dose_schedule = window.__store.vaxRencana({ ...this.vaxForm, patient_id: '${patient.id}', date_given: this.visitDate, lama: this.vaxForm.dose_schedule || [], timpa: true });
      this.vaxForm.next_dose_date = this.vaxForm.dose_schedule.length ? this.vaxForm.dose_schedule[0].date : '';
    },
    // Obat ditulis sekali, di e-resep kunjungan ini. Tidak disalin ke kolom
    // rekam medis: Terapi Farmakologis yang tampil di sana adalah resepnya.
    ${rxKunjunganXData({ doc, patient, alergi: 'this.riw.alergi', aktif: "this.visitType !== 'vaccination'" })}
    get kurang() {
      const k = [];
      if (this.visitType !== 'vaccination') { if (!this.form.anamnesis) k.push('anamnesis'); if (!this.form.diagnosis) k.push('diagnosis utama'); }
      if (this.visitType !== 'consultation' && !this.vaxForm.vaccine_name) k.push('nama vaksin');
      if (this.form.location === 'Home Care' && !this.form.location_detail.trim()) k.push('alamat Home Care');
      return k.concat(this.rxKurang);
    },
    saveRecord() {
      if (this.rxIsi.length && !this.rxAlergiSetuju()) return;
      this.saving = true; this.simpanGalat = '';
      const self = this;
      const gagal = function(r) {
        if (!r || !r.error) return false;
        self.saving = false; self.kirimOpen = false;
        self.simpanGalat = r.error + ' Isiannya masih ada di sini. Periksa internet, lalu tekan Simpan lagi.';
        window.scrollTo(0, 0);
        return true;
      };
      setTimeout(async function() {
        // Riwayat yang diketik tapi belum disimpan ikut disimpan di sini. Kalau
        // gagal, rekam medisnya tetap disimpan dan dokternya diberi tahu.
        if (!(await self.simpanRiwayat())) window.__showToast && window.__showToast('Riwayat belum tersimpan', self.riw.galat);
        self.form.visit_type = self.visitType;
        // Yang sudah diketik tapi belum ditekan Tambah tetap ikut tersimpan.
        self.addSecondary();
        self.form.diagnosis_secondary = self.secondaries.join('; ');
        var result = null, rmVaksin = null;
        if (self.visitType === 'consultation' || self.visitType === 'both') {
          self.form.examination = self.peCompile();
          result = await window.__store.createRecord({patient_id:'${patient.id}', doctor_id:'${doc?.id}', ...self.form, visit_date: self.visitDate, ...self.akunUntuk(self.form.location)}, { tolakGagal: true });
          if (gagal(result)) return;
        }
        if (self.visitType === 'vaccination' || self.visitType === 'both') {
          const vd = {...self.vaxForm};
          if (vd.vax_mode === 'booster') {
            const given = new Date(self.visitDate);
            const next = new Date(given);
            next.setMonth(next.getMonth() + parseInt(vd.booster_interval_months));
            vd.next_dose_date = next.toLocaleDateString('en-CA');
            vd.total_doses = 1;
          } else {
            vd.next_dose_date = vd.dose_schedule && vd.dose_schedule.length > 0 ? vd.dose_schedule[0].date : '';
          }
          // Percobaan ulang tidak mencatat vaksinasi yang sama dua kali.
          if (!self.vaksinTercatat) window.__store.createVaccination({patient_id:'${patient.id}', administered_by:'${doc?.id}', date_given: self.visitDate, ...vd});
          self.vaksinTercatat = true;
          if (self.visitType === 'vaccination') {
            const followDate = vd.next_dose_date || '';
            const modeLabel = vd.vax_mode === 'booster' ? ' (Booster tiap '+vd.booster_interval_months+' bulan)' : ' Dosis '+vd.dose_number+'/'+vd.total_doses;
            rmVaksin = await window.__store.createRecord({patient_id:'${patient.id}', doctor_id:'${doc?.id}', visit_type:'vaccination', visit_date: self.visitDate, location:vd.location, ...self.akunUntuk(vd.location), anamnesis:'Vaksinasi '+vd.vaccine_name+' '+vd.vaccine_brand+modeLabel, diagnosis:'Vaksinasi '+vd.vaccine_name, therapy:'Pemberian vaksin '+vd.vaccine_brand+modeLabel, vital_signs:self.form.vital_signs, follow_up_date:followDate, follow_up_notes:vd.vax_mode==='booster'?'Booster berikutnya':'Vaksin dosis berikutnya', notes:'Batch: '+vd.batch_number }, { tolakGagal: true });
            if (gagal(rmVaksin)) return;
          }
        }
        const savedId = result && result.id ? String(result.id) : '';
        // Melunasi kewajiban rekam medis: tautkan resep/suratnya sekarang juga.
        if (savedId) {
          let terpasang = 0;
          for (const h of self.hutangRm) {
            const t = await window.__store.linkRecordTo(h.kind, h.id, result.id);
            if (t && t.error) { self.tautGalat = t.error; window.__showToast && window.__showToast('Belum tertaut', t.error); }
            else terpasang++;
          }
          if (terpasang) window.__showToast && window.__showToast('Tertaut', 'Rekam medis ini menjadi dasar dokumen tersebut.');
        }
        const rmLab = String((result || rmVaksin || {}).id || '');
        if (rmLab && window.__labKunjungan && window.__labKunjungan.labPasien === '${patient.id}') await window.__labKunjungan.sambung(rmLab);
        self.rmBaru = result;
        if (result && self.rxIsi.length) await self.kirimResepKunjungan();
        self.rmTagihan = String((result || rmVaksin || {}).id || '');
        if (self.tgTampil && self.rmTagihan) { self.saving = true; await self.tgSimpan('${patient.id}', self.rmTagihan); }
        self.saving = false; self.kirimOpen = false; self.saved = true;
      }, 400);
    },
    ${riwayatXData(patient.id)}
    oldRecords: window.__oldRecords || [], selectedOldId: '', oldPanelOpen: window.innerWidth > 1024,
    get selectedOld() { return this.oldRecords.find(r => r.id === this.selectedOldId) || null; },
    fmtOldDate(d) { if (!d) return '-'; const dt = new Date(d); return isNaN(dt) ? d : dt.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }); },
    ${suaraXData(patient.id)}
    kedatangan: null,
    ...window.tagihanKunjungan(),
    get tgTampil() { return this.tgBoleh && this.visitDate === '${todayLocal()}' && window.__diKlinik(this.visitType === 'vaccination' ? this.vaxForm.location : this.form.location); },
    async simpanTagihan() { this.saving = true; await this.tgSimpan('${patient.id}', this.rmTagihan); this.saving = false; },
    rmTagihan: '',
    // TTV yang sudah diambil di depan (mis. oleh perawat) dituangkan ke
    // formulir supaya dokter tidak mengetik ulang -- tapi HANYA kalau
    // formnya masih kosong. Dokter yang sudah mulai mengisi sendiri tidak
    // boleh ditimpa diam-diam oleh data yang datang belakangan.
    async cekKedatangan() {
      try { this.kedatangan = await window.__store.fetchCheckinForPatientToday('${patient.id}', '${tanggalAwal}'); } catch (e) { this.kedatangan = null; }
      if (this.kedatangan) window.__jaga.otomatis(() => {
        if (this.kedatangan.td && !this.form.vital_signs.td) this.form.vital_signs.td = this.kedatangan.td;
        if (this.kedatangan.nadi && !this.form.vital_signs.nadi) this.form.vital_signs.nadi = window.__store.angkaTtv(this.kedatangan.nadi);
        if (this.kedatangan.suhu && !this.form.vital_signs.suhu) this.form.vital_signs.suhu = window.__store.angkaTtv(this.kedatangan.suhu);
        if (this.kedatangan.bb && !this.form.vital_signs.bb) this.form.vital_signs.bb = window.__store.angkaTtv(this.kedatangan.bb);
        if (this.kedatangan.tb && !this.form.vital_signs.tb) this.form.vital_signs.tb = window.__store.angkaTtv(this.kedatangan.tb);
        window.__store.mulaiPeriksa(this.kedatangan);
      });
    },
    // Draftnya dituangkan lebih dulu, supaya ringkasan suara yang menunggu dan
    // TTV dari perawat ditambahkan ke isian dokter, bukan ditimpa olehnya.
    mulaiHalaman() {
      const draf = window.__jaga.pasang(this, {
        judul: 'Rekam medis', nama: window.__rxPasienNama, pasienId: '${patient.id}', suara: true,
        ambil: () => ({ visitType: this.visitType, visitDate: this.visitDate, form: this.form, akunSs: this.akunSs, pe: this.pe, peOther: this.peOther,
          icdSearch: this.icdSearch, icdSearch2: this.icdSearch2, secondaries: this.secondaries, vaxForm: this.vaxForm, vaksinTercatat: this.vaksinTercatat, items: this.items, notes: this.notes, tgIsi: this.tgIsi, suaraHasil: this.suaraHasil,
          riw: this.riwBerubah ? { alergi: this.riw.alergi, penyakit: this.riw.penyakit } : null }),
        isi: d => { const { riw, tgIsi, ...lain } = d; Object.assign(this, lain); },
      });
      this.cekKedatangan();
      this.muatRiwayat().then(() => { if (draf && draf.riw) { this.riw.alergi = draf.riw.alergi; if (!this.riw.galatMuat) this.riw.penyakit = draf.riw.penyakit; this.riw.edit = true; } });
      this.pasangSuara();
      const tagihan = ${resepSudahAda ? `window.__store.tagihanResepHariIni('${patient.id}', '${doc?.id}')` : 'Promise.resolve(null)'};
      tagihan.then(t => { this.tgMulai(t); if (draf && draf.tgIsi.length && !this.tgTerkunci()) this.tgIsi = draf.tgIsi; });
    }
  }" x-init="mulaiHalaman()" class="min-h-screen bg-wash">
    ${doctorSidebar('emr')}
    <div class="transition-all duration-300" :class="sideOpen ? 'lg:ml-64' : 'ml-0'">
      ${doctorHeader(doc)}
      <main class="p-4 lg:p-6 max-w-7xl mx-auto">
        <div class="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div class="flex items-center gap-2 text-sm text-gray-500"><a href="#/doctor/emr/${patient.id}" class="hover:text-teal-600 transition">${escHtml(patient.full_name)}</a><span>/</span><span class="text-gray-800 font-medium">Kunjungan Baru</span>
            <span x-show="kedatangan" x-cloak class="px-2.5 py-1 rounded-full text-[11px] font-bold" :class="kedatangan && kedatangan.payment_type === 'bpjs' ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-700'" x-text="kedatangan && (kedatangan.umroh ? 'Umroh' + (kedatangan.travel ? ' · ' + kedatangan.travel : '') : kedatangan.payment_type === 'bpjs' ? 'BPJS' : 'Umum')"></span>
            <button type="button" x-show="kedatangan && kedatangan.umroh" x-cloak @click="window.__lihatPaspor(kedatangan.patient_id)" class="text-[11.5px] font-semibold text-brand-dark underline">Lihat paspor</button>
          </div>

          <div class="flex flex-wrap gap-2">
            ${tombolSimpan}
            <a href="#/doctor/emr/${patient.id}" class="px-4 py-2 rounded-lg text-sm font-medium text-gray-600 border border-gray-200">Batal</a>
          </div>
          ${drafFormJam()}
        </div>
        <p x-show="simpanGalat" x-cloak data-simpan-galat role="alert" class="mb-4 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-medium" x-text="simpanGalat"></p>
        ${drafFormInfo()}
        ${kartuDraf({ pasienId: patient.id, rekaman: false })}
        ${hutangIni ? `
        <div data-hutang-rm class="mb-4 px-4 py-3 rounded-2xl bg-amber-50 border-2 border-amber-200">
          <p class="text-sm font-bold text-amber-900">${resepSudahAda ? 'Rekam medis untuk resep yang sudah dikirim' : 'Melunasi kewajiban rekam medis'}</p>
          <p data-tanggal-rm class="text-[13px] text-amber-900 mt-1">Tanggal ${asalTanggal}: <b>${tanggalHari(hutangIni.date)}</b></p>
          <p class="text-[12.5px] text-amber-900 break-words">Konsultasi sebelumnya: ${escHtml(teksKunjunganSebelum(patient.id, hutangIni.date))}</p>
          ${daftarHutang.map(h => `<p class="text-[12.5px] text-amber-900 leading-relaxed mt-0.5 break-words"><b>${escHtml(h.label)}</b>: ${escHtml(h.detail)}</p>`).join('')}
          <p class="text-[12px] text-amber-800 leading-relaxed mt-0.5">${resepSudahAda ? 'Resepnya tersambung ke rekam medis ini saat disimpan dan tidak dikirim ulang.' : 'Tautannya dipasang otomatis begitu tersimpan.'}</p>
          ${resepSudahAda && !params.debtKind ? `<a href="#/doctor/emr/${patient.id}/new/terpisah/0" class="inline-block mt-1.5 text-[12px] font-semibold text-amber-900 underline">Ini kunjungan lain, jangan sambungkan</a>` : ''}
        </div>` : ''}
        ${hutangLama.length ? `
        <div data-hutang-lama class="mb-4 px-4 py-3 rounded-2xl bg-amber-50 border border-amber-200">
          <p class="text-sm font-bold text-amber-900">Pasien ini masih punya kewajiban rekam medis</p>
          <p class="text-[12px] text-amber-800 mt-0.5">Untuk melunasinya, pilih tanggalnya. Tanggal kunjungan akan terisi sendiri.</p>
          <div class="flex flex-wrap gap-2 mt-2">${hutangLama.map(h => `<a href="#/doctor/emr/${patient.id}/new/${h.kind}/${h.id}" class="px-3 py-1.5 rounded-lg text-xs font-semibold text-amber-900 bg-white border border-amber-300">${RM_JENIS[h.kind]} ${tanggalHari(h.date)}</a>`).join('')}</div>
        </div>` : ''}
        <div class="grid lg:grid-cols-[1fr_320px] gap-4 items-start">
        <div class="min-w-0">
        <div class="bg-white border border-slate-100 rounded-3xl p-4 mb-4">
          <div class="flex items-center gap-4"><div class="w-12 h-12 rounded-xl flex items-center justify-center text-lg font-bold text-white" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)">${patient.full_name.split(' ').map(n=>n[0]).join('').slice(0,2)}</div><div><h3 class="font-bold text-gray-800">${escHtml(patient.full_name)}</h3><p class="text-sm text-gray-500">${escHtml(patient.gender)}, ${patient.birth_date ? Math.floor((Date.now()-new Date(patient.birth_date))/(365.25*24*60*60*1000))+' thn' + (patient.birth_date_estimated ? ' (perkiraan)' : '') : '-'} | Gol. ${escHtml(patient.blood_type || '-')}</p></div></div>
          ${riwayatCard()}
        </div>
        <div class="bg-white border border-slate-100 rounded-3xl p-4 mb-4 lg:hidden">
          <button type="button" @click="oldPanelOpen=!oldPanelOpen" class="w-full flex items-center justify-between text-sm font-semibold text-gray-800"><span>📋 Riwayat Rekam Medis (<span x-text="oldRecords.length"></span>)</span><svg class="w-4 h-4 text-gray-400 transition" :class="oldPanelOpen && 'rotate-180'" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/></svg></button>
          <div x-show="oldPanelOpen" x-cloak class="mt-3">${oldRecordsPanelInner()}</div>
        </div>
        ${suaraCard()}
        ${labKartu({ pasien: patient.id, dokter: doc?.id || '' })}
        <div class="bg-white border border-slate-100 rounded-3xl p-4 mb-4">
          <h4 class="font-semibold text-gray-800 mb-3">Tipe Kunjungan & Lokasi</h4>
          <div class="grid sm:grid-cols-3 gap-3">
            <div>
              <label class="block text-xs text-gray-500 mb-1">Tipe Kunjungan *</label>
              <div class="flex flex-wrap gap-2">
                <button @click="visitType='consultation'" :class="visitType==='consultation' ? 'bg-teal-600 text-white' : 'bg-gray-100 text-gray-600'" class="px-3 py-2 rounded-lg text-xs font-medium transition">Konsultasi</button>
                <button @click="visitType='vaccination'" :class="visitType==='vaccination' ? 'bg-purple-600 text-white' : 'bg-gray-100 text-gray-600'" class="px-3 py-2 rounded-lg text-xs font-medium transition">Vaksinasi</button>
                <button @click="visitType='both'" :class="visitType==='both' ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600'" class="px-3 py-2 rounded-lg text-xs font-medium transition">Keduanya</button>
              </div>
              <p class="text-xs text-gray-400 mt-1" x-show="visitType==='both'">Akan membuat 2 rekam medis terpisah (konsultasi + vaksinasi) di waktu yang sama.</p>
            </div>
            <div><label class="block text-xs text-gray-500 mb-1">Tanggal Kunjungan *</label><input type="date" x-model="visitDate" @change="vaxPola && isiOtomatisVax()" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50">${hutangIni ? `<p x-show="visitDate === '${tanggalAwal}'" class="text-[11px] text-amber-700 mt-1">Terisi otomatis dari tanggal ${asalTanggal}.</p>` : ''}</div>
            <div><label class="block text-xs text-gray-500 mb-1">Lokasi / Tempat *</label><select x-model="form.location" @change="onLokasiBerubah()" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50">${locations.map(l=>`<option>${l}</option>`).join('')}<option>Lainnya</option></select></div>
            ${pilihAtasNama("form.location === 'Home Care'", 'sm:col-span-3')}
            <div x-show="form.location === 'Home Care'" x-cloak class="sm:col-span-3">
              <label class="block text-xs text-gray-500 mb-1">Alamat Home Care (rumah yang dikunjungi) *</label>
              <input type="text" x-model="form.location_detail" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="Alamat lengkap tempat kunjungan" ${wajib('alamat Home Care')}>${wajibKet('alamat Home Care')}
              <template x-if="homeCareAddrChoices.length > 1">
                <div class="flex flex-wrap items-center gap-1.5 mt-1.5">
                  <span class="text-[11px] text-gray-400">Alamat lain milik pasien:</span>
                  <template x-for="addr in homeCareAddrChoices" :key="addr">
                    <button type="button" @click="form.location_detail = addr" class="px-2 py-0.5 rounded-full text-[11px] border transition" :class="form.location_detail === addr ? 'bg-teal-600 text-white border-teal-600' : 'bg-white text-gray-600 border-gray-200 hover:border-teal-300'" x-text="addr.length > 32 ? addr.slice(0, 32) + '…' : addr"></button>
                  </template>
                </div>
              </template>
            </div>
          </div>
        </div>
        <div class="space-y-4">
          <div class="bg-white border border-slate-100 rounded-3xl p-4">
            <h4 class="font-semibold text-gray-800 mb-3 flex items-center gap-2"><svg class="w-5 h-5 text-teal-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"/></svg> Vital Signs</h4>
            <div class="grid grid-cols-3 lg:grid-cols-7 gap-3">
              <div><label class="block text-xs text-gray-500 mb-1">TD (mmHg)</label><input type="text" x-model="form.vital_signs.td" class="w-full px-2 py-2 border border-gray-200 rounded-lg text-sm text-center focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="120/80"></div>
              <div><label class="block text-xs text-gray-500 mb-1">Nadi (x/m)</label><input type="number" x-model="form.vital_signs.nadi" class="w-full px-2 py-2 border border-gray-200 rounded-lg text-sm text-center focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="80"></div>
              <div><label class="block text-xs text-gray-500 mb-1">Suhu (C)</label><input type="number" step="0.1" x-model="form.vital_signs.suhu" class="w-full px-2 py-2 border border-gray-200 rounded-lg text-sm text-center focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="36.5"></div>
              <div><label class="block text-xs text-gray-500 mb-1">RR (x/m)</label><input type="number" x-model="form.vital_signs.rr" class="w-full px-2 py-2 border border-gray-200 rounded-lg text-sm text-center focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="18"></div>
              <div><label class="block text-xs text-gray-500 mb-1">SpO2 (%)</label><input type="number" x-model="form.vital_signs.spo2" class="w-full px-2 py-2 border border-gray-200 rounded-lg text-sm text-center focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="98"></div>
              <div><label class="block text-xs text-gray-500 mb-1">BB (kg)</label><input type="number" x-model="form.vital_signs.bb" class="w-full px-2 py-2 border border-gray-200 rounded-lg text-sm text-center focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="70"></div>
              <div><label class="block text-xs text-gray-500 mb-1">TB (cm)</label><input type="number" x-model="form.vital_signs.tb" class="w-full px-2 py-2 border border-gray-200 rounded-lg text-sm text-center focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="170"></div>
            </div>
          </div>
          <!-- PEMERIKSAAN FISIK (Objektif) — setelah TTV -->
          <template x-if="visitType==='consultation' || visitType==='both'">
            ${physicalExamCard()}
          </template>
          <!-- KONSULTASI SECTION -->
          <template x-if="visitType==='consultation' || visitType==='both'">
            <div class="space-y-4">
              <div class="bg-white border border-slate-100 rounded-3xl p-4">
                <h4 class="font-semibold text-gray-800 mb-3">Anamnesis *</h4>
                <textarea x-model="form.anamnesis" rows="4" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50 resize-none" placeholder="Keluhan utama, riwayat penyakit sekarang, riwayat penyakit dahulu..." ${wajib('anamnesis')}></textarea>${wajibKet('anamnesis')}
              </div>
              <div class="grid lg:grid-cols-2 gap-4">
                <div class="bg-white border border-slate-100 rounded-3xl p-4">
                  <h4 class="font-semibold text-gray-800 mb-3 flex items-center gap-2"><svg class="w-4 h-4 text-teal-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"/></svg> Diagnosis Utama (ICD-10) *</h4>
                  <div class="relative" @click.away="icdOpen=false">
                    <div class="relative"><svg class="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
                    <input type="text" x-model="icdSearch" @input="searchICD(icdSearch,1)" @focus="searchICD(icdSearch,1)" class="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="Cari kode ICD-10 atau nama penyakit..." ${wajib('diagnosis utama')}></div>${wajibKet('diagnosis utama', 'Belum diisi. Pilih diagnosisnya dari daftar.')}
                    <div x-show="icdOpen" x-cloak class="absolute z-20 w-full mt-1 bg-white border border-gray-200 rounded-xl shadow-lg max-h-56 overflow-y-auto">
                      <template x-for="item in icdResults" :key="item.code">
                        <button type="button" @mousedown.prevent="selectICD(item,1)" class="w-full text-left px-3 py-2.5 hover:bg-teal-50 transition border-b border-gray-50">
                          <div class="flex items-center gap-2"><span class="px-1.5 py-0.5 rounded bg-teal-100 text-teal-700 text-xs font-mono font-bold flex-shrink-0" x-text="item.code"></span><span class="text-sm text-gray-800 font-medium" x-text="item.name_id"></span></div>
                          <p class="text-xs text-gray-400 mt-0.5 pl-10" x-text="item.name"></p>
                        </button>
                      </template>

                      ${icdBaruBox(1)}
                    </div>
                  </div>
                  <div x-show="form.diagnosis" x-cloak class="mt-2 px-3 py-2 rounded-lg bg-teal-50 border border-teal-200 text-sm text-teal-800 flex items-center gap-2">
                    <svg class="w-4 h-4 text-teal-600 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
                    <span x-text="form.diagnosis" class="font-medium"></span>
                    <button type="button" @click="form.diagnosis='';icdSearch=''" class="ml-auto text-teal-400 hover:text-teal-700"><svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg></button>
                  </div>
                  ${secondaryDxCard()}
                </div>
                <div class="bg-white border border-slate-100 rounded-3xl p-4">
                  <h4 class="font-semibold text-gray-800 mb-3">Terapi Non-Farmakologis</h4>
                  <textarea x-model="form.therapy" rows="4" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50 resize-none" placeholder="Rencana terapi, tindakan, edukasi pasien..."></textarea>
                </div>
              </div>
              <div class="bg-white border border-slate-100 rounded-3xl p-4">
                <h4 class="font-semibold text-gray-800 mb-3">Jadwal Kontrol Ulang</h4>
                <div class="grid sm:grid-cols-2 gap-3">
                  <div><label class="block text-xs text-gray-500 mb-1">Tanggal Kontrol</label><input type="date" x-model="form.follow_up_date" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
                  <div><label class="block text-xs text-gray-500 mb-1">Catatan</label><input type="text" x-model="form.follow_up_notes" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="Tujuan kontrol ulang"></div>
                </div>
              </div>
            </div>
          </template>
          <!-- VAKSINASI SECTION -->
          <template x-if="visitType==='vaccination' || visitType==='both'">
            <div class="bg-white rounded-xl border-2 border-purple-200 shadow-sm p-4">
              <h4 class="font-semibold text-purple-800 mb-4 flex items-center gap-2"><span class="text-lg">💉</span> Data Vaksinasi</h4>
              <!-- Mode Selection -->
              <div class="mb-4 p-3 rounded-lg bg-purple-50 border border-purple-100">
                <label class="block text-xs text-purple-700 font-semibold mb-2">Tipe Vaksinasi</label>
                <div class="flex gap-2">
                  <button type="button" @click="vaxForm.vax_mode='series'; updateDoseSchedule()" :class="vaxForm.vax_mode==='series' ? 'bg-purple-600 text-white' : 'bg-white text-purple-700 border border-purple-200'" class="px-4 py-2 rounded-lg text-xs font-medium transition">
                    Seri Dosis <span class="opacity-70">(HPV, HepB, MR)</span>
                  </button>
                  <button type="button" @click="vaxForm.vax_mode='booster'" :class="vaxForm.vax_mode==='booster' ? 'bg-purple-600 text-white' : 'bg-white text-purple-700 border border-purple-200'" class="px-4 py-2 rounded-lg text-xs font-medium transition">
                    Booster Berkala <span class="opacity-70">(Influenza, Typhoid)</span>
                  </button>
                </div>
              </div>
              <div class="grid grid-cols-2 lg:grid-cols-3 gap-3">
                <div><label class="block text-xs text-gray-500 mb-1">Nama Vaksin *</label><input type="text" x-model="vaxForm.vaccine_name" @change="cekPolaVaksin()" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-400/50" placeholder="HPV, Influenza, Hepatitis B..." ${wajib('nama vaksin')}>${wajibKet('nama vaksin')}</div>
                <div><label class="block text-xs text-gray-500 mb-1">Merk Vaksin *</label><input type="text" x-model="vaxForm.vaccine_brand" @change="cekPolaVaksin()" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-400/50" placeholder="Gardasil 9, Influvac..."></div>
                <div><label class="block text-xs text-gray-500 mb-1">Batch Number *</label><input type="text" x-model="vaxForm.batch_number" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-400/50" placeholder="GRD9-2026-XX"></div>
                <!-- Seri Dosis Fields -->
                <template x-if="vaxForm.vax_mode==='series'">
                  <div><label class="block text-xs text-gray-500 mb-1">Dosis Ke- *</label><input type="number" x-model.number="vaxForm.dose_number" min="1" @change="updateDoseSchedule()" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-400/50"></div>
                </template>
                <template x-if="vaxForm.vax_mode==='series'">
                  <div><label class="block text-xs text-gray-500 mb-1">Total Dosis *</label><input type="number" x-model.number="vaxForm.total_doses" min="1" max="10" @change="updateDoseSchedule()" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-400/50"></div>
                </template>
                <!-- Booster Fields -->
                <template x-if="vaxForm.vax_mode==='booster'">
                  <div><label class="block text-xs text-gray-500 mb-1">Interval Booster *</label>
                    <select x-model="vaxForm.booster_interval_months" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-400/50">
                      <option value="6">Setiap 6 bulan</option>
                      <option value="12">Setiap 1 tahun</option>
                      <option value="24">Setiap 2 tahun</option>
                      <option value="36">Setiap 3 tahun</option>
                      <option value="60">Setiap 5 tahun</option>
                      <option value="120">Setiap 10 tahun</option>
                    </select>
                  </div>
                </template>
                <div><label class="block text-xs text-gray-500 mb-1">Lokasi Vaksinasi</label><select x-model="vaxForm.location" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-400/50">${locations.map(l=>`<option>${l}</option>`).join('')}</select></div>
                ${pilihAtasNama("visitType === 'vaccination' && vaxForm.location === 'Home Care'", 'sm:col-span-2')}
                <div class="col-span-2"><label class="block text-xs text-gray-500 mb-1">Catatan KIPI / Lainnya</label><input type="text" x-model="vaxForm.notes" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-400/50" placeholder="Reaksi pasca vaksinasi, dll"></div>
              </div>
              <!-- Dynamic Dose Schedule (Seri Dosis) -->
              <template x-if="vaxForm.vax_mode==='series' && vaxForm.dose_schedule.length > 0">
                <div class="mt-4 p-3 rounded-lg bg-blue-50 border border-blue-100">
                  <div class="flex items-center justify-between gap-2 mb-2 flex-wrap">
                    <label class="block text-xs text-blue-700 font-semibold">Jadwal Dosis Berikutnya</label>
                    <button type="button" x-show="vaxPola" @click="isiOtomatisVax()" class="px-2 py-1 rounded text-[11px] font-medium text-blue-700 bg-white border border-blue-200 hover:bg-blue-100" x-text="'Isi otomatis (bulan ' + (vaxPola ? vaxPola.bulan.join(', ') : '') + ')'"></button>
                  </div>
                  <p x-show="vaxPola" class="text-[11px] text-blue-600 mb-2" x-text="'Terisi otomatis mengikuti jadwal ' + (vaxPola ? vaxPola.nama + ' bulan ke-' + vaxPola.bulan.join(', ') : '') + ' dari dosis pertama. Boleh diubah.'"></p>
                  <div class="grid grid-cols-2 lg:grid-cols-3 gap-2">
                    <template x-for="(sched, si) in vaxForm.dose_schedule" :key="si">
                      <div>
                        <label class="block text-xs text-blue-600 mb-1" x-text="'Dosis ke-'+sched.dose+' *'"></label>
                        <input type="date" x-model="sched.date" class="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-400/50">
                      </div>
                    </template>
                  </div>
                </div>
              </template>
              <!-- Booster Info -->
              <template x-if="vaxForm.vax_mode==='booster'">
                <div class="mt-4 p-3 rounded-lg bg-amber-50 border border-amber-100">
                  <p class="text-xs text-amber-700"><span class="font-semibold">Info:</span> Sistem akan otomatis membuat pengingat booster berikutnya setiap <span x-text="vaxForm.booster_interval_months"></span> bulan. Pengingat ini akan terus muncul di jadwal pasien secara berulang.</p>
                </div>
              </template>
            </div>
          </template>
          <!-- E-RESEP -->
          ${resepSudahAda ? '' : `<template x-if="visitType==='consultation' || visitType==='both'">
            ${eResepKunjungan()}
          </template>`}
          <div x-show="tgTampil" x-cloak data-tagihan-klinik class="bg-white border border-slate-100 rounded-3xl p-4">
            <h4 class="font-semibold text-gray-800">Tagihan Klinik</h4>
            <p class="text-xs text-gray-500 mt-0.5 mb-3">Centang yang ditagih. Setelah disimpan, pasien muncul di kasir dengan tagihan ini. Kosongkan bila tidak ada biaya.</p>
            ${tagihanIsian("rxIsi")}
          </div>
          <div class="flex flex-wrap items-center justify-end gap-3">
            <p x-show="kurang.length && !saved" class="text-xs text-gray-600" x-text="'Belum diisi: ' + kurang.join(', ')"></p>
            ${tombolSimpan}
          </div>
        </div>
        </div>
        <aside class="hidden lg:block bg-white border border-slate-100 rounded-3xl p-4 sticky top-4">
          <h4 class="font-semibold text-gray-800 mb-3">📋 Riwayat Rekam Medis (<span x-text="oldRecords.length"></span>)</h4>
          ${oldRecordsPanelInner()}
        </aside>
        </div>
        ${rxKirimModal('saveRecord()', 'saving')}
        ${rxRiwayatModal()}
        ${fotoResepModal('window.__rxPasienNama')}
${hasilSimpanKunjungan(patient.id, 'saved', true)}
      </main>
    </div>
  </div>`;
}

export function doctorRecords() {
  const doc = getDoctor();
  const allRecords = store.getRecordsByDoctor(doc?.id);
  // Dikelompokkan per hari kunjungan, bernomor menurut urutan datangnya.
  const perHari = [];
  allRecords.forEach(r => {
    if (!perHari.length || perHari[perHari.length - 1].hari !== r.visit_date) perHari.push({ hari: r.visit_date, isi: [] });
    perHari[perHari.length - 1].isi.push(r);
  });
  const jamDaftar = new Map((store.data.patient_checkins || []).filter(c => c.medical_record_id).map(c => [c.medical_record_id, c.created_at]));
  const teksCari = r => ((store.getPatient(r.patient_id)?.full_name || 'N/A') + ' ' + (r.diagnosis || '') + ' ' + (r.diagnosis_secondary || '')).toLowerCase();
  // Pemilih pasien di tombol "+ Kunjungan Baru" memuat SELURUH pasien klinik.
  // Inilah tempat seorang dokter memilih siapa yang akan ia periksa; daftar
  // yang disaring per dokter membuat pasien dokter lain tidak bisa dipilih
  // sama sekali.
  //
  // Daftar KUNJUNGAN di bawah tetap hanya milik dokter ini
  // (store.getRecordsByDoctor di atas) — yang dibuka adalah pintunya, bukan
  // isi panel rekam medisnya.
  window.__recordPatients = store.getPatients()
    .map(p => ({ id: p.id, full_name: p.full_name || '', rm_number: p.rm_number || '', nik: p.nik || '' }));
  return `
  <div x-data="{ sideOpen: window.innerWidth > 1024, search: '', pickOpen: false, pickSearch: '', patients: window.__recordPatients || [],
    get pickList() { const s=(this.pickSearch||'').toLowerCase(); return s ? this.patients.filter(p => (p.full_name+' '+p.rm_number+' '+p.nik).toLowerCase().includes(s)) : this.patients; },
    goNew(id) { this.pickOpen=false; window.location.hash = '#/doctor/emr/'+id+'/new'; }
  }" class="min-h-screen bg-wash">
    ${doctorSidebar('emr')}
    <div class="transition-all duration-300" :class="sideOpen ? 'lg:ml-64' : 'ml-0'">
      ${doctorHeader(doc)}
      <main class="p-4 lg:p-6 max-w-7xl mx-auto">
        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
          <div><h2 class="text-xl font-bold text-gray-800">Rekam Medis</h2><p class="text-[12.5px] text-muted">Hari terbaru di atas, di tiap hari urut dari yang datang lebih dulu.</p></div>
          <div class="flex gap-2">
            <div class="relative flex-1"><svg class="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg><input type="text" x-model="search" class="w-full pl-9 pr-4 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="Cari pasien atau diagnosis..."></div>
            <button @click="pickOpen=true; pickSearch=''" class="px-4 py-2 rounded-lg text-sm font-medium text-white whitespace-nowrap" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)">+ Kunjungan Baru</button>
          </div>
        </div>

        <!-- Pilih pasien untuk kunjungan baru -->
        <div x-show="pickOpen" x-cloak class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" @click.self="pickOpen=false">
          <div class="bg-white rounded-3xl w-full max-w-md p-5 max-h-[85vh] flex flex-col">
            <div class="flex items-center justify-between mb-3">
              <h3 class="font-semibold text-gray-800">Pilih Pasien</h3>
              <button @click="pickOpen=false" class="text-gray-400 hover:text-gray-700"><svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg></button>
            </div>
            <input type="text" x-model="pickSearch" placeholder="Cari nama / No. RM / NIK..." class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50 mb-3">
            <div class="overflow-y-auto flex-1 space-y-1">
              <template x-for="p in pickList" :key="p.id">
                <button @click="goNew(p.id)" class="w-full text-left px-3 py-2.5 rounded-xl hover:bg-teal-50 border border-gray-100 transition flex items-center justify-between gap-2">
                  <span class="text-sm font-medium text-gray-800 truncate" x-text="p.full_name"></span>
                  <span class="text-xs text-gray-400 flex-shrink-0" x-text="p.rm_number ? 'RM '+p.rm_number : ''"></span>
                </button>
              </template>
              <template x-if="pickList.length===0"><p class="text-center text-gray-400 text-sm py-6">Pasien tidak ditemukan</p></template>
            </div>
          </div>
        </div>
        <div class="bg-white border border-slate-100 rounded-3xl overflow-hidden">
          <div class="divide-y divide-gray-50">
            ${allRecords.length === 0 ? '<p class="p-8 text-center text-gray-400">Belum ada rekam medis</p>' :
            perHari.map(h => `<div data-hari="${escHtml(h.hari || '')}">
              <p x-show="!search || ${'[' + h.isi.map(r => "'" + qAttr(teksCari(r)) + "'").join(',') + ']'}.some(t => t.includes(search.toLowerCase()))" class="px-4 py-2 bg-slate-50 text-[12px] font-bold text-slate-600">${tanggalHari(h.hari)} &middot; ${h.isi.length} pasien</p>
              <div class="divide-y divide-gray-50">${h.isi.map((r, i) => {
              const patient = store.getPatient(r.patient_id);
              const pName = patient?.full_name || 'N/A';
              const searchStr = teksCari(r);
              const datang = jamDaftar.get(r.id) ? 'Datang ' + new Date(jamDaftar.get(r.id)).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '';
              return `<template x-if="!search || '${qAttr(searchStr)}'.includes(search.toLowerCase())">
                <div class="p-4 hover:bg-gray-50 transition">
                  <div class="flex items-center justify-between">
                    <div class="flex items-center gap-3">
                      <span class="w-5 text-right text-[12px] font-bold text-slate-400 shrink-0">${i + 1}</span>
                      <div class="w-10 h-10 rounded-lg shrink-0 ${r.visit_type === 'vaccination' ? 'bg-purple-50' : 'bg-teal-50'} flex items-center justify-center"><span class="text-lg">${r.visit_type === 'vaccination' ? '💉' : '🏥'}</span></div>
                      <div>
                        <p class="font-medium text-gray-800 text-sm">${escHtml(pName)}</p>
                        <p class="text-xs text-gray-500">${datang ? datang + ' — ' : ''}${escHtml(r.diagnosis || 'N/A')}${r.diagnosis_secondary ? '; ' + escHtml(r.diagnosis_secondary) : ''}${r.location ? ' — '+escHtml(r.location) : ''}</p>
                      </div>
                    </div>
                    <div class="flex items-center gap-2">
                      ${r.follow_up_date ? `<span class="px-2 py-1 rounded text-xs bg-blue-50 text-blue-700">Kontrol: ${formatDate(r.follow_up_date)}</span>` : ''}
                      <a href="#/doctor/emr/${r.patient_id}" class="px-2 py-1 rounded text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 transition">Lihat EMR</a>
                    </div>
                  </div>
                </div>
              </template>`;
            }).join('')}</div></div>`).join('')}
          </div>
        </div>
      </main>
    </div>
  </div>`;
}

export function doctorPrescriptions() {
  const doc = getDoctor();
  const prescriptions = store.getPrescriptionsByDoctor(doc?.id);
  // Resep yang disusun apotek berizin dan menunggu ACC dokter ini. Ditaruh di
  // ATAS riwayat karena ini pekerjaan yang menunggu keputusan, bukan arsip —
  // dan selama belum diputuskan, resepnya tidak berlaku bagi siapa pun.
  const pending = store.getPendingRxForDoctor(doc?.id);
  const belumDikirim = store.getRxDraftsByDoctor(doc?.id);
  return `
  <div x-data="{ sideOpen: window.innerWidth > 1024 }" class="min-h-screen bg-wash">
    ${doctorSidebar('prescriptions')}
    <div class="transition-all duration-300" :class="sideOpen ? 'lg:ml-64' : 'ml-0'">
      ${doctorHeader(doc)}
      <main class="p-4 lg:p-6 max-w-7xl mx-auto">
        <!-- Kotak "menunggu ACC" pindah ke halaman Menunggu ACC, supaya semua
             yang menunggu keputusan dokter ada di SATU tempat beserta
             angkanya. Yang tertinggal di sini hanya penunjuk arah, karena
             dokter yang sedang membuka halaman resep juga harus tahu. -->
        ${pending.length ? `
        <a href="#/doctor/skd-approval" class="flex items-center gap-3 mb-5 px-4 py-3 rounded-2xl bg-amber-50 border-2 border-amber-200 hover:bg-amber-100 transition">
          <span class="ms text-[22px] text-amber-700">assignment_late</span>
          <span class="flex-1">
            <span class="block text-sm font-bold text-amber-900">${pending.length} resep dari apotek menunggu ACC Anda</span>
            <span class="block text-[11.5px] text-amber-800">Selama belum Anda setujui, resepnya tidak berlaku dan apotek tidak boleh melayaninya. Buka halaman <b>Menunggu ACC</b> untuk memutuskan.</span>
          </span>
          <span class="ms text-[20px] text-amber-600">chevron_right</span>
        </a>` : ''}
        ${belumDikirim.length ? `<h2 class="text-xl font-bold text-gray-800 mb-3">Resep Belum Selesai</h2>
        <div class="mb-6">${belumDikirim.map(x => drafResepKartu(x.draf, ((store.getPatient(x.record.patient_id) || {}).full_name || 'Pasien') + ', ' + formatDate(x.record.visit_date))).join('')}</div>` : ''}
        <div class="flex flex-wrap items-center justify-between gap-3 mb-6">
          <h2 class="text-xl font-bold text-gray-800">Riwayat E-Resep</h2>
          ${tombolResepCepat('#/doctor/resep-cepat')}
        </div>
        <div class="bg-white border border-slate-100 rounded-3xl overflow-hidden">
          ${prescriptions.length === 0 ? '<p class="p-8 text-center text-gray-400">Belum ada resep</p>' : `
          <div class="divide-y divide-gray-50">${prescriptions.map(rx => {
            const patient = store.getPatient(rx.patient_id);
            const pharmacy = store.getPharmacy(rx.pharmacy_id);
            const items = store.getPrescriptionItems(rx.id);
            const statusColors = { sent:'bg-blue-100 text-blue-700', received:'bg-indigo-100 text-indigo-700', preparing:'bg-amber-100 text-amber-700', ready:'bg-green-100 text-green-700', completed:'bg-green-100 text-green-700', rejected:'bg-red-100 text-red-700', cancelled:'bg-gray-100 text-gray-500' };
            // Sama dengan BISA_DISUNTING di store.updatePrescription -- resep
            // yang sudah di-ACC (preparing/ready) tetap boleh disunting,
            // apotek akan diminta ACC ulang. Yang sudah dikirim/selesai
            // ('delivering'/'completed') tidak lagi, karena obatnya sudah
            // di tangan pasien.
            const canEdit = ['sent', 'rejected', 'preparing', 'ready'].includes(rx.status);
            return `<div class="p-4 hover:bg-gray-50 transition ${rx.status === 'cancelled' ? 'opacity-60' : ''}" x-data="{open:false}">
              <div class="flex items-center justify-between cursor-pointer" @click="open=!open">
                <div class="flex items-center gap-3">
                  <div class="w-10 h-10 rounded-lg bg-purple-50 flex items-center justify-center"><svg class="w-5 h-5 text-purple-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"/></svg></div>
                  <div><p class="font-medium text-gray-800 text-sm">${rx.rx_number} — ${escHtml(patient?.full_name || 'N/A')}${rx.rx_target === 'luar' ? ' <span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-700 align-middle">RESEP LUAR</span>' : ''}</p><p class="text-xs text-gray-500">${formatDate(rx.created_at?.split('T')[0])} | ${rx.rx_target === 'luar' ? 'Tebus di apotek pilihan pasien' : escHtml(pharmacy?.name || 'N/A')} | ${items.length} obat</p></div>
                </div>
                <span class="px-2 py-1 rounded-full text-xs font-medium ${rx.rx_target === 'luar' ? 'bg-amber-100 text-amber-700' : (statusColors[rx.status] || 'bg-gray-100')}">${rx.rx_target === 'luar' ? 'Resep Luar' : (CONFIG.PRESCRIPTION_STATUS_LABELS[rx.status] || rx.status)}</span>
              </div>
              <div x-show="open" x-cloak class="mt-3 pl-13 text-sm space-y-2">
                <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p class="text-xs font-semibold text-slate-700 mb-1.5">Kontak Pasien</p>
                  <div class="text-sm text-slate-800 space-y-0.5">
                    <p><span class="text-slate-500">No. HP Pasien:</span> ${patient?.phone ? `<a href="tel:${escHtml(patient.phone)}" class="font-medium text-blue-700 hover:underline">${escHtml(patient.phone)}</a>` : '<span class="text-slate-400">-</span>'}</p>
                    ${(patient?.family_phone || patient?.family_name) ? `<p><span class="text-slate-500">Keluarga / Wali:</span> <span class="font-medium">${escHtml(patient.family_name || '-')}</span>${patient.family_relation ? `<span class="text-slate-500"> (${escHtml(patient.family_relation)})</span>` : ''}${patient.family_phone ? ` &mdash; <a href="tel:${escHtml(patient.family_phone)}" class="font-medium text-blue-700 hover:underline">${escHtml(patient.family_phone)}</a>` : ''}</p>` : ''}
                    <p><span class="text-slate-500">Alamat:</span> <span class="font-medium whitespace-pre-line">${escHtml(patient?.address || '-')}</span></p>
                  </div>
                </div>
                ${items.map(i => i.is_compound ? `
                <div class="rounded-lg border border-purple-200 bg-purple-50/60 p-2.5">
                  <div class="flex items-center gap-2 mb-1"><span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-purple-600 text-white tracking-wide">RACIKAN</span><span class="font-medium text-gray-800">${escHtml(i.drug_name)}</span></div>
                  <p class="text-xs text-gray-700 whitespace-pre-line leading-relaxed">${(i.compound_details || '-').trim()}</p>
                  <p class="text-xs text-gray-500 mt-1">${i.frequency} ${i.time} — ${i.quantity} ${i.unit}</p>
                </div>` : `<div class="flex items-center gap-2 py-1 text-gray-600"><span class="w-1.5 h-1.5 rounded-full bg-teal-500"></span>${escHtml(i.drug_name)} ${escHtml(i.dosage)} — ${escHtml(i.frequency)} ${escHtml(i.time)} (${escHtml(String(i.quantity))} ${escHtml(i.unit)})</div>`).join('')}
                ${rx.notes ? `<p class="mt-2 text-xs text-gray-500 italic whitespace-pre-line">Catatan: ${escHtml(rx.notes)}</p>` : ''}
                <!-- SELALU ditampilkan, termasuk saat Rp 0 -- sama seperti di
                     halaman apotek, supaya dokter juga bisa memastikan
                     jasanya memang nol, bukan cuma belum terlihat angkanya. -->
                <div class="rounded-lg border p-2.5 flex items-center justify-between ${rx.service_fee_enabled && rx.service_fee > 0 ? 'border-green-200 bg-green-50' : 'border-slate-200 bg-slate-50'}">
                  <p class="text-xs font-semibold ${rx.service_fee_enabled && rx.service_fee > 0 ? 'text-green-800' : 'text-slate-500'}">${rx.service_fee_enabled && rx.service_fee > 0 ? '💰 Jasa Dokter — mohon ditarik dari pasien' : 'Jasa Dokter'}</p>
                  <p class="text-sm font-bold ${rx.service_fee_enabled && rx.service_fee > 0 ? 'text-green-900' : 'text-slate-500'}">Rp ${Number(rx.service_fee_enabled ? (rx.service_fee || 0) : 0).toLocaleString('id-ID')}</p>
                </div>
                ${rx.cancel_reason ? `<p class="mt-1 text-xs text-red-500 italic">Alasan batal: ${escHtml(rx.cancel_reason)}</p>` : ''}
                <div class="mt-3 pt-3 border-t border-gray-100"><button onclick="window.__printResep && window.__printResep('${rx.id}')" class="px-3 py-1.5 rounded-lg text-xs font-medium text-purple-700 bg-purple-50 hover:bg-purple-100 transition inline-flex items-center gap-1"><svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"/></svg> Cetak Kertas Resep</button></div>
                ${canEdit ? `<div class="flex gap-2 mt-3 pt-3 border-t border-gray-100">
                  <a href="#/doctor/prescriptions/edit/${rx.id}" class="px-3 py-1.5 rounded-lg text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 transition flex items-center gap-1"><svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg> Edit Resep</a>
                  <button onclick="if(confirm('Batalkan resep ${rx.rx_number}?')){const r=prompt('Alasan pembatalan:'); if(r!==null){window.__store.cancelPrescription('${rx.id}',r); window.location.hash='/doctor/dashboard'; setTimeout(()=>window.location.hash='/doctor/prescriptions',50)}}" class="px-3 py-1.5 rounded-lg text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 transition flex items-center gap-1"><svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg> Batalkan</button>
                </div>` : rx.status !== 'cancelled' ? `<p class="mt-3 pt-3 border-t border-gray-100 text-xs text-gray-400">Resep sudah diproses — tidak bisa diedit</p>` : ''}
              </div>
            </div>`;
          }).join('')}</div>`}
        </div>
      </main>
    </div>
  </div>`;
}

// ---- Isian e-resep, dipakai Kunjungan Baru dan Kirim E-Resep ---------------
// Tanpa keadaan sendiri: semuanya menempel di x-data halaman yang memakainya.
window.__istilahAlergi = teks => String(teks || '').split(/[,;\n]+/).map(s => s.trim().toLowerCase()).filter(t => t && t !== '-' && t.length >= 3);
window.__obatKosong = () => ({drug_name:'',dosage:'',quantity:'',unit:'Tablet',frequency:'3 x 1',time:'Sesudah makan (PC)',duration:'',instructions:'',is_compound:false,compound_details:'',display_name:''});

// Kop bawaan: tempat kunjungannya bila terdaftar, kalau tidak kop dokternya.
function rxKopUntuk(doc, tempat) {
  const lokasi = store.findLocationByName(tempat);
  return (lokasi && lokasi.id) || (doc && doc.kop_location_id) || '';
}

function rxSetup(doc, patient, tempat) {
  window.__kopChoices = store.getKopChoicesForDoctor(doc && doc.id);
  window.__kopUntuk = t => rxKopUntuk(doc, t);
  window.__kopDefault = window.__kopUntuk(tempat);
  window.__rxPasienNama = patient.full_name || '';
  const umur = calculateAge(patient.birth_date);
  window.__rxWa = { umur: umur !== null ? umur + ' tahun' + (patient.birth_date_estimated ? ' (perkiraan)' : '') : '', dokter: (doc && doc.full_name) || '' };
}

// items & notes = ekspresi isi awal; alergi = ekspresi teks alergi pasien.
function rxXData({ doc, patient, items, notes, alergi }) {
  const pharmacies = store.getPharmacies();
  return `${kurangXData()}
    items: ${items},
    pharmacy_id: '${pharmacies.length === 1 ? pharmacies[0].id : ''}', notes: ${notes}, delivery_method: 'pickup', delivery_address: '${qAttr(patient.address)}',
    // Sengaja belum terpilih: dokter yang menentukan apotek atau resep luar.
    rxTarget: '', kirimOpen: false,
    get kirimObat() { return this.items.map(i => [i.drug_name, i.dosage].filter(Boolean).join(' ')).filter(Boolean).join(', '); },
    // Kop resep. Satu dokter bisa praktik di lebih dari satu tempat, jadi
    // kopnya dipilih di sini — bukan dipaku sekali untuk selamanya.
    kopId: window.__kopDefault, kopChoices: window.__kopChoices || [],
    serviceFeeEnabled: false, serviceFee: '',
    get allergyTerms() { return window.__istilahAlergi(${alergi}); },
    drugAllergyHit(item) {
      const hay = ((item.drug_name||'') + ' ' + (item.compound_details||'')).toLowerCase();
      return this.allergyTerms.find(t => hay.includes(t)) || '';
    },
    get allergyConflicts() { return this.items.map((it,i)=>({i, term: this.drugAllergyHit(it)})).filter(x=>x.term); },
    // Riwayat pengobatan sebelumnya, per OBAT -- bukan per resep. Dokter
    // sering cuma perlu satu-dua obat dari kunjungan lama (mis. lanjutkan
    // Amlodipine-nya saja, bukan seluruh resep waktu itu), dan menambahkan
    // (bukan menimpa) supaya obat yang sudah diketik untuk kunjungan ini
    // tidak hilang begitu memilih dari riwayat.
    ${fotoResepXData({ daftar: 'this.items', pasien: 'window.__rxPasienNama', catatan: 'this.notes', jasa: true })}
    copyOpen: false, copyLoading: false, copyList: [],
    openCopy() {
      this.copyOpen = true; this.copyLoading = true;
      const list = window.__store.getPrescriptionsByPatient('${patient.id}') || [];
      this.copyList = list.map(function(rx) {
        const its = window.__store.getPrescriptionItems(rx.id) || [];
        return { id: rx.id, rx_number: rx.rx_number, created_at: rx.created_at,
          items: its.map(function(i) {
            return { drug_name: i.drug_name || '', dosage: i.dosage || '', quantity: i.quantity || '', unit: i.unit || 'Tablet', frequency: i.frequency || '3 x 1', time: i.time || 'Sesudah makan (PC)', duration: i.duration || '', instructions: i.instructions || '', is_compound: !!i.is_compound, compound_details: i.compound_details || '', display_name: i.display_name || '', dipilih: false };
          })
        };
      });
      this.copyLoading = false;
    },
    get adaDipilihDariRiwayat() { return this.copyList.some(function(rx){ return rx.items.some(function(i){ return i.dipilih; }); }); },
    tambahkanDariRiwayat() {
      const terpilih = [];
      this.copyList.forEach(function(rx) { rx.items.forEach(function(i) { if (i.dipilih) { const c = Object.assign({}, i); delete c.dipilih; terpilih.push(c); } }); });
      if (!terpilih.length) return;
      // Baris pertama yang masih sepenuhnya kosong (form baru, belum ada yang
      // diketik) diganti oleh obat yang dipilih, bukan dibiarkan menganggur
      // di antaranya sebagai baris kosong yang harus dihapus manual.
      const formMasihKosong = this.items.length === 1 && !this.items[0].drug_name && !this.items[0].compound_details;
      this.items = (formMasihKosong ? [] : this.items).concat(terpilih);
      this.copyOpen = false;
      window.__showToast && window.__showToast('Ditambahkan', terpilih.length + ' obat ditambahkan dari riwayat. Sesuaikan bila perlu lalu kirim.');
    },
    fmtRxDate(d) { if (!d) return '-'; const dt = new Date(d); return isNaN(dt) ? d : dt.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }); },
    get rxAlergiTeks() { return this.allergyConflicts.map(c => 'R/' + (c.i+1) + ': ' + c.term).join(', '); },
    rxAlergiSetuju() {
      return !this.allergyConflicts.length || confirm('PERINGATAN ALERGI\\n\\nAda obat yang cocok dengan alergi pasien (' + this.rxAlergiTeks + ').\\n\\nTetap kirim resep ini?');
    },
    // Teks resep untuk WhatsApp. Menyalin saja belum mencatat resepnya.
    teksWa(nomor) {
      return window.__resepWa.teks({ ...window.__rxWa, nomor, pasien: window.__rxPasienNama, items: this.items, catatan: this.notes, jasa: this.serviceFeeEnabled ? this.serviceFee : 0, alamat: this.rxTarget === 'apotek' && this.delivery_method === 'delivery' ? this.delivery_address : '' });
    },
    get waResep() { return window.__resepWa.href(this.teksWa((this.terkirim || {}).rx_number)); },
    async salinWa() {
      const ok = await window.__resepWa.salin(this.teksWa((this.terkirim || {}).rx_number));
      window.__showToast && window.__showToast(ok ? 'Teks resep disalin' : 'Belum tersalin', ok ? 'Buka WhatsApp Business lalu tempel di chatnya.' : 'Browser ini menolak menyalin. Pakai Buka WA Business.');
    },
    async kirimRx(recordId, obat) {
      const isLuar = this.rxTarget === 'luar';
      try {
        return await window.__store.createPrescription({record_id:recordId,doctor_id:'${doc?.id}',patient_id:'${patient.id}',pharmacy_id:isLuar?null:this.pharmacy_id,notes:this.notes,rx_target:this.rxTarget,delivery_method:isLuar?'pickup':this.delivery_method,delivery_address:(!isLuar&&this.delivery_method==='delivery')?this.delivery_address:'',service_fee_enabled:this.serviceFeeEnabled,service_fee:this.serviceFeeEnabled?(parseInt(this.serviceFee)||0):0,kop_location_id:this.kopId||null}, obat);
      } catch (e) { return { success: false, error: 'Gagal menyimpan resep ke server: ' + (e.message || 'kesalahan jaringan') }; }
    },`;
}

function rxRiwayatModal() {
  return `
        <!-- Modal: ambil obat dari riwayat pengobatan sebelumnya, per obat -->
        <div x-show="copyOpen" x-cloak class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" @click.self="copyOpen=false">
          <div class="bg-white rounded-3xl w-full max-w-lg p-5 max-h-[85vh] flex flex-col">
            <div class="flex items-center justify-between mb-3">
              <h3 class="font-semibold text-gray-800">Ambil dari Riwayat Pengobatan</h3>
              <button @click="copyOpen=false" class="text-gray-400 hover:text-gray-700"><svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg></button>
            </div>
            <p class="text-xs text-gray-500 mb-3">Centang obat yang mau dipakai lagi. Ditambahkan ke resep ini (yang sudah diketik tidak hilang) — bisa lebih dari satu resep lama sekaligus.</p>
            <div x-show="copyLoading" class="text-center text-gray-400 text-sm py-6">Memuat riwayat resep...</div>
            <template x-if="!copyLoading && copyList.length===0"><p class="text-center text-gray-400 text-sm py-6">Pasien ini belum punya riwayat resep.</p></template>
            <div class="overflow-y-auto flex-1 space-y-3">
              <template x-for="rx in copyList" :key="rx.id">
                <div class="border border-gray-100 rounded-xl p-2.5">
                  <div class="flex items-center justify-between gap-2 mb-1.5 px-0.5"><span class="text-xs font-semibold text-gray-700" x-text="fmtRxDate(rx.created_at)"></span><span class="text-xs text-gray-400" x-text="rx.rx_number"></span></div>
                  <template x-for="(it, idx) in rx.items" :key="idx">
                    <label class="flex items-start gap-2 px-1.5 py-1.5 rounded-lg hover:bg-teal-50 cursor-pointer">
                      <input type="checkbox" x-model="it.dipilih" class="mt-0.5 w-4 h-4 rounded border-gray-300 text-teal-600">
                      <span class="text-xs text-gray-700 flex-1 min-w-0 whitespace-pre-line" x-text="it.is_compound ? (it.display_name + ' (Racikan): ' + it.compound_details) : (it.drug_name + ' ' + it.dosage + ' — ' + it.frequency + ' ' + it.time)"></span>
                    </label>
                  </template>
                </div>
              </template>
            </div>
            <div class="flex gap-2 justify-end pt-3 mt-1 border-t border-gray-100">
              <button @click="copyOpen=false" class="px-4 py-2 rounded-lg text-sm text-gray-600 border border-gray-200">Batal</button>
              <button @click="tambahkanDariRiwayat()" :disabled="!adaDipilihDariRiwayat" class="px-4 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-50" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)">Tambahkan yang Dicentang</button>
            </div>
          </div>
        </div>`;
}

// bolehKosong: di Kunjungan Baru obat terakhir pun boleh dihapus.
function rxDaftarObat({ bolehKosong = false } = {}) {
  return `
          <p x-show="items.some(i=>i.drug_name && !i.frequency)" x-cloak class="mb-3 px-3 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-sm">Pilih dulu Signa yang masih kosong. Aturan pakainya tidak terbaca di resep.</p>
          <div x-show="allergyConflicts.length" x-cloak class="mb-3 px-3 py-2.5 rounded-lg bg-red-50 border border-red-300 text-red-700 text-sm font-medium flex items-start gap-2">
            <span class="text-base leading-none">⚠️</span>
            <span>Peringatan alergi: <span class="font-bold" x-text="allergyConflicts.map(c=>'R/'+(c.i+1)+' ('+c.term+')').join(', ')"></span> cocok dengan riwayat alergi pasien. Periksa kembali sebelum mengirim.</span>
          </div>
          <template x-for="(item, index) in items" :key="index">
            <div class="border border-gray-100 rounded-lg p-3 mb-3 bg-gray-50/50">
              <div class="flex items-center justify-between mb-2"><span class="text-sm font-semibold text-gray-600" x-text="'R/ '+(index+1)"></span><button @click="items.splice(index,1)" ${bolehKosong ? '' : 'x-show="items.length > 1"'} class="text-red-400 hover:text-red-600 text-xs transition">Hapus</button></div>
              <div class="flex items-center gap-2 mb-2"><input type="checkbox" x-model="item.is_compound" class="w-4 h-4 rounded border-gray-300 text-purple-600 focus:ring-purple-400/50"><label class="text-xs text-purple-700 font-medium">Obat Racikan / Compound</label></div>
              <div class="grid grid-cols-2 lg:grid-cols-4 gap-2">
                <div><label class="block text-xs text-gray-500 mb-1" x-text="item.is_compound ? 'Nama Tampil Pasien *' : 'Nama Obat *'"></label><input type="text" x-model="item.drug_name" required class="w-full px-2 py-1.5 border rounded text-sm focus:outline-none focus:ring-2" :class="[drugAllergyHit(item) ? 'border-red-400 focus:ring-red-400/50 bg-red-50' : 'border-gray-200 focus:ring-teal-400/50', obatMerah(item, 'drug_name') && '${OBAT_MERAH}']" :placeholder="item.is_compound ? 'cth: Obat Batuk Pilek' : 'Nama obat'"><p x-show="drugAllergyHit(item)" x-cloak class="text-xs text-red-600 font-medium mt-1" x-text="'⚠️ Cocok alergi pasien: '+drugAllergyHit(item)"></p>${kfaBlok('item')}</div>
                <div x-show="!item.is_compound"><label class="block text-xs text-gray-500 mb-1">Dosis</label><input type="text" x-model="item.dosage" class="w-full px-2 py-1.5 border border-gray-200 rounded text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="500mg"></div>
                <div><label class="block text-xs text-gray-500 mb-1">Jumlah</label><input type="number" x-model="item.quantity" class="w-full px-2 py-1.5 border border-gray-200 rounded text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
                <div><label class="block text-xs text-gray-500 mb-1">Satuan</label><select x-model="item.unit" class="w-full px-2 py-1.5 border border-gray-200 rounded text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50">${CONFIG.DRUG_UNITS.map(u=>`<option>${u}</option>`).join('')}</select></div>
                <div><label class="block text-xs text-gray-500 mb-1">Signa (Frekuensi)</label><select x-model="item.frequency" class="w-full px-2 py-1.5 border rounded text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50" :class="[item.frequency ? 'border-gray-200' : 'border-amber-400 bg-amber-50', obatMerah(item, 'frequency') && '${OBAT_MERAH}']"><option value="" disabled>Pilih signa</option>${CONFIG.SIGNA_OPTIONS.map(s=>`<option>${s}</option>`).join('')}</select></div>
                <div><label class="block text-xs text-gray-500 mb-1">Waktu</label><select x-model="item.time" class="w-full px-2 py-1.5 border border-gray-200 rounded text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"><option value="">Tidak ditentukan</option>${CONFIG.SIGNA_TIME.map(s=>`<option>${s}</option>`).join('')}</select></div>
                <div><label class="block text-xs text-gray-500 mb-1">Durasi</label><input type="text" x-model="item.duration" class="w-full px-2 py-1.5 border border-gray-200 rounded text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="5 hari"></div>
                <div><label class="block text-xs text-gray-500 mb-1">Instruksi</label><input type="text" x-model="item.instructions" class="w-full px-2 py-1.5 border border-gray-200 rounded text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="Opsional"></div>
              </div>
              <div x-show="item.is_compound" x-cloak class="mt-2 p-2 rounded-lg bg-purple-50 border border-purple-200">
                <label class="block text-xs text-purple-700 font-medium mb-1">Komposisi Racikan (hanya dilihat dokter & apotek)</label>
                <textarea x-model="item.compound_details" :rows="Math.max(2, (item.compound_details || '').split(String.fromCharCode(10)).length)" class="w-full px-2 py-1.5 border border-purple-200 rounded text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-400/50 resize-none" placeholder="Satu bahan per baris, cth:&#10;Codein tab 10 mg No. V"></textarea>
              </div>
            </div>
          </template>
          <button @click="items.push(window.__obatKosong())" class="w-full py-2 border-2 border-dashed border-gray-300 rounded-lg text-sm text-gray-500 hover:border-teal-400 hover:text-teal-600 transition">+ Tambah Obat</button>`;
}

// Jendela Kirim E-Resep: tujuan dan kop baru ditanyakan saat resepnya akan
// dikirim, bukan selagi obatnya ditulis. kirim = ekspresi yang mengirimnya,
// sibuk = ekspresi selagi menunggu server.
function rxKirimModal(kirim, sibuk) {
  const pharmacies = store.getPharmacies();
  return `
        <div x-show="kirimOpen" x-cloak data-kirim-resep role="dialog" aria-modal="true" aria-label="Kirim E-Resep" class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
          <div class="bg-white rounded-3xl w-full max-w-lg max-h-[90vh] flex flex-col">
            <div class="px-5 pt-5 pb-3">
              <h3 class="text-lg font-semibold text-gray-800">Kirim E-Resep</h3>
              <p class="text-xs text-gray-500 mt-0.5 break-words" x-text="kirimObat"></p>
            </div>
            <div class="overflow-y-auto flex-1 px-5 pb-4 space-y-5">
              <div>
                <h4 class="text-sm font-semibold text-gray-800 mb-2">Kirim ke mana?</h4>
            <div class="space-y-2 mb-3">
              <label class="flex items-start gap-2 px-3 py-2 border rounded-lg text-sm cursor-pointer transition" :class="rxTarget==='apotek' ? 'border-teal-400 bg-teal-50' : 'border-gray-200'">
                <input type="radio" x-model="rxTarget" value="apotek" class="mt-0.5 text-teal-600 focus:ring-teal-400/50">
                <span><span class="font-medium text-gray-800">Kirim ke Apotek Mitra</span><span class="block text-xs text-gray-500">Obat disiapkan apotek mitra klinik.</span></span>
              </label>
              <label class="flex items-start gap-2 px-3 py-2 border rounded-lg text-sm cursor-pointer transition" :class="rxTarget==='luar' ? 'border-amber-400 bg-amber-50' : 'border-gray-200'">
                <input type="radio" x-model="rxTarget" value="luar" class="mt-0.5 text-amber-600 focus:ring-amber-400/50">
                <span><span class="font-medium text-gray-800">Resep Luar</span><span class="block text-xs text-gray-500">Pasien diberi kertas resep, lalu mencari dan menebus obatnya sendiri.</span></span>
              </label>
            </div>
            <div x-show="rxTarget==='apotek'" x-cloak>
              <label class="block text-xs text-gray-500 mb-1">Apotek Mitra Tujuan</label>
              <select x-model="pharmacy_id" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50">
                <option value="" disabled>Pilih apotek</option>
                ${pharmacies.map(ph => `<option value="${ph.id}">${ph.name}${ph.address ? ' — ' + ph.address : ''}</option>`).join('')}
              </select>
            </div>
              </div>
              <div>
                <h4 class="text-sm font-semibold text-gray-800">Kop Resep</h4>
                <p class="text-xs text-gray-500 mt-0.5 mb-2">Tempat Anda menulis resep ini, bukan apotek tujuannya.</p>
          <select x-model="kopId" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-400/50">
            <option value="">Bawaan (ikut tempat kunjungan / Klinik Prima)</option>
            <template x-for="k in kopChoices" :key="k.id">
              <option :value="k.id" x-text="(k.mine ? '\u2605 ' : '') + k.name + (k.kop_name ? ' — ' + k.kop_name : ' (kop belum diisi)')"></option>
            </template>
          </select>
          <p class="text-[11px] text-gray-400 mt-1">&#9733; = tempat praktik Anda.</p>
              </div>
              <div x-show="rxTarget==='apotek'">
                <h4 class="text-sm font-semibold text-gray-800 mb-2">Pengambilan Obat</h4>
          <div class="flex flex-wrap gap-2 mb-3">
            <label class="flex items-center gap-2 px-3 py-2 border rounded-lg text-sm cursor-pointer transition" :class="delivery_method==='pickup' ? 'border-teal-400 bg-teal-50 text-teal-700 font-medium' : 'border-gray-200 text-gray-600'">
              <input type="radio" x-model="delivery_method" value="pickup" class="text-teal-600 focus:ring-teal-400/50"> Ambil di Klinik/Apotek
            </label>
            <label class="flex items-center gap-2 px-3 py-2 border rounded-lg text-sm cursor-pointer transition" :class="delivery_method==='delivery' ? 'border-teal-400 bg-teal-50 text-teal-700 font-medium' : 'border-gray-200 text-gray-600'">
              <input type="radio" x-model="delivery_method" value="delivery" class="text-teal-600 focus:ring-teal-400/50"> Dikirim ke Alamat Pasien
            </label>
          </div>
          <div x-show="delivery_method === 'delivery'" x-cloak>
            <label class="block text-xs text-gray-500 mb-1">Alamat Pengiriman *</label>
            <textarea x-model="delivery_address" rows="2" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50 resize-none" placeholder="Alamat lengkap tujuan pengiriman"></textarea>
          </div>
              </div>
              <div>
          <label class="flex items-center gap-2 cursor-pointer"><input type="checkbox" x-model="serviceFeeEnabled" class="w-4 h-4 rounded border-gray-300 text-teal-600 focus:ring-teal-400/50"><span class="font-semibold text-gray-800">Sertakan Jasa Dokter (jasa peresepan)</span></label>
          <p class="text-xs text-gray-400 mt-1 ml-6">Bila dicentang, apotek akan diminta menarik biaya jasa dokter dari pasien saat pengambilan obat.</p>
          <div x-show="serviceFeeEnabled" x-cloak class="mt-3 ml-6 max-w-xs">
            <label class="block text-xs text-gray-500 mb-1">Nominal Jasa Dokter (Rp)</label>
            <input type="number" x-model="serviceFee" min="0" step="1000" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="cth: 50000">
          </div>
              </div>
              <div>
                <h4 class="text-sm font-semibold text-gray-800 mb-2">Keterangan Khusus</h4>
                <textarea x-model="notes" rows="2" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50 resize-none" placeholder="Instruksi khusus untuk apoteker..."></textarea>
              </div>
              <div data-wa-resep>
                <h4 class="text-sm font-semibold text-gray-800">Lewat WhatsApp Business</h4>
                <p class="text-xs text-gray-600 mt-0.5 mb-2">Berisi nama pasien, obat, jasa dokter, dan keterangan. Menyalin belum mencatat resepnya, jadi tetap pilih tujuannya lalu kirim.</p>
                <div class="flex gap-2">
                <button type="button" data-salin-wa @click="salinWa()" class="flex-1 px-3 py-2.5 rounded-lg text-sm font-medium text-green-800 bg-green-50 border border-green-200">Salin Teks</button>
                <a data-buka-wa :href="waResep" target="_blank" rel="noopener" class="flex-1 px-3 py-2.5 rounded-lg text-sm font-medium text-center text-white bg-[#158a54]">Buka WA Business</a>
              </div>
              </div>
            </div>
            <div class="flex gap-2 justify-end px-5 py-4 border-t border-gray-100">
              <button type="button" @click="kirimOpen = false" :disabled="${sibuk}" class="px-4 py-2.5 rounded-lg text-sm font-medium text-gray-600 border border-gray-200 disabled:opacity-50">Kembali</button>
              <button type="button" data-kirim @click="${kirim}" :disabled="${sibuk} || !rxTarget || (rxTarget==='apotek' && (!pharmacy_id || (delivery_method==='delivery' && !delivery_address.trim())))" class="px-4 py-2.5 rounded-lg text-sm font-medium text-white disabled:opacity-50" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)" x-text="${sibuk} ? 'Mengirim...' : (!rxTarget ? 'Pilih tujuan dulu' : rxTarget==='luar' ? 'Buat Resep Luar' : 'Kirim ke Apotek')"></button>
            </div>
          </div>
        </div>`;
}

// Untuk formulir kunjungan (baru & edit): resepnya boleh kosong dan dikirim
// setelah rekam medisnya tersimpan. aktif = ekspresi kapan isiannya berlaku.
function rxKunjunganXData({ doc, patient, alergi, aktif }) {
  return `${rxXData({ doc, patient, items: '[]', notes: "''", alergi })}
    kopOtomatis: window.__kopDefault,
    // Kop resep ikut tempatnya, kecuali dokter sudah memilih kop lain.
    kopIkutTempat(tempat) {
      const kop = window.__kopUntuk(tempat);
      if (this.kopId === this.kopOtomatis) this.kopId = kop;
      this.kopOtomatis = kop;
    },
    // Baris yang belum disentuh tidak ikut dikirim.
    get rxIsi() { return !(${aktif}) ? [] : this.items.filter(i => i.drug_name.trim() || i.dosage || i.quantity || i.instructions || i.compound_details); },
    get rxKurang() {
      const k = [];
      if (this.rxIsi.some(i => !i.drug_name.trim())) k.push('nama obat');
      if (this.rxIsi.some(i => !i.frequency)) k.push('signa obat');
      return k;
    },
    rmBaru: null, rxTerkirim: null, rxGalat: '',
    async kirimResepKunjungan() {
      this.saving = true; this.rxGalat = '';
      const r = await this.kirimRx(this.rmBaru.id, this.rxIsi);
      const id = String(this.rmBaru.id);
      if (r.success) { this.rxTerkirim = r.rx; window.__store.deleteRxDraft(id); }
      else {
        this.rxGalat = r.error || 'Gagal menyimpan resep ke server.';
        // Supaya obatnya tidak perlu diketik ulang bila layar ini ditinggalkan.
        window.__store.saveRxDraft(id, { items: this.rxIsi, notes: this.notes });
      }
      this.saving = false;
    },`;
}

// Isi lagi obat dari resep yang tadi gagal terkirim.
function drafXData(recordId) {
  return `bukaDraf() {
      const d = window.__store.getRxDraft('${recordId}');
      if (!d) return;
      this.items = JSON.parse(JSON.stringify(d.items)); this.notes = d.notes; this.adaDraf = true;
      if ('rxBuka' in this) this.rxBuka = true;
    },`;
}

// Kartu resep yang gagal terkirim, di rekam medis dan di menu E-Resep.
function drafResepKartu(draf, judul) {
  return `
                    <div data-draf-resep class="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-2">
                      <div class="flex flex-wrap items-center justify-between gap-2">
                        <p class="text-sm font-medium text-gray-800">${escHtml(judul)} <span class="ml-1 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800">Belum selesai</span></p>
                        <a href="${draf.patient_id ? '#/doctor/resep-cepat/' + draf.patient_id : '#/doctor/prescriptions/new/' + draf.record_id}" class="px-3 py-2 rounded-lg text-xs font-medium text-white bg-purple-600 hover:bg-purple-700 transition">Selesaikan Resep</a>
                      </div>
                      ${draf.items.map(i => `<p class="text-xs text-gray-600 mt-1 whitespace-pre-line break-words">&bull; ${escHtml([i.drug_name, i.dosage].filter(Boolean).join(' '))}${i.is_compound && i.compound_details ? '\n' + escHtml(i.compound_details) + '\n' : ' '}${escHtml([i.frequency, i.time, [i.quantity, i.unit].filter(Boolean).join(' ')].filter(Boolean).join(', '))}</p>`).join('')}
                    </div>`;
}

function eResepKunjungan() {
  return `
            <div class="space-y-4" data-e-resep>
              <div class="bg-white border border-slate-100 rounded-3xl p-4">
                <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h4 class="font-semibold text-gray-800">E-Resep (Terapi Farmakologis)</h4>
                    <p class="text-xs text-gray-500 mt-0.5" x-text="rxIsi.length ? 'Tujuan resep dipilih saat menyimpan.' : 'Status: tidak ada resep. Isi bila pasien perlu obat.'"></p>
                  </div>
                  <div class="flex flex-wrap gap-2">
                    ${fotoResepTombol('px-3 py-2 rounded-lg text-sm font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 transition')}
                    <button type="button" @click="openCopy()" class="px-3 py-2 rounded-lg text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 transition">Ambil dari Riwayat Pengobatan</button>
                  </div>
                </div>
                ${rxDaftarObat({ bolehKosong: true })}
              </div>
            </div>`;
}

// Layar sesudah simpan: resepnya terkirim, atau gagal dan bisa dikirim lagi.
function hasilSimpanKunjungan(patientId, tampil, tagihan = false) {
  return `
        <!-- Success overlay -->
        <div x-show="${tampil}" x-cloak class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
          <div class="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 text-center">
            <div class="w-16 h-16 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-4"><svg class="w-8 h-8 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg></div>
            <h3 class="text-lg font-bold text-gray-800 mb-2">Rekam Medis Tersimpan!</h3>
            <p x-show="rxTerkirim" class="text-sm text-gray-600 mb-6"><span x-text="rxTerkirim && ('E-resep ' + rxTerkirim.rx_number)"></span> <span x-text="rxTarget === 'luar' ? 'sudah dibuat. Cetak untuk dibawa pasien.' : 'sudah dikirim ke apotek.'"></span></p>
            <div x-show="rxGalat" class="text-sm text-left text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2.5 mb-6" role="alert"><p class="font-medium">Resep belum selesai, belum terkirim.</p><p class="mt-1 break-words" x-text="rxGalat"></p></div>
            <p x-show="!rxTerkirim && !rxGalat" class="text-sm text-gray-600 mb-6" x-text="tautGalat || (resepSudahAda ? 'Resep yang sudah dikirim kini tersambung ke rekam medis ini.' : 'Status resep: tidak ada resep.')"></p>
            ${tagihan ? `<p x-show="tgStatus === 'menunggu' && !tgErr" class="-mt-4 mb-6 text-sm font-semibold text-gray-800" x-text="'Tagihan ' + tgRp(tgTotal()) + ' sudah ada di kasir.'"></p>
            <div x-show="tgErr" class="text-sm text-left text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2.5 mb-6" role="alert"><p class="font-medium">Tagihan belum sampai ke kasir.</p><p class="mt-1 break-words" x-text="tgErr"></p><button type="button" @click="simpanTagihan()" :disabled="saving" class="mt-2 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-red-700 disabled:opacity-50">Kirim tagihan lagi</button></div>` : ''}
            <div class="flex gap-2">
              <button type="button" x-show="rxGalat" @click="kirimResepKunjungan()" :disabled="saving" class="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white disabled:opacity-50" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)" x-text="saving ? 'Mengirim...' : 'Kirim Lagi'"></button>
              <button type="button" x-show="rxTerkirim" @click="window.__printResep(rxTerkirim.id)" class="flex-1 py-2.5 rounded-xl text-sm font-medium text-purple-700 bg-purple-50 hover:bg-purple-100">Cetak Resep</button>
              <a href="#/doctor/emr/${patientId}" class="flex-1 py-2.5 rounded-xl text-sm font-medium text-gray-600 border border-gray-200 text-center">Selesai</a>
            </div>
          </div>
        </div>`;
}

// ===========================================================================
// RESEP CEPAT: resep dulu, rekam medis belakangan.
//
// Resepnya dikirim tanpa record_id, sehingga masuk Kewajiban RM dan Kunjungan
// Hari Ini sampai rekam medisnya diisi. Kunjungan Baru lalu menyambungkannya
// sendiri (store.rmDebtsForVisit); resepnya tidak pernah dikirim ulang.
// Kalau rekam medisnya sudah lebih dulu ada, resepnya langsung digabungkan ke
// sana; yang terlanjur terpisah digabungkan dari halaman pasien (kartuResepLepas).
// ===========================================================================
function pilihanRm(patientId) {
  return store.getRecords(patientId).slice(0, 20).map(r => ({
    id: r.id, tanggal: String(r.visit_date || '').slice(0, 10),
    label: (r.visit_date ? formatDate(r.visit_date) : 'Tanpa tanggal') + ' - ' + (r.diagnosis || r.anamnesis || 'Kunjungan'),
  }));
}

// Rekam medis dokter ini di tanggal itu, hanya bila tepat satu: yang lebih dari
// satu tidak ditebak.
function rmSehari(patientId, doctorId, tanggal) {
  const r = store.getRecords(patientId).filter(x => x.doctor_id === doctorId && String(x.visit_date || '').slice(0, 10) === tanggal);
  return r.length === 1 ? r[0].id : '';
}

// Resep pasien ini yang belum tergabung ke rekam medis mana pun.
function kartuResepLepas(patientId, doctorId) {
  // Lewat window: isinya teks bebas dan tidak boleh ditulis ke dalam x-data.
  window.__resepLepas = () => store.rmDebtsForDoctor(doctorId).filter(h => h.kind === 'rx' && h.patient_id === patientId)
    .map(h => ({ id: h.id, label: h.label, detail: h.detail, tanggal: tanggalHari(h.date), rm: rmSehari(patientId, doctorId, h.date) }));
  window.__pilihanRm = () => pilihanRm(patientId);
  return `
        <div data-resep-lepas x-data="{
          lepas: window.__resepLepas(), daftarRm: window.__pilihanRm(), sibuk: false,
          // Halaman bisa tergambar sebelum data server selesai dimuat.
          async muatLepas() {
            await window.__store.muatAwal;
            this.daftarRm = window.__pilihanRm(); this.lepas = window.__resepLepas();
          },
          async gabungkan(x) {
            if (!x.rm || this.sibuk) return;
            this.sibuk = true;
            const r = await window.__store.linkRecordTo('rx', x.id, x.rm).catch(e => ({ error: e.message }));
            this.sibuk = false;
            if (r.error) { window.__showToast && window.__showToast('Belum tergabung', r.error); return; }
            window.__showToast && window.__showToast('Tergabung', x.label + ' sudah masuk ke rekam medis.');
            window.__rerender && window.__rerender();
          }
        }" x-init="muatLepas()" x-show="lepas.length" x-cloak class="mb-4 px-4 py-3 rounded-2xl bg-amber-50 border border-amber-200">
          <p class="text-sm font-bold text-amber-900" x-text="lepas.length + ' resep belum tergabung ke rekam medis'"></p>
          <template x-for="x in lepas" :key="x.id">
            <div class="mt-3 pt-3 border-t border-amber-200">
              <p class="text-[13px] font-semibold text-amber-900" x-text="x.tanggal"></p>
              <p class="text-xs text-amber-900 break-words" x-text="x.label + ': ' + x.detail"></p>
              <div class="flex flex-wrap gap-2 mt-2">
                <select x-show="daftarRm.length" x-model="x.rm" aria-label="Pilih rekam medis" class="flex-1 min-w-[200px] px-3 py-2 border border-amber-300 rounded-lg text-sm bg-white">
                  <option value="">Pilih rekam medis...</option>
                  <template x-for="k in daftarRm" :key="k.id"><option :value="k.id" :selected="k.id === x.rm" x-text="k.label"></option></template>
                </select>
                <button type="button" x-show="daftarRm.length" @click="gabungkan(x)" :disabled="!x.rm || sibuk" class="px-3 py-2 rounded-lg text-xs font-semibold text-white bg-teal-600 disabled:opacity-50">Gabungkan</button>
                <a :href="'#/doctor/emr/${patientId}/new/rx/' + x.id" class="px-3 py-2 rounded-lg text-xs font-semibold text-amber-900 bg-white border border-amber-300">Buat RM dari Resep Ini</a>
              </div>
            </div>
          </template>
        </div>`;
}

function tombolResepCepat(href) {
  return `<a href="${href}" class="px-4 py-2 rounded-lg text-sm font-medium text-purple-700 bg-purple-50 border border-purple-200 hover:bg-purple-100 transition inline-flex items-center gap-1.5"><span class="ms text-[18px]">bolt</span>Resep Cepat</a>`;
}

// Rekam medis yang bisa dituju hasil lab; yang di hari pemotretannya dipilihkan.
window.__labPilihanRm = (patientId, tanggal) => {
  const doc = getDoctor();
  return { daftar: pilihanRm(patientId).filter(r => !String(r.id).startsWith('id_')), hariIni: tanggal ? rmSehari(patientId, doc && doc.id, tanggal) : '' };
};

// FOTO HASIL LAB: dipotret dulu, dicocokkan dengan pasiennya di sini, lalu
// diperiksa. Tanpa rekam medis pun hasilnya tersimpan di pasiennya, dan
// ditawarkan sendiri saat Kunjungan Baru pasien itu dibuka.
export function doctorLabCepat() {
  const doc = getDoctor();
  window.__rcAntre = store.kunjunganHariIni({ doctorId: doc?.id }).map(k => k.patient_id);
  return `
  <div x-data="{ sideOpen: window.innerWidth > 1024, cari: '', cocok: null, antre: window.__rcAntre,
    async muat() { await window.__store.muatKunjunganHariIni(); this.antre = window.__store.kunjunganHariIni({ doctorId: '${doc?.id || ''}' }).map(k => k.patient_id); },
    usul(f) { return f.hasil ? window.__usulPasienFoto(f.hasil.nama) : []; },
    jamFoto(f) { return new Date(f.dibuat).toLocaleString('id-ID', { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); },
    ket(p) { return [p.birth_date ? 'Lahir ' + window.__store.formatTglLahir(p.birth_date, p.birth_date_estimated) : '', p.gender, p.rm_number ? 'RM ' + p.rm_number : ''].filter(Boolean).join(' · '); },
    get hasil() {
      const s = window.__store;
      if (!this.cari.trim()) return [...new Set(this.antre)].map(id => s.getPatient(id)).filter(Boolean);
      return s.getPatients().filter(p => s.patientMatches(p, this.cari)).slice(0, 30);
    }
  }" x-init="muat()" class="min-h-screen bg-wash">
    ${doctorSidebar('lab-cepat')}
    <div class="transition-all duration-300" :class="sideOpen ? 'lg:ml-64' : 'ml-0'">
      ${doctorHeader(doc)}
      <main x-data="window.__labFoto({ cara: 'antrean', dokter: '${doc?.id || ''}' })" x-init="labMulai()" @antrean-foto.window="labMuatFoto(); if (cocok && !labFotoAntre.some(f => f.id === cocok.id)) cocok = null" class="p-4 lg:p-6 max-w-2xl mx-auto">
        <h2 class="text-xl font-bold text-gray-800">Foto Hasil Lab</h2>
        <p class="text-sm text-gray-500 mt-0.5 mb-4">Foto dulu lembar hasilnya, pasiennya dicocokkan belakangan.</p>
        <template x-if="labSelesai">
          <div data-lab-selesai class="mb-4 px-4 py-3 rounded-2xl bg-green-50 border border-green-200">
            <p class="text-sm font-semibold text-green-800">Hasil lab <span x-text="labSelesai.nama"></span> tersimpan</p>
            <p class="text-xs text-green-800 mt-0.5" x-text="labSelesai.rm ? 'Sudah digabung ke rekam medis.' : 'Belum ada rekam medisnya. Hasil ini muncul sendiri saat Anda mengisi Kunjungan Baru pasien ini.'"></p>
            <div class="flex flex-wrap gap-2 mt-2">
              <a x-show="!labSelesai.rm" :href="'#/doctor/emr/' + labSelesai.id + '/new'" class="px-3 py-2 rounded-lg text-xs font-semibold text-white bg-teal-600">Isi Rekam Medis</a>
              <a :href="'#/doctor/emr/' + labSelesai.id" class="px-3 py-2 rounded-lg text-xs font-semibold text-teal-700 bg-white border border-teal-200">Buka Pasien</a>
            </div>
          </div>
        </template>
        <div x-show="!cocok" class="bg-white border border-slate-100 rounded-3xl p-4 mb-4">
          <label class="w-full min-h-[56px] px-4 py-3 rounded-2xl text-base font-semibold text-white flex items-center justify-center gap-2 cursor-pointer" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)"><span class="ms text-[24px]">photo_camera</span><span x-text="labSimpanFoto ? 'Menyimpan foto...' : labFotoAntre.length ? 'Foto Hasil Lab Berikutnya' : 'Foto Hasil Lab'"></span><input type="file" accept="image/*" capture="environment" class="sr-only" @change="labPotret($event.target)"></label>
          <label class="mt-2 w-full px-4 py-2.5 rounded-xl text-sm font-medium text-teal-700 bg-teal-50 flex items-center justify-center gap-2 cursor-pointer">Ambil dari galeri, bisa beberapa foto<input type="file" accept="image/*" multiple class="sr-only" @change="labPotret($event.target)"></label>
          <p x-show="labGalatFoto" x-cloak role="alert" class="mt-2 text-sm text-red-700" x-text="labGalatFoto"></p>
          <p class="text-xs text-gray-600 mt-2">Satu foto untuk satu lembar. Foto muncul di HP dan web yang masuk dengan akun Anda.</p>
        </div>
        <div x-show="!cocok && labFotoAntre.length" x-cloak data-antrean-lab>
          <p class="text-sm font-semibold text-gray-800 mb-2" x-text="labFotoAntre.length + ' foto menunggu dicocokkan'"></p>
          <div class="space-y-3">
            <template x-for="f in labFotoAntre" :key="f.id">
              <div class="bg-white border border-slate-100 rounded-2xl p-3">
                <div class="flex items-start gap-3">
                  <button type="button" aria-label="Perbesar foto" @click="window.__lihatFotoResep(f.dataUrl)" class="shrink-0"><img :src="f.dataUrl" alt="Foto hasil lab" class="w-24 h-32 object-cover rounded-lg bg-slate-100"></button>
                  <div class="min-w-0 flex-1">
                    <p class="text-sm font-semibold text-gray-800 break-words" x-text="f.hasil ? (f.hasil.nama || 'Nama tidak terbaca') : f.galat ? 'Belum terbaca' : f.dibaca ? 'Sedang dibaca...' : 'Menunggu dibaca'"></p>
                    <p x-show="f.hasil" class="text-xs text-gray-700 mt-0.5 break-words" x-text="f.hasil ? [f.hasil.judul, f.hasil.asal, f.hasil.hasil.length ? f.hasil.hasil.length + ' nilai terbaca' : ''].filter(Boolean).join(' · ') : ''"></p>
                    <p class="text-xs text-gray-500 mt-0.5" x-text="'Difoto ' + jamFoto(f)"></p>
                    <p x-show="f.galat" class="text-xs text-red-700 mt-1 break-words" x-text="f.galat"></p>
                    <p x-show="!f.diServer" class="text-xs text-amber-800 mt-1">Belum terkirim ke server, jadi baru terlihat di perangkat ini.</p>
                  </div>
                </div>
                <div x-show="usul(f).length" class="mt-3">
                  <p class="text-xs text-gray-600 mb-1">Apakah pasiennya ini?</p>
                  <template x-for="p in usul(f)" :key="p.id">
                    <button type="button" data-usul-lab @click="labBuka(f, p.id)" class="w-full text-left flex items-center gap-2 px-3 py-2 mb-1.5 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100">
                      <span class="flex-1 min-w-0"><span class="block text-sm font-semibold text-gray-800 break-words" x-text="p.full_name"></span><span class="block text-xs text-gray-600" x-text="ket(p)"></span></span>
                      <span class="ms text-[20px] text-teal-700">chevron_right</span>
                    </button>
                  </template>
                </div>
                <div class="flex flex-wrap gap-2 mt-2">
                  <button type="button" @click="cocok = f; cari = ''; window.scrollTo(0, 0)" class="px-3 py-2 rounded-lg text-sm font-medium text-white bg-teal-600" x-text="usul(f).length ? 'Pilih Pasien Lain' : 'Cocokkan dengan Pasien'"></button>
                  <button type="button" x-show="f.galat" @click="window.__antreanFoto.bacaUlang(f.id)" class="px-3 py-2 rounded-lg text-sm font-medium text-teal-700 bg-teal-50">Baca Ulang</button>
                  <button type="button" @click="labHapusFoto(f)" class="px-3 py-2 rounded-lg text-sm font-medium text-red-600 bg-red-50 ml-auto">Hapus</button>
                </div>
              </div>
            </template>
          </div>
        </div>
        <template x-if="cocok">
          <div data-pilih-pasien-lab>
            <div class="flex items-center gap-3 bg-teal-50 border border-teal-200 rounded-2xl p-3 mb-3">
              <button type="button" aria-label="Perbesar foto" @click="window.__lihatFotoResep(cocok.dataUrl)" class="shrink-0"><img :src="cocok.dataUrl" alt="Foto hasil lab" class="w-20 h-24 object-cover rounded-lg bg-slate-100"></button>
              <div class="flex-1 min-w-0"><p class="text-sm font-semibold text-gray-800">Pilih pasien untuk foto ini</p><p class="text-xs text-gray-700 break-words" x-text="cocok.hasil && cocok.hasil.nama ? 'Nama di foto: ' + cocok.hasil.nama : jamFoto(cocok)"></p></div>
              <button type="button" @click="cocok = null" class="px-3 py-2 rounded-lg text-sm font-medium text-gray-600 bg-white border border-gray-200">Kembali</button>
            </div>
            <input type="search" x-model="cari" aria-label="Cari pasien" class="w-full px-4 py-3 mb-3 border border-gray-200 rounded-xl text-base bg-white focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="Cari nama, no. RM, atau HP">
            <p x-show="!cari.trim() && hasil.length" class="text-xs font-semibold text-gray-600 mb-2">Pasien hari ini</p>
            <div class="bg-white border border-slate-100 rounded-2xl divide-y divide-slate-100 overflow-hidden">
              <template x-for="p in hasil" :key="p.id">
                <button type="button" @click="labBuka(cocok, p.id); cocok = null" class="w-full text-left flex items-center gap-3 px-4 py-3 hover:bg-slate-50 transition">
                  <span class="flex-1 min-w-0"><span class="block text-sm font-semibold text-gray-800 truncate" x-text="p.full_name"></span><span class="block text-xs text-gray-500" x-text="ket(p)"></span></span>
                  <span class="ms text-[20px] text-slate-300">chevron_right</span>
                </button>
              </template>
              <p x-show="!hasil.length" class="p-6 text-center text-sm text-gray-500" x-text="cari.trim() ? 'Pasien tidak ditemukan.' : 'Ketik nama pasien untuk mencari.'"></p>
            </div>
            <p class="text-xs text-gray-600 mt-3">Pasiennya belum terdaftar? <a href="#/doctor/patients" class="font-semibold text-teal-700 underline">Daftarkan dulu di menu Pasien</a>. Fotonya tetap menunggu di sini.</p>
          </div>
        </template>
        ${labFotoModal()}
      </main>
    </div>
  </div>`;
}

export function doctorResepCepat(params = {}) {
  const doc = getDoctor();
  if (!params.patientId) return resepCepatPilihPasien(doc);
  const patient = store.getPatient(params.patientId);
  if (!patient) return '<div class="p-8 text-center text-gray-500">Pasien tidak ditemukan</div>';
  if (!aksesRM(patient.id).boleh) return rmTerkunci(patient);

  const age = calculateAge(patient.birth_date);
  const kunci = 'pasien:' + patient.id;
  const sudahAda = store.rmDebtsForVisit(doc?.id, patient.id);
  // Pasien yang sudah diperiksa hari ini: resepnya bagian dari kunjungan itu.
  // Resep dari foto yang dipotret kemarin: rekam medis di hari pemotretannya.
  window.__rmResepCepat = tanggal => ({ daftar: pilihanRm(patient.id), hariIni: rmSehari(patient.id, doc?.id, tanggal || todayLocal()) });
  window.__fotoCepatId = params.fotoId || '';
  window.__dariKetik = !!params.ketik;
  rxSetup(doc, patient, '');
  return `
  <div x-data="{
    sideOpen: window.innerWidth > 1024,
    adaDraf: false, sending: false, terkirim: null, error: '', daftarRm: window.__rmResepCepat().daftar, rmId: window.__rmResepCepat().hariIni, rmDipilih: false, fotoAsal: null,
    ${drafXData(kunci)}
    ${riwayatXData(patient.id)}
    ${rxXData({ doc, patient, items: '[window.__obatKosong()]', notes: "''", alergi: 'this.riw.alergi' })}
    get kurang() {
      const k = [];
      if (this.items.some(i => !i.drug_name.trim())) k.push('nama obat');
      if (this.items.some(i => !i.frequency)) k.push('signa');
      return k;
    },
    // Halaman bisa tergambar sebelum data server selesai dimuat.
    async muatRm() {
      await window.__store.muatAwal;
      const r = window.__rmResepCepat(this.fotoAsal && new Date(this.fotoAsal.dibuat).toLocaleDateString('en-CA'));
      this.daftarRm = r.daftar;
      if (!this.rmDipilih && !this.sending && !this.terkirim) this.rmId = r.hariIni;
    },
    // Dibuka dari foto yang sudah dipotret lebih dulu.
    async muatFotoAsal() {
      if (!window.__fotoCepatId) return;
      this.fotoAsal = await window.__antreanFoto.ambil(window.__fotoCepatId).catch(() => null);
      if (!this.fotoAsal) { window.__showToast && window.__showToast('Foto tidak ditemukan', 'Fotonya sudah dipakai atau dihapus.'); return; }
      // Draf yang gagal terkirim sudah berisi obat dari foto ini.
      if (!this.adaDraf) this.bukaFotoAntre(this.fotoAsal);
    },
    async mulai() {
      this.bukaDraf();
      window.__jaga.pasang(this, { judul: 'Resep', nama: window.__rxPasienNama, ambil: () => [this.items, this.notes, this.riwBerubah] });
      // Diketik lebih dulu di halaman depan: diperiksa dulu, baru masuk daftar.
      const ketik = window.__dariKetik && !this.adaDraf && window.__ketikResep.ambil();
      if (ketik && ketik.teks.trim()) this.bukaTeks(ketik.teks, ketik.nama);
      this.muatFotoAsal().then(() => this.muatRm());
      await this.muatRiwayat();
      // Yang kosong cukup terlihat belum dicatat; formulirnya dibuka bila perlu.
      this.riw.edit = false;
    },
    async kirim() {
      if (this.sending || this.terkirim || this.kurang.length || !this.rxAlergiSetuju()) return;
      this.sending = true; this.error = '';
      if (!(await this.simpanRiwayat())) window.__showToast && window.__showToast('Riwayat belum tersimpan', this.riw.galat);
      const r = await this.kirimRx(this.rmId || null, this.items);
      this.sending = false; this.kirimOpen = false;
      if (r.success) {
        this.terkirim = r.rx; window.__store.deleteRxDraft('${kunci}'); window.__ketikResep.selesai('${patient.id}');
        if (this.fotoAsal) window.__antreanFoto.hapus(this.fotoAsal.id).catch(() => {});
        return;
      }
      this.error = (r.error || 'Gagal menyimpan resep ke server.') + ' Obatnya masih tersimpan di perangkat ini. Tekan Kirim E-Resep untuk mencoba lagi.';
      window.__store.saveRxDraft('${kunci}', { items: this.items, notes: this.notes, patient_id: '${patient.id}', doctor_id: '${doc?.id || ''}' });
    }
  }" x-init="mulai()" class="min-h-screen bg-wash">
    ${doctorSidebar('resep-cepat')}
    <div class="transition-all duration-300" :class="sideOpen ? 'lg:ml-64' : 'ml-0'">
      ${doctorHeader(doc)}
      <main class="p-4 lg:p-6 max-w-5xl mx-auto">
        <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 class="text-xl font-bold text-gray-800">Resep Cepat</h2>
            <p class="text-sm text-gray-500 mt-0.5">Kirim resepnya dulu. Rekam medisnya bisa diisi belakangan.</p>
          </div>
          <a href="#/doctor/resep-cepat" class="px-4 py-2 rounded-lg text-sm font-medium text-gray-600 border border-gray-200 bg-white">Ganti Pasien</a>
        </div>
        ${sudahAda.length ? `
        <div data-resep-hari-ini class="mb-4 px-4 py-3 rounded-2xl bg-amber-50 border border-amber-200 text-sm text-amber-900">
          <p class="font-semibold">Pasien ini sudah punya resep hari ini</p>
          ${sudahAda.map(h => `<p class="mt-0.5 break-words">${escHtml(h.label)}: ${escHtml(h.detail)}</p>`).join('')}
          <a href="#/doctor/emr/${patient.id}/new/rx/${sudahAda[0].id}" class="inline-block mt-1 font-semibold underline">Isi rekam medisnya</a>
        </div>` : ''}
        <p x-show="adaDraf" x-cloak class="mb-4 px-4 py-3 rounded-xl bg-teal-50 border border-teal-200 text-teal-900 text-sm">Resep di bawah belum selesai karena gagal terkirim. Periksa lagi, lalu tekan Kirim E-Resep.</p>
        <div x-show="error" x-cloak role="alert" class="mb-4 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-medium" x-text="error"></div>
        <div class="bg-white border border-slate-100 rounded-3xl p-4 mb-4" data-info-pasien>
          <p class="text-xs text-gray-500">Pasien</p>
          <p class="text-xl font-bold text-gray-900 break-words">${escHtml(patient.full_name || '-')}</p>
          <p class="text-sm text-gray-600 mt-0.5">${[age !== null ? age + ' tahun' + (patient.birth_date_estimated ? ' (perkiraan)' : '') : 'Umur belum diisi', escHtml(patient.gender), patient.phone ? 'HP ' + escHtml(patient.phone) : 'No. HP belum diisi'].filter(Boolean).join(' &middot; ')}</p>
          ${riwayatCard('Kirim E-Resep')}
        </div>
        <div class="bg-white border border-slate-100 rounded-3xl p-4 mb-4">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h4 class="font-semibold text-gray-800">Daftar Obat</h4>
            <div class="flex flex-wrap gap-2">
              <button type="button" x-show="fotoAsal" x-cloak data-lihat-foto @click="bukaFotoAntre(fotoAsal)" class="px-3 py-2 rounded-lg text-sm font-medium text-white bg-teal-600">Lihat Foto Tadi</button>
              ${fotoResepTombol('px-3 py-2 rounded-lg text-sm font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 transition')}
              <button type="button" @click="openCopy()" class="px-3 py-2 rounded-lg text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 transition">Ambil dari Riwayat Pengobatan</button>
            </div>
          </div>
          ${rxDaftarObat()}
        </div>
        <div data-pilih-rm x-show="daftarRm.length" x-cloak class="bg-white border border-slate-100 rounded-3xl p-4 mb-4">
          <label for="rc-rm" class="block font-semibold text-gray-800">Gabungkan ke Rekam Medis</label>
          <p class="text-xs text-gray-600 mt-0.5 mb-2" x-text="rmId ? 'Resep ini langsung masuk ke rekam medis yang dipilih.' : 'Rekam medisnya diisi belakangan dan masuk Kewajiban RM.'"></p>
          <select id="rc-rm" x-model="rmId" @change="rmDipilih = true" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-400/50">
            <option value="">Belum ada, isi belakangan</option>
            <template x-for="k in daftarRm" :key="k.id"><option :value="k.id" :selected="k.id === rmId" x-text="k.label"></option></template>
          </select>
        </div>
        <div class="flex flex-wrap items-center justify-end gap-3">
          <p x-show="kurang.length" class="text-xs text-gray-600" x-text="'Belum diisi: ' + kurang.join(', ')"></p>
          <button type="button" data-simpan @click="belumLengkap() || (kirimOpen = true)" :disabled="sending || !!terkirim" class="w-full sm:w-auto px-5 py-3 rounded-xl text-sm font-semibold text-white disabled:opacity-50" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)">Kirim E-Resep</button>
        </div>

        ${rxRiwayatModal()}
        ${rxKirimModal('kirim()', 'sending')}
        ${fotoResepModal('window.__rxPasienNama')}
        <div x-show="terkirim" x-cloak data-terkirim class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
          <div class="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 text-center">
            <div class="w-16 h-16 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-4"><span class="ms text-[32px] text-green-700">check</span></div>
            <h3 class="text-lg font-bold text-gray-800 mb-2" x-text="rxTarget === 'luar' ? 'Resep Luar Dibuat' : 'Resep Terkirim ke Apotek'"></h3>
            <p class="text-sm text-gray-600" x-text="terkirim && (terkirim.rx_number + ' untuk ' + window.__rxPasienNama)"></p>
            <p class="text-sm text-gray-600 mt-2 mb-5" x-text="terkirim && terkirim.record_id ? 'Resep sudah tergabung ke rekam medis yang dipilih.' : 'Rekam medisnya belum diisi. Pengingatnya ada di Kunjungan Hari Ini dan Kewajiban RM.'"></p>
            <div class="space-y-2">
              <a :href="!terkirim ? '#' : '#/doctor/emr/${patient.id}' + (terkirim.record_id ? '' : '/new/rx/' + terkirim.id)" class="block w-full py-2.5 rounded-xl text-sm font-semibold text-white" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)" x-text="terkirim && terkirim.record_id ? 'Lihat Rekam Medis' : 'Isi Rekam Medis Sekarang'"></a>
              <button type="button" @click="window.__printResep(terkirim.id)" class="w-full py-2.5 rounded-xl text-sm font-medium text-purple-700 bg-purple-50 hover:bg-purple-100">Cetak Resep</button>
              <div class="flex gap-2">
                <button type="button" data-salin-wa @click="salinWa()" class="flex-1 py-2.5 rounded-xl text-sm font-medium text-green-800 bg-green-50 border border-green-200">Salin Teks</button>
                <a data-buka-wa :href="waResep" target="_blank" rel="noopener" class="flex-1 py-2.5 rounded-xl text-sm font-medium text-center text-white bg-[#158a54]">Buka WA Business</a>
              </div>
              <a href="#/doctor/resep-cepat" class="block w-full py-2.5 rounded-xl text-sm font-medium text-gray-600 border border-gray-200">Pasien Berikutnya</a>
            </div>
          </div>
        </div>
      </main>
    </div>
  </div>`;
}

// Pasien yang mungkin dimaksud nama di resep. Tulisan tangan sering memakai
// sapaan dan umur, dan kadang hanya nama depannya yang sama dengan data.
window.__usulPasienFoto = nama => {
  const bersih = String(nama || '').toLowerCase().replace(/\b(tn|ny|nn|an|by|sdr|sdri|bpk|bapak|ibu|pak|bu|th|thn|tahun|bln|bulan)\b/g, ' ').replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (bersih.length < 3) return [];
  const pas = store.findSimilarPatients({ full_name: bersih }, 4);
  const depan = bersih.split(' ')[0];
  return pas.length || depan.length < 3 ? pas : store.findSimilarPatients({ full_name: depan }, 4);
};

// Resep yang sedang diketik di halaman depan Resep Cepat. Disimpan di perangkat
// ini per akun sampai resepnya terkirim, supaya tidak hilang saat pindah layar.
const KUNCI_KETIK = 'medconnect_ketik_resep';
const akunKetik = () => { try { return JSON.parse(sessionStorage.getItem('medconnect_user')).id || ''; } catch (e) { return ''; } };
window.__ketikResep = {
  semua() { try { return JSON.parse(localStorage.getItem(KUNCI_KETIK)) || {}; } catch (e) { return {}; } },
  ambil() { return this.semua()[akunKetik()] || { nama: '', teks: '', pasien: '' }; },
  taruh(isi) {
    const s = this.semua(), a = akunKetik();
    if (isi && (isi.nama.trim() || isi.teks.trim())) s[a] = isi; else delete s[a];
    try { localStorage.setItem(KUNCI_KETIK, JSON.stringify(s)); } catch (e) { /* penuh: isiannya tetap di layar */ }
  },
  // Hanya teks yang memang dipakai untuk pasien itu yang dibuang.
  selesai(pasienId) { if (this.ambil().pasien === pasienId) this.taruh(null); },
};

function resepCepatPilihPasien(doc) {
  // Yang sedang menunggu di klinik paling mungkin dicari, jadi tampil tanpa
  // mengetik.
  window.__rcAntre = store.kunjunganHariIni({ doctorId: doc?.id }).filter(k => k.status === 'menunggu' || k.status === 'terjadwal').map(k => k.patient_id);
  const kosong = `{ full_name:'', nik:'', birth_date:'', gender:'', phone:'', address:'', blood_type:'', allergies:'', email:'', password:'' }`;
  return `
  <div x-data="{ sideOpen: window.innerWidth > 1024, cari: '', antre: window.__rcAntre || [], baru: false, foto: [], fotoSimpan: false, fotoGalat: '', cocok: '',
    // FOTO DULU: dipotret beruntun, dibaca di latar, dicocokkan belakangan.
    async muatFoto() {
      try { this.foto = await window.__antreanFoto.daftar(); } catch (e) { this.foto = []; }
      if (this.cocok && !this.foto.some(f => f.id === this.cocok)) this.cocok = '';
    },
    async potret(input) {
      const files = Array.from(input.files || []);
      input.value = '';
      if (!files.length) return;
      this.fotoSimpan = true; this.fotoGalat = '';
      this.fotoGalat = await window.__antreanFoto.tambah(files).catch(e => e.message || 'Foto belum tersimpan.');
      this.fotoSimpan = false;
    },
    async hapusFoto(f) { if (confirm('Hapus foto resep ini? Obatnya belum dikirim.')) await window.__antreanFoto.hapus(f.id); },
    get fotoCocok() { return this.foto.find(f => f.id === this.cocok) || null; },
    usul(f) { return f && f.hasil ? window.__usulPasienFoto(f.hasil.nama) : []; },
    jamFoto(f) { return new Date(f.dibuat).toLocaleString('id-ID', { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); },
    href(id, f) { return '#/doctor/resep-cepat/' + id + (this.ketik ? '/ketik' : f ? '/foto/' + f : ''); },
    // KETIK RESEP: nama, obat, dan jasa ditulis sekaligus; pasiennya dicocokkan
    // di sini, isinya diperiksa di layar berikutnya.
    ketik: false, ketikNama: '', ketikTeks: '', ketikOto: '',
    bukaKetik() {
      const d = window.__ketikResep.ambil();
      this.ketikNama = d.nama; this.ketikTeks = d.teks; this.ketikOto = ''; this.ketik = window.__ketikTerbuka = true; this.baru = false; this.cocok = '';
    },
    simpanKetik(pasien) { window.__ketikResep.taruh({ nama: this.ketikNama, teks: this.ketikTeks, pasien: pasien || '' }); },
    // Nama yang tertulis di teksnya mengisi kolom nama, kecuali sudah diisi sendiri.
    teksKetikBerubah() {
      const n = this.ketikBaca.nama;
      if (n && (!this.ketikNama.trim() || this.ketikNama === this.ketikOto)) { this.ketikNama = n; this.ketikOto = n; }
      this.simpanKetik();
    },
    kosongkanKetik() { if (confirm('Hapus resep yang diketik ini?')) { this.ketikNama = ''; this.ketikTeks = ''; this.simpanKetik(); } },
    get ketikBaca() { return window.__fotoResep.bacaTeks(this.ketikTeks); },
    get ketikObat() { return this.ketikBaca.obat.map(o => [o.drug_name || 'Obat tidak terbaca', o.dosage].filter(Boolean).join(' ')).join(', '); },
    get ketikPasien() {
      const s = window.__store, n = this.ketikNama.trim();
      if (n.length < 2) return [];
      const pas = s.getPatients().filter(p => s.patientMatches(p, n)).slice(0, 8);
      return pas.length ? pas : window.__usulPasienFoto(n);
    },
    baruDariKetik() { this.cari = this.ketikNama; this.bukaBaru(); },
    mulaiCocok(f) { this.cocok = f.id; this.cari = ''; this.baru = false; window.scrollTo(0, 0); }, newPatient: ${kosong},
    regSaving: false, regMsg: '', regKonfirmasi: false, regKembarId: '', saran: [], saranOpen: false,
    async muat() {
      await window.__store.muatKunjunganHariIni();
      this.antre = window.__store.kunjunganHariIni({ doctorId: '${doc?.id || ''}' }).filter(k => k.status === 'menunggu' || k.status === 'terjadwal').map(k => k.patient_id);
    },
    get hasil() {
      const s = window.__store;
      if (!this.cari.trim()) return this.antre.map(id => s.getPatient(id)).filter(Boolean);
      return s.getPatients().filter(p => s.patientMatches(p, this.cari)).slice(0, 30);
    },
    ket(p) { return [p.birth_date ? 'Lahir ' + window.__store.formatTglLahir(p.birth_date, p.birth_date_estimated) : '', p.gender, p.rm_number ? 'RM ' + p.rm_number : '', p.phone].filter(Boolean).join(' · '); },
    bukaBaru() { this.newPatient = ${kosong}; if (/[a-z]/i.test(this.cari)) this.newPatient.full_name = this.cari.trim(); else if (this.fotoCocok && this.fotoCocok.hasil) this.newPatient.full_name = this.fotoCocok.hasil.nama; this.baru = true; this.cariSaran(true); },
    cariSaran(buka) {
      this.saran = window.__store.findSimilarPatients({ full_name: this.newPatient.full_name, birth_date: this.newPatient.birth_date, birth_date_estimated: this.newPatient.birth_date_estimated, gender: this.newPatient.gender, phone: this.newPatient.phone, nik: '' });
      if (buka) this.saranOpen = this.saran.length > 0;
      this.regKonfirmasi = false; this.regKembarId = '';
    },
    async daftar() {
      if (this.regSaving) return;
      this.regSaving = true; this.regMsg = ''; this.regKembarId = '';
      let r;
      try { r = await window.__store.register({ ...this.newPatient, confirmSameName: this.regKonfirmasi }); }
      catch (e) { r = { error: 'Pasien belum tersimpan: ' + (e.message || 'kesalahan jaringan') }; }
      this.regSaving = false;
      if (r && r.error) {
        this.regMsg = r.error; this.regKembarId = (r.existing && r.existing.id) || '';
        if (r.needConfirm) this.regKonfirmasi = true;
        return;
      }
      // Tersimpan tetapi daftar pasiennya belum termuat ulang: tinggal dicari.
      if (!r.profile) { this.baru = false; this.cari = this.newPatient.full_name; if (this.ketik) this.ketikNama = this.cari; return; }
      if (this.ketik) { this.simpanKetik(r.profile.id); window.__ketikTerbuka = false; }
      window.location.hash = this.href(r.profile.id, this.cocok);
    }
  }" x-init="muat(); if (window.__ketikTerbuka) bukaKetik(); muatFoto(); window.__antreanFoto.bacaSemua(); window.__antreanFoto.sinkron()" @antrean-foto.window="muatFoto()" class="min-h-screen bg-wash">
    ${doctorSidebar('resep-cepat')}
    <div class="transition-all duration-300" :class="sideOpen ? 'lg:ml-64' : 'ml-0'">
      ${doctorHeader(doc)}
      <main class="p-4 lg:p-6 max-w-2xl mx-auto">
        <h2 class="text-xl font-bold text-gray-800">Resep Cepat</h2>
        <p class="text-sm text-gray-500 mt-0.5 mb-4">Foto atau ketik resepnya dulu, atau langsung pilih pasiennya.</p>
        <div x-show="!cocok && !baru && !ketik" data-foto-dulu class="bg-white border border-slate-100 rounded-3xl p-4 mb-4">
          <label class="w-full min-h-[56px] px-4 py-3 rounded-2xl text-base font-semibold text-white flex items-center justify-center gap-2 cursor-pointer" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)"><span class="ms text-[24px]">photo_camera</span><span x-text="fotoSimpan ? 'Menyimpan foto...' : foto.length ? 'Foto Resep Berikutnya' : 'Foto Resep Dulu'"></span><input type="file" accept="image/*" capture="environment" class="sr-only" @change="potret($event.target)"></label>
          <label class="mt-2 w-full px-4 py-2.5 rounded-xl text-sm font-medium text-teal-700 bg-teal-50 flex items-center justify-center gap-2 cursor-pointer">Ambil dari galeri, bisa beberapa foto<input type="file" accept="image/*" multiple class="sr-only" @change="potret($event.target)"></label>
          <button type="button" data-ketik-resep @click="bukaKetik(); window.scrollTo(0, 0)" class="mt-2 w-full px-4 py-2.5 rounded-xl text-sm font-medium text-purple-700 bg-purple-50 flex items-center justify-center gap-2"><span class="ms text-[18px]">edit_note</span><span x-text="window.__ketikResep.ambil().teks ? 'Lanjutkan Ketikan Resep' : 'Ketik Resep'"></span></button>
          <p x-show="fotoGalat" x-cloak role="alert" class="mt-2 text-sm text-red-700" x-text="fotoGalat"></p>
          <p class="text-xs text-gray-600 mt-2">Satu foto untuk satu resep. Foto muncul di HP dan web yang masuk dengan akun Anda, dan dihapus setelah resepnya dikirim.</p>
        </div>
        <div x-show="ketik && !baru" x-cloak data-ketik class="bg-white border border-slate-100 rounded-3xl p-4 mb-4">
          <div class="flex items-center justify-between gap-2 mb-3">
            <h3 class="font-semibold text-gray-800">Ketik Resep</h3>
            <div class="flex gap-2">
              <button type="button" x-show="ketikNama || ketikTeks" @click="kosongkanKetik()" class="px-3 py-2 rounded-lg text-sm font-medium text-red-600 bg-red-50">Hapus</button>
              <button type="button" @click="ketik = window.__ketikTerbuka = false" class="px-3 py-2 rounded-lg text-sm font-medium text-gray-600 border border-gray-200">Kembali</button>
            </div>
          </div>
          <label for="kr-nama" class="block text-xs text-gray-600 mb-1">Nama pasien</label>
          <input id="kr-nama" type="text" x-model="ketikNama" @input="simpanKetik()" autocomplete="off" class="w-full px-3 py-2.5 mb-3 border border-gray-200 rounded-xl text-base focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="Nama pasien">
          <label for="kr-teks" class="block text-xs text-gray-600 mb-1">Obat dan jasa</label>
          <textarea id="kr-teks" x-model="ketikTeks" @input="teksKetikBerubah()" rows="8" class="w-full px-3 py-2 border border-gray-200 rounded-xl text-base leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="Ketik atau tempel dari WA, cth:&#10;&#10;Paracetamol tab 500 mg No. X&#10;S 3 dd tab I (bila demam)&#10;&#10;Jasa dokter 50.000"></textarea>
          <div x-show="ketikTeks.trim()" data-ketik-baca class="mt-3 px-3 py-2 rounded-xl bg-slate-50 text-sm text-gray-700 space-y-0.5 break-words">
            <p x-text="ketikBaca.obat.length ? ketikBaca.obat.length + ' obat terbaca: ' + ketikObat : 'Belum ada obat yang terbaca.'"></p>
            <template x-for="(b, i) in ketikBaca.biaya" :key="i"><p x-text="b.nama + ' Rp' + b.nominal.toLocaleString('id-ID')"></p></template>
            <p x-show="ketikBaca.peringatan" class="text-red-700 font-medium" x-text="ketikBaca.peringatan"></p>
          </div>
          <div x-show="ketikNama.trim().length > 1" class="mt-4">
            <p class="text-sm font-semibold text-gray-800 mb-2" x-text="ketikPasien.length ? 'Pasiennya yang mana?' : 'Belum ada pasien dengan nama ini.'"></p>
            <template x-for="p in ketikPasien" :key="p.id">
              <a data-ketik-pasien :href="href(p.id)" @click="simpanKetik(p.id); window.__ketikTerbuka = false" class="flex items-center gap-2 px-3 py-2.5 mb-1.5 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100">
                <span class="flex-1 min-w-0"><span class="block text-sm font-semibold text-gray-800 break-words" x-text="p.full_name"></span><span class="block text-xs text-gray-600" x-text="ket(p)"></span></span>
                <span class="ms text-[20px] text-teal-700">chevron_right</span>
              </a>
            </template>
            <button type="button" @click="baruDariKetik()" class="w-full mt-1 px-4 py-2.5 rounded-xl text-sm font-medium text-purple-700 bg-purple-50 border border-purple-200">+ Pasien Baru</button>
          </div>
          <p class="text-xs text-gray-600 mt-3">Setelah pasiennya dipilih, isinya ditampilkan untuk Anda periksa sebelum dikirim.</p>
        </div>
        <div x-show="!cocok && !baru && !ketik && foto.length" x-cloak data-antrean-foto class="mb-6">
          <p class="text-sm font-semibold text-gray-800 mb-2" x-text="foto.length + ' foto menunggu dicocokkan'"></p>
          <div class="space-y-3">
            <template x-for="f in foto" :key="f.id">
              <div class="bg-white border border-slate-100 rounded-2xl p-3">
                <div>
                  <button type="button" data-foto-utuh @click="window.__lihatFotoResep(f.dataUrl)" class="block w-full mb-2"><img :src="f.dataUrl" alt="Foto resep" class="w-full max-h-[50vh] object-contain rounded-lg bg-slate-100"><span class="block text-xs font-semibold text-teal-700 mt-1.5">Ketuk foto untuk memperbesar</span></button>
                  <div class="min-w-0">
                    <p class="text-sm font-semibold text-gray-800 break-words" x-text="f.hasil ? (f.hasil.nama || 'Nama tidak terbaca') : f.galat ? 'Belum terbaca' : f.dibaca ? 'Sedang dibaca...' : 'Menunggu dibaca'"></p>
                    <p class="text-xs text-gray-500" x-text="jamFoto(f)"></p>
                    <p x-show="f.hasil" class="text-xs text-gray-700 mt-1 break-words" x-text="f.hasil ? (f.hasil.obat.map(o => o.drug_name).filter(Boolean).join(', ') || 'Tidak ada obat yang terbaca') : ''"></p>
                    <p x-show="f.galat" class="text-xs text-red-700 mt-1 break-words" x-text="f.galat"></p>
                    <p x-show="!f.diServer" data-baru-di-sini class="text-xs text-amber-800 mt-1">Belum terkirim ke server, jadi baru terlihat di perangkat ini.</p>
                  </div>
                </div>
                <div x-show="usul(f).length" class="mt-3">
                  <p class="text-xs text-gray-600 mb-1">Apakah pasiennya ini?</p>
                  <template x-for="p in usul(f)" :key="p.id">
                    <a data-usul :href="href(p.id, f.id)" class="flex items-center gap-2 px-3 py-2 mb-1.5 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100">
                      <span class="flex-1 min-w-0"><span class="block text-sm font-semibold text-gray-800 break-words" x-text="p.full_name"></span><span class="block text-xs text-gray-600" x-text="ket(p)"></span></span>
                      <span class="ms text-[20px] text-teal-700">chevron_right</span>
                    </a>
                  </template>
                </div>
                <div class="flex flex-wrap gap-2 mt-2">
                  <button type="button" data-cocokkan @click="mulaiCocok(f)" class="px-3 py-2 rounded-lg text-sm font-medium text-white bg-teal-600" x-text="usul(f).length ? 'Pilih Pasien Lain' : 'Cocokkan dengan Pasien'"></button>
                  <button type="button" x-show="f.galat" @click="window.__antreanFoto.bacaUlang(f.id)" class="px-3 py-2 rounded-lg text-sm font-medium text-teal-700 bg-teal-50">Baca Ulang</button>
                  <button type="button" @click="hapusFoto(f)" class="px-3 py-2 rounded-lg text-sm font-medium text-red-600 bg-red-50 ml-auto">Hapus</button>
                </div>
              </div>
            </template>
          </div>
        </div>
        <template x-if="fotoCocok">
          <div data-sedang-cocok class="flex items-center gap-3 bg-teal-50 border border-teal-200 rounded-2xl p-3 mb-4">
            <button type="button" aria-label="Perbesar foto" @click="window.__lihatFotoResep(fotoCocok.dataUrl)" class="shrink-0"><img :src="fotoCocok.dataUrl" alt="Foto resep" class="w-24 h-28 object-contain rounded-lg bg-slate-100"></button>
            <div class="flex-1 min-w-0">
              <p class="text-sm font-semibold text-gray-800">Pilih pasien untuk foto ini</p>
              <p class="text-xs text-gray-700 break-words" x-text="fotoCocok.hasil && fotoCocok.hasil.nama ? 'Nama di resep: ' + fotoCocok.hasil.nama : jamFoto(fotoCocok)"></p>
            </div>
            <button type="button" @click="cocok = ''; baru = false" class="px-3 py-2 rounded-lg text-sm font-medium text-gray-600 bg-white border border-gray-200">Kembali</button>
          </div>
        </template>
        <div x-show="!baru && !ketik">
          <p x-show="!cocok" class="text-sm font-semibold text-gray-800 mb-2">Atau pilih pasiennya dulu</p>
          <div class="flex gap-2 mb-3">
            <input type="search" x-model="cari" aria-label="Cari pasien" class="flex-1 min-w-0 px-4 py-3 border border-gray-200 rounded-xl text-base bg-white focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="Cari nama, no. RM, atau HP">
            <button type="button" @click="bukaBaru()" class="px-4 py-3 rounded-xl text-sm font-medium text-purple-700 bg-purple-50 border border-purple-200 hover:bg-purple-100 whitespace-nowrap">+ Pasien Baru</button>
          </div>
          <p x-show="!cari.trim() && hasil.length" class="text-xs font-semibold text-gray-600 mb-2">Menunggu hari ini</p>
          <div class="bg-white border border-slate-100 rounded-2xl divide-y divide-slate-100 overflow-hidden">
            <template x-for="p in hasil" :key="p.id">
              <a :href="href(p.id, cocok)" class="flex items-center gap-3 px-4 py-3 hover:bg-slate-50 transition">
                <span class="flex-1 min-w-0"><span class="block text-sm font-semibold text-gray-800 truncate" x-text="p.full_name"></span><span class="block text-xs text-gray-500" x-text="ket(p)"></span></span>
                <span class="ms text-[20px] text-slate-300">chevron_right</span>
              </a>
            </template>
            <p x-show="!hasil.length" class="p-6 text-center text-sm text-gray-500" x-text="cari.trim() ? 'Pasien tidak ditemukan. Tekan + Pasien Baru untuk mendaftarkannya.' : 'Ketik nama pasien untuk mencari.'"></p>
          </div>
        </div>
        <form x-show="baru" x-cloak @submit.prevent="daftar()" class="bg-white border border-slate-100 rounded-3xl p-5">
          <h3 class="font-semibold text-gray-800">Pasien Baru</h3>
          <p class="text-xs text-gray-500 mt-0.5 mb-4">Data lainnya bisa dilengkapi nanti di menu Pasien.</p>
          <div x-show="regMsg" x-cloak role="alert" class="mb-3 p-2.5 rounded-lg text-sm bg-red-50 text-red-700"><span x-text="regMsg"></span> <a x-show="regKembarId" :href="href(regKembarId, cocok)" @click="ketik && simpanKetik(regKembarId)" class="font-semibold underline">Pakai pasien yang sudah ada</a></div>
          <div class="grid sm:grid-cols-2 gap-3 mb-4">
            <div class="relative sm:col-span-2"><label class="block text-xs text-gray-600 mb-1">Nama Lengkap *</label><input type="text" x-model="newPatient.full_name" @input.debounce.250ms="cariSaran(true)" @keydown.escape="saranOpen=false" autocomplete="off" required class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50">${saranPasienDropdown('#/doctor/resep-cepat/').replace('untuk membuka profilnya', 'untuk memakainya').replace("'#/doctor/resep-cepat/' + m.id", 'href(m.id, cocok)').replace('saranOpen=false" class="block', 'saranOpen=false; ketik && simpanKetik(m.id)" class="block')}</div>
            ${kolomTanggalLahir('newPatient', { ubah: 'cariSaran(false)', opsional: true })}
            <div><label class="block text-xs text-gray-600 mb-1">Jenis Kelamin</label><select x-model="newPatient.gender" @change="cariSaran(false)" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-400/50"><option value="">Pilih</option><option>Laki-laki</option><option>Perempuan</option></select></div>
            <div><label class="block text-xs text-gray-600 mb-1">No. HP</label>${denganSapaWa('newPatient', `<input type="tel" x-model="newPatient.phone" @change="cariSaran(false)" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50">`)}</div>
            <div><label class="block text-xs text-gray-600 mb-1">Alergi obat</label><input type="text" x-model="newPatient.allergies" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="cth: Amoxicillin"></div>
          </div>
          <div class="flex flex-wrap gap-2">
            <button type="submit" :disabled="regSaving" class="px-4 py-2.5 rounded-lg text-sm font-medium text-white disabled:opacity-50" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)" x-text="regSaving ? 'Menyimpan...' : (regKonfirmasi ? 'Tetap daftarkan sebagai pasien baru' : 'Simpan dan Tulis Resep')"></button>
            <button type="button" @click="baru = false" class="px-4 py-2.5 rounded-lg text-sm font-medium text-gray-600 border border-gray-200">Batal</button>
          </div>
        </form>
      </main>
    </div>
  </div>`;
}


export function doctorPrescriptionNew(params) {
  const doc = getDoctor();
  const record = store.data.medical_records.find(r => r.id === params.recordId);
  const patient = record ? store.getPatient(record.patient_id) : null;
  if (!record || !patient) return '<div class="p-8 text-center text-gray-500">Rekam medis tidak ditemukan</div>';

  const age = calculateAge(patient.birth_date);
  const adaAlergi = !!patient.allergies && patient.allergies.trim() !== '-';
  rxSetup(doc, patient, record.location);
  window.__rxAlergi = patient.allergies || '';
  return `
  <div x-data="{
    sideOpen: window.innerWidth > 1024,
    adaDraf: false, sending: false, sent: false, error: '',
    ${drafXData(record.id)}
    ${rxXData({ doc, patient, items: '[window.__obatKosong()]', notes: "''", alergi: 'window.__rxAlergi' })}
    async send() {
      if (!this.rxAlergiSetuju()) return;
      this.sending = true; this.error = '';
      const isLuar = this.rxTarget === 'luar';
      const result = await this.kirimRx('${record.id}', this.items);
      this.sending = false; this.kirimOpen = false;
      if (result.success) {
        this.sent = true; window.__store.deleteRxDraft('${record.id}');
        if (isLuar) window.__showToast && window.__showToast('Resep luar dibuat', 'Klik tombol Cetak Kertas Resep pada daftar untuk mencetaknya.');
        setTimeout(() => window.location.hash='/doctor/prescriptions', 1000);
      } else {
        this.error = result.error || 'Gagal menyimpan resep ke server. Coba lagi.';
      }
    }
  }" x-init="bukaDraf(); window.__jaga.pasang($data, { judul: 'Resep', nama: window.__rxPasienNama, ambil: () => [$data.items, $data.notes] })" class="min-h-screen bg-wash">
    ${doctorSidebar('prescriptions')}
    <div class="transition-all duration-300" :class="sideOpen ? 'lg:ml-64' : 'ml-0'">
      ${doctorHeader(doc)}
      <main class="p-4 lg:p-6 max-w-5xl mx-auto">
        <div class="flex flex-wrap items-center justify-between gap-3 mb-6">
          <h2 class="text-xl font-bold text-gray-800">Kirim E-Resep</h2>
          <div class="flex flex-wrap gap-2">
            ${fotoResepTombol('px-4 py-2 rounded-lg text-sm font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 transition')}
            <button @click="openCopy()" class="px-4 py-2 rounded-lg text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 transition">Ambil dari Riwayat Pengobatan</button>
            <button type="button" data-simpan @click="kirimOpen = true" :disabled="sending || sent || items.some(i=>!i.drug_name || !i.frequency)" class="px-4 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-50" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)" x-text="sent ? 'Tersimpan!' : 'Kirim E-Resep'"></button>
          </div>
        </div>

        ${rxRiwayatModal()}
        ${rxKirimModal('send()', 'sending')}
        <p x-show="adaDraf" x-cloak class="mb-4 px-4 py-3 rounded-xl bg-teal-50 border border-teal-200 text-teal-900 text-sm">Resep di bawah belum selesai karena gagal terkirim. Periksa lagi, lalu tekan Kirim E-Resep.</p>
        ${fotoResepModal('window.__rxPasienNama')}
        <div x-show="error" x-cloak class="mb-4 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-medium" x-text="error"></div>
        <div class="bg-white border border-slate-100 rounded-3xl p-4 mb-4">
          <!-- Pasien paling atas dan paling besar: yang pertama harus terbaca
               sebelum menulis obat. Nomor SIP bisa sangat panjang tanpa spasi,
               jadi ditaruh di bawah nama dokter dan boleh turun baris. -->
          <div class="flex flex-wrap items-start justify-between gap-3" data-info-pasien>
            <div class="min-w-0">
              <p class="text-xs text-gray-500">Pasien</p>
              <p class="text-xl font-bold text-gray-900 break-words">${escHtml(patient.full_name || '-')}</p>
              <p class="text-sm text-gray-600 mt-0.5">${[age !== null ? age + ' tahun' + (patient.birth_date_estimated ? ' (perkiraan)' : '') : 'Umur belum diisi', escHtml(patient.gender), patient.phone ? 'HP ' + escHtml(patient.phone) : 'No. HP belum diisi'].filter(Boolean).join(' &middot; ')}</p>
            </div>
            <div class="max-w-full px-3 py-2 rounded-xl text-sm break-words ${adaAlergi ? 'bg-red-50 border border-red-200 text-red-700' : 'bg-gray-50 border border-gray-100 text-gray-600'}">Alergi: <span class="font-semibold">${escHtml(patient.allergies || '-')}</span></div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm mt-4 pt-4 border-t border-gray-100">
            <div class="min-w-0"><p class="text-xs text-gray-500">Diagnosis</p><p class="font-medium text-gray-800 break-words">${escHtml(record.diagnosis || '-')}</p></div>
            <div class="min-w-0"><p class="text-xs text-gray-500">Tanggal Kunjungan</p><p class="font-medium text-gray-800">${formatDate(record.visit_date)}</p></div>
            <div class="min-w-0"><p class="text-xs text-gray-500">Dokter</p><p class="font-medium text-gray-800 break-words">${escHtml(doc?.full_name || '-')}</p><p class="text-xs text-gray-500 mt-0.5 break-words">SIP ${escHtml(doc?.sip_number || '-')}</p></div>
          </div>
        </div>
        ${aksesRM(patient.id).boleh ? rxDiagnosisCard(record) : ''}
        <div class="bg-white border border-slate-100 rounded-3xl p-4 mb-4">
          <h4 class="font-semibold text-gray-800 mb-4">Daftar Obat</h4>
          ${rxDaftarObat()}
        </div>
      </main>
    </div>
  </div>`;
}

export function doctorPrescriptionEdit(params) {
  window.__kopChoices = store.getKopChoicesForDoctor((getDoctor() || {}).id);
  const doc = getDoctor();
  const rx = store.data.prescriptions.find(r => r.id === params.rxId);
  if (!rx) return '<div class="p-8 text-center text-gray-500">Resep tidak ditemukan</div>';
  const patient = store.getPatient(rx.patient_id);
  const existingItems = store.getPrescriptionItems(rx.id);
  const pharmacies = store.getPharmacies();
  const sudahDiaccApotek = ['preparing', 'ready'].includes(rx.status);
  window.__editRxItems = existingItems.map(i => ({drug_name:i.drug_name,dosage:i.dosage,quantity:i.quantity,unit:i.unit,frequency:i.frequency,time:i.time,duration:i.duration,instructions:i.instructions,is_compound:!!i.is_compound,compound_details:i.compound_details||'',display_name:i.display_name||''}));
  window.__rxPasienNama = (patient && patient.full_name) || '';
  window.__allergyTerms = ((patient && patient.allergies) || '').split(/[,;\n]+/).map(s => s.trim().toLowerCase()).filter(t => t && t !== '-' && t.length >= 3);

  return `
  <div x-data="{
    sideOpen: window.innerWidth > 1024,
    items: window.__editRxItems || [],
    pharmacy_id: '${rx.pharmacy_id}',
    notes: '${qAttr(rx.notes)}',
    delivery_method: '${rx.delivery_method || 'pickup'}',
    delivery_address: '${qAttr(rx.delivery_address || patient?.address)}',
    rxTarget: '${rx.rx_target === 'luar' ? 'luar' : 'apotek'}',
    kopId: '${rx.kop_location_id || ''}', kopChoices: window.__kopChoices || [],
    serviceFeeEnabled: ${rx.service_fee_enabled ? 'true' : 'false'}, serviceFee: '${rx.service_fee ? String(parseInt(rx.service_fee) || 0) : ''}',
    saving: false, saved: false, error: '',
    allergyTerms: window.__allergyTerms || [],
    drugAllergyHit(item) { const hay = ((item.drug_name||'') + ' ' + (item.compound_details||'')).toLowerCase(); return this.allergyTerms.find(t => hay.includes(t)) || ''; },
    get allergyConflicts() { return this.items.map((it,i)=>({i, term: this.drugAllergyHit(it)})).filter(x=>x.term); },
    ${fotoResepXData({ daftar: 'this.items', pasien: 'window.__rxPasienNama', catatan: 'this.notes', jasa: true })}
    async saveEdit() {
      if (this.allergyConflicts.length && !confirm('PERINGATAN ALERGI\\n\\nAda obat yang cocok dengan alergi pasien (' + this.allergyConflicts.map(c=>'R/'+(c.i+1)+': '+c.term).join(', ') + ').\\n\\nTetap simpan resep ini?')) return;
      this.saving = true; this.error = '';
      const isLuar = this.rxTarget === 'luar';
      const rxResult = await window.__store.updatePrescription('${rx.id}', { pharmacy_id: isLuar ? null : this.pharmacy_id, notes: this.notes, rx_target: this.rxTarget, delivery_method: isLuar ? 'pickup' : this.delivery_method, delivery_address: (!isLuar && this.delivery_method==='delivery') ? this.delivery_address : '', service_fee_enabled: this.serviceFeeEnabled, service_fee: this.serviceFeeEnabled ? (parseInt(this.serviceFee)||0) : 0, kop_location_id: this.kopId || null, status: 'sent' });
      if (rxResult.error) { this.saving = false; this.error = rxResult.error; return; }
      const itemsResult = await window.__store.updatePrescriptionItems('${rx.id}', this.items);
      this.saving = false;
      if (!itemsResult.success) { this.error = itemsResult.error; return; }
      this.saved = true;
      setTimeout(() => window.location.hash = '/doctor/prescriptions', 800);
    }
  }" x-init="window.__jaga.pasang($data, { judul: 'Perubahan resep', nama: window.__rxPasienNama, ambil: () => [$data.items, $data.notes, $data.pharmacy_id, $data.rxTarget, $data.delivery_method, $data.delivery_address, $data.kopId, $data.serviceFeeEnabled, $data.serviceFee] })" class="min-h-screen bg-wash">
    ${doctorSidebar('prescriptions')}
    <div class="transition-all duration-300" :class="sideOpen ? 'lg:ml-64' : 'ml-0'">
      ${doctorHeader(doc)}
      <main class="p-4 lg:p-6 max-w-5xl mx-auto">
        <div class="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div><h2 class="text-xl font-bold text-gray-800">Edit E-Resep</h2><p class="text-sm text-gray-500">${rx.rx_number} — ${patient?.full_name || 'N/A'}</p></div>
          <div class="flex flex-wrap gap-2">
            ${fotoResepTombol('px-4 py-2 rounded-lg text-sm font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 transition')}
            <button @click="saveEdit()" :disabled="saving || saved || items.some(i=>!i.drug_name || !i.frequency)" class="px-4 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-50" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)"><span x-show="!saving && !saved">Simpan Perubahan</span><span x-show="saving" x-cloak>Menyimpan...</span><span x-show="saved" x-cloak>Tersimpan!</span></button>
            <a href="#/doctor/prescriptions" class="px-4 py-2 rounded-lg text-sm font-medium text-gray-600 border border-gray-200">Batal</a>
          </div>
        </div>
        ${fotoResepModal('window.__rxPasienNama')}
        <div x-show="error" x-cloak class="mb-4 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-medium" x-text="error"></div>
        <div class="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-4 flex items-center gap-2"><svg class="w-5 h-5 text-amber-600 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z"/></svg><p class="text-sm text-amber-800">${sudahDiaccApotek ? 'Resep ini SUDAH DITERIMA apotek dan mungkin sedang disiapkan. Menyimpan perubahan akan mengirim notifikasi ke apotek dan meminta mereka memeriksa & menerima ulang versi terbaru.' : 'Anda sedang mengedit resep yang sudah dikirim. Perubahan akan dikirim ulang ke apotek.'}</p></div>
        <div class="bg-white border border-slate-100 rounded-3xl p-4 mb-4">
          <h4 class="font-semibold text-gray-800 mb-1">Daftar Obat</h4>
          <p class="text-xs text-gray-500 mb-4">Alergi pasien: <span class="font-semibold ${patient && patient.allergies && patient.allergies !== '-' ? 'text-red-600' : 'text-gray-600'}">${(patient && patient.allergies) || '-'}</span></p>
          ${rxDaftarObat()}
        </div>
        <div class="grid lg:grid-cols-2 gap-4">
          <div class="bg-white border border-slate-100 rounded-3xl p-4"><h4 class="font-semibold text-gray-800 mb-2">Keterangan Khusus</h4><textarea x-model="notes" rows="3" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50 resize-none"></textarea></div>
          <div class="bg-white border border-slate-100 rounded-3xl p-4">
            <h4 class="font-semibold text-gray-800 mb-2">Tujuan Resep</h4>
            <div class="space-y-2 mb-3">
              <label class="flex items-start gap-2 px-3 py-2 border rounded-lg text-sm cursor-pointer transition" :class="rxTarget==='apotek' ? 'border-teal-400 bg-teal-50' : 'border-gray-200'">
                <input type="radio" x-model="rxTarget" value="apotek" class="mt-0.5 text-teal-600 focus:ring-teal-400/50">
                <span><span class="font-medium text-gray-800">Kirim ke Apotek Mitra</span></span>
              </label>
              <label class="flex items-start gap-2 px-3 py-2 border rounded-lg text-sm cursor-pointer transition" :class="rxTarget==='luar' ? 'border-amber-400 bg-amber-50' : 'border-gray-200'">
                <input type="radio" x-model="rxTarget" value="luar" class="mt-0.5 text-amber-600 focus:ring-amber-400/50">
                <span><span class="font-medium text-gray-800">Resep Luar</span><span class="block text-xs text-gray-500">Pasien menebus di apotek pilihannya.</span></span>
              </label>
            </div>
            <div x-show="rxTarget==='apotek'" x-cloak>
              <label class="block text-xs text-gray-500 mb-1">Apotek Mitra Tujuan</label>
              <select x-model="pharmacy_id" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50">${pharmacies.map(ph=>`<option value="${ph.id}">${ph.name} — ${ph.address}</option>`).join('')}</select>
            </div>
          </div>
        </div>
        <div x-show="rxTarget==='apotek'" x-cloak class="bg-white border border-slate-100 rounded-3xl p-4 mt-4">
          <h4 class="font-semibold text-gray-800 mb-3">Pengambilan Obat</h4>
          <div class="flex gap-3 mb-3">
            <label class="flex items-center gap-2 px-3 py-2 border rounded-lg text-sm cursor-pointer transition" :class="delivery_method==='pickup' ? 'border-teal-400 bg-teal-50 text-teal-700 font-medium' : 'border-gray-200 text-gray-600'">
              <input type="radio" x-model="delivery_method" value="pickup" class="text-teal-600 focus:ring-teal-400/50"> Ambil di Klinik/Apotek
            </label>
            <label class="flex items-center gap-2 px-3 py-2 border rounded-lg text-sm cursor-pointer transition" :class="delivery_method==='delivery' ? 'border-teal-400 bg-teal-50 text-teal-700 font-medium' : 'border-gray-200 text-gray-600'">
              <input type="radio" x-model="delivery_method" value="delivery" class="text-teal-600 focus:ring-teal-400/50"> Dikirim ke Alamat Pasien
            </label>
          </div>
          <div x-show="delivery_method === 'delivery'" x-cloak>
            <label class="block text-xs text-gray-500 mb-1">Alamat Pengiriman *</label>
            <textarea x-model="delivery_address" rows="2" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50 resize-none" placeholder="Alamat lengkap tujuan pengiriman"></textarea>
          </div>
        </div>
        <div class="bg-white border border-slate-100 rounded-3xl p-4 mt-4">
          <label class="flex items-center gap-2 cursor-pointer"><input type="checkbox" x-model="serviceFeeEnabled" class="w-4 h-4 rounded border-gray-300 text-teal-600 focus:ring-teal-400/50"><span class="font-semibold text-gray-800">Sertakan Jasa Dokter (jasa peresepan)</span></label>
          <p class="text-xs text-gray-400 mt-1 ml-6">Bila dicentang, apotek akan diminta menarik biaya jasa dokter dari pasien saat pengambilan obat.</p>
          <div x-show="serviceFeeEnabled" x-cloak class="mt-3 ml-6 max-w-xs">
            <label class="block text-xs text-gray-500 mb-1">Nominal Jasa Dokter (Rp)</label>
            <input type="number" x-model="serviceFee" min="0" step="1000" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="cth: 50000">
          </div>
        </div>
      </main>
    </div>
  </div>`;
}

// Satu resep yang sudah ada, di Edit Rekam Medis. Tombolnya menyimpan rekam
// medis dulu supaya suntingan yang belum disimpan tidak hilang.
function resepKunjunganBaris(rx, doc) {
  const acc = store.rxApprovalStatus(rx);
  const status = acc === 'pending' ? 'Menunggu ACC' : acc === 'rejected' ? 'Tidak disetujui'
    : rx.rx_target === 'luar' && rx.status === 'sent' ? 'Resep Luar' : (CONFIG.PRESCRIPTION_STATUS_LABELS[rx.status] || rx.status);
  const bisaDiubah = acc === 'approved' && doc && rx.doctor_id === doc.id && ['sent', 'rejected', 'preparing', 'ready'].includes(rx.status);
  const alasan = bisaDiubah ? '' : acc === 'pending' ? 'Resep ini sedang menunggu ACC, jadi belum bisa diubah.'
    : acc === 'rejected' || rx.status === 'cancelled' ? ''
    : doc && rx.doctor_id !== doc.id ? 'Resep ini ditulis dokter lain, jadi hanya dokter itu yang bisa mengubahnya.'
    : 'Resep ini sudah diproses, jadi tidak bisa diubah lagi.';
  return `
              <div class="border border-gray-200 bg-gray-50 rounded-xl p-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <p class="text-sm font-semibold text-gray-800">${escHtml(rx.rx_number || '(tanpa nomor)')} <span class="font-normal text-gray-500">&middot; ${escHtml(status)}</span></p>
                  ${bisaDiubah ? `<button type="button" @click="saveEdit('/doctor/prescriptions/edit/${rx.id}')" :disabled="saving || saved || rxBuka || kurang.length > 0" class="px-3 py-2 rounded-lg text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 transition disabled:opacity-50">Ubah atau Foto Resep</button>` : ''}
                </div>
                ${alasan ? `<p class="text-xs text-gray-600 mt-1">${alasan}</p>` : ''}
                ${store.getPrescriptionItems(rx.id).map(i => `<p class="text-xs text-gray-600 mt-1 whitespace-pre-line break-words">&bull; ${escHtml([i.drug_name, i.dosage].filter(Boolean).join(' '))}${i.is_compound && i.compound_details ? '\n' + escHtml(i.compound_details) + '\n' : ' '}${escHtml([i.frequency, i.time, [i.quantity, i.unit].filter(Boolean).join(' ')].filter(Boolean).join(', '))}</p>`).join('')}
              </div>`;
}

export function doctorEMREdit(params) {
  const doc = getDoctor();
  const record = store.data.medical_records.find(r => r.id === params.recordId);
  if (!record) return '<div class="p-8 text-center text-gray-500">Rekam medis tidak ditemukan</div>';
  const patient = store.getPatient(record.patient_id);
  if (patient && !aksesRM(record.patient_id).boleh) return rmTerkunci(patient);
  // Tempat yang tersimpan di rekam medis ini bisa saja sudah dihapus /
  // dinonaktifkan dari master lokasi. Kalau tidak ikut dimasukkan sebagai
  // pilihan, <select> tidak punya opsi yang cocok dan lokasi kunjungan lama
  // akan tertimpa diam-diam saat dokter menyimpan hasil edit.
  const activeLocations = store.getLocationNames();
  const locations = (record.location && !activeLocations.includes(record.location))
    ? [record.location].concat(activeLocations)
    : activeLocations;
  window.__icd10 = store.icdAll(ICD10);
  // Sama seperti di doctorEMRNew: alamat yang sudah dikenal untuk pasien ini,
  // dipakai kolom alamat Home Care di bawah.
  window.__homeCareAddrChoices = store.getPatientAddresses(record.patient_id);
  // Pass the existing record into Alpine via a global instead of embedding each
  // field inside the x-data string — a newline, double-quote or backslash in
  // any free-text field (anamnesis/therapy/notes) would otherwise break the
  // x-data expression, so Alpine never initialized and the whole page rendered
  // broken (content slid under the sidebar, buttons blank).
  window.__emrEdit = {
    anamnesis: record.anamnesis || '', diagnosis: record.diagnosis || '',
    // Baris lama belum punya kolomnya; kodenya dipotong dari teks diagnosisnya
    // supaya menyunting rekam medis lama sekaligus melengkapinya.
    diagnosis_code: store.kodeDiagnosis(record),
    diagnosis_secondary: record.diagnosis_secondary || '',
    therapy: record.therapy || '', location: record.location || locations[0], location_detail: record.location_detail || '', follow_up_date: record.follow_up_date || '',
    follow_up_notes: record.follow_up_notes || '', notes: record.notes || ''
  };
  window.__emrAkun = record.satusehat_akun || '';
  window.__emrSecondaries = parseSecondaries(record.diagnosis_secondary);
  window.__peSystems = CONFIG.PHYSICAL_EXAM_SYSTEMS || [];
  const __pe = buildPeState(record);
  window.__peState = __pe.state;
  window.__peOtherInit = __pe.other;
  rxSetup(doc, patient || {}, record.location);
  window.__rxAlergi = (patient && patient.allergies) || '';
  // Resep kunjungan ini yang masih berlaku diubah di tempatnya sendiri, tidak
  // ditulis ulang di sini: menyimpan rekam medis tidak boleh mengirimnya lagi.
  const resepAda = store.getPrescriptionsByRecord(record.id);
  const adaResepBerlaku = resepAda.some(rx => rx.status !== 'cancelled' && store.rxApprovalStatus(rx) !== 'rejected');
  const tombolSimpan = `<button type="button" data-simpan @click="belumLengkap() || (rxIsi.length ? kirimOpen = true : saveEdit())" :disabled="saving || saved" class="px-4 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-50" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)"><span x-show="!saving && !saved" x-text="!rxIsi.length ? 'Simpan Perubahan' : 'Simpan dan Kirim E-Resep'"></span><span x-show="saving" x-cloak>Menyimpan...</span><span x-show="saved" x-cloak>Tersimpan!</span></button>`;
  return `
  <div x-data="{
    ${drafFormXData()}
    simpanGalat: '',
    sideOpen: window.innerWidth > 1024, saving: false, saved: false, tautGalat: '', resepSudahAda: false,
    form: JSON.parse(JSON.stringify(window.__emrEdit)),
    homeCareAddrChoices: window.__homeCareAddrChoices || [],
    akunSs: window.__emrAkun,
    onLokasiBerubah() {
      if (this.form.location === 'Home Care' && !this.form.location_detail) this.form.location_detail = this.homeCareAddrChoices[0] || '';
      this.kopIkutTempat(this.form.location);
    },
    ${physicalExamXData()}
    icdSearch: window.__emrEdit.diagnosis, icdResults: [], icdOpen: false,
    icdSearch2: '', icdResults2: [], icdOpen2: false, secondaries: JSON.parse(JSON.stringify(window.__emrSecondaries)),
    ${icdMethods()}
    ${secondaryDxMethods()}
    ${rxKunjunganXData({ doc, patient: patient || {}, alergi: 'window.__rxAlergi', aktif: 'this.rxBuka' })}
    rxBuka: ${adaResepBerlaku ? 'false' : 'true'}, adaDraf: false,
    ${drafXData(record.id)}
    get kurang() {
      const k = [];
      if (!this.form.anamnesis) k.push('anamnesis');
      if (!this.form.diagnosis) k.push('diagnosis utama');
      if (this.form.location === 'Home Care' && !this.form.location_detail.trim()) k.push('alamat Home Care');
      return k.concat(this.rxKurang);
    },
    saveEdit(tujuan) {
      if (this.rxIsi.length && !this.rxAlergiSetuju()) return;
      this.saving = true; this.simpanGalat = '';
      const self = this;
      setTimeout(async function() {
        self.form.examination = self.peCompile();
        // Yang sudah diketik tapi belum ditekan Tambah tetap ikut tersimpan.
        self.addSecondary();
        self.form.diagnosis_secondary = self.secondaries.join('; ');
        const rm = window.__store.data.medical_records.find(r => r.id === '${record.id}'), semula = { ...rm };
        const hasil = window.__store.updateRecord('${record.id}', { ...self.form, ...((self.akunSs || window.__emrAkun) ? { satusehat_akun: self.form.location === 'Home Care' ? self.akunSs || null : null } : {}) });
        const jawab = hasil.error ? hasil : await hasil.server;
        if (jawab && jawab.error) {
          self.saving = false; self.kirimOpen = false;
          // Yang tampil di perangkat ini harus sama dengan yang ada di server.
          Object.assign(rm, semula); window.__store._save();
          self.simpanGalat = 'Perubahan belum sampai ke server. Isiannya masih ada di sini. Periksa internet, lalu tekan Simpan lagi.';
          window.scrollTo(0, 0);
          return;
        }
        self.rmBaru = window.__store.data.medical_records.find(r => r.id === '${record.id}');
        if (self.rxIsi.length) await self.kirimResepKunjungan();
        // Semua obatnya dihapus dokter: tidak ada lagi yang perlu diselesaikan.
        else if (self.adaDraf) window.__store.deleteRxDraft('${record.id}');
        self.saving = false; self.kirimOpen = false; self.saved = true;
        // Bila ada resepnya, hasilnya ditampilkan dulu.
        if (!self.rxTerkirim && !self.rxGalat) setTimeout(function(){ window.location.hash = tujuan || '/doctor/emr/${record.patient_id}'; }, 800);
      }, 400);
    },
    mulaiHalaman() {
      this.bukaDraf();
      window.__jaga.pasang(this, {
        judul: 'Perubahan rekam medis', nama: window.__rxPasienNama, pasienId: '${record.patient_id}', versi: JSON.stringify([window.__emrEdit, window.__peState]),
        ambil: () => ({ form: this.form, akunSs: this.akunSs, pe: this.pe, peOther: this.peOther, icdSearch: this.icdSearch, icdSearch2: this.icdSearch2, secondaries: this.secondaries,
          items: this.items, notes: this.notes, rxBuka: this.rxBuka }),
        isi: d => Object.assign(this, d),
      });
    }
  }" x-init="mulaiHalaman()" class="min-h-screen bg-wash">
    ${doctorSidebar('emr')}
    <div class="transition-all duration-300" :class="sideOpen ? 'lg:ml-64' : 'ml-0'">
      ${doctorHeader(doc)}
      <main class="p-4 lg:p-6 max-w-5xl mx-auto">
        <div class="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div><h2 class="text-xl font-bold text-gray-800">Edit Rekam Medis</h2><p class="text-sm text-gray-500">${patient?.full_name || ''} — ${formatDate(record.visit_date)}</p></div>
          <div class="flex flex-wrap gap-2">
            ${tombolSimpan}
            <a href="#/doctor/emr/${record.patient_id}" class="px-4 py-2 rounded-lg text-sm font-medium text-gray-600 border border-gray-200">Batal</a>
          </div>
          ${drafFormJam()}
        </div>
        <p x-show="simpanGalat" x-cloak data-simpan-galat role="alert" class="mb-4 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-medium" x-text="simpanGalat"></p>
        ${drafFormInfo()}
        ${kartuDraf({ pasienId: record.patient_id, rekaman: false })}
        ${labKartu({ pasien: record.patient_id, rekam: record.id, dokter: doc?.id || '' })}
        <div class="space-y-4">
          <div class="bg-white border border-slate-100 rounded-3xl p-4">
            <div class="grid sm:grid-cols-2 gap-3">
              <div><label class="block text-xs text-gray-500 mb-1">Lokasi / Tempat</label><select x-model="form.location" @change="onLokasiBerubah()" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50">${locations.map(l=>`<option>${l}</option>`).join('')}<option>Lainnya</option></select></div>
              ${pilihAtasNama("form.location === 'Home Care'", 'sm:col-span-2')}
              <div x-show="form.location === 'Home Care'" x-cloak class="sm:col-span-2">
                <label class="block text-xs text-gray-500 mb-1">Alamat Home Care (rumah yang dikunjungi) *</label>
                <input type="text" x-model="form.location_detail" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="Alamat lengkap tempat kunjungan" ${wajib('alamat Home Care')}>${wajibKet('alamat Home Care')}
                <template x-if="homeCareAddrChoices.length > 1">
                  <div class="flex flex-wrap items-center gap-1.5 mt-1.5">
                    <span class="text-[11px] text-gray-400">Alamat lain milik pasien:</span>
                    <template x-for="addr in homeCareAddrChoices" :key="addr">
                      <button type="button" @click="form.location_detail = addr" class="px-2 py-0.5 rounded-full text-[11px] border transition" :class="form.location_detail === addr ? 'bg-teal-600 text-white border-teal-600' : 'bg-white text-gray-600 border-gray-200 hover:border-teal-300'" x-text="addr.length > 32 ? addr.slice(0, 32) + '…' : addr"></button>
                    </template>
                  </div>
                </template>
              </div>
              <div><label class="block text-xs text-gray-500 mb-1">Jadwal Kontrol</label><input type="date" x-model="form.follow_up_date" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>
            </div>
          </div>
          <div class="bg-white border border-slate-100 rounded-3xl p-4"><h4 class="font-semibold text-gray-800 mb-3">Anamnesis *</h4><textarea x-model="form.anamnesis" rows="4" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50 resize-none" ${wajib('anamnesis')}></textarea>${wajibKet('anamnesis')}</div>
          ${physicalExamCard()}
          <div class="grid lg:grid-cols-2 gap-4">
            <div class="bg-white border border-slate-100 rounded-3xl p-4">
              <h4 class="font-semibold text-gray-800 mb-3">Diagnosis (ICD-10) *</h4>
              <div class="relative" @click.away="icdOpen=false"><input type="text" x-model="icdSearch" @input="searchICD(icdSearch,1)" @focus="searchICD(icdSearch,1)" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50" placeholder="Cari ICD-10..." ${wajib('diagnosis utama')}>${wajibKet('diagnosis utama', 'Belum diisi. Pilih diagnosisnya dari daftar.')}
                <div x-show="icdOpen" x-cloak class="absolute z-20 w-full mt-1 bg-white border border-gray-200 rounded-xl shadow-lg max-h-56 overflow-y-auto"><template x-for="item in icdResults" :key="item.code"><button type="button" @mousedown.prevent="selectICD(item,1)" class="w-full text-left px-3 py-2 hover:bg-teal-50 transition border-b border-gray-50"><span class="px-1.5 py-0.5 rounded bg-teal-100 text-teal-700 text-xs font-mono font-bold" x-text="item.code"></span> <span class="text-sm text-gray-800" x-text="item.name_id"></span></button></template>
                ${icdBaruBox(1)}</div>
              </div>
              <div x-show="form.diagnosis" x-cloak class="mt-2 px-3 py-2 rounded-lg bg-teal-50 border border-teal-200 text-sm text-teal-800" x-text="form.diagnosis"></div>
              ${secondaryDxCard()}
            </div>
            <div class="bg-white border border-slate-100 rounded-3xl p-4"><h4 class="font-semibold text-gray-800 mb-3">Terapi Non-Farmakologis</h4><textarea x-model="form.therapy" rows="5" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50 resize-none"></textarea></div>
          </div>
          ${resepAda.length ? `
          <div class="bg-white border border-slate-100 rounded-3xl p-4" data-resep-ada>
            <h4 class="font-semibold text-gray-800 mb-3">E-Resep (Terapi Farmakologis)</h4>
            <div class="space-y-2">${resepAda.map(rx => resepKunjunganBaris(rx, doc)).join('')}</div>
            ${adaResepBerlaku ? `<button type="button" x-show="!rxBuka" @click="rxBuka = true" class="w-full mt-3 py-2 border-2 border-dashed border-gray-300 rounded-lg text-sm text-gray-500 hover:border-teal-400 hover:text-teal-600 transition">+ Tulis atau Foto Resep Tambahan</button>
            <p x-show="rxBuka" x-cloak class="mt-3 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">Isian di bawah menjadi resep baru yang terpisah. Untuk mengganti obat di resep yang sudah ada, pakai Ubah atau Foto Resep. <button type="button" @click="rxBuka = false" class="font-semibold underline">Tidak jadi</button></p>` : ''}
          </div>` : ''}
          <p x-show="adaDraf" x-cloak class="px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm">Resep di bawah belum selesai. Pilih tujuannya dengan Kirim E-Resep.</p>
          <template x-if="rxBuka">
            ${eResepKunjungan()}
          </template>
          <div class="flex flex-wrap items-center justify-end gap-3">
            <p x-show="kurang.length && !saved" class="text-xs text-gray-600" x-text="'Belum diisi: ' + kurang.join(', ')"></p>
            ${tombolSimpan}
          </div>
        </div>
        ${rxRiwayatModal()}
        ${rxKirimModal('saveEdit()', 'saving')}
        ${fotoResepModal('window.__rxPasienNama')}
${hasilSimpanKunjungan(record.patient_id, 'saved && (rxTerkirim || rxGalat)')}
      </main>
    </div>
  </div>`;
}

// Doctor's queue of admin-drafted Surat Keterangan awaiting ACC.
export function doctorSKDApproval() {
  const doc = getDoctor();
  return `
  <div x-data="{ sideOpen: window.innerWidth > 1024, loading: true, items: [], vaxItems: [], rxItems: [],
    docId: '${doc?.id || ''}',
    async load() {
      this.loading = true;
      try { this.items = await window.__store.getPendingSKDForDoctor(this.docId); } catch(e) { this.items = []; }
      this.items.forEach(i => { if (!this.kodeSehat[i.id]) this.kodeSehat[i.id] = window.__store.isiRmSuratSehat(i).diagnosis_code; });
      try { this.vaxItems = await window.__store.getPendingVaccinationsForDoctor(this.docId); } catch(e) { this.vaxItems = []; }
      // Resep yang disusun apotek ikut di sini, bukan hanya di halaman
      // E-Resep. Selama tersebar di dua tempat, yang terlewat di salah satunya
      // menahan apotek dan pasien tanpa ada yang tahu di mana tertahannya.
      try { this.rxItems = window.__store.getPendingRxForDoctor(this.docId); } catch(e) { this.rxItems = []; }
      this.loading = false;
      window.__segarkanAngkaAcc();
    },
    get totalMenunggu() { return this.items.length + this.vaxItems.length + this.rxItems.length; },
    rxObat(id) { return window.__store.getPrescriptionItems(id); },
    // Riwayat obat pasien — dasar untuk menilai PENGULANGAN, yang justru jenis
    // resep paling sering datang lewat apotek. Resep yang sedang dinilai
    // dikeluarkan dari riwayatnya sendiri supaya tidak terbaca sebagai
    // 'pernah diberikan'.
    riwayatBulan: 6,
    rxRiwayat(rx) {
      return window.__store.patientDrugHistory(rx.patient_id, { months: this.riwayatBulan, excludeRxId: rx.id });
    },
    rxTumpang(rx) {
      return window.__store.recentDrugOverlap(rx.patient_id, this.rxObat(rx.id), { months: this.riwayatBulan, excludeRxId: rx.id });
    },
    riwayatRingkas(h) {
      const isi = h.is_compound ? (h.compound_details || '').trim() : ((h.drug_name || '') + (h.dosage ? ' ' + h.dosage : ''));
      const jml = h.quantity ? (' — ' + h.quantity + ' ' + (h.unit || '')) : '';
      return isi + jml + (h.duration ? ' · ' + h.duration : '');
    },
    rxPasien(rx) { return (window.__store.getPatient(rx.patient_id) || {}).full_name || 'Pasien'; },
    rxApotek(rx) { return (window.__store.getPharmacy(rx.drafted_by_pharmacy || rx.pharmacy_id) || {}).name || 'Apotek'; },
    async accRx(rx, jasa, nominal) {
      const nilai = jasa ? Math.max(0, Math.round(Number(nominal) || 0)) : 0;
      const kalimatJasa = nilai > 0 ? ' Jasa dokter Rp' + nilai.toLocaleString('id-ID') + ' akan ditarik apotek dari pasien.' : '';
      if (!confirm('Setujui resep ' + rx.rx_number + '? Setelah di-ACC, resep ini berlaku dan masuk antrean apotek.' + kalimatJasa)) return;
      const r = await window.__store.approvePrescription(rx.id, this.docId, '', { service_fee_enabled: nilai > 0, service_fee: nilai });
      if (r && r.error) { alert(r.error); return; }
      window.__showToast && window.__showToast('Disetujui', 'Resep ' + rx.rx_number + ' kini berlaku.');
      this.load();
    },
    async tolakRx(rx) {
      const alasan = prompt('Alasan menolak resep ' + rx.rx_number + ' (wajib diisi, dikirim ke apotek):', '');
      if (alasan === null) return;
      const r = await window.__store.rejectPrescription(rx.id, this.docId, alasan);
      if (r && r.error) { alert(r.error); return; }
      window.__showToast && window.__showToast('Ditolak', 'Apotek diberi tahu beserta alasannya.');
      this.load();
    },
    patientName(id) { return (window.__store.getPatient(id) || {}).full_name || 'Pasien'; },
    vaxDose(v) { return v.vax_mode === 'booster' ? ('Booster ke-' + (v.dose_number || 1)) : ('Dosis ' + (v.dose_number || 1) + '/' + (v.total_doses || 1)); },
    previewVax(v) { window.__generateVaxCert(v.patient_id, v.vaccine_name, { draft: true }); },
    async approveVax(v) {
      if (!confirm('Setujui catatan vaksinasi ' + v.vaccine_name + ' untuk ' + this.patientName(v.patient_id) + '?\\n\\nSetelah disetujui, sertifikat vaksin bisa dicetak.')) return;
      const r = await window.__store.approveVaccination(v.id);
      if (r && r.error) { alert(r.error); return; }
      this.load();
    },
    async rejectVax(v) {
      const reason = prompt('Alasan menolak catatan vaksinasi ' + v.vaccine_name + ' untuk ' + this.patientName(v.patient_id) + ':');
      if (reason === null) return;
      const r = await window.__store.rejectVaccination(v.id, reason || '');
      if (r && r.error) { alert(r.error); return; }
      this.load();
    },
    preview(id) { window.__printSKD(id); },
    // Diagnosis surat sehat: terisi dari keperluannya, bisa diganti sebelum ACC.
    kodeSehat: {},
    ttvSurat(item) {
      const d = item.details || {};
      const isi = [d.tekanan_darah && 'TD ' + d.tekanan_darah, d.nadi && 'Nadi ' + d.nadi, d.berat_badan && 'BB ' + d.berat_badan + ' kg', d.tinggi_badan && 'TB ' + d.tinggi_badan + ' cm', d.buta_warna && 'Buta warna: ' + d.buta_warna].filter(Boolean).join(' · ');
      return (isi || 'Tanda vital belum diisi') + (d.ttv_oleh ? ' (diperiksa ' + d.ttv_oleh + ')' : '');
    },
    async approve(item) {
      const sehat = String(item.perihal || '').toUpperCase() === 'SEHAT';
      if (!confirm('Setujui & sahkan surat ' + item.cert_number + ' untuk ' + item.patient_name + '?' + (sehat ? ' Rekam medisnya dibuat otomatis dari isi surat ini.' : ''))) return;
      // Open the print window now (still inside the click) so it isn't blocked
      // after the async approve; fill it with the finalized letter afterwards.
      const w = window.open('', '_blank');
      if (w) w.document.write(window.__skdLoadingDoc);
      const acc = await window.__store.approveSKD(item.id, this.kodeSehat[item.id] || '');
      if (acc && acc.rm) window.__showToast && window.__showToast(acc.rm.error ? 'Surat sah, RM belum dibuat' : 'Surat sah, RM dibuat', acc.rm.error ? acc.rm.error + ' Suratnya ada di Kewajiban RM.' : (acc.rm.ditautkan ? 'Suratnya ditautkan ke kunjungan hari itu.' : 'Tanda vital diambil dari surat.'));
      const cert = await window.__store.getCertificateById(item.id);
      window.__renderSKDInto(w, cert);
      this.load();
    },
    async reject(item) {
      const r = prompt('Alasan penolakan surat untuk ' + item.patient_name + ':');
      if (r === null) return;
      await window.__store.rejectSKD(item.id, r || '');
      this.load();
    }
  }" x-init="load()" class="min-h-screen bg-wash">
    ${doctorSidebar('skd-approval')}
    <div class="transition-all duration-300" :class="sideOpen ? 'lg:ml-64' : 'ml-0'">
      ${doctorHeader(doc)}
      <main class="p-4 lg:p-6 max-w-4xl mx-auto">
        <div class="flex items-center gap-2 mb-1 flex-wrap">
          <h2 class="text-xl font-bold text-gray-800">Menunggu ACC</h2>
          <span x-show="!loading && totalMenunggu > 0" x-cloak class="px-2 py-0.5 rounded-full bg-[#ff5436] text-white text-xs font-bold" x-text="totalMenunggu"></span>
        </div>
        <p class="text-sm text-gray-500 mb-6">Semua yang menunggu keputusan Anda dikumpulkan di sini: <b>resep yang disusun apotek</b>, surat keterangan, dan catatan vaksinasi. Selama belum Anda setujui, tidak satu pun dari ini berlaku.</p>
        <div x-show="loading" class="bg-white rounded-3xl border border-slate-100 p-8 text-center text-gray-400 text-sm">Memuat...</div>

        <!-- Resep yang disusun apotek. Ditaruh paling atas karena inilah yang
             paling menahan orang lain: selama belum diputuskan, apoteknya
             tidak boleh melayani dan pasiennya tidak dapat obat. -->
        <template x-if="!loading && rxItems.length > 0">
          <div class="mb-6">
            <h3 class="text-sm font-semibold text-gray-600 uppercase tracking-wider mb-3">Resep dari Apotek <span x-text="'(' + rxItems.length + ')'"></span></h3>
            <div class="space-y-3">
              <template x-for="rx in rxItems" :key="rx.id">
                <div class="bg-white border border-slate-100 rounded-3xl p-4" x-data="{ jasa: false, nominal: '', riwayatBuka: false }">
                  <div class="flex items-start justify-between gap-3 flex-wrap">
                    <div class="min-w-[220px]">
                      <div class="flex items-center gap-2 flex-wrap">
                        <span class="px-2 py-0.5 rounded-full text-xs font-medium bg-purple-100 text-purple-700">Resep</span>
                        <span class="px-2 py-0.5 rounded-full text-xs font-medium bg-orange-100 text-orange-700">Menunggu ACC</span>
                      </div>
                      <p class="font-semibold text-gray-800 mt-2" x-text="rxPasien(rx)"></p>
                      <p class="text-xs text-gray-500" x-text="rx.rx_number + ' · disusun ' + rxApotek(rx)"></p>
                      <p class="text-xs text-gray-500" x-show="rx.repeat_of" x-cloak>Resep ulang dari resep sebelumnya</p>
                    </div>
                    <div class="flex gap-2 flex-wrap">
                      <button @click="tolakRx(rx)" class="px-3 py-1.5 rounded-lg text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 transition">Tolak</button>
                      <button @click="accRx(rx, jasa, nominal)" class="px-3 py-1.5 rounded-lg text-xs font-medium text-white transition" style="background:linear-gradient(135deg,#7c3aed,#5b21b6)">Setujui &amp; Berlakukan</button>
                    </div>
                  </div>
                  <div class="mt-2 rounded-xl bg-slate-50 border border-slate-100 p-2.5 space-y-1.5">
                    <template x-for="(it, ix) in rxObat(rx.id)" :key="ix">
                      <div>
                        <template x-if="it.is_compound">
                          <div class="rounded-lg border border-purple-200 bg-purple-50/60 p-2">
                            <div class="flex items-center gap-2 mb-1">
                              <span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-purple-600 text-white tracking-wide">RACIKAN</span>
                              <span class="text-xs font-semibold text-gray-800" x-text="it.drug_name"></span>
                            </div>
                            <p class="text-xs text-gray-500 mb-0.5">Komposisi:</p>
                            <p class="text-xs text-gray-800 whitespace-pre-line leading-relaxed bg-white rounded border border-purple-100 p-1.5" x-text="(it.compound_details || '-').trim()"></p>
                            <p class="text-[11px] text-gray-500 mt-1" x-text="(it.frequency||'') + ' ' + (it.time||'') + ' — ' + (it.quantity||'-') + ' ' + (it.unit||'') + (it.duration ? ' · ' + it.duration : '')"></p>
                          </div>
                        </template>
                        <template x-if="!it.is_compound">
                          <p class="text-xs text-gray-700">&bull; <b x-text="it.drug_name"></b> <span x-text="(it.dosage||'') + ' — ' + (it.frequency||'') + ' ' + (it.time||'') + ' (' + (it.quantity||'-') + ' ' + (it.unit||'') + ')' + (it.instructions ? ' · ' + it.instructions : '')"></span></p>
                        </template>
                      </div>
                    </template>
                  </div>
                  <p x-show="rx.notes" x-cloak class="mt-2 text-xs text-amber-900 bg-amber-50 border border-amber-100 rounded-lg px-2.5 py-2 whitespace-pre-line" x-text="'Catatan apotek: ' + (rx.notes || '')"></p>
                  <!-- YANG PALING PERLU DILIHAT SEBELUM MENEKAN SETUJUI:
                       obat pada resep ini yang ternyata baru saja diterima
                       pasiennya. Ditaruh di atas riwayat lengkapnya, karena
                       riwayat yang harus dibuka dulu sama saja tidak ada. -->
                  <template x-if="rxTumpang(rx).length">
                    <div class="mt-2 rounded-xl bg-red-50 border-2 border-red-200 p-2.5">
                      <p class="text-[11.5px] font-bold text-red-900 mb-1">Sudah pernah diterima pasien ini belakangan:</p>
                      <template x-for="t in rxTumpang(rx)" :key="t.nama + t.date + t.where">
                        <p class="text-[11.5px] text-red-800" x-text="'• ' + t.nama + ' — ' + (t.hari === 0 ? 'hari ini' : t.hari + ' hari lalu') + ' (' + (t.rx_number || 'resep sebelumnya') + (t.where === 'racikan' ? ', sebagai bahan racikan' : '') + (t.lewat_apotek ? ', lewat apotek' : '') + ')'"></p>
                      </template>
                    </div>
                  </template>

                  <div class="mt-2 rounded-xl border border-slate-100 overflow-hidden">
                    <button type="button" @click="riwayatBuka = !riwayatBuka" class="w-full px-2.5 py-2 bg-slate-50 hover:bg-slate-100 transition flex items-center justify-between gap-2">
                      <span class="text-[11.5px] font-semibold text-slate-700">Riwayat obat pasien <span class="font-normal text-slate-500" x-text="'(' + riwayatBulan + ' bulan terakhir: ' + rxRiwayat(rx).length + ' obat)'"></span></span>
                      <span class="ms text-[16px] text-slate-400" x-text="riwayatBuka ? 'expand_less' : 'expand_more'"></span>
                    </button>
                    <div x-show="riwayatBuka" x-cloak class="p-2.5 space-y-1.5 bg-white">
                      <template x-if="!rxRiwayat(rx).length">
                        <p class="text-[11.5px] text-slate-400">Belum ada resep sah untuk pasien ini dalam <span x-text="riwayatBulan"></span> bulan terakhir. Kalau ini pengulangan, resep asalnya di luar rentang itu &mdash; atau memang belum pernah ada.</p>
                      </template>
                      <template x-for="(h, hi) in rxRiwayat(rx)" :key="hi">
                        <div class="text-[11.5px] leading-relaxed">
                          <span class="text-slate-400" x-text="h.date"></span>
                          <span x-show="h.is_compound" x-cloak class="px-1 py-0.5 rounded text-[9.5px] font-bold bg-purple-600 text-white align-middle">RACIKAN</span>
                          <span class="text-slate-800" x-text="' ' + riwayatRingkas(h)"></span>
                          <span class="text-slate-400" x-text="(h.rx_number ? ' · ' + h.rx_number : '') + (h.doctor_name ? ' · ' + h.doctor_name : '') + (h.from_pharmacy ? ' · lewat apotek' : '')"></span>
                        </div>
                      </template>
                    </div>
                  </div>
                  <!-- Jasa dokter ditentukan di sini, saat menyetujui — bukan
                       oleh apotek saat menyusun. -->
                  <div class="mt-2 rounded-xl bg-green-50/70 border border-green-100 p-2.5">
                    <label class="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" x-model="jasa" class="rounded border-green-300">
                      <span class="text-xs font-semibold text-green-900">Cantumkan jasa dokter pada resep ini</span>
                    </label>
                    <div x-show="jasa" x-cloak class="mt-2 flex items-center gap-2 flex-wrap">
                      <span class="text-xs text-green-800">Rp</span>
                      <input type="number" min="0" step="5000" x-model="nominal" placeholder="0" class="w-32 px-2 py-1 border border-green-200 rounded-lg text-sm text-right bg-white focus:outline-none focus:ring-2 focus:ring-green-400/50">
                      <span class="text-[11px] text-green-700">Ditarik apotek dari pasien saat pengambilan obat.</span>
                    </div>
                  </div>
                </div>
              </template>
            </div>
          </div>
        </template>

        <!-- Vaksinasi yang diinput admin -->
        <template x-if="!loading && vaxItems.length > 0">
          <div class="mb-6">
            <h3 class="text-sm font-semibold text-gray-600 uppercase tracking-wider mb-3">Vaksinasi <span x-text="'(' + vaxItems.length + ')'"></span></h3>
            <div class="space-y-3">
              <template x-for="v in vaxItems" :key="v.id">
                <div class="bg-white border border-slate-100 rounded-3xl p-4">
                  <div class="flex items-start justify-between gap-3 flex-wrap">
                    <div>
                      <div class="flex items-center gap-2 flex-wrap">
                        <span class="px-2 py-0.5 rounded-full text-xs font-medium bg-purple-100 text-purple-700">Vaksinasi</span>
                        <span class="px-2 py-0.5 rounded-full text-xs font-medium bg-orange-100 text-orange-700">Menunggu ACC</span>
                      </div>
                      <p class="font-semibold text-gray-800 mt-2" x-text="patientName(v.patient_id)"></p>
                      <p class="text-sm text-gray-700" x-text="v.vaccine_name + (v.vaccine_brand ? ' — ' + v.vaccine_brand : '')"></p>
                      <p class="text-xs text-gray-500" x-text="vaxDose(v) + (v.date_given ? ' | ' + v.date_given : '') + (v.batch_number ? ' | Batch: ' + v.batch_number : '')"></p>
                      <p class="text-xs text-gray-500" x-show="v.location" x-text="'Lokasi: ' + v.location"></p>
                      <p class="text-xs text-gray-500" x-show="v.notes" x-text="'Catatan: ' + v.notes"></p>
                    </div>
                    <div class="flex gap-2 flex-wrap">
                      <button @click="previewVax(v)" class="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-600 border border-gray-200 hover:bg-gray-50 transition">Lihat Draft</button>
                      <button @click="rejectVax(v)" class="px-3 py-1.5 rounded-lg text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 transition">Tolak</button>
                      <button @click="approveVax(v)" class="px-3 py-1.5 rounded-lg text-xs font-medium text-white transition" style="background:linear-gradient(135deg,#7c3aed,#5b21b6)">Setujui &amp; Sahkan</button>
                    </div>
                  </div>
                </div>
              </template>
            </div>
          </div>
        </template>

        <template x-if="!loading && totalMenunggu === 0">
          <div class="bg-white rounded-3xl border border-slate-100 p-8 text-center text-gray-400 text-sm">Tidak ada dokumen yang menunggu persetujuan.</div>
        </template>
        <template x-if="!loading && items.length > 0">
          <h3 class="text-sm font-semibold text-gray-600 uppercase tracking-wider mb-3">Surat Keterangan <span x-text="'(' + items.length + ')'"></span></h3>
        </template>
        <div class="space-y-3">
          <template x-for="item in items" :key="item.id">
            <div class="bg-white border border-slate-100 rounded-3xl p-4">
              <div class="flex items-start justify-between gap-3 flex-wrap">
                <div>
                  <div class="flex items-center gap-2">
                    <span class="px-2 py-0.5 rounded-full text-xs font-medium" :class="(item.perihal||'')==='SEHAT' ? 'bg-teal-100 text-teal-700' : 'bg-amber-100 text-amber-700'" x-text="'Surat ' + ((item.perihal||'').charAt(0)+(item.perihal||'').slice(1).toLowerCase())"></span>
                    <span class="px-2 py-0.5 rounded-full text-xs font-medium bg-orange-100 text-orange-700">Menunggu ACC</span>
                  </div>
                  <p class="font-semibold text-gray-800 mt-2" x-text="item.patient_name"></p>
                  <p class="text-xs text-gray-500" x-text="'No. ' + item.cert_number"></p>
                  <p class="text-xs text-gray-500" x-show="item.details && item.details.diagnosis" x-text="'Diagnosis: ' + (item.details && item.details.diagnosis)"></p>
                  <p class="text-xs text-gray-500" x-show="item.details && item.details.keperluan" x-text="'Keperluan: ' + (item.details && item.details.keperluan)"></p>
                  <p data-ttv class="text-xs text-gray-700 mt-1" x-show="(item.perihal||'').toUpperCase()==='SEHAT'" x-text="ttvSurat(item)"></p>
                  <label x-show="(item.perihal||'').toUpperCase()==='SEHAT'" class="block mt-2">
                    <span class="block text-xs text-gray-600 mb-1">Diagnosis di rekam medis</span>
                    <select data-dx-sehat x-model="kodeSehat[item.id]" class="w-full max-w-sm px-2 py-1.5 border border-gray-200 rounded-lg text-xs bg-white">${pilihanDiagnosisSehat()}</select>
                  </label>
                </div>
                <div class="flex gap-2 flex-wrap">
                  <button @click="preview(item.id)" class="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-600 border border-gray-200 hover:bg-gray-50 transition">Lihat Draft</button>
                  <button @click="reject(item)" class="px-3 py-1.5 rounded-lg text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 transition">Tolak</button>
                  <button @click="approve(item)" class="px-3 py-1.5 rounded-lg text-xs font-medium text-white transition" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)">Setujui &amp; Sahkan</button>
                </div>
              </div>
            </div>
          </template>
        </div>
      </main>
    </div>
  </div>`;
}

// ===========================================================================
// KEWAJIBAN REKAM MEDIS.
//
// Resep dan surat keterangan adalah tindakan medis. Begitu dokter meng-ACC
// salah satunya, ia sudah membuat keputusan klinis atas nama pasien itu — dan
// keputusan klinis harus ada rekam medisnya. Resep atau surat tanpa rekam
// medis adalah tindakan tanpa dasar tertulis: tidak bisa ditelusuri, tidak
// bisa dipertanggungjawabkan bila dipersoalkan, dan membuat riwayat pasiennya
// bolong justru di bagian yang paling penting.
//
// DUA JALAN MELUNASINYA, dan yang kedua sama pentingnya dengan yang pertama:
// membuat rekam medis baru, ATAU menautkan ke kunjungan yang memang sudah
// tercatat. Tanpa jalan kedua, dokter yang resepnya cuma lupa tertaut akan
// membuat rekam medis kembar — dan riwayat pasien yang penuh kembaran sama
// tidak bisa dibacanya dengan yang bolong.
// ===========================================================================
// Kartu vaksin anak dari sisi dokter. Isinya sama persis dengan yang dilihat
// admin — dirakit dari potongan yang sama di js/pages/vaksin.js, supaya
// keduanya tidak pelan-pelan menjadi dua perilaku yang berbeda.
// Jadwal sebulan ke depan milik dokter ini — lihat js/pages/jadwal.js.
export function doctorJadwal() {
  const doc = getDoctor();
  return `
  <div x-data="{ sideOpen: window.innerWidth > 1024, ${jadwalXData((doc && doc.id) || '')} }" class="min-h-screen bg-wash">
    ${doctorSidebar('jadwal')}
    <div class="transition-all duration-300" :class="sideOpen ? 'lg:ml-[236px]' : 'ml-0'">
      ${doctorHeader(doc)}
      <main class="p-4 lg:p-6 max-w-7xl mx-auto pb-24 lg:pb-6">
        ${jadwalBody('doctor')}
      </main>
    </div>
  </div>`;
}

export function doctorVaksin() {
  const doc = getDoctor();
  return `
  <div x-data="{ sideOpen: window.innerWidth > 1024, ${vaxAnakXData('doctor')} }" class="min-h-screen bg-wash">
    ${doctorSidebar('vaksin')}
    <div class="transition-all duration-300" :class="sideOpen ? 'lg:ml-[236px]' : 'ml-0'">
      ${doctorHeader(doc)}
      <main class="p-4 lg:p-6 max-w-5xl mx-auto pb-24 lg:pb-6">
        <h2 class="text-2xl font-bold text-ink mb-1">Vaksin Anak</h2>
        <p class="text-[12.5px] text-muted mb-5">Tanggalnya dihitung dari tanggal lahir dan dosis terakhir &mdash; anak yang vaksinnya tertunda karena demam tidak perlu lagi dijadwalkan ulang satu per satu.</p>
        ${vaxAnakBody()}
      </main>
    </div>
  </div>`;
}

function sehatDialog() {
  return `
    <template x-if="sehatOpen">
      <div class="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
        <div data-dialog-sehat class="bg-white rounded-3xl w-full max-w-lg max-h-[90vh] flex flex-col">
          <div class="p-5 pb-3">
            <h3 class="text-lg font-bold text-gray-800">Buat RM dari surat sehat</h3>
            <p class="text-xs text-gray-500 mt-1">Hilangkan centang pada surat yang isinya tidak sesuai. Tanggal, tanda vital, dan kesimpulan diambil dari suratnya.</p>
          </div>
          <div class="px-5 overflow-y-auto flex-1 divide-y divide-slate-100">
            <template x-for="s in sehatDaftar" :key="s.id">
              <div class="py-2.5">
              <label class="flex items-start gap-3 cursor-pointer">
                <input type="checkbox" x-model="sehatPilih[s.id]" :disabled="sehatSibuk" class="mt-1 w-4 h-4 shrink-0">
                <span class="min-w-0">
                  <span class="block text-sm font-semibold text-gray-800" x-text="s.nama"></span>
                  <span class="block text-xs text-gray-600 break-words" x-text="s.tanggal + (s.keperluan ? ' · ' + s.keperluan : '')"></span>
                  <span class="block text-xs text-gray-600" x-text="s.ttv"></span>
                  <span x-show="s.kurang" class="block text-[11.5px] font-semibold text-red-600" x-text="'Belum ada di surat: ' + s.kurang"></span>
                  <span x-show="s.sudahAdaRm" class="block text-[11.5px] text-teal-700">Sudah ada kunjungan hari itu, suratnya hanya ditautkan.</span>
                </span>
              </label>
              <select x-show="!s.sudahAdaRm" x-model="s.kode" :disabled="sehatSibuk" aria-label="Diagnosis" class="mt-1.5 ml-7 w-[calc(100%-1.75rem)] px-2 py-1.5 border border-gray-200 rounded-lg text-xs bg-white">${pilihanDiagnosisSehat()}</select>
              </div>
            </template>
          </div>
          <div class="p-5 pt-3 border-t border-slate-100">
            <p x-show="sehatHasil" class="text-xs text-gray-700 mb-2 break-words" x-text="sehatHasil"></p>
            <div class="flex gap-2 justify-end">
              <button type="button" @click="sehatOpen = false" :disabled="sehatSibuk" class="px-4 py-2 rounded-lg text-sm font-medium text-gray-600 border border-gray-200 disabled:opacity-50">Tutup</button>
              <button type="button" data-buat-sehat @click="buatSehat()" :disabled="sehatSibuk || !sehatDipilih.length" class="px-4 py-2 rounded-lg text-sm font-medium text-white bg-teal-600 disabled:opacity-50" x-text="'Buat ' + sehatDipilih.length + ' Rekam Medis'"></button>
            </div>
          </div>
        </div>
      </div>
    </template>`;
}

export function doctorRmDebt() {
  const doc = getDoctor();
  window.__tanggalHari = tanggalHari;
  // Kunjungan yang sudah tercatat ikut dibawa untuk pilihan "tautkan ke
  // kunjungan yang sudah ada".
  const ambil = () => store.rmDebtsForDoctor(doc?.id).map(h => ({
    ...h, tanggal: tanggalHari(h.date), sebelumnya: teksKunjunganSebelum(h.patient_id, h.date),
    kunjungan: store.getRecords(h.patient_id).map(r => ({
      id: r.id,
      label: (r.visit_date ? formatDate(r.visit_date) : '') + ' — ' + (r.diagnosis || r.anamnesis || 'Kunjungan'),
    })),
  }));
  return `
  <div x-data="{
    sideOpen: window.innerWidth > 1024,
    docId: '${doc?.id || ''}',
    ${rmHapusXData(ambil)}
    pilihan: {},
    sibuk: '',
    // Surat sehat lama: daftarnya diperiksa dokter dulu, baru dibuatkan RM.
    sehatOpen: false, sehatDaftar: [], sehatPilih: {}, sehatSibuk: false, sehatHasil: '',
    get sehatJumlah() { return this.hutang.length ? window.__store.suratSehatTanpaRm(this.docId).length : 0; },
    get sehatDipilih() { return this.sehatDaftar.filter(s => this.sehatPilih[s.id]); },
    bukaSehat() {
      this.sehatDaftar = window.__store.suratSehatTanpaRm(this.docId).map(s => ({ ...s, tanggal: window.__tanggalHari(s.date) }));
      this.sehatPilih = Object.fromEntries(this.sehatDaftar.map(s => [s.id, !s.kurang]));
      this.sehatHasil = ''; this.sehatOpen = true;
    },
    async buatSehat() {
      if (this.sehatSibuk || !this.sehatDipilih.length) return;
      this.sehatSibuk = true;
      const daftar = this.sehatDipilih; let jadi = 0; const gagal = [];
      for (const s of daftar) {
        this.sehatHasil = 'Membuat ' + (jadi + gagal.length + 1) + ' dari ' + daftar.length + '...';
        const r = await window.__store.rmDariSuratSehat(s.id, s.kode).catch(e => ({ error: e.message }));
        if (r.error) gagal.push(s.nama + ': ' + r.error); else jadi++;
      }
      this.sehatSibuk = false; this.segarkan();
      const sisa = window.__store.suratSehatTanpaRm(this.docId).map(s => s.id);
      this.sehatDaftar = this.sehatDaftar.filter(s => sisa.includes(s.id));
      this.sehatHasil = jadi + ' rekam medis selesai.' + (gagal.length ? ' Gagal: ' + gagal.join('; ') : '');
      if (!gagal.length) { this.sehatOpen = false; window.__showToast && window.__showToast('Selesai', this.sehatHasil); }
    },
    kunjunganUntuk(h) { return h.kunjungan || []; },
    urlBuatRm(h) { return '#/doctor/emr/' + h.patient_id + '/new/' + h.kind + '/' + h.id; },
    lamaHari(h) {
      if (!h.date) return null;
      const d = Math.floor((Date.now() - new Date(h.date).getTime()) / 86400000);
      return isNaN(d) ? null : Math.max(0, d);
    },
    async tautkan(h) {
      const recId = this.pilihan[h.kind + ':' + h.id];
      if (!recId) return;
      this.sibuk = h.kind + ':' + h.id;
      const r = await window.__store.linkRecordTo(h.kind, h.id, recId);
      this.sibuk = '';
      if (r && r.error) { window.__showToast && window.__showToast('Belum tertaut', r.error); return; }
      this.hutang = this.hutang.filter(x => !(x.kind === h.kind && x.id === h.id));
      window.__showToast && window.__showToast('Tertaut', h.label + ' kini punya dasar rekam medis.');
      setTimeout(function(){ window.__rerender && window.__rerender() }, 400);
    }
  }" x-init="muatHapus()" class="min-h-screen bg-wash">
    ${doctorSidebar('rm-debt')}
    ${rmHapusDialog()}
    ${sehatDialog()}
    <div class="transition-all duration-300" :class="sideOpen ? 'lg:ml-64' : 'ml-0'">
      ${doctorHeader(doc)}
      <main class="p-4 lg:p-6 max-w-4xl mx-auto">
        <div class="flex items-center gap-2 mb-1 flex-wrap">
          <h2 class="text-xl font-bold text-gray-800">Kewajiban Rekam Medis</h2>
          <span x-show="hutang.length > 0" x-cloak class="px-2 py-0.5 rounded-full bg-[#ff5436] text-white text-xs font-bold" x-text="hutang.length"></span>
        </div>
        <p class="text-sm text-gray-500 mb-6">Pasien yang <b>Anda layani</b> tetapi belum punya rekam medis: yang didaftarkan datang ke Anda, serta resep dan surat keterangan yang sah atas nama Anda. Setiap pelayanan perlu dasar tertulis supaya bisa dipertanggungjawabkan.</p>
        ${prResepBlok(doc, false)}
        ${rmUsulanKotak()}
        <div data-sehat x-show="sehatJumlah > 0" x-cloak class="mb-5 bg-teal-50 border border-teal-200 rounded-3xl p-4 flex items-center justify-between gap-3 flex-wrap">
          <div class="flex-1 min-w-[200px]">
            <p class="text-sm font-bold text-teal-900"><span x-text="sehatJumlah"></span> surat sehat belum punya rekam medis</p>
            <p class="text-xs text-teal-800 mt-0.5">Rekam medisnya bisa dibuat dari isi suratnya. Periksa daftarnya dulu.</p>
          </div>
          <button type="button" @click="bukaSehat()" class="px-3 py-2 rounded-lg text-xs font-semibold text-white bg-teal-600 shrink-0">Periksa Daftar</button>
        </div>
        <template x-if="hutang.length === 0">
          <div class="bg-white rounded-3xl border border-slate-100 p-8 text-center">
            <p class="text-sm font-semibold text-green-700">Tidak ada kewajiban yang tertunggak.</p>
            <p class="text-xs text-gray-400 mt-1">Semua kunjungan, resep, dan surat keterangan Anda sudah punya rekam medisnya.</p>
          </div>
        </template>

        ${rmJenisPilihan()}
        <div class="space-y-3">
          <template x-for="h in tampil" :key="h.kind + ':' + h.id">
            <div class="bg-white border border-slate-100 rounded-3xl p-4">
              <div class="flex items-start justify-between gap-3 flex-wrap">
                <div class="min-w-[220px]">
                  <div class="flex items-center gap-2 flex-wrap">
                    <span class="px-2 py-0.5 rounded-full text-xs font-medium" :class="{ rx: 'bg-purple-100 text-purple-700', skd: 'bg-teal-100 text-teal-700', datang: 'bg-blue-50 text-blue-700' }[h.kind]" x-text="window.__rmJenis[h.kind]"></span>
                    <span class="px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700">Belum ada RM</span>
                    <span x-show="h.from_pharmacy" x-cloak class="px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600">dari apotek</span>
                  </div>
                  <p class="font-semibold text-gray-800 mt-2" x-text="h.patient_name"></p>
                  <p class="text-[13px] text-gray-800 mt-0.5"><span x-text="{ rx: 'Tanggal resep: ', skd: 'Tanggal surat: ', datang: 'Tanggal datang: ' }[h.kind]"></span><b x-text="h.tanggal"></b></p>
                  <p class="text-xs text-gray-500 break-words" x-text="'Konsultasi sebelumnya: ' + h.sebelumnya"></p>
                  <p class="text-xs text-gray-500 mt-1" x-text="h.label"></p>
                  <p class="text-xs text-gray-500 mt-0.5" x-text="h.detail"></p>
                  <!-- Umur hutangnya disebut: yang menua paling sulit ditulis,
                       karena kejadiannya sudah tidak diingat lagi. -->
                  <p x-show="lamaHari(h) !== null && lamaHari(h) >= 7" x-cloak class="text-[11px] font-semibold text-red-600 mt-1" x-text="'Tertunggak ' + lamaHari(h) + ' hari'"></p>
                  ${rmHapusStatus()}
                </div>
                <div class="flex gap-2 flex-wrap shrink-0">
                  <a :href="urlBuatRm(h)" class="px-3 py-1.5 rounded-lg text-xs font-medium text-white transition shrink-0" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)">Buat Rekam Medis</a>
                  ${rmHapusTombol()}
                </div>
              </div>

              <!-- Jalan kedua: kunjungannya mungkin memang sudah tercatat dan
                   yang kurang cuma tautannya. Memaksa membuat RM baru untuk
                   kasus itu justru menghasilkan rekam medis kembar. -->
              <template x-if="kunjunganUntuk(h).length">
                <div class="mt-3 pt-3 border-t border-slate-100">
                  <p class="text-[11px] text-slate-500 mb-1.5">Atau tautkan ke kunjungan yang sudah tercatat:</p>
                  <div class="flex gap-2 flex-wrap">
                    <select x-model="pilihan[h.kind + ':' + h.id]" class="flex-1 min-w-[200px] px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-400/50">
                      <option value="">Pilih kunjungan...</option>
                      <template x-for="k in kunjunganUntuk(h)" :key="k.id"><option :value="k.id" x-text="k.label"></option></template>
                    </select>
                    <button @click="tautkan(h)" :disabled="!pilihan[h.kind + ':' + h.id] || sibuk === (h.kind + ':' + h.id)" class="px-3 py-2 rounded-lg text-xs font-semibold text-teal-800 bg-teal-100 hover:bg-teal-200 transition disabled:opacity-40">Tautkan</button>
                  </div>
                </div>
              </template>
              <template x-if="!kunjunganUntuk(h).length">
                <p class="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-400">Pasien ini belum punya kunjungan tercatat sama sekali &mdash; rekam medisnya harus dibuat baru.</p>
              </template>
            </div>
          </template>
        </div>
      </main>
    </div>
  </div>`;
}

// Kartu janji temu di Kalender dokter; dipakai untuk kontrol dan untuk vaksin.
function kartuJanji(daftar) {
  return `<template x-for="apt in ${daftar}" :key="apt.id">
                <div class="p-3 rounded-lg bg-gray-50 border border-gray-100 hover:border-teal-200 transition">
                  <div class="flex items-center gap-3">
                    <span class="text-lg" x-text="typeIcons[apt.type] || '📋'"></span>
                    <div class="flex-1">
                      <p class="text-sm font-medium text-gray-800"><span x-text="apt.time_slot"></span> — <span x-text="apt.patient_name"></span></p>
                      <p class="text-xs text-gray-500" x-text="apt.notes || apt.type"></p>
                    </div>
                    <span class="px-2 py-0.5 rounded-full text-xs font-medium" :class="statusColors[apt.status] || 'bg-gray-100 text-gray-600'" x-text="statusLabels[apt.status] || apt.status"></span>
                  </div>
                  <div class="flex gap-2 mt-2 flex-wrap items-center">
                    <a x-show="apt.status === 'waiting' || apt.status === 'scheduled'" :href="'#/doctor/emr/'+apt.patient_id+'/new'" class="px-2 py-1 rounded text-xs font-medium text-white bg-teal-600 hover:bg-teal-700 transition">Mulai Konsultasi</a>
                    <a x-show="apt.wa" :href="apt.wa" target="_blank" rel="noopener" @click="window.__logWaReminder('appointments', apt.id); apt.wa_reminder_count=(apt.wa_reminder_count||0)+1" class="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold text-white bg-[#25D366] hover:brightness-95 transition"><svg viewBox="0 0 24 24" fill="currentColor" class="w-3.5 h-3.5"><path d="M12 2a9.9 9.9 0 00-8.5 15L2.2 21.7l4.8-1.3A9.9 9.9 0 1012 2zm0 18.1a8.2 8.2 0 01-4.2-1.1l-.3-.2-2.9.8.8-2.8-.2-.3A8.2 8.2 0 1112 20.1zm4.6-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1-.2.2-.6.8-.8 1-.1.1-.3.2-.5.1-.7-.3-1.4-.6-2-1.4-.5-.6-.8-1.2-.9-1.4-.1-.2 0-.4.1-.5l.4-.4c.1-.1.1-.3.2-.4 0-.1 0-.3 0-.4l-.8-1.9c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4 0-.7.3-.2.2-.9.9-.9 2.1s.9 2.5 1 2.6c.1.2 1.8 2.7 4.3 3.8.6.3 1.1.4 1.5.5.6.2 1.1.2 1.6.1.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2 0-.1-.2-.2-.4-.3z"/></svg>Ingatkan via WA</a>
                    <button x-show="!apt.wa && apt.patient_id" @click.stop="window.__waAddPhone(apt.patient_id, apt.wa_msg, 'appointments', apt.id)" class="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold text-white bg-[#25D366]/70 hover:bg-[#25D366] transition"><svg viewBox="0 0 24 24" fill="currentColor" class="w-3.5 h-3.5"><path d="M12 2a9.9 9.9 0 00-8.5 15L2.2 21.7l4.8-1.3A9.9 9.9 0 1012 2z"/></svg>Isi No. HP &amp; WA</button>
                    <span x-show="apt.wa_reminder_count" x-cloak class="text-[11px] text-gray-400" x-text="'📤 Sudah di-WA '+apt.wa_reminder_count+'x'"></span>
                  </div>
                  <div class="mt-1.5">
                    <span x-show="apt.patient_response==='confirmed'" x-cloak class="text-[11px] font-medium text-green-600">🟢 Hadir dikonfirmasi pasien</span>
                    <span x-show="apt.patient_response==='reschedule'" x-cloak class="text-[11px] font-medium text-amber-600" x-text="'🟡 Pasien minta ganti hari'+(apt.proposed_date ? ': '+new Date(apt.proposed_date).toLocaleDateString('id-ID',{day:'numeric',month:'short'})+(apt.proposed_time ? ' '+apt.proposed_time : '') : '')"></span>
                    <span x-show="!apt.patient_response" class="text-[11px] text-gray-400">⚪ Belum dikonfirmasi</span>
                    <button x-show="apt.patient_response==='reschedule' && apt.proposed_date" x-cloak @click="if(confirm('Geser jadwal '+apt.patient_name+' ke '+new Date(apt.proposed_date).toLocaleDateString('id-ID')+(apt.proposed_time?' '+apt.proposed_time:'')+'?')){ window.__store.approveReschedule(apt.id); window.__showToast&&window.__showToast('Jadwal digeser', apt.patient_name+' → '+new Date(apt.proposed_date).toLocaleDateString('id-ID')); apt.date=apt.proposed_date; apt.time_slot=apt.proposed_time||apt.time_slot; apt.patient_response='confirmed'; apt.proposed_date=null; apt.proposed_time=null }" class="ml-2 px-2 py-0.5 rounded text-[11px] font-semibold text-white bg-amber-500 hover:bg-amber-600 transition">✔ Setujui & geser</button>
                  </div>
                </div>
              </template>`;
}

export function doctorCalendar(params) {
  const doc = getDoctor();
  const today = new Date();
  const todayStr = todayLocal();
  const allAppts = store.data.appointments.filter(a => a.doctor_id === doc?.id);
  const allRecords = store.getRecordsByDoctor(doc?.id);

  const year = params?.year ? parseInt(params.year, 10) : today.getFullYear();
  const month = params?.month ? parseInt(params.month, 10) - 1 : today.getMonth();
  const viewDate = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDay = new Date(year, month, 1).getDay();
  const monthName = viewDate.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  const isCurrentMonth = year === today.getFullYear() && month === today.getMonth();

  const prevMonthDate = new Date(year, month - 1, 1);
  const nextMonthDate = new Date(year, month + 1, 1);
  const prevHref = `/doctor/calendar/${prevMonthDate.getFullYear()}/${prevMonthDate.getMonth() + 1}`;
  const nextHref = `/doctor/calendar/${nextMonthDate.getFullYear()}/${nextMonthDate.getMonth() + 1}`;

  const calendarDays = [];
  for (let i = 0; i < (firstDay === 0 ? 6 : firstDay - 1); i++) calendarDays.push(null);
  for (let d = 1; d <= daysInMonth; d++) calendarDays.push(d);

  const apptsData = allAppts.map(a => {
    const p = store.getPatient(a.patient_id);
    const name = p?.full_name || a.patient_name || 'N/A';
    const dateLabel = formatDate(a.date) + (a.time_slot ? ' jam ' + a.time_slot : '');
    const confirmUrl = window.location.origin + '/#/konfirmasi/' + a.id;
    const vaksin = store.isAptVaksin(a);
    const namaVaksin = vaksin ? store.namaVaksinApt(a) : '';
    const _m = vaksin ? waVaksinMsg(name, dateLabel, namaVaksin, confirmUrl) : waKontrolMsg(name, dateLabel, a.notes, confirmUrl);
    return { ...a, vaksin, type: vaksin ? 'vaccination' : a.type, notes: [namaVaksin, a.notes].filter(Boolean).join(' — '), patient_name: name, patient_id: a.patient_id, wa: waHref(p?.phone, _m), wa_msg: waMsgB64(_m) };
  });
  window.__calendarAppts = apptsData;

  const recordsData = allRecords.map(r => {
    const p = store.getPatient(r.patient_id);
    return { id: r.id, patient_id: r.patient_id, patient_name: p?.full_name || 'N/A', visit_date: r.visit_date, diagnosis: r.diagnosis, visit_type: r.visit_type };
  });
  window.__calendarRecords = recordsData;

  // Tugas pribadi pemilik akun yang sedang login — bukan milik dokter lain.
  const calUser = JSON.parse(sessionStorage.getItem('medconnect_user') || 'null');
  const calTasks = calendarTasksSetup(calUser && calUser.id);

  return `
  <div x-data="{
    sideOpen: window.innerWidth > 1024,
    selectedDate: '${isCurrentMonth ? todayStr : `${year}-${String(month + 1).padStart(2, '0')}-01`}',
    allAppts: window.__calendarAppts || [],
    allRecords: window.__calendarRecords || [],
    ${calendarTasksXData()},
    get selectedAppts() { return this.allAppts.filter(a => a.date === this.selectedDate).sort((a,b) => (a.time_slot||'').localeCompare(b.time_slot||'')); },
    get selectedLain() { return this.selectedAppts.filter(a => !a.vaksin); },
    get selectedVaksin() { return this.selectedAppts.filter(a => a.vaksin); },
    get selectedRecords() { return this.allRecords.filter(r => r.visit_date === this.selectedDate); },
    get selectedDateFormatted() { const d = new Date(this.selectedDate); return d.toLocaleDateString('id-ID', {weekday:'long', day:'numeric', month:'long', year:'numeric'}); },
    typeIcons: { visit:'🏥', vaccination:'💉', follow_up:'🔄', telemedicine:'📹' },
    statusLabels: { waiting:'Menunggu', completed:'Selesai', scheduled:'Terjadwal' },
    statusColors: { waiting:'bg-amber-100 text-amber-700', completed:'bg-green-100 text-green-700', scheduled:'bg-blue-100 text-blue-700' }
  }" class="min-h-screen bg-wash">
    ${doctorSidebar('calendar')}
    <div class="transition-all duration-300" :class="sideOpen ? 'lg:ml-64' : 'ml-0'">
      ${doctorHeader(doc)}
      <main class="p-4 lg:p-6 max-w-7xl mx-auto">
        <h2 class="text-xl font-bold text-gray-800 mb-6">Kalender & Jadwal</h2>
        <div class="grid lg:grid-cols-5 gap-6">
          <div class="lg:col-span-3 bg-white border border-slate-100 rounded-3xl p-4">
            <div class="flex items-center justify-between mb-4">
              <a href="#${prevHref}" class="p-1.5 rounded-lg hover:bg-gray-100 transition text-gray-500"><svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"/></svg></a>
              <div class="flex items-center gap-2">
                <h3 class="font-semibold text-gray-800">${monthName}</h3>
                ${!isCurrentMonth ? `<a href="#/doctor/calendar" class="text-xs text-teal-600 hover:text-teal-700 font-medium">Hari Ini</a>` : ''}
              </div>
              <a href="#${nextHref}" class="p-1.5 rounded-lg hover:bg-gray-100 transition text-gray-500"><svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/></svg></a>
            </div>
            <div class="grid grid-cols-7 gap-1 text-center text-xs">
              ${['Sen','Sel','Rab','Kam','Jum','Sab','Min'].map(d=>`<div class="font-semibold text-gray-500 py-2">${d}</div>`).join('')}
              ${calendarDays.map(d => {
                if (!d) return '<div></div>';
                const dateStr = `${year}-${String(month+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
                const recordCount = allRecords.filter(r => r.visit_date === dateStr).length;
                const apptCount = apptsData.filter(a => !a.vaksin && a.date === dateStr).length;
                const vaksinCount = apptsData.filter(a => a.vaksin && a.date === dateStr).length;
                const isToday = isCurrentMonth && d === today.getDate();
                const taskCount = calTasks.filter(t => t.due_date === dateStr && t.status !== 'done').length;
                // Satu titik per jenis dulu, supaya tidak ada jenis yang tersembunyi
                // oleh jenis lain yang jumlahnya banyak.
                const base = [
                  ...(recordCount ? ['bg-green-500'] : []),
                  ...(apptCount ? ['bg-teal-500'] : []),
                  ...(vaksinCount ? ['bg-fuchsia-500'] : []),
                ];
                // Titik nila = ada tugas pribadi jatuh tempo hari itu.
                const dotColors = taskCount ? base.concat('bg-indigo-500') : base;
                const dotsHtml = dotColors.map(c => `<span class="w-1.5 h-1.5 rounded-full ${isToday ? 'bg-white' : c}"></span>`).join('');
                return `<button @click="selectedDate='${dateStr}'" :class="selectedDate==='${dateStr}' && !${isToday} ? 'bg-teal-100 text-teal-800 ring-2 ring-teal-400' : ''" class="relative py-2.5 rounded-lg transition hover:bg-teal-50 cursor-pointer ${isToday ? 'bg-teal-600 text-white hover:bg-teal-700 font-bold' : ''}"><span>${d}</span>${dotColors.length > 0 ? `<span class="absolute bottom-0.5 left-1/2 -translate-x-1/2 flex gap-0.5">${dotsHtml}</span>` : ''}</button>`;
              }).join('')}
            </div>
            <div class="flex items-center gap-4 mt-4 pt-3 border-t border-gray-100 text-xs text-gray-500 flex-wrap">
              <span class="flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-green-500"></span>Rekam Medis</span>
              <span class="flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-teal-500"></span>Janji Temu &amp; Kontrol</span>
              <span class="flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-fuchsia-500"></span>Vaksin Berikutnya</span>
              <span class="flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-indigo-500"></span>Tugas Saya</span>
            </div>
          </div>
          <div class="lg:col-span-2 bg-white border border-slate-100 rounded-3xl p-4">
            <h3 class="font-semibold text-gray-800 mb-1">Jadwal</h3>
            <p class="text-xs text-gray-500 mb-4" x-text="selectedDateFormatted"></p>
            <div class="space-y-2">
              <template x-if="selectedAppts.length === 0 && selectedRecords.length === 0 && selectedTasks.length === 0"><p class="text-gray-400 text-sm text-center py-8">Tidak ada jadwal, rekam medis, atau tugas di tanggal ini</p></template>
              <template x-if="selectedLain.length > 0"><p class="text-xs font-semibold text-teal-600 uppercase">Janji Temu &amp; Kontrol</p></template>
              ${kartuJanji('selectedLain')}
              <template x-if="selectedVaksin.length > 0"><p class="text-xs font-semibold text-fuchsia-700 uppercase pt-2">Vaksin Berikutnya</p></template>
              ${kartuJanji('selectedVaksin')}
              <template x-if="selectedRecords.length > 0">
                <p class="text-xs font-semibold text-gray-500 uppercase pt-2" x-show="selectedAppts.length > 0">Rekam Medis</p>
              </template>
              <template x-for="rec in selectedRecords" :key="rec.id">
                <a :href="'#/doctor/emr/'+rec.patient_id" class="block p-3 rounded-lg bg-green-50/50 border border-green-100 hover:border-green-300 transition">
                  <div class="flex items-center gap-3">
                    <span class="text-lg">🩺</span>
                    <div class="flex-1">
                      <p class="text-sm font-medium text-gray-800" x-text="rec.patient_name"></p>
                      <p class="text-xs text-gray-500" x-text="rec.diagnosis || rec.visit_type"></p>
                    </div>
                    <span class="px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-700">Selesai</span>
                  </div>
                </a>
              </template>
              ${calendarTasksBlock('selectedAppts.length > 0 || selectedRecords.length > 0')}
            </div>
          </div>
        </div>
      </main>
    </div>
  </div>`;
}

// ===========================================================================
// KUNJUNGAN HARI INI (sisi dokter)
//
// Admin mendaftarkan kedatangan pasien lewat halamannya sendiri (lihat
// adminKunjunganHariIni di js/pages/admin.js) -- notifikasi memberi tahu,
// tapi notifikasi tidak menunjuk ke mana pun. Ini tempat dokter BENAR-BENAR
// melanjutkannya: daftar pasien yang sudah didaftarkan hari ini (untuknya
// atau belum ditentukan dokternya), tinggal diklik untuk langsung membuka
// "Kunjungan Baru" dengan jenis kunjungan & TTV-nya sudah terisi.
// ===========================================================================
// Pasien yang sudah selesai diperiksa hari ini tetap tampil di bawahnya
// (penggabungannya: mergeKunjunganHariIni di js/store.js).
// ---- Vaksinasi yang belum terkirim ke SATUSEHAT -----------------------------
window.vaksinSatusehat = () => ({
  loading: true, galat: '', daftar: [], kfa: [], batch: [], sibuk: '',
  async muat() {
    const r = await window.__store.vaksinBelumDikirim();
    this.loading = false;
    if (!r || r.error) { this.galat = (r && r.error) || 'Gagal dimuat.'; return; }
    kirimanPasien = Promise.resolve({ dokter: r.dokter, kiriman: r.kiriman });
    this.daftar = r.daftar; this.kfa = r.kfa; this.batch = r.batch;
  },
  async simpan(ids, isi) {
    if (this.sibuk) return;
    this.sibuk = ids[0]; this.galat = '';
    for (const id of ids) {
      const r = await window.__store.updateVaccination(id, isi);
      if (r.error) { this.galat = r.error; break; }
    }
    this.sibuk = '';
    await this.muat();
  },
});

export function doctorVaksinSatusehat() {
  const doc = getDoctor();
  return `
  <div x-data="{ sideOpen: window.innerWidth > 1024, ...vaksinSatusehat() }" x-init="muat()" @kfa-tersimpan.window="muat()" class="min-h-screen bg-wash">
    ${doctorSidebar('kunjungan')}
    <div class="transition-all duration-300" :class="sideOpen ? 'lg:ml-64' : 'ml-0'">
      ${doctorHeader(doc)}
      <main class="p-4 lg:p-6 max-w-4xl mx-auto">
        <h2 class="text-xl font-bold text-gray-800">Vaksinasi belum dikirim ke SATUSEHAT</h2>
        <p class="text-[12.5px] text-muted leading-relaxed">Vaksinasi di klinik yang sudah di-ACC. Lengkapi yang kurang, lalu periksa dan kirim satu per satu. Yang lengkap ada di atas.</p>
        <p x-show="loading" class="mt-4 text-sm text-slate-400">Memuat&hellip;</p>
        <p x-show="galat" x-cloak class="mt-3 text-xs font-medium text-red-700" x-text="galat"></p>
        <p x-show="!loading && !galat" x-cloak class="mt-2 text-[12.5px] font-semibold text-ink" x-text="daftar.length + ' kunjungan vaksin · ' + daftar.filter(d => !d.kurang.length).length + ' siap diperiksa'"></p>

        <section x-show="kfa.length" x-cloak data-vaksin-kfa class="mt-4 bg-white rounded-2xl border border-slate-100 p-4">
          <h3 class="text-sm font-bold text-gray-800">1. Kode KFA vaksin</h3>
          <p class="text-xs text-muted">Sekali per jenis vaksin.</p>
          <template x-for="k in kfa" :key="k.kunci">
            <div class="mt-3" x-data="{ obat: { drug_name: 'Vaksin ' + k.label, cari: k.cari, dosage: '' } }">
              <p class="text-sm text-gray-800" x-text="k.label + ' (' + k.jumlah + ' vaksinasi)'"></p>
              ${kfaBlok('obat')}
            </div>
          </template>
        </section>

        <section x-show="batch.length" x-cloak data-vaksin-batch class="mt-4 bg-white rounded-2xl border border-slate-100 p-4">
          <h3 class="text-sm font-bold text-gray-800">2. Tanggal kedaluwarsa per batch</h3>
          <p class="text-xs text-muted">Lihat di dus, stiker vaksin, atau faktur pembelian. Jangan dikira-kira.</p>
          <template x-for="b in batch" :key="b.kunci">
            <div class="mt-2 flex items-center gap-2 flex-wrap" x-data="{ ed: '' }">
              <span class="text-sm text-gray-800 flex-1 min-w-[12rem]" x-text="b.label + ' · batch ' + b.batch + ' (' + b.ids.length + ')'"></span>
              <input type="date" x-model="ed" :aria-label="'Kedaluwarsa ' + b.batch" class="px-2 py-1.5 border border-slate-200 rounded-lg text-xs">
              <button type="button" @click="simpan(b.ids, { expiry_date: ed })" :disabled="!ed || !!sibuk" class="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-brand-dark disabled:opacity-40">Simpan</button>
            </div>
          </template>
        </section>

        <div class="mt-4 space-y-3">
          <template x-for="d in daftar" :key="d.record.id">
            <div data-vaksin-baris class="bg-white rounded-2xl border border-slate-100 p-4" x-data="{ ...kirimSatusehat(d.record.id, d.record.doctor_id), bn: '' }" x-init="ssMuat()">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <p class="text-sm font-semibold text-ink" x-text="d.pasien"></p>
                  <p class="text-[11.5px] text-slate-500" x-text="d.record.visit_date + ' · ' + d.vaksin"></p>
                </div>
                <a :href="'#/doctor/emr/' + d.record.patient_id" class="shrink-0 text-[11.5px] font-semibold text-brand-dark underline">Buka pasien</a>
              </div>
              <div x-show="d.kurang.length" class="mt-2 flex flex-wrap gap-1">
                <template x-for="t in d.kurang" :key="t"><span class="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-amber-50 text-amber-800" x-text="t"></span></template>
              </div>
              <template x-for="v in d.tanpaBatch" :key="v.id">
                <div class="mt-2 flex items-center gap-2 flex-wrap">
                  <span class="text-xs text-gray-600" x-text="'Batch ' + v.nama"></span>
                  <input type="text" x-model="bn" class="w-36 px-2 py-1.5 border border-slate-200 rounded-lg text-xs">
                  <button type="button" @click="simpan([v.id], { batch_number: bn.trim() })" :disabled="!bn.trim() || !!sibuk" class="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-brand-dark disabled:opacity-40">Simpan</button>
                </div>
              </template>
              <div x-show="!d.kurang.length">${kirimSatusehatBlok()}</div>
            </div>
          </template>
        </div>
      </main>
    </div>
  </div>`;
}

export function doctorKunjunganHariIni() {
  const doc = getDoctor();
  return `
  <div x-data="{ sideOpen: window.innerWidth > 1024, loading: true, gagal: false, daftar: [],
    ...window.tagihanKunjungan(), tgPasien: null,
    bisaTagih(c) { return this.tgBoleh && !['lunas', 'sebagian'].includes(c.bayar) && (c.status === 'resep' || (c.status === 'selesai' && !!c.record_id && window.__diKlinik(c.lokasi))); },
    async bukaTagihan(c) { await this.tgMulai(c.tagihan); this.tgPasien = c; },
    async simpanTagihan() { if (await this.tgSimpan(this.tgPasien.patient_id, this.tgPasien.record_id)) { this.tgPasien = null; await this.load(true); } },
    async load(diam) {
      if (!diam) this.loading = true;
      try { this.gagal = !(await window.__store.muatKunjunganHariIni()); } catch (e) { this.gagal = true; }
      this.daftar = window.__store.kunjunganHariIni({ doctorId: '${doc?.id || ''}' });
      this.loading = false;
    },
    jumlah(s) { return this.daftar.filter(k => k.status === s).length; },
    jam(t) { const d = new Date(t); return t && !isNaN(d) ? String(d.getHours()).padStart(2, '0') + '.' + String(d.getMinutes()).padStart(2, '0') : ''; },
    buka(k) { window.location.hash = '#/doctor/emr/' + k.patient_id + (k.status === 'selesai' ? '' : '/new') + (k.rx_id ? '/rx/' + k.rx_id : ''); }
  }" x-init="load(); tgMulai(null); window.__pagePollInterval = setInterval(() => { if (!tgPasien && !document.hidden) load(true); }, 15000)" class="min-h-screen bg-wash">
    ${doctorSidebar('kunjungan')}
    <div class="transition-all duration-300" :class="sideOpen ? 'lg:ml-64' : 'ml-0'">
      ${doctorHeader(doc)}
      <main class="p-4 lg:p-6 max-w-4xl mx-auto">
        <h2 class="text-xl font-bold text-gray-800">Kunjungan Hari Ini</h2>
        <p class="text-[12.5px] text-muted leading-relaxed">Semua pasien Anda hari ini: yang didaftarkan admin, yang punya jadwal, dan yang sudah diperiksa. Klik yang belum diperiksa untuk mulai memeriksa, atau yang sudah selesai untuk membuka rekam medisnya.</p>
        <p x-show="!loading && daftar.length" x-cloak class="mt-2 text-[12.5px] font-semibold text-ink" x-text="daftar.length + ' pasien · ' + jumlah('menunggu') + ' menunggu · ' + jumlah('terjadwal') + ' terjadwal · ' + (jumlah('resep') ? jumlah('resep') + ' belum diisi rekam medisnya · ' : '') + jumlah('selesai') + ' selesai'"></p>
        <div x-show="gagal && !loading" x-cloak class="mt-3 p-3 rounded-xl bg-red-50 text-red-700 text-[12.5px] flex items-center justify-between gap-3"><span>Sebagian data gagal dimuat, jadi daftar ini mungkin belum lengkap.</span><button type="button" @click="load()" class="font-semibold underline shrink-0">Coba lagi</button></div>
        ${kartuDraf({ kelas: 'mt-4' })}
        <div class="mt-4 bg-white rounded-2xl border border-slate-100 divide-y divide-slate-100 overflow-hidden">
          <template x-if="loading"><p class="p-6 text-center text-slate-400 text-sm">Memuat&hellip;</p></template>
          <template x-if="!loading && !gagal && daftar.length === 0"><p class="p-6 text-center text-slate-400 text-sm">Belum ada kunjungan hari ini.</p></template>
          <template x-for="c in (loading ? [] : daftar)" :key="c.patient_id">
            <div class="flex flex-col sm:flex-row sm:items-center">
            <button type="button" @click="buka(c)" class="w-full sm:w-auto sm:flex-1 min-w-0 text-left p-4 flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-3 hover:bg-slate-50 transition">
              <span x-show="c.time_slot" x-cloak class="w-9 h-9 rounded-full flex items-center justify-center text-[11px] font-bold text-white shrink-0" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)" x-text="c.queue_number || c.time_slot"></span>
              <span x-show="c.checkin && c.checkin.umroh" x-cloak data-umroh class="px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 bg-emerald-50 text-emerald-800">UMROH</span>
              <span x-show="c.payment_type && !(c.checkin && c.checkin.umroh)" x-cloak class="px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0" :class="c.payment_type === 'bpjs' ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-700'" x-text="c.payment_type === 'bpjs' ? 'BPJS' : 'UMUM'"></span>
              <span class="order-last sm:order-none basis-full sm:basis-0 sm:flex-1 min-w-0">
                <span class="block text-[13.5px] font-semibold text-ink" x-text="(window.__store.getPatient(c.patient_id) || {}).full_name || 'Pasien'"></span>
                <span class="block text-[11px] text-slate-500" x-text="[window.__store.lamaMenunggu(c), c.checkin && c.checkin.umroh ? c.checkin.travel || 'Tanpa travel' : '', c.time_slot ? 'Jadwal ' + c.time_slot : '', c.jam ? 'Diperiksa ' + jam(c.jam) : '', c.rx_id ? 'Resep dikirim ' + jam(c.jam_resep) : '', c.td ? 'TD ' + c.td : '', c.nadi ? 'Nadi ' + c.nadi : '', c.suhu ? 'Suhu ' + c.suhu : '', c.notes || ''].filter(Boolean).join(' · ')"></span>
                <span data-ttv-cepat x-show="c.status === 'menunggu' && window.__store.ttvPerluCepat(c)" x-cloak class="inline-block mt-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-50 text-red-700" x-text="window.__store.ttvPerluCepat(c) + ', dahulukan'"></span>
              </span>
              <span data-status class="px-2 py-0.5 rounded-full text-[10.5px] font-bold shrink-0" :class="window.__store.statusKunjungan(c).kelas" x-text="window.__store.statusKunjungan(c).label"></span>
              <span class="ms text-[20px] text-slate-300 hidden sm:inline">chevron_right</span>
            </button>
            <a x-show="c.status === 'menunggu' || c.status === 'terjadwal'" :href="'#/doctor/resep-cepat/' + c.patient_id" class="shrink-0 self-start sm:self-auto ml-4 sm:ml-0 mb-4 sm:mb-0 mr-3 px-3 py-2 rounded-lg text-xs font-medium text-purple-700 bg-purple-50 hover:bg-purple-100 transition">Resep Cepat</a>
            <button type="button" data-lihat-paspor x-show="c.checkin && c.checkin.umroh" x-cloak @click="window.__lihatPaspor(c.patient_id, (window.__store.getPatient(c.patient_id) || {}).full_name || '')" class="shrink-0 self-start sm:self-auto ml-4 sm:ml-0 mb-4 sm:mb-0 mr-3 px-3 py-2 rounded-lg text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 transition">Paspor</button>
            <button type="button" data-buka-tagihan x-show="bisaTagih(c)" x-cloak @click="bukaTagihan(c)" class="shrink-0 self-start sm:self-auto ml-4 sm:ml-0 mb-4 sm:mb-0 mr-3 px-3 py-2 rounded-lg text-xs font-medium text-orange-800 bg-orange-50 hover:bg-orange-100 transition" x-text="c.tagihan ? 'Ubah Tagihan' : 'Isi Tagihan'"></button>
            </div>
          </template>
        </div>

        <div x-data="{ boleh: false, daftar: [], galat: '' }" x-init="window.__store.belumDikirimSatusehat().then(r => { boleh = r.boleh; daftar = r.daftar; galat = r.error || ''; })" x-show="boleh && (daftar.length || galat)" x-cloak data-belum-satusehat class="mt-6">
          <h3 class="text-[15px] font-bold text-gray-800">Belum dikirim ke SATUSEHAT <span x-show="daftar.length" x-text="'(' + daftar.length + ')'"></span></h3>
          <p class="text-[12.5px] text-muted leading-relaxed">Kunjungan pasien yang sudah menyetujui. Buka rekam medisnya, lalu tekan Kirim ke SATUSEHAT.</p>
          <a href="#/doctor/satusehat-vaksin" class="text-[12.5px] font-semibold text-brand-dark underline">Vaksinasi lama yang belum dikirim</a>
          <p x-show="galat" class="mt-2 text-xs font-medium text-red-700" x-text="galat"></p>
          <div x-show="daftar.length" class="mt-3 bg-white rounded-2xl border border-slate-100 divide-y divide-slate-100 overflow-hidden">
            <template x-for="r in daftar" :key="r.id">
              <a :href="'#/doctor/emr/' + r.patient_id" class="p-4 flex items-center gap-3 hover:bg-slate-50 transition">
                <span class="flex-1 min-w-0">
                  <span class="block text-[13.5px] font-semibold text-ink" x-text="(window.__store.getPatient(r.patient_id) || {}).full_name || 'Pasien'"></span>
                  <span class="block text-[11px] text-slate-500 truncate" x-text="r.visit_date + ' · ' + r.diagnosis"></span>
                </span>
                <span x-show="r.gagal" class="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-red-50 text-red-700 shrink-0">Gagal</span>
                <span class="ms text-[20px] text-slate-300 hidden sm:inline">chevron_right</span>
              </a>
            </template>
          </div>
        </div>
      </main>
    </div>
    <div x-show="tgPasien" x-cloak class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div class="bg-white rounded-3xl w-full max-w-lg p-5 max-h-[88vh] overflow-y-auto space-y-4">
        <h3 class="font-semibold text-gray-800" x-text="'Tagihan ' + ((tgPasien && (window.__store.getPatient(tgPasien.patient_id) || {}).full_name) || '')"></h3>
        ${tagihanIsian()}
        <div class="flex gap-2 justify-end"><button type="button" @click="tgPasien = null" class="px-4 py-2 rounded-lg text-sm text-gray-600 border border-gray-200">Batal</button>
          <button type="button" data-simpan-tagihan @click="simpanTagihan()" :disabled="tgSibuk || tgTerkunci()" class="px-4 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-50" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)" x-text="tgSibuk ? 'Menyimpan...' : 'Kirim ke Kasir'"></button></div>
      </div>
    </div>
  </div>`;
}

// Jumlah tugas terbuka yang didelegasikan ke akun ini — jadi lencana di menu
// "Tugas Saya". Dibungkus try/catch supaya sidebar tetap tampil kalau tabel
// tasks belum ada (SQL-nya belum dijalankan).
function openTaskCount(user) {
  if (!user) return 0;
  try { return store.getTasksForUser(user.id).filter(t => t.status !== 'done').length; }
  catch (e) { return 0; }
}

// Memperbarui angka "Menunggu ACC" dan "Kewajiban RM" di menu yang sudah tergambar.
window.__segarkanAngkaAcc = () => {
  const doc = getDoctor();
  const pasang = (tanda, n) => document.querySelectorAll('[' + tanda + ']').forEach(el => {
    el.textContent = String(n);
    el.style.display = n > 0 ? '' : 'none';
  });
  pasang('data-acc-count', doc ? store.pendingAccCounts(doc.id).total : 0);
  pasang('data-rm-count', doc ? store.rmDebtCount(doc.id) : 0);
  pasang('data-foto-count', window.__antreanFoto.jumlah());
  pasang('data-foto-lab-count', window.__antreanFoto.jumlah('lab'));
};

function doctorSidebar(active) {
  const doc = getDoctor();
  const user = JSON.parse(sessionStorage.getItem('medconnect_user') || 'null');
  // Angka pada "Menunggu ACC": resep + surat + vaksinasi yang menunggu
  // keputusan dokter ini. Tanpa angka, satu-satunya cara mengetahuinya adalah
  // membuka halamannya — dan yang tidak dibuka menahan apotek serta pasien.
  let accMenunggu = 0;
  try { accMenunggu = doc ? store.pendingAccCounts(doc.id).total : 0; } catch (e) { accMenunggu = 0; }
  // Resep & surat sah yang belum punya rekam medis. Angkanya sengaja terpisah
  // dari "Menunggu ACC": yang satu pekerjaan memutuskan, yang satu pekerjaan
  // mencatat — menggabungkannya membuat keduanya sama-sama kabur.
  let rmHutang = 0;
  try { rmHutang = doc ? store.rmDebtCount(doc.id) : 0; } catch (e) { rmHutang = 0; }
  const items = [
    { id: 'dashboard', label: 'Dashboard', icon: 'grid_view', href: '#/doctor/dashboard' },
    { id: 'kunjungan', label: 'Kunjungan Hari Ini', icon: 'how_to_reg', href: '#/doctor/kunjungan' },
    { id: 'patients', label: 'Pasien', icon: 'groups', href: '#/doctor/patients' },
    { id: 'emr', label: 'Rekam Medis', icon: 'clinical_notes', href: '#/doctor/records' },
    { id: 'resep-cepat', label: 'Resep Cepat', icon: 'bolt', href: '#/doctor/resep-cepat', badge: window.__antreanFoto.jumlah(), hidup: 'data-foto-count' },
    { id: 'lab-cepat', label: 'Foto Hasil Lab', icon: 'labs', href: '#/doctor/lab-cepat', badge: window.__antreanFoto.jumlah('lab'), hidup: 'data-foto-lab-count' },
    { id: 'prescriptions', label: 'E-Resep', icon: 'prescriptions', href: '#/doctor/prescriptions' },
    { id: 'skd-approval', label: 'Menunggu ACC', icon: 'assignment_turned_in', href: '#/doctor/skd-approval', badge: accMenunggu, hidup: 'data-acc-count' },
    { id: 'rm-debt', label: 'Kewajiban RM', icon: 'assignment_late', href: '#/doctor/rm-debt', badge: rmHutang, hidup: 'data-rm-count' },
    ...(CONFIG.VAKSIN_ANAK_AKTIF ? [{ id: 'vaksin', label: 'Vaksin Anak', icon: 'vaccines', href: '#/doctor/vaksin' }] : []),
    { id: 'calendar', label: 'Kalender', icon: 'calendar_month', href: '#/doctor/calendar' },
    { id: 'jadwal', label: 'Jadwal 1 Bulan', icon: 'event_upcoming', href: '#/doctor/jadwal' },
    // Pemegang panel (Admin & pemilik klinik) mendapat panel penuh di
    // sini juga, supaya bisa membuat & mendelegasikan tugas tanpa harus pindah
    // dulu ke tampilan Admin. Dokter lain hanya melihat tugasnya sendiri.
    { id: 'tugas', label: store.canManageTasks(user) ? 'To-Do & Tugas' : 'Tugas Saya', icon: 'checklist', href: '#/tugas', badge: openTaskCount(user) },
    // Catatan Bisnis — pribadi, hanya muncul untuk akun pemilik klinik.
    ...((store.canManageNotes(user) || store.canViewSharedNotes(user)) ? [{ id: 'catatan', label: 'Catatan Bisnis', icon: 'menu_book', href: '#/catatan' }] : []),
  ];
  return `
  <div x-show="sideOpen" x-cloak x-transition.opacity @click="sideOpen=false" class="fixed inset-0 bg-black/40 z-[35] lg:hidden"></div>
  <aside class="fixed top-0 left-0 h-full w-[236px] bg-white border-r border-slate-100 z-40 transform transition-transform duration-300 flex flex-col" :class="sideOpen ? 'translate-x-0' : '-translate-x-full'">
    <div class="p-4 border-b border-slate-100 flex items-center justify-between" style="flex-shrink:0">
      <div class="flex items-center gap-2"><img src="assets/logos/medconnect-logo.svg" alt="MedConnect" class="h-7 w-auto"><div><span class="font-extrabold text-[13.5px] block leading-none">MedConnect</span><span class="block text-[10.5px] text-faint font-semibold mt-0.5">Ruang Dokter</span></div></div>
      <button @click="sideOpen=false" class="lg:hidden text-faint hover:text-ink"><span class="ms text-[20px]">close</span></button>
    </div>
    <nav class="p-3 space-y-1 flex-1 min-h-0 overflow-y-auto overscroll-contain side-scroll">${items.map(i => `<a href="${i.href}" @click="sideOpen=window.innerWidth>1024" class="flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[13.5px] transition ${active === i.id ? 'bg-tint text-brand font-bold' : 'text-muted font-semibold hover:bg-slate-50'}"><span class="ms ${active === i.id ? 'ms-fill' : ''} text-[20px] ${active === i.id ? 'text-brand' : 'text-faint'}">${i.icon}</span><span class="flex-1">${i.label}</span>${i.badge || i.hidup ? `<span ${i.hidup || ''} ${i.badge ? '' : 'style="display:none"'} class="min-w-[20px] h-5 px-1 rounded-full bg-[#ff5436] text-white text-[10.5px] font-bold flex items-center justify-center">${i.badge}</span>` : ''}</a>`).join('')}</nav>
    ${user?.role === 'owner' ? `<div class="p-3 border-t border-slate-100" style="flex-shrink:0"><a href="#/admin/dashboard" class="flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[13.5px] font-semibold text-brand hover:bg-slate-50 transition w-full"><span class="ms text-[20px]">shield_person</span>Lihat sebagai Admin</a></div>` : ''}
    <div class="px-3 pt-3" style="flex-shrink:0"><button onclick="window.__laporBug&&window.__laporBug()" class="flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[13.5px] font-semibold text-muted hover:bg-slate-50 hover:text-ink transition w-full"><span class="ms text-[20px] text-faint">bug_report</span>Lapor Bug</button></div>
    <div class="p-3 border-t border-slate-100" style="flex-shrink:0"><button onclick="sessionStorage.clear();window.location.hash='/login';window.dispatchEvent(new CustomEvent('auth-changed'))" class="flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[13.5px] font-semibold text-muted hover:bg-slate-50 hover:text-ink transition w-full"><span class="ms text-[20px] text-faint">logout</span>Keluar</button></div>
  </aside>`;
}

function doctorHeader(doc) {
  const user = JSON.parse(sessionStorage.getItem('medconnect_user'));
  const unread = store.getUnreadCount(user?.id);
  return `<header class="sticky top-0 z-30 h-[66px] bg-white border-b border-slate-100 px-4 flex items-center justify-between">
    <button @click="sideOpen=!sideOpen" class="p-2 rounded-xl hover:bg-wash transition"><span class="ms text-[21px] text-muted">menu</span></button>
    <div class="flex items-center gap-3">
      <a href="#/doctor/notifications" class="relative w-10 h-10 rounded-xl bg-wash flex items-center justify-center hover:bg-slate-100 transition"><span class="ms text-[21px] text-slate-600">notifications</span><span data-notif-count class="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-[#ff5436] text-white text-[10px] font-bold flex items-center justify-center border-2 border-white" style="${unread > 0 ? '' : 'display:none'}">${unread > 99 ? '99+' : unread}</span></a>
      <div class="flex items-center gap-2"><div class="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white" style="background:linear-gradient(135deg,#2b7ee0,#0f4c9e)">${(doc?.full_name || 'D').split(' ').map(n=>n[0]).join('').slice(0,2)}</div><span class="text-sm font-medium text-ink hidden sm:block">${doc?.full_name || 'Dokter'}</span></div>
    </div>
  </header>`;
}
