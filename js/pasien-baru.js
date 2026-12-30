// Pasien yang didaftarkan hari ini, di halaman Kunjungan Hari Ini (admin dan
// dokter). Yang belum punya kunjungan ditampilkan tersendiri, supaya pasien yang
// sudah didaftarkan tidak terlupa dibuatkan kunjungannya.
//
// Halaman pemakainya memuat pasienBaruXData di x-data dan memanggil pbSegarkan()
// setiap selesai memuat kunjungan.
const BATAS = 30;

export const pasienBaruXData = `pbSemua: [],
    pbSegarkan() { this.pbSemua = window.__store.pasienBaruHariIni(); },
    pbBelum() { return this.pbSemua.filter(b => !b.berkunjung); },
    pbBaru(id) { return this.pbSemua.some(b => b.id === id); },
    pbJam(t) { const d = new Date(t); return isNaN(d) ? '' : String(d.getHours()).padStart(2, '0') + '.' + String(d.getMinutes()).padStart(2, '0'); }`;

export const pasienBaruTanda = '<span data-pasien-baru-tanda x-show="pbBaru(c.patient_id)" x-cloak class="px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 bg-violet-50 text-violet-700">BARU</span>';

// aksi: ekspresi Alpine saat tombolnya ditekan; barisnya bernama b.
export function pasienBaruBlok(aksi) {
  return `<section x-show="!loading && pbSemua.length" x-cloak data-pasien-baru-hari-ini class="mt-4">
          <h3 class="text-[15px] font-bold text-gray-800" x-text="'Pasien baru hari ini (' + pbSemua.length + ')'"></h3>
          <p x-show="!pbBelum().length" class="text-[12.5px] text-green-700">Semuanya sudah punya kunjungan.</p>
          <div x-show="pbBelum().length" class="mt-2 bg-amber-50 rounded-2xl border border-amber-200 overflow-hidden">
            <p class="px-4 pt-3 text-[12.5px] font-semibold text-amber-900" x-text="pbBelum().length + ' pasien sudah didaftarkan, tetapi belum dibuatkan kunjungan:'"></p>
            <div class="divide-y divide-amber-200">
              <template x-for="b in pbBelum().slice(0, ${BATAS})" :key="b.id">
                <div class="px-4 py-3 flex items-center gap-3">
                  <span class="flex-1 min-w-0">
                    <span class="block text-[13.5px] font-semibold text-ink" x-text="b.full_name || 'Pasien'"></span>
                    <span class="block text-[11px] text-slate-600" x-text="['Didaftarkan ' + pbJam(b.created_at), b.rm_number ? 'RM ' + b.rm_number : ''].filter(Boolean).join(' · ')"></span>
                  </span>
                  <button type="button" data-buat-kunjungan @click="${aksi}" class="px-3 py-2 rounded-lg text-xs font-semibold text-white bg-brand-dark shrink-0">Buat Kunjungan</button>
                </div>
              </template>
            </div>
            <p x-show="pbBelum().length > ${BATAS}" class="px-4 pb-3 text-[12px] text-amber-900" x-text="'dan ' + (pbBelum().length - ${BATAS}) + ' pasien lagi.'"></p>
          </div>
        </section>`;
}
