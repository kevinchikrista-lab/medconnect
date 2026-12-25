// Unggahan kasir lama tidak boleh menggandakan jemaah yang sudah dibayar lewat POS.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const src = fs.readFileSync(new URL('../../js/store.js', import.meta.url), 'utf8');
const badan = src.match(/\n  (async importUmrohSales\([\s\S]*?\n  \})\n/)[1];
let n = 0;
const s = new Function('CONFIG', 'generateId', 'supabase', `return { ${badan} }`)({ DEMO_MODE: true }, () => 'id_' + (++n), null);
Object.assign(s, { _save() {}, umrohAutoCashback: () => ({ amount: 50000 }), data: { umroh_sales: [
  { id: 'a', invoice_no: 'POS-1', patient_name: 'Siti  Aminah', sold_date: '2026-12-26', pos_sale_id: 'x' },
  { id: 'b', invoice_no: 'PJ-1', patient_name: 'Budi', sold_date: '2026-12-26' },
] } });
const e = (invoice_no, patient_name, sold_date) => ({ invoice_no, patient_name, sold_date });
const r = await s.importUmrohSales([
  e('PJ-2', 'SITI AMINAH.', '2026-12-26'),   // sudah di POS: dilewati
  e('PJ-3', 'Siti Aminah', '2026-12-01'),    // tanggal lain: tetap masuk
  e('PJ-4', 'Budi', '2026-12-26'),           // bukan dari POS: tetap masuk seperti biasa
  e('PJ-1', 'Budi', '2026-12-26'),           // nota lama: diperbarui, bukan ditambah
], {});
assert.deepEqual([r.baru, r.sudahDiPos.length, r.diperbarui + r.sama], [2, 1, 1]);
assert.equal(s.data.umroh_sales.length, 4);
console.log('SEMUA LOLOS');
