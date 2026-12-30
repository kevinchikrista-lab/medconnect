// Saran untuk dokter di Kunjungan Baru, termasuk selagi rekaman masih berjalan:
// kesimpulan sementara, pertanyaan lanjutan, penjelasan untuk pasien,
// tatalaksana non-farmakologis, dan pertimbangan obat.
//
// Sarannya HANYA tampil. Pemilik klinik meminta saran AI tidak pernah masuk ke
// rekam medis: yang mengisi formulir cuma isi percakapan (rekam-suara.js).
import { CONFIG } from './config.js';
import { supabase } from './supabase.js';
import { store } from './store.js';
import { teksUsia } from './usia.js';

const MIN_DETIK = 15;
// Selagi merekam, saran diminta sendiri begitu rekamannya mencapai detik ini.
// Jaraknya melebar karena tiap permintaan mengirim ulang seluruh rekaman, jadi
// jarak tetap akan membuat biaya kunjungan panjang membengkak.
export const JADWAL = [1, 3, 6, 10, 15, 22, 32, 45].map(m => m * 60);
const HARI_LAB = 90;
const rapikan = v => (v == null ? '' : String(v).trim());
const isi = o => Object.fromEntries(Object.entries(o).filter(([, v]) => (Array.isArray(v) ? v.length : v && (typeof v !== 'object' || Object.keys(v).length))));

// Bahan untuk Gemini. Nama, NIK, alamat, dan nomor rekam medis sengaja tidak ada.
async function bahan(f, pasienId) {
  const p = store.getPatient(pasienId) || {};
  const batas = new Date(Date.now() - HARI_LAB * 86400000).toLocaleDateString('en-CA');
  const lab = (await store.getLabResults(pasienId).catch(() => [])) || [];
  const kartuLab = window.__labKunjungan;
  return isi({
    jenis_kelamin: rapikan(p.gender),
    umur: p.birth_date ? teksUsia(p.birth_date) + (p.birth_date_estimated ? ' (perkiraan)' : '') : '',
    alergi_obat: rapikan(f.riw.alergi) || 'belum dicatat',
    riwayat_penyakit: rapikan(f.riw.penyakit) || 'belum dicatat',
    anamnesis: rapikan(f.form.anamnesis),
    tanda_vital: isi({ ...f.form.vital_signs }),
    pemeriksaan_fisik: rapikan(f.peCompile()),
    diagnosis_dokter: [rapikan(f.form.diagnosis), ...f.secondaries].filter(Boolean),
    terapi_non_obat: rapikan(f.form.therapy),
    obat_kunjungan_ini: f.rxIsi.map(i => [i.drug_name, i.dosage, i.frequency, i.compound_details].map(rapikan).filter(Boolean).join(' ')).filter(Boolean),
    hasil_lab: lab.filter(l => (l.result_date || '') >= batas).slice(0, 6).map(l => isi({
      tanggal: l.result_date, pemeriksaan: rapikan(l.test_name), kesan: rapikan(l.interpretation),
      hasil: (Array.isArray(l.parameters) ? l.parameters : []).map(x => [x.name, x.value, x.unit, x.ref ? `(rujukan ${x.ref})` : '', x.flag].map(rapikan).filter(Boolean).join(' ')),
    })),
    // Hasil yang dicentang di kartu Hasil Lab. Kartu pasien sebelumnya bisa masih
    // terpasang di window, jadi pemiliknya dicocokkan dulu.
    lab_kunjungan_ini: kartuLab && kartuLab.labPasien === pasienId ? rapikan(kartuLab.teks()) : '',
    kunjungan_sebelumnya: (f.oldRecords || []).slice(0, 3).map(r => isi({
      tanggal: r.visit_date, diagnosis: rapikan(r.diagnosis),
      obat: (r.prescriptions || []).flatMap(x => x.items.map(i => rapikan(i.drug_name + ' ' + (i.dosage || '')))),
    })),
  });
}

async function minta(f, pasienId) {
  const rekaman = window.__suara.cuplikan(pasienId);
  const cukup = rekaman && rekaman.detik >= MIN_DETIK;
  if (!cukup && !rapikan(f.form.anamnesis)) return { error: `Belum ada bahannya. Rekam dulu paling sedikit ${MIN_DETIK} detik, atau isi anamnesisnya.` };
  if (CONFIG.DEMO_MODE) return { error: 'Saran tidak tersedia di mode demo.' };
  const kiriman = new FormData();
  kiriman.append('data', JSON.stringify(await bahan(f, pasienId)));
  if (cukup) kiriman.append('suara', rekaman.suara, 'kunjungan');
  const r = await supabase.invokeBerkas('saran-konsultasi', kiriman, { timeoutMs: 240000 });
  if (r.error || !r.hasil) return { error: r.error || 'Saran tidak diterima. Coba lagi.' };
  if (!r.hasil.cukup_bahan) return { belum: true, error: 'Keluhan pasiennya belum cukup jelas. Lanjutkan dulu, lalu minta lagi.' };
  return { hasil: { ...r.hasil, detik: cukup ? rekaman.detik : 0 } };
}

// terakhir = detik rekaman saat saran terakhir diminta.
export const waktunya = (detik, terakhir) => JADWAL.some(d => d > terakhir && d <= detik);

if (typeof window !== 'undefined') window.__saran = { minta, bahan, waktunya };

export function saranXData(patientId) {
  return `saran: null, saranSibuk: false, saranGalat: '', saranDetik: 0,
    async mintaSaran(otomatis = false) {
      if (this.saranSibuk) return;
      this.saranSibuk = true; this.saranGalat = ''; this.saranDetik = this.suara.detik;
      let r;
      try { r = await window.__saran.minta(this, '${patientId}'); } catch (e) { console.error(e); r = { error: 'Saran gagal dibuat. Coba lagi.' }; }
      this.saranSibuk = false;
      if (r.error) { if (!(otomatis && r.belum)) this.saranGalat = r.error; return; }
      this.saran = r.hasil;
    },
    saranBerkala() {
      if (this.suara.status !== 'merekam' || this.saranSibuk || this.saved || this.visitType === 'vaccination') return;
      if (window.__saran.waktunya(this.suara.detik, this.saranDetik)) this.mintaSaran(true);
    },
    get saranJam() { const d = (this.saran && this.saran.detik) || 0; return d ? 'Berdasarkan rekaman sampai ' + String(Math.floor(d / 60)).padStart(2, '0') + ':' + String(d % 60).padStart(2, '0') + ' dan isian formulir.' : 'Berdasarkan isian formulir.'; },`;
}

export function saranCard() {
  const judul = 'text-sm font-semibold text-gray-800';
  return `
  <div data-saran x-show="visitType !== 'vaccination' && !saved" class="bg-white border border-slate-100 rounded-3xl p-4 mb-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="min-w-0 flex-1 basis-56">
        <h4 class="font-semibold text-gray-800">Saran untuk Dokter</h4>
        <p x-show="!saranSibuk" class="text-xs text-gray-500 mt-0.5" x-text="saran ? saranJam : 'Muncul sendiri setelah sekitar 1 menit merekam, lalu diperbarui berkala. Hasil lab boleh dibacakan supaya ikut dipertimbangkan.'"></p>
        <p x-show="saranSibuk" x-cloak class="text-sm text-gray-600 mt-0.5" role="status">Menyusun saran, biasanya kurang dari 1 menit. Rekaman tetap berjalan.</p>
      </div>
      <button type="button" @click="mintaSaran()" :disabled="saranSibuk || suara.status === 'memproses'" class="px-4 py-2.5 rounded-lg text-sm font-medium text-teal-700 bg-teal-50 border border-teal-200 hover:bg-teal-100 transition disabled:opacity-50" x-text="saran ? 'Perbarui Sekarang' : 'Minta Sekarang'"></button>
    </div>
    <p x-show="saranGalat" x-cloak class="mt-2 text-sm font-medium text-red-700" role="alert" x-text="saranGalat"></p>
    <template x-if="saran">
      <div class="mt-4 space-y-4 text-sm text-gray-700 break-words">
        <div x-show="saran.tanda_bahaya.length" class="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800">
          <p class="font-semibold">Tanda bahaya</p>
          <ul class="list-disc pl-5 mt-1 space-y-1"><template x-for="(t, i) in saran.tanda_bahaya" :key="i"><li x-text="t"></li></template></ul>
        </div>
        <div><h5 class="${judul}">Kesimpulan sementara</h5><p class="mt-1" x-text="saran.kesimpulan"></p></div>
        <div x-show="saran.pertanyaan.length"><h5 class="${judul}">Yang masih perlu ditanyakan</h5>
          <ol class="list-decimal pl-5 mt-1 space-y-1.5"><template x-for="(q, i) in saran.pertanyaan" :key="i"><li><span class="font-medium text-gray-800" x-text="q.tanya"></span> <span class="text-gray-500" x-text="q.alasan"></span></li></template></ol>
        </div>
        <div x-show="saran.kemungkinan.length"><h5 class="${judul}">Kemungkinan penyakit</h5>
          <ul class="list-disc pl-5 mt-1 space-y-1.5"><template x-for="(k, i) in saran.kemungkinan" :key="i"><li><span class="font-medium text-gray-800" x-text="k.nama + ':'"></span> <span x-text="k.alasan"></span></li></template></ul>
        </div>
        <div x-show="saran.penjelasan_pasien"><h5 class="${judul}">Penjelasan untuk pasien</h5><p class="mt-1 p-3 rounded-lg bg-slate-50 whitespace-pre-line leading-relaxed" x-text="saran.penjelasan_pasien"></p></div>
        <div x-show="saran.non_obat.length"><h5 class="${judul}">Tatalaksana non-farmakologis</h5>
          <ul class="list-disc pl-5 mt-1 space-y-1"><template x-for="(n, i) in saran.non_obat" :key="i"><li x-text="n"></li></template></ul>
        </div>
        <div x-show="saran.pertimbangan_obat.length"><h5 class="${judul}">Pertimbangan obat</h5>
          <ul class="list-disc pl-5 mt-1 space-y-1.5"><template x-for="(o, i) in saran.pertimbangan_obat" :key="i"><li><span class="font-medium text-gray-800" x-text="o.obat + ':'"></span> <span x-text="o.alasan"></span> <span x-show="o.perhatian" class="text-amber-800" x-text="'Perhatikan: ' + o.perhatian"></span></li></template></ul>
          <p class="text-xs text-gray-500 mt-1.5">Dosis sengaja tidak ditulis.</p>
        </div>
        <p class="text-xs text-gray-500">Saran ini dibuat AI dan bisa keliru. Keputusan tetap pada dokter. Semua saran di kartu ini tidak masuk ke rekam medis atau resep.</p>
      </div>
    </template>
  </div>`;
}
