// Menekan Simpan selagi masih ada yang kosong: layarnya melompat ke kolom
// pertama yang kosong dan semua yang kosong ditandai merah. Tombolnya sengaja
// tidak dimatikan, karena tombol yang pudar tidak menjelaskan apa pun di HP.
//
// Halaman pemakainya punya `get kurang()` berisi nama kolom yang belum diisi.
const MERAH = '!border-red-500 !bg-red-50 kolom-kurang';

// Dipasang di rxXData, jadi ada di setiap halaman yang menulis obat.
export const kurangXData = () => `ditandai: false, rekamanMenahan: false,
    kolomMerah(nama) { return this.ditandai && this.kurang.includes(nama); },
    // Baris obat yang belum disentuh di formulir kunjungan tidak ikut dikirim, jadi tidak ditandai.
    obatMerah(item, kolom) { return this.ditandai && !(item[kolom] || '').trim() && (!this.rxIsi || this.rxIsi.includes(item)); },
    belumLengkap() {
      this.rekamanMenahan = !!this.suaraSibuk;
      if (this.rekamanMenahan) { this.$nextTick(() => window.__keKolom('[data-rekaman-menahan]')); return true; }
      this.ditandai = this.kurang.length > 0;
      if (this.ditandai) {
        window.__showToast && window.__showToast('Belum diisi', this.kurang.join(', '));
        this.$nextTick(() => window.__keKolom('.kolom-kurang'));
      }
      return this.ditandai;
    },`;

// Atribut untuk input yang wajib, dan keterangan di bawahnya.
export const wajib = nama => `:class="kolomMerah('${nama}') && '${MERAH}'" :aria-invalid="kolomMerah('${nama}')"`;
export const wajibKet = (nama, teks = 'Belum diisi.') => `<p x-show="kolomMerah('${nama}')" x-cloak class="mt-1 text-xs font-medium text-red-700">${teks}</p>`;
export const OBAT_MERAH = MERAH;

if (typeof window !== 'undefined') {
  window.__keKolom = pilih => {
    const el = [...document.querySelectorAll(pilih)].find(e => e.offsetParent !== null);
    if (!el) return;
    if (el.matches('input, textarea, select')) el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
}
