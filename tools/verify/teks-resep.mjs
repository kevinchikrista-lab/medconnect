// Teks resep yang ditempel -> daftar obat. Nama pasien di sini karangan.
global.sessionStorage = global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
global.window = {};
const { bacaTeksResep: baca, jadiItemResep } = await import('../../js/foto-resep.js');

let fails = 0;
const ok = (n, c) => {
  let r = false, e = '';
  try { r = !!c(); } catch (x) { e = ' (' + x.message + ')'; }
  if (!r) fails++;
  console.log(`  ${r ? '✅' : '❌'} ${n}${e}`);
};
const ringkas = o => [o.drug_name, o.dosage, o.quantity, o.unit, o.frequency, o.time, o.instructions].join('|');

console.log('\n=== TEKS RESEP ===');
const contoh = `Budi Contoh:

Lameson tab 16 mg No. V
Loratadine tab 10 mg no. VII
Codikaf tab 10 mg No. VIII
Zegren tab 50 mg No. VII
Lapimuc tab No. X
mfla da in caps No. XV
S 3 dd caps I (radang, batuk, pilek)

Sedrofen tab 500 mg No. X
S 2 dd tab I (antibiotik)

Pamol tab 500 mg No. X
S 3 dd tab I  (bila panas / demam)

betason n cream tube No. I
S 2 dd ue I`;
let r = baca(contoh);
ok('satu racikan dan tiga obat biasa, semuanya tercentang', () => r.obat.length === 4 && r.obat.every(o => o.dipilih && !o.ragu));
ok('hanya krim tanpa kekuatan yang disebut belum lengkap', () => r.obat.map(o => o.kurang).join('|') === '|||dosis');
ok('racikan: bahan per baris, jumlah kapsul, signa, keluhan', () => ringkas(r.obat[0]) === 'Obat Racikan||15|Kapsul Racikan|3 x 1||radang, batuk, pilek'
  && r.obat[0].compound_details === 'Lameson tab 16 mg No. V\nLoratadine tab 10 mg No. VII\nCodikaf tab 10 mg No. VIII\nZegren tab 50 mg No. VII\nLapimuc tab No. X\nmfla da in caps');
ok('obat biasa', () => ringkas(r.obat[1]) === 'Sedrofen|500 mg|10|Tablet|2 x 1||antibiotik' && ringkas(r.obat[2]) === 'Pamol|500 mg|10|Tablet|3 x 1||bila panas / demam');
ok('salep: satuan tube, bentuk cream tetap di nama', () => ringkas(r.obat[3]) === 'betason n cream||1|Tube|2 x 1||');
ok('nama pasien dikenali, bukan jadi obat', () => r.nama === 'Budi Contoh');
ok('teks yang sama tanpa baris kosong memberi hasil yang sama', () =>
  JSON.stringify(baca(contoh.replace(/\n\n/g, '\n')).obat) === JSON.stringify(r.obat));

r = baca('R/ Amoxsan syr 125 mg/5 ml fls No. I\nS 3 dd cth I pc\nhabiskan\nR/ Sanmol drop No. I\nS 3 dd 0,6 ml prn');
ok('sirup dengan sendok teh dan pc', () => ringkas(r.obat[0]) === 'Amoxsan syr|125 mg/5 ml|1|Botol|3 x 1|Sesudah makan (PC)|habiskan');
ok('takaran ml tidak dipaksa menjadi 3 x 1', () => r.obat[1].frequency === '' && jadiItemResep(r.obat[1]).frequency === 'Sesuai petunjuk dokter' && r.obat[1].instructions === '3 dd 0,6 ml, bila perlu');
r = baca('A tab 5 mg No. X\nB tab 5 mg No. X\nm.f. pulv\ndtd No. XV\nS 3 dd pulv I');
ok('perintah racik dua baris: dtd tidak hilang, jumlah hanya di kolomnya', () => r.obat[0].quantity === '15' && r.obat[0].compound_details.endsWith('\nm.f. pulv dtd'));
r = baca('A tab 5 mg No. X\nB tab 5 mg No. X\nmfla da in 12 caps\nS 3 dd caps I');
ok('jumlah di tengah perintah racik', () => r.obat[0].quantity === '12' && r.obat[0].compound_details.endsWith('\nmfla da in caps'));
r = baca('mfla da in caps No. X\nS 3 dd caps I');
ok('perintah racik tanpa bahan tetap dilaporkan tanpa komposisi', () => r.obat[0].kurang.includes('komposisi'));
r = baca('1. Amoxicillin 500 mg No. XV 3x1 pc selama 5 hari\n2. Paracetamol 500mg 10 tab S 3 dd 1 prn\n3. Cetirizine 10 mg no 5\nS 1 dd 1/2 hs\n4. Vit C 500 mg No X\nS 5 dd 1');
ok('signa sebaris dengan obat, daftar bernomor', () => ringkas(r.obat[0]) === 'Amoxicillin|500 mg|15||3 x 1|Sesudah makan (PC)|' && r.obat[0].duration === '5 hari' && ringkas(r.obat[1]) === 'Paracetamol|500mg|10|Tablet|3 x 1||bila perlu');
ok('setengah tablet dan 5 kali sehari tetap tertulis utuh di instruksi', () => r.obat[2].frequency === '' && r.obat[2].instructions === '1 dd 1/2' && r.obat[3].frequency === '' && r.obat[3].instructions === '5 dd 1');

console.log('\n=== JASA DAN SALIN KE WA ===');
r = baca('Nama: Budi Contoh\nPamol tab 500 mg No. X\nS 3 dd tab I\nJasa dokter 50rb\nKonsultasi Rp 1.500,-\nOngkir: Rp10.000\nSuntik vitamin Rp 1,5jt\njasa 50');
ok('jasa dan biaya tidak menjadi obat, nominalnya benar', () => r.obat.length === 1 && r.obat[0].dipilih && r.biaya.map(b => b.nama + b.nominal + b.dokter).join() === 'Jasa dokter50000true,Konsultasi1500true,Ongkir10000false,Suntik vitamin1500000false');
ok('nominal yang tidak jelas tidak ditebak, tetap terlihat di catatan', () => r.catatan === 'jasa 50');
ok('obat dengan harga tetap obat', () => baca('Pamol tab 500 mg No. X Rp 5.000\nS 3 dd tab I').obat.length === 1);
const { teksResepWa, hrefWaBisnis } = await import('../../js/resep.js');
const item = baca(contoh).obat.map(jadiItemResep);
const wa = teksResepWa({ nomor: 'RX-1', umur: '30 tahun', pasien: 'Budi Contoh', items: item, catatan: 'segera', jasa: '50000', dokter: 'dr. Contoh' });
const balik = baca(wa);
ok('teks WA bisa ditempel balik tanpa berubah', () => balik.nama === 'Budi Contoh' && balik.biaya[0].nominal === 50000 && balik.obat.length === 4
  && balik.obat.map(jadiItemResep).every((o, i) => ['drug_name', 'dosage', 'quantity', 'unit', 'frequency', 'instructions'].every(k => o[k] === item[i][k])));
ok('jasa selalu tertulis, 0 bila kosong; alamat pengantaran ikut', () => {
  const t = x => teksResepWa({ items: item, ...x });
  return ['', 0, undefined, 'abc'].every(jasa => t({ jasa }).includes('\nAlamat pengantaran: belum diisi') && t({ jasa }).includes('Jasa dokter: Rp0\n'))
    && t({ alamat: 'Jl. Contoh No. 5\nRT 1' }).includes('Alamat pengantaran: Jl. Contoh No. 5, RT 1') && t({ ambilSendiri: true, alamat: 'Jl. X' }).includes('Pengambilan: diambil sendiri') && !t({ ambilSendiri: true, alamat: 'Jl. X' }).includes('Jl. X');
});
ok('nomor HP selalu tertulis', () => teksResepWa({ items: item, hp: '081234567890' }).includes('\nNo. HP: 081234567890\n') && teksResepWa({ items: item }).includes('No. HP: belum diisi'));
ok('jasa 0, nomor HP, dan alamat tidak terbaca sebagai obat atau biaya', () => { const b = baca(teksResepWa({ items: item, hp: '081234567890 (Ibu)', alamat: 'Jl. Contoh No. 5' })); return b.obat.length === 4 && !b.biaya.length && !b.catatan.includes('Jasa'); });
ok('Android membuka WhatsApp Business, selain itu wa.me', () => {
  const a = hrefWaBisnis('A; #1\nB', 'Mozilla/5.0 (Linux; Android 14)'), w = hrefWaBisnis('A', 'Windows NT 10.0');
  return a.startsWith('intent://send?text=A%3B%20%231%0AB#Intent;scheme=whatsapp;package=com.whatsapp.w4b;') && a.endsWith(';end') && w === 'https://wa.me/?text=A';
});
ok('aturan pakai bebas tidak tertulis dua kali', () => teksResepWa({ items: [{ drug_name: 'A', frequency: 'Sesuai petunjuk dokter', instructions: '1 dd 1/2' }] }).includes('\nS 1 dd 1/2'));

console.log('\n=== YANG MERAGUKAN ===');
r = baca('A tab 5 mg No. X\nB tab 5 mg No. X\nS 3 dd tab I');
ok('dua obat di atas satu signa tidak tercentang', () => r.obat.length === 2 && r.obat.every(o => !o.dipilih && o.ragu));
r = baca('A tab 5 mg No. X\n\nB tab 5 mg No. X\n\nm.f. pulv No. X\nS 3 dd pulv I');
ok('racikan yang bahannya terpisah baris kosong tidak tercentang', () => r.obat.length === 2 && r.obat.every(o => !o.dipilih));
r = baca('Budi:\nA tab 5 mg No. X\nS 3 dd tab I\nSari:\nB tab 5 mg No. X\nS 3 dd tab I');
ok('dua pasien dalam satu teks diperingatkan dan tidak ada yang tercentang', () => r.peringatan && r.obat.length === 2 && r.obat.every(o => !o.dipilih));
r = baca('A tab 5 mg No. X\nS 3 dd ue I');
ok('signa yang tidak sesuai bentuk obat ditandai', () => r.obat[0].ragu && !r.obat[0].frequency && r.obat[0].instructions === '3 dd ue I');
r = baca('A tab 5 mg No. X\nS 3 dd tab I\nBetadine gargle');
ok('tidak ada baris yang hilang', () => r.obat.map(o => o.tulisan_asli).join().includes('Betadine gargle'));
ok('teks kosong tidak menghasilkan obat', () => baca('').obat.length === 0);

console.log('\n' + (fails ? `❌ ${fails} gagal` : '✅ semua lolos'));
process.exit(fails ? 1 : 0);
