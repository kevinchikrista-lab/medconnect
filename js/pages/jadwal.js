// =============================================================================
// JADWAL 1 BULAN KE DEPAN — dua daftar terpisah: dosis vaksin berikutnya, dan
// follow up pasca konsultasi. Datanya dari store.jadwalMendatang().
//
// ATURAN x-data DI BERKAS INI: hanya tanda kutip tunggal dan tanpa \n, supaya
// atribut x-data tidak terputus.
// =============================================================================

// Pasien tanpa No. HP: isi nomornya, atau tandai jadwalnya tidak ter-follow up.
// Dipakai halaman ini dan Pengingat Kontrol; `muatUlang` adalah nama fungsi
// halaman yang menghitung ulang daftarnya.
export function tanpaHpXData(muatUlang) {
  return `hpBuka: '', hpNomor: '', hpSibuk: false,
    hpId(x) { return x.patient_id + '|' + x.kendala_key; },
    bukaHp(x) { this.hpBuka = this.hpId(x); this.hpNomor = ''; },
    async hpKerja(kerja, sukses, x) {
      if (this.hpSibuk) return;
      this.hpSibuk = true;
      let r;
      try { r = await kerja(); } catch (e) { r = { error: 'Periksa koneksi internet.' }; }
      this.hpSibuk = false;
      if (r && r.error) { window.__showToast && window.__showToast('Belum tersimpan', r.error); return; }
      this.hpBuka = '';
      window.__showToast && window.__showToast(sukses, x.patient_name);
      this.${muatUlang}();
    },
    simpanHp(x) { return this.hpKerja(() => window.__store.simpanHpPasien(x.patient_id, this.hpNomor), 'No. HP tersimpan', x); },
    tandaiTanpaHp(x) { return this.hpKerja(() => window.__store.tandaiTanpaHp(x.patient_id, x.kendala_key), 'Ditandai tidak ter-follow up', x); },
    batalTanpaHp(x) { return this.hpKerja(() => window.__store.batalTanpaHp(x.patient_id, x.kendala_key), 'Tanda dibatalkan', x); }`;
}

export function tanpaHpTombol() {
  return `
  <template x-if="x.tanpa_hp">
    <div class="flex items-center gap-1.5 flex-wrap">
      <button type="button" x-show="hpBuka !== hpId(x)" @click="bukaHp(x)" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-teal-700 bg-teal-50 hover:bg-teal-100 transition">Isi No. HP</button>
      <button type="button" x-show="!x.kendala && hpBuka !== hpId(x)" @click="tandaiTanpaHp(x)" :disabled="hpSibuk" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 transition">Tidak ada No. HP</button>
      <button type="button" x-show="x.kendala && hpBuka !== hpId(x)" @click="batalTanpaHp(x)" :disabled="hpSibuk" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 transition">Batalkan tanda</button>
      <template x-if="hpBuka === hpId(x)">
        <form @submit.prevent="simpanHp(x)" class="flex items-center gap-1.5 flex-wrap">
          <input type="tel" inputmode="tel" x-model="hpNomor" x-init="$nextTick(() => $el.focus())" placeholder="0812..." aria-label="Nomor HP pasien" class="w-40 px-2.5 py-1.5 border border-gray-200 rounded-lg text-sm">
          <button type="submit" :disabled="hpSibuk" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-50 transition">Simpan</button>
          <button type="button" @click="hpBuka = ''" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-500">Batal</button>
        </form>
      </template>
    </div>
  </template>`;
}

// Tanpa argumen = konsol admin: semua dokter, bisa disaring. Dengan dokterId =
// ruang dokter: terkunci pada jadwalnya sendiri, sama seperti Kalender dan panel
// Rekam Medis dokter. Akun tanpa data dokter mendapat daftar kosong, BUKAN
// daftar seluruh klinik.
export function jadwalXData(dokterId) {
  const admin = dokterId === undefined;
  return `dokter: '${admin ? '' : (dokterId || '-')}', tautanPasien: '${admin ? '#/admin/patients/' : '#/doctor/emr/'}', bagian: 'vaksin', memuat: true,
    dari: '', sampai: '', vaksin: [], kontrol: [], vaksinKendala: [], kontrolKendala: [], terlewat: 0,
    ${tanpaHpXData('hitung')},
    dokters: window.__store.getDoctors().map(d => ({ id: d.id, name: d.full_name || 'Dokter' })),
    async init() {
      this.hitung();
      try { await window.__store.muatJadwalMendatang(); } catch (e) {}
      this.memuat = false;
      this.hitung();
    },
    hitung() {
      const j = window.__store.jadwalMendatang({ doctorId: this.dokter });
      this.dari = j.dari; this.sampai = j.sampai;
      this.vaksin = this.perTanggal(j.vaksin.filter(x => !x.kendala)); this.kontrol = this.perTanggal(j.kontrol.filter(x => !x.kendala));
      this.vaksinKendala = j.vaksin.filter(x => x.kendala); this.kontrolKendala = j.kontrol.filter(x => x.kendala);
      this.terlewat = window.__store.dueReminderCounts({ doctorId: this.dokter }).lewat;
    },
    perTanggal(daftar) {
      const hari = [];
      for (const x of daftar) {
        const akhir = hari[hari.length - 1];
        if (akhir && akhir.due === x.due) akhir.isi.push(x);
        else hari.push({ due: x.due, sisa: x.sisa, isi: [x] });
      }
      return hari;
    },
    jumlah(hari) { return hari.reduce((n, h) => n + h.isi.length, 0); },
    tgl(s, panjang) {
      if (!s) return '';
      return new Date(s + 'T00:00:00').toLocaleDateString('id-ID', panjang
        ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
        : { day: 'numeric', month: 'short', year: 'numeric' });
    },
    sisaTeks(n) { return n === 0 ? 'Hari ini' : n === 1 ? 'Besok' : n + ' hari lagi'; },
    sisaWarna(n) { return n <= 1 ? 'bg-amber-100 text-amber-800' : n <= 7 ? 'bg-teal-100 text-teal-700' : 'bg-slate-100 text-slate-600'; },
    tautan(x, keKeluarga) {
      const nomor = keKeluarga ? x.family_phone : x.phone;
      return nomor ? window.__waHref(nomor, window.__waPesanPengingat({
        kind: x.kind, patientName: x.patient_name, title: x.title, detail: x.detail,
        due: this.tgl(x.due, true), days: 0, dueIsPast: false,
        doctorName: x.doctor_name, toFamily: !!keKeluarga
      })) : '';
    },
    async tandai(x) { await window.__store.markReminderSent(x.log_kind, x.log_id); this.hitung(); }`;
}

function daftarJadwal(nama, o) {
  return `
  <section class="bg-white border border-slate-100 rounded-3xl p-4 lg:block" :class="bagian === '${nama}' ? '' : 'hidden'" data-jadwal="${nama}">
    <div class="flex items-center gap-2.5 mb-3">
      <span class="w-9 h-9 rounded-xl flex items-center justify-center ${o.warna}"><span class="ms text-[20px]">${o.ikon}</span></span>
      <div class="min-w-0 flex-1"><h3 class="font-bold text-gray-800">${o.judul}</h3><p class="text-xs text-gray-500">${o.ket}</p></div>
      <span class="px-2.5 py-1 rounded-full text-sm font-bold ${o.warna}" x-text="jumlah(${nama})"></span>
    </div>
    <template x-if="!${nama}.length">
      <p class="text-sm text-gray-400 text-center py-10" x-text="memuat ? 'Memuat jadwal...' : '${o.kosong}'"></p>
    </template>
    <div class="space-y-4">
      <template x-for="h in ${nama}" :key="h.due">
        <div>
          <div class="flex items-center justify-between gap-2 mb-1.5">
            <p class="text-[13px] font-bold text-slate-700" x-text="tgl(h.due, true)"></p>
            <span class="px-2 py-0.5 rounded-full text-[11px] font-bold shrink-0" :class="sisaWarna(h.sisa)" x-text="sisaTeks(h.sisa)"></span>
          </div>
          <div class="space-y-2">
            <template x-for="x in h.isi" :key="x.key">
              <div class="border border-slate-100 rounded-2xl p-3">
                <a :href="tautanPasien + x.patient_id" class="font-semibold text-gray-800 hover:text-teal-700" x-text="x.patient_name"></a>
                <p class="text-[13px] text-gray-600" x-text="x.kind === 'vaksin' ? x.title + ' — ' + x.detail : (x.detail || 'Kontrol ulang')"></p>
                <p class="text-[11px] text-gray-400" x-text="[x.doctor_name, x.visit_date ? 'konsultasi ' + tgl(x.visit_date) : ''].filter(Boolean).join(' · ')"></p>
                <p x-show="x.due_asli" x-cloak class="text-[11px] text-amber-700" x-text="'Digeser atas permintaan pasien, semula ' + tgl(x.due_asli)"></p>
                <div class="flex items-center gap-1.5 flex-wrap mt-2">
                  <template x-if="tautan(x, false)"><a :href="tautan(x, false)" target="_blank" rel="noopener" @click="tandai(x)" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#25D366] hover:brightness-95 transition">WA Pasien</a></template>
                  <template x-if="tautan(x, true)"><a :href="tautan(x, true)" target="_blank" rel="noopener" @click="tandai(x)" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#0b6b34] bg-[#d6f5e3] hover:brightness-95 transition" x-text="'WA ' + (x.family_relation || 'Keluarga')"></a></template>
                  ${tanpaHpTombol()}
                  <span x-show="x.sent_count" x-cloak class="px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-500" x-text="'sudah di-WA ' + x.sent_count + 'x'"></span>
                  <span x-show="x.pending" x-cloak class="px-2 py-0.5 rounded-full text-[11px] font-medium bg-orange-50 text-orange-700">vaksinasi menunggu ACC</span>
                  <span x-show="x.sumber === 'idai'" x-cloak class="px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700">perkiraan jadwal IDAI</span>
                </div>
              </div>
            </template>
          </div>
        </div>
      </template>
    </div>
    <template x-if="${nama}Kendala.length">
      <details class="mt-4 pt-3 border-t border-slate-100">
        <summary class="cursor-pointer text-[13px] font-bold text-slate-600" x-text="'Tidak ter-follow up: tidak ada No. HP (' + ${nama}Kendala.length + ')'"></summary>
        <div class="space-y-2 mt-2">
          <template x-for="x in ${nama}Kendala" :key="x.key">
            <div class="border border-slate-100 bg-slate-50 rounded-2xl p-3">
              <a :href="tautanPasien + x.patient_id" class="font-semibold text-gray-700 hover:text-teal-700" x-text="x.patient_name"></a>
              <p class="text-[13px] text-gray-600" x-text="x.kind === 'vaksin' ? x.title + ' — ' + x.detail : (x.detail || 'Kontrol ulang')"></p>
              <p class="text-[11px] text-gray-400 mb-2" x-text="['Jadwal ' + tgl(x.due), x.doctor_name].filter(Boolean).join(' · ')"></p>
              ${tanpaHpTombol()}
            </div>
          </template>
        </div>
      </details>
    </template>
  </section>`;
}

export function jadwalBody(peran) {
  const admin = peran !== 'doctor';
  const tab = (nama, label) => `<button type="button" @click="bagian='${nama}'" :class="bagian === '${nama}' ? 'bg-teal-600 text-white' : 'bg-white text-gray-600 border border-gray-200'" class="flex-1 px-3 py-2 rounded-xl text-[13px] font-semibold transition" x-text="'${label} (' + jumlah(${nama}) + ')'"></button>`;
  return `
  <div class="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-4">
    <div>
      <h2 class="text-xl font-bold text-gray-800">Jadwal 1 Bulan ke Depan</h2>
      <p class="text-sm text-gray-500" x-text="tgl(dari) + ' sampai ' + tgl(sampai)"></p>
    </div>
    ${admin ? `<select x-model="dokter" @change="hitung()" aria-label="Saring dokter" class="px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white">
      <option value="">Semua dokter</option>
      <template x-for="d in dokters" :key="d.id"><option :value="d.id" x-text="d.name"></option></template>
    </select>` : ''}
  </div>
  ${admin ? `<a x-show="terlewat" x-cloak href="#/admin/reminders" class="flex items-center gap-2 mb-4 px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-100 text-[13px] text-red-700 font-semibold"><span class="ms text-[18px]">warning</span><span class="flex-1" x-text="terlewat + ' jadwal sudah terlewat dan perlu dihubungi'"></span><span class="underline shrink-0">Lihat</span></a>` : ''}
  <div class="flex gap-2 mb-3 lg:hidden">${tab('vaksin', 'Vaksin')}${tab('kontrol', 'Follow up')}</div>
  <div class="grid lg:grid-cols-2 gap-5 items-start">
    ${daftarJadwal('vaksin', { judul: 'Vaksin dosis berikutnya', ket: 'Dosis lanjutan dan booster', ikon: 'vaccines', warna: 'bg-purple-100 text-purple-700', kosong: 'Tidak ada jadwal vaksin sebulan ke depan.' })}
    ${daftarJadwal('kontrol', { judul: 'Follow up pasca konsultasi', ket: 'Kontrol ulang yang ditetapkan dokter', ikon: 'stethoscope', warna: 'bg-teal-100 text-teal-700', kosong: 'Tidak ada jadwal follow up sebulan ke depan.' })}
  </div>`;
}
