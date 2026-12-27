// Pilihan diagnosis rekam medis untuk surat keterangan sehat. Dipakai di form
// penyusunan surat (admin, apotek, dokter), saat ACC, dan di daftar surat lama.
// Diagnosis ini hanya untuk rekam medis; tidak ikut tercetak di surat.
import { DIAGNOSIS_SEHAT, kodeSuratSehat } from './icd10.js';
import { store } from './store.js';

const label = (d) => d.code + ' - ' + d.name_id;

window.__labelDxSehat = (keperluan) => label(DIAGNOSIS_SEHAT.find(d => d.code === kodeSuratSehat(keperluan)));

// Nama pemilik akun yang sedang masuk. Bisa diganti di formnya bila akun itu
// dipakai bergantian.
export function namaPemeriksa() {
  const baca = (k) => { try { return JSON.parse(sessionStorage.getItem(k) || 'null') || {}; } catch (e) { return {}; } };
  const u = baca('medconnect_user');
  return baca('medconnect_profile').full_name || u.full_name || ((store.data.users || []).find(x => x.id === u.id) || {}).full_name || '';
}
window.__namaPemeriksa = namaPemeriksa;

export function pilihanDiagnosisSehat() {
  return DIAGNOSIS_SEHAT.map(d => `<option value="${d.code}">${label(d)}</option>`).join('');
}

// Dibiarkan kosong berarti mengikuti kolom keperluan.
export function kolomDiagnosisSehat() {
  return `
              <div><label class="block text-xs text-gray-600 mb-1">Diagnosis untuk rekam medis</label><select data-dx-rm x-model="skd.diagnosis_rm" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"><option value="" x-text="'Otomatis: ' + window.__labelDxSehat(skd.keperluan)"></option>${pilihanDiagnosisSehat()}</select><p class="text-[11px] text-gray-500 mt-1">Tidak tercetak di surat. Dokter bisa mengubahnya saat ACC.</p></div>
              <div><label class="block text-xs text-gray-600 mb-1">Tanda vital diperiksa oleh</label><input data-ttv-oleh type="text" x-model="skd.ttv_oleh" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-400/50"></div>`;
}
