// ---------------------------------------------------------------------------
// USIA SAJA — mendaftarkan pasien yang tanggal lahirnya tidak diketahui pasti.
//
// Petugas mengisi usia, tanggal lahirnya dihitung:
//   usia tahun saja        → 1 Januari (tahun ini − usia)
//   usia dengan bulan      → tanggal 1 di bulan yang sesuai
// Keduanya selalu jatuh di rentang tanggal yang mungkin untuk usia itu, jadi
// umur yang tampil hari ini persis sama dengan yang diketik.
//
// Barisnya ditandai birth_date_estimated = true. Tanda itu yang membuat tanggal
// karangan tidak pernah diperlakukan sebagai fakta: tidak dipakai menolak
// pasien ganda, dan tidak dicetak sebagai tanggal lahir di surat.
//
// Isian sementara (usia_saja, usia_th, usia_bln) menempel di objek formulirnya
// sendiri supaya ikut bersih saat formulir dikosongkan. Store hanya menyimpan
// kolom yang dikenalnya, jadi ketiganya tidak pernah sampai ke server.
// ---------------------------------------------------------------------------
const pad2 = (n) => String(n).padStart(2, '0');
const angka = (v) => (/^\d{1,3}$/.test(String(v == null ? '' : v).trim()) ? Number(v) : null);

// '' bila usianya belum cukup untuk menghitung apa pun.
export function tanggalDariUsia(tahun, bulan, kini = new Date()) {
  const th = angka(tahun), bln = angka(bulan);
  if (th === null && bln === null) return '';
  if ((th || 0) > 120 || (bln || 0) > 36) return '';
  if (bln === null) {
    // '0 tahun' tanpa bulan bisa bayi baru lahir atau hampir setahun.
    if (th === 0) return '';
    return (kini.getFullYear() - th) + '-01-01';
  }
  const total = kini.getFullYear() * 12 + kini.getMonth() - ((th || 0) * 12 + bln);
  return Math.floor(total / 12) + '-' + pad2(total % 12 + 1) + '-01';
}

// Kebalikannya, untuk membuka lagi data yang sudah tersimpan sebagai perkiraan.
export function usiaDariTanggal(tgl, kini = new Date()) {
  const t = String(tgl || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return { th: '', bln: '' };
  const [y, m, d] = t.split('-').map(Number);
  let total = (kini.getFullYear() - y) * 12 + (kini.getMonth() + 1 - m);
  if (kini.getDate() < d) total--;
  if (total < 0) return { th: '', bln: '' };
  const th = Math.floor(total / 12);
  // 1 Januari berarti dulu hanya tahunnya yang diisi.
  return { th, bln: (m === 1 && d === 1 && th > 0) ? '' : total % 12 };
}

// '30 tahun', '2 tahun 5 bulan', '8 bulan'.
export function teksUsia(tgl, kini = new Date()) {
  const { th, bln } = usiaDariTanggal(tgl, kini);
  if (th === '') return '';
  if (th === 0) return bln + ' bulan';
  return th + ' tahun' + (th < 5 && bln ? ' ' + bln + ' bulan' : '');
}

// Usia hari ini untuk ditampilkan di samping tanggal yang diketik. Tahunnya
// bisa baru setengah diketik (0002, 0199), jadi yang tidak masuk akal kosong.
export function usiaKini(tgl, kini = new Date()) {
  const t = String(tgl || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return '';
  const [y, m, d] = t.split('-').map(Number);
  const hari = Math.round((Date.UTC(kini.getFullYear(), kini.getMonth(), kini.getDate()) - Date.UTC(y, m - 1, d)) / 86400000);
  if (hari < 0) return 'Belum lahir?';
  const total = (kini.getFullYear() - y) * 12 + kini.getMonth() + 1 - m - (kini.getDate() < d ? 1 : 0);
  const th = Math.floor(total / 12), bln = total % 12;
  if (th > 120) return '';
  if (total === 0) return hari + ' hari';
  return [th && th + ' tahun', bln && bln + ' bulan'].filter(Boolean).join(' ');
}

// Dipanggil dari isian di bawah. f = objek formulirnya.
export const usiaForm = {
  aktif(f) { return f.usia_saja === undefined ? !!f.birth_date_estimated : !!f.usia_saja; },
  th(f) { return f.usia_th !== undefined ? f.usia_th : usiaDariTanggal(f.birth_date).th; },
  bln(f) { return f.usia_bln !== undefined ? f.usia_bln : usiaDariTanggal(f.birth_date).bln; },
  isi(f, th, bln) {
    f.usia_th = th; f.usia_bln = bln;
    f.birth_date = tanggalDariUsia(th, bln);
    f.birth_date_estimated = !!f.birth_date;
  },
  ganti(f, usiaSaja) {
    if (this.aktif(f) === usiaSaja) return;
    if (usiaSaja) {
      f.usia_saja = true;
      // Usia yang tadi sudah diketik dipakai lagi; tanggal pasti yang sudah
      // ada dibiarkan sampai usianya benar-benar diubah.
      if (!f.birth_date && (f.usia_th || f.usia_bln)) this.isi(f, f.usia_th, f.usia_bln);
      return;
    }
    if (f.birth_date_estimated) {
      // Tanggal perkiraan tidak boleh berubah jadi 'pasti' hanya karena
      // tombolnya ditekan — tanggal aslinya harus diketik.
      f.usia_th = this.th(f); f.usia_bln = this.bln(f);
      f.birth_date = ''; f.birth_date_estimated = false;
    }
    f.usia_saja = false;
  },
  tanggal(f) { f.birth_date_estimated = false; f.usia_th = undefined; f.usia_bln = undefined; },
  ket(f) {
    if (!f.birth_date) {
      return String(this.th(f)) === '0' ? 'Untuk bayi, isi juga bulannya.' : 'Isi tahun, atau bulan saja untuk bayi.';
    }
    if (!f.birth_date_estimated) return 'Tanggal lahir pasti sudah terisi. Mengubah usia akan menggantinya dengan perkiraan.';
    const { th } = usiaDariTanggal(f.birth_date);
    const [y, m, d] = f.birth_date.split('-');
    return 'Tercatat ' + d + '/' + m + '/' + y + ' (perkiraan).' + (th < 5 && this.bln(f) === '' ? ' Untuk balita, isi juga bulannya.' : '');
  },
};
if (typeof window !== 'undefined') { window.__usiaForm = usiaForm; window.__usiaKini = usiaKini; }

export function labelUsia(tgl) {
  return `<span data-usia x-show="window.__usiaKini(${tgl})" x-cloak x-text="window.__usiaKini(${tgl})" class="text-xs font-semibold text-teal-700 whitespace-nowrap"></span>`;
}

// Kolom 'Tanggal Lahir' dengan pilihan 'Usia saja'.
//   f     — nama objek formulir di komponen Alpine, mis. 'newPatient'
//   ubah  — perintah setelah isinya berubah, mis. 'cariSaran(false)'
export function kolomTanggalLahir(f, { ubah = '', opsional = false, cincin = 'focus:ring-teal-400/50' } = {}) {
  const kelas = `px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 ${cincin}`;
  const U = 'window.__usiaForm';
  const tab = (nilai, teks) => `<button type="button" @click="${U}.ganti(${f}, ${nilai}); ${ubah}" :aria-pressed="${U}.aktif(${f}) === ${nilai}" :class="${U}.aktif(${f}) === ${nilai} ? 'bg-white shadow-sm text-gray-800 font-semibold' : 'text-gray-500'" class="px-2 py-0.5 rounded-md text-[11px] whitespace-nowrap transition">${teks}</button>`;
  return `<div data-kolom-lahir>
    <div class="flex items-center justify-between gap-1 mb-1 flex-wrap">
      <span class="text-xs text-gray-600">Lahir${opsional ? ' <span class="text-gray-400">(opsional)</span>' : ''}</span>
      <span class="inline-flex p-0.5 rounded-lg bg-gray-100">${tab('false', 'Tanggal')}${tab('true', 'Usia saja')}</span>
    </div>
    <div x-show="!${U}.aktif(${f})" class="flex flex-wrap items-center gap-x-2 gap-y-1">
      <input type="date" aria-label="Tanggal lahir" x-model="${f}.birth_date" @change="${U}.tanggal(${f}); ${ubah}" class="flex-1 min-w-[8.5rem] ${kelas}">
      ${labelUsia(f + '.birth_date')}
    </div>
    <div x-show="${U}.aktif(${f})" x-cloak>
      <div class="flex items-center gap-1.5">
        <input type="number" inputmode="numeric" min="0" max="120" aria-label="Usia tahun" :value="${U}.th(${f})" @input="${U}.isi(${f}, $event.target.value, ${U}.bln(${f})); ${ubah}" class="min-w-0 flex-1 ${kelas}"><span class="text-xs text-gray-500">th</span>
        <input type="number" inputmode="numeric" min="0" max="36" aria-label="Usia bulan" :value="${U}.bln(${f})" @input="${U}.isi(${f}, ${U}.th(${f}), $event.target.value); ${ubah}" class="min-w-0 flex-1 ${kelas}"><span class="text-xs text-gray-500">bln</span>
      </div>
      <p class="text-[11px] text-gray-500 mt-1" x-text="${U}.ket(${f})"></p>
      <p x-show="!window.__store.usiaPerkiraanSiap()" class="text-[11px] text-amber-700 mt-1">Tanda &quot;perkiraan&quot; belum bisa disimpan: supabase-usia-perkiraan.sql belum dijalankan.</p>
    </div>
  </div>`;
}
