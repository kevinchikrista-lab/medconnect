// ---------------------------------------------------------------------------
// DAFTAR SARAN DI BAWAH KOLOM NAMA — dipakai form "Pasien Baru" (dokter) dan
// "Tambah User" (admin, peran Pasien).
//
// Selagi nama diketik, pasien yang sudah terdaftar dengan nama serupa muncul
// di bawahnya lengkap dengan tanggal lahir dan jenis kelamin, supaya dua
// orang senama bisa dibedakan. Mengklik salah satunya membuka halaman pasien
// itu, bukan membuat data kedua.
//
// Komponen Alpine pemakainya wajib punya:
//   saran (array hasil store.findSimilarPatients) dan saranOpen (boolean).
// hrefPrefix: awal alamat halaman pasien, mis. '#/doctor/emr/'.
// ---------------------------------------------------------------------------
export function saranPasienDropdown(hrefPrefix) {
  return `
    <div x-show="saranOpen && saran.length" x-cloak @click.outside="saranOpen=false"
         class="absolute left-0 right-0 top-full mt-1 z-40 bg-white border border-amber-200 rounded-xl shadow-lg overflow-hidden min-w-[18rem]">
      <p class="px-3 py-1.5 text-[11px] font-semibold text-amber-900 bg-amber-50 border-b border-amber-100">Sudah terdaftar &mdash; klik bila orangnya sama, untuk membuka profilnya</p>
      <div class="max-h-72 overflow-y-auto divide-y divide-gray-50">
        <template x-for="m in saran" :key="m.id">
          <a :href="'${hrefPrefix}' + m.id" @click="saranOpen=false" class="block px-3 py-2 hover:bg-amber-50 transition">
            <div class="flex items-center justify-between gap-2">
              <p class="text-[13px] font-semibold text-gray-800 truncate" x-text="m.full_name"></p>
              <span class="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded-full"
                    :class="/NIK|tgl lahir|persis/.test(m.match_reason) ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700'"
                    x-text="m.match_reason"></span>
            </div>
            <p class="text-[11.5px] text-slate-500 mt-0.5">
              <span x-text="'Lahir: ' + (window.__store.formatTglLahir(m.birth_date, m.birth_date_estimated) || '-')"></span>
              <span x-text="' · ' + (m.gender || 'JK -')"></span>
              <span x-show="m.rm_number" x-text="' · RM ' + m.rm_number"></span>
              <span x-show="m.phone" x-text="' · ' + m.phone"></span>
            </p>
          </a>
        </template>
      </div>
    </div>`;
}
