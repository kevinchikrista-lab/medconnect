// Paspor pasien umroh/haji: nomor dan fotonya. Berkasnya di bucket privat
// "paspor", dibuka lewat tautan yang cepat kedaluwarsa. Yang boleh melihat
// ditegakkan server (supabase-kasir-admin-depan.sql).
import { supabase } from './supabase.js';
import { CONFIG } from './config.js';
import { siapkanFotoResep } from './foto-resep.js';

const pesanGalat = (r) => r && !Array.isArray(r) && (r.code || r.error) ? (r.message || r.error || 'Gagal menghubungi server.') : '';

export async function ambilPaspor(patientId) {
  if (CONFIG.DEMO_MODE) return {};
  const r = await supabase.selectStrict('patient_passports', { patient_id: patientId });
  return r.error ? { error: 'Data paspor gagal dimuat.' } : r.rows[0] || {};
}

export async function simpanPaspor(patientId, { nomor = '', foto = '' } = {}) {
  if (CONFIG.DEMO_MODE || (!String(nomor).trim() && !foto)) return {};
  let path = '';
  if (foto) {
    const berkas = await (await fetch(foto)).blob();
    path = `${patientId}/${crypto.randomUUID()}.jpg`;
    const up = await supabase.uploadFile('paspor', path, berkas);
    if (up.error) return { error: 'Foto paspor gagal dikirim: ' + up.error };
  }
  const r = await supabase.rpc('paspor_simpan', { p_patient: patientId, p_no: nomor, p_path: path });
  const galat = pesanGalat(r);
  if (galat) { if (path) supabase.removeFile('paspor', path); return { error: 'Paspor gagal disimpan: ' + galat }; }
  if (r && r.foto_lama) supabase.removeFile('paspor', r.foto_lama);
  return { success: true };
}

// Isian paspor di formulir Pasien Datang.
export function isianPaspor() {
  return {
    psNomor: '', psFoto: '', psAda: false, psErr: '', psTravel: [],
    async psMulai(patientId) {
      this.psNomor = ''; this.psFoto = ''; this.psAda = false; this.psErr = '';
      const r = await ambilPaspor(patientId);
      if (this.form.patient_id !== patientId) return;
      this.psErr = r.error || ''; this.psAda = !!r.file_path;
      if (!this.psNomor) this.psNomor = r.passport_no || '';
    },
    async psPilih(input) {
      const f = input.files && input.files[0]; input.value = '';
      if (!f) return;
      const r = await siapkanFotoResep(f);
      this.psErr = r.error || ''; if (r.dataUrl) this.psFoto = r.dataUrl;
    },
    async psMuatTravel() {
      if (CONFIG.DEMO_MODE || this.psTravel.length) return;
      const r = await supabase.rpc('travel_daftar', {});
      if (Array.isArray(r)) this.psTravel = r;
    },
  };
}

export async function lihatPaspor(patientId, nama = '') {
  const lama = document.getElementById('__paspor'); if (lama) lama.remove();
  const el = document.createElement('div');
  el.id = '__paspor';
  el.className = 'fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60';
  const kotak = document.createElement('div');
  kotak.className = 'bg-white rounded-3xl w-full max-w-2xl p-5 max-h-[90vh] overflow-y-auto';
  const judul = document.createElement('h3'); judul.className = 'font-semibold text-gray-800'; judul.textContent = 'Paspor ' + nama;
  const ket = document.createElement('p'); ket.className = 'mt-1 text-sm text-slate-600'; ket.textContent = 'Memuat...';
  const tutup = document.createElement('button');
  tutup.type = 'button'; tutup.className = 'mt-4 px-4 py-2 rounded-lg text-sm text-gray-600 border border-gray-200'; tutup.textContent = 'Tutup';
  tutup.onclick = () => el.remove();
  el.onclick = (e) => { if (e.target === el) el.remove(); };
  kotak.append(judul, ket, tutup); el.append(kotak); document.body.append(el);
  window.addEventListener('hashchange', () => el.remove(), { once: true });
  const r = await ambilPaspor(patientId);
  if (r.error) { ket.textContent = r.error; return; }
  ket.textContent = r.passport_no ? 'Nomor paspor ' + r.passport_no : 'Nomor paspor belum diisi.';
  if (!r.file_path) { ket.textContent += ' Foto paspor belum ada.'; return; }
  const t = await supabase.signedUrl('paspor', r.file_path, 300);
  if (t.error) { ket.textContent += ' Foto paspor gagal dibuka.'; return; }
  const img = document.createElement('img');
  img.src = t.url; img.alt = 'Foto paspor ' + nama; img.className = 'mt-3 w-full rounded-xl border border-slate-200';
  img.onerror = () => { img.remove(); ket.textContent += ' Foto paspor gagal dibuka.'; };
  tutup.before(img);
}

if (typeof window !== 'undefined') Object.assign(window, { isianPaspor, __lihatPaspor: lihatPaspor, __simpanPaspor: simpanPaspor });
