// Kunci kode KFA satu obat. Resep ditulis "Lameson" dengan "8 mg" di kolom
// Dosis, jadi nama saja tidak cukup: 4 mg dan 8 mg akan berbagi satu kode.
// Aturan yang sama ada di supabase/functions/satusehat-kirim.
const KUAT_DI_NAMA = /\d\s*(mg|mcg|µg|gram|g|iu|ml|%)(?![a-z])/i;
export function namaKunci(nama, dosis) {
  const n = String(nama || '').replace(/\s+/g, ' ').trim();
  const d = String(dosis || '').toLowerCase().replace(/\s+/g, '').replace(/,/g, '.');
  return !n || !/\d/.test(d) || KUAT_DI_NAMA.test(n) ? n : `${n} ${d}`;
}
