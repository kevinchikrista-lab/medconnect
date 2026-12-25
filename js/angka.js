// Membaca angka dari sel Excel. Sel angka sungguhan dipakai apa adanya; teks
// dibaca dengan format Indonesia ('1.250,50') maupun desimal titik ('10.5').
// Titik dianggap pemisah ribuan hanya bila diikuti tepat tiga angka.
export function bacaAngka(v) {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  let s = String(v == null ? '' : v).replace(/[^0-9.,-]/g, '');
  if (s.includes(',') && s.lastIndexOf(',') > s.lastIndexOf('.')) {
    // '1,250' tanpa titik: koma ribuan gaya Inggris; selain itu koma desimal.
    s = /^-?[1-9]\d{0,2}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
  } else if (s.includes(',')) {
    s = s.replace(/,/g, '');
  } else if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return isFinite(n) ? n : 0;
}
