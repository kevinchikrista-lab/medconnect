import { CONFIG } from './config.js';

// Teks resep yang ditempel (mis. dari chat) -> daftar obat dengan bentuk yang
// sama seperti hasil foto resep. Dikerjakan di browser dengan aturan tetap,
// bukan AI: gratis, tanpa internet, dan teksnya tidak dikirim ke mana pun.
//
// Aturan dasarnya sama dengan pembaca foto: yang tidak dikenali tidak ditebak
// dan tidak dibuang diam-diam, melainkan ditampilkan sebagai "kurang jelas".

const SATUAN = [
  [/\b(?:tube|tub)\b/i, 'Tube'], [/\b(?:botol|btl|fls|flc)\b/i, 'Botol'], [/\bstrip\b/i, 'Strip'],
  [/\b(?:sachet|sach)\b/i, 'Sachet'], [/\b(?:ampul|amp)\b/i, 'Ampul'],
  [/\b(?:tablet|tab|kaplet|kapl)\b/i, 'Tablet'], [/\b(?:kapsul|capsul|caps|cap)\b/i, 'Kapsul'],
  [/\b(?:puyer|pulveres|pulv)\b/i, 'Puyer'],
  [/\b(?:cream|krim|cr|salep|ointment|oint|ung|gel)\b/i, 'Tube'],
  [/\b(?:syrup|sirup|syr|suspensi|susp|drops?|gargle)\b/i, 'Botol'],
];
// Kemasan sudah tercatat di Satuan, jadi tidak diulang di nama obat. Bentuk
// seperti cream dan syrup tetap di nama karena membedakan obatnya.
const KEMASAN = /\b(?:tube|tub|botol|btl|fls|flc|strip|sachet|sach|ampul|amp|tablet|tab|kaplet|kapl|kapsul|capsul|caps|cap)\b\.?/gi;
const KEKUATAN = /\d+(?:[.,]\d+)?(?:\s*\/\s*\d+(?:[.,]\d+)?)?\s*(?:%|(?:mcg|mg|µg|gram|gr|g|ml|cc|iu|ui)\b)(?:\s*\/\s*(?:\d+(?:[.,]\d+)?\s*)?(?:ml|cc|mg|g)\b)?/gi;
const JUMLAH = /(?:\b(?:no|jumlah|jml|qty)\b\s*[.:]?|#)\s*(\d+|[ivxlc]+)\b\.?/i;
const JUMLAH_AKHIR = /\b(\d+)\s*(?:tablet|tab|kaplet|kapsul|caps|botol|btl|tube|strip|sachet|ampul|bungkus|bks)\s*$/i;

const AWAL_SIGNA = /^(?:signa|sig|s|∫|ʃ)(?:\s*[.:]\s*|\s+|(?=\d))/i;
// "3 dd", "3x1", "3 x sehari"; bukan "2 x 500 mg".
const KALI = String.raw`[1-9]\s*(?:d\.?\s?d\b\.?|x)\s*(?!\d+(?:[.,]\d+)?\s*(?:mg|mcg|ml|gr?)\b)`;
const SIGNA_TANPA_S = new RegExp('^' + KALI, 'i');
const SIGNA_SEBARIS = new RegExp(String.raw`^(.*?\S)\s+(?:s\s*[.:]?\s*(${KALI}.*|p\.?r\.?n\b.*)|(${KALI}.*))$`, 'i');
const RACIK = /^(?:m\.?\s*f\b|m\.?\s*f\.|m\.?f\.?l\.?\s*a\b|d\.?\s*t\.?\s*d\b|da\s+in\b)/i;

// Perintah racik ("mfla da in caps") disimpan sebagai baris terakhir komposisi
// tanpa jumlahnya: jumlah ikut kolom Jumlah, supaya tidak ada dua angka yang
// bisa berbeda setelah resepnya diubah.
export const barisRacik = baris => RACIK.test(baris.trim());
// "mfla da in 12 caps" -> "mfla da in caps": hanya angkanya yang dibuang.
export const tanpaJumlah = baris => rapi(JUMLAH.test(baris) ? bacaJumlah(baris).sisa
  : baris.replace(JUMLAH_AKHIR, m => m.replace(/^\d+/, '')));

const LANJUTAN = /^(?:no\b|jml\b|jumlah\b|#|\d|tab\b|tablet\b|caps?\b|kapsul\b|tube\b|botol\b)/i;
const CATATAN_PAKAI = /^(?:\(|habiskan|dihabiskan|bila|jika|kalau|sebelum|sesudah|setelah|saat|selama|iter|tiap|setiap|oles|dioles|kocok|minum|diminum|[ap]\.?c\b|h\.?s\b|prn\b)/i;
const JUDUL = /^(?:r\/?|racikan|puyer|resep|obat|terapi|therapy)\s*:?$/i;
const BUKAN_NAMA = /\b(?:tolong|mohon|minta|resep|obat|berikut|racikan|puyer|terapi|dokter|dr|alergi|diagnos\w*|dx)\b/i;
const KETERANGAN = /^(?:umur|usia|bb|tb|alamat|tgl|tanggal|alergi|dx|diagnos\w*|no\.?\s*rm|(?:no\.?\s*)?hp|dokter|dr|catatan|dikirim ke|pengambilan)\b/i;

// Jasa dan biaya yang ikut ditulis di resep: "Jasa dokter 50rb", "Ongkir Rp 10.000".
const AWAL_BIAYA = /^(?:jasa|jasdok|konsul\w*|biaya|tindakan|admin\w*|ongkir|ongkos)\b/i;
const NOMINAL = /(?:\brp\s*\.?\s*)?(?<![\d.,])(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d{1,2})?)\s*(ribu|rb|k|juta|jt)?(?:\s*,-|,00)?\s*$/i;
// Hanya yang jelas milik dokter yang boleh menjadi Jasa Dokter; yang lain
// ditulis di keterangan supaya tidak tercatat sebagai pendapatan dokter.
const JASA_DOKTER = /^(?:jasa(?:\s+(?:dokter|dr|medis|konsul\w*|peresepan|periksa|pemeriksaan))?|jasdok|konsul\w*(?:\s+dokter)?|biaya\s+(?:dokter|konsul\w*))$/i;

// null = bukan baris biaya. nominal 0 = angkanya tidak jelas (mis. "jasa 50").
function bacaBiaya(baris) {
  const berRp = /\brp\s*\.?\s*\d/i.test(baris);
  if (!AWAL_BIAYA.test(baris) && !(berRp && !JUMLAH.test(baris) && !baris.match(KEKUATAN) && !satuanDari(baris))) return null;
  const m = baris.match(NOMINAL);
  if (!m) return { nama: rapi(baris), nominal: 0, dokter: false };
  const kali = /^(?:ribu|rb|k)$/i.test(m[2] || '') ? 1000 : (m[2] ? 1000000 : 1);
  const ribuan = /^\d{1,3}(?:[.,]\d{3})+$/.test(m[1]) && kali === 1;
  const angka = Math.round(Number(ribuan ? m[1].replace(/[.,]/g, '') : m[1].replace(',', '.')) * kali);
  const nama = rapi(baris.slice(0, m.index).replace(/=\s*$/, ''));
  if (!nama || !(angka >= 1000)) return { nama: rapi(baris), nominal: 0, dokter: false };
  return { nama, nominal: angka, dokter: JASA_DOKTER.test(nama.replace(/\./g, '')) };
}

function dariRomawi(s) {
  if (/^\d+$/.test(s)) return String(parseInt(s, 10));
  if (!/^(?:c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})$/i.test(s)) return '';
  const nilai = { i: 1, v: 5, x: 10, l: 50, c: 100 };
  const angka = s.toLowerCase().split('').map(h => nilai[h]);
  return String(angka.reduce((t, n, i) => t + (n < (angka[i + 1] || 0) ? -n : n), 0));
}

const satuanDari = teks => (SATUAN.find(([pola]) => pola.test(teks)) || [])[1] || '';
const rapi = s => s.replace(/\s+/g, ' ').replace(/^[\s,;.:-]+|[\s,;:-]+$/g, '');
const punyaCiriObat = b => /\d/.test(b) || JUMLAH.test(b) || !!satuanDari(b);

function bacaJumlah(baris) {
  const m = baris.match(JUMLAH);
  if (m && Number(dariRomawi(m[1])) > 0) return { jumlah: dariRomawi(m[1]), sisa: baris.replace(m[0], ' ') };
  const akhir = baris.match(JUMLAH_AKHIR);
  if (akhir) return { jumlah: dariRomawi(akhir[1]), sisa: baris.slice(0, akhir.index) };
  return { jumlah: '', sisa: baris };
}

function bacaObat(baris) {
  const { jumlah, sisa } = bacaJumlah(baris);
  const kekuatan = sisa.match(KEKUATAN) || [];
  return {
    drug_name: rapi(sisa.replace(KEKUATAN, ' ').replace(KEMASAN, ' ')),
    dosage: kekuatan.map(rapi).join(' '), quantity: jumlah, unit: satuanDari(baris),
    is_compound: false, compound_details: '',
  };
}

function bacaRacikan(bahan, perintah) {
  const unit = /\b(?:caps?|capsul|kapsul)\b/i.test(perintah) ? 'Kapsul Racikan' : (/\b(?:pulv\w*|puyer)\b/i.test(perintah) ? 'Puyer' : '');
  return {
    drug_name: 'Obat Racikan', dosage: '', quantity: bacaJumlah(perintah).jumlah, unit,
    is_compound: true,
    // Tanpa bahan, komposisinya tetap kosong supaya dilaporkan belum terbaca.
    compound_details: bahan.length ? [...bahan, tanpaJumlah(perintah)].join('\n') : '',
  };
}

const BENTUK = String.raw`(tablet|tab|kaplet|kapsul|caps|cap|puyer|pulv|bungkus|bks|sachet|ue|u\.e\.?|oles|cth|sdt)`;
const DOSIS = new RegExp(String.raw`^([1-9])\s*(?:d\.?\s?d\b\.?|x)\s*(?:sehari\s*)?(?:${BENTUK}\b\.?\s*)?(iii|ii|i|[1-9])(?![\w/.,]*\d)\b\.?\s*(?:${BENTUK}\b\.?)?`, 'i');
const WAKTU = [
  [/\b(?:a\.?c\b\.?|sebelum makan)/i, 'Sebelum makan (AC)'], [/\b(?:p\.?c\b\.?|(?:sesudah|setelah) makan)/i, 'Sesudah makan (PC)'],
  [/\b(?:h\.?s\b\.?|sebelum tidur)/i, 'Sebelum tidur'], [/\bpagi\s*(?:&|dan|,|-|\/)?\s*malam\b/i, 'Pagi & malam'],
];

function bacaSigna(teks, obat) {
  const catatan = [];
  let sisa = teks.replace(/\(([^)]*)\)?/g, (_, isi) => { if (rapi(isi)) catatan.push(rapi(isi)); return ' '; });
  const hasil = { frequency: '', time: '', duration: '', instructions: '', unit: obat.unit, ragu: '' };
  // Waktu dan lama pakai boleh ditulis di dalam atau di luar kurung.
  const ambil = pola => {
    const m = sisa.match(pola);
    if (m) { sisa = sisa.replace(m[0], ' '); return m[0]; }
    const i = catatan.findIndex(c => rapi(c.replace(pola, '')) === '' && pola.test(c));
    return i === -1 ? '' : catatan.splice(i, 1)[0];
  };
  for (const [pola, nilai] of WAKTU) if (!hasil.time && ambil(pola)) hasil.time = nilai;
  hasil.duration = rapi(ambil(/\b(?:selama\s+)?\d+\s*(?:hari|minggu)\b/i).replace(/selama/i, ''));
  const prn = /\bp\.?r\.?n\b\.?/i.test(sisa);
  sisa = rapi(sisa.replace(/\bp\.?r\.?n\b\.?/i, ' '));

  const m = sisa.match(DOSIS);
  const bentuk = m ? (m[2] || m[4] || '').toLowerCase().replace(/\./g, '') : '';
  const pilihan = m ? m[1] + ' x ' + dariRomawi(m[3]) : '';
  const unitSigna = /^(?:ue|oles)$/.test(bentuk) ? 'Tube' : (/^(?:cth|sdt)$/.test(bentuk) ? 'Botol' : satuanDari(bentuk));
  // Resep tercetak menulis takaran menurut satuannya (Botol = CTH), jadi signa
  // hanya dipindah ke pilihan bila takarannya memang searti dengan satuan itu.
  if (m && CONFIG.SIGNA_OPTIONS.includes(pilihan)) {
    if (!hasil.unit) hasil.unit = unitSigna;
    const cocok = !unitSigna ? hasil.unit !== 'Botol'
      : unitSigna === hasil.unit || (obat.is_compound && unitSigna !== 'Tube' && unitSigna !== 'Botol') || (hasil.unit === 'Strip' && unitSigna === 'Tablet');
    if (cocok) { hasil.frequency = pilihan; sisa = rapi(sisa.slice(m[0].length)); }
    else if (unitSigna && hasil.unit) hasil.ragu = 'satuan obat (' + hasil.unit + ') tidak sama dengan yang tertulis di aturan pakai';
  }
  if (prn && !hasil.frequency && !sisa) hasil.frequency = 'Bila perlu (prn)';
  else if (prn) catatan.unshift('bila perlu');
  hasil.instructions = [sisa, ...catatan].filter(Boolean).join(', ');
  return hasil;
}

export function pisahTeksResep(teks) {
  const obat = [], nama = [], catatan = [], biaya = [];
  let blok = [];         // baris obat yang belum bertemu signanya
  let menunggu = null;   // racikan yang baris m.f.-nya sudah ada
  let lepas = 0;         // baris obat tanpa aturan pakai sejak signa terakhir
  let tertutup = null;   // obat terakhir, selama belum ada baris kosong

  const tambah = (o, asli, ragu) => {
    const lengkap = { frequency: '', time: '', duration: '', instructions: '', ...o, tulisan_asli: asli, ragu: ragu || '' };
    obat.push(lengkap);
    return lengkap;
  };
  const meragukan = (o, alasan) => { o.ragu = [o.ragu, alasan].filter(Boolean).join('; '); };
  const lepasBlok = () => {
    if (menunggu) tambah(menunggu.obat, menunggu.asli, menunggu.ragu);
    else blok.forEach(b => { lepas++; tambah(bacaObat(b), b, 'tidak ada aturan pakai di bawah baris ini'); });
    menunggu = null; blok = [];
  };
  const pasangSigna = signa => {
    if (!menunggu && !blok.length) {
      const akhir = obat[obat.length - 1];
      if (!akhir) { catatan.push(signa); return; }
      akhir.instructions = [akhir.instructions, signa].filter(Boolean).join(', ');
      akhir.tulisan_asli += ' / ' + signa;
      meragukan(akhir, 'ada lebih dari satu aturan pakai');
      return;
    }
    let o, asli, ragu = '';
    if (menunggu) ({ obat: o, asli, ragu } = menunggu);
    else {
      asli = blok.pop();
      o = bacaObat(asli);
      if (blok.length) {
        ragu = 'ada beberapa obat di atas satu aturan pakai; kalau ini racikan, baris m.f.-nya tidak tertulis';
        blok.forEach(b => tambah(bacaObat(b), b, ragu));
      }
    }
    const s = bacaSigna(signa.replace(AWAL_SIGNA, ''), o);
    tertutup = tambah({ ...o, ...s }, asli + ' / ' + signa, [ragu, s.ragu].filter(Boolean).join('; '));
    menunggu = null; blok = []; lepas = 0;
  };

  const barisan = String(teks || '').replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '').replace(/\u00a0/g, ' ').split(/\r?\n/);
  let jeda = false;
  for (const mentah of barisan) {
    let b = mentah.trim()
      .replace(/^\[[^\]]*\d[:.]\d[^\]]*\]\s*[^:]{1,40}:\s*/, '')   // cap waktu salinan WhatsApp
      .replace(/^[*_•·-]+\s*|[*_]+$/g, '');
    if (!b) { jeda = true; tertutup = null; continue; }

    const berR = /^r\s*\//i.test(b);
    b = b.replace(/^r\s*\/\s*/i, '').replace(/^\d{1,2}\s*[.)]\s+/, '').trim();
    if (berR) { lepasBlok(); tertutup = null; jeda = false; }
    if (!b || JUDUL.test(b) || /^e-resep\b/i.test(b)) continue;

    const berlabel = b.match(/^(?:pro|nama(?:\s+pasien)?|pasien|px)\s*[:.]\s*(.+)$/i) || b.match(/^((?:tn|ny|nn|an|by|sdr)\b\.?\s+[^\d:]+):?$/i);
    if (berlabel) { nama.push(rapi(berlabel[1])); continue; }
    if (/:$/.test(b)) {
      if (!/\d/.test(b) && !BUKAN_NAMA.test(b) && b.split(/\s+/).length <= 5) nama.push(rapi(b)); else catatan.push(rapi(b));
      continue;
    }
    if (/^jasa\b[^\d]*0\s*$/i.test(b)) { tertutup = null; continue; }   // "Jasa dokter: Rp0"
    const b2 = bacaBiaya(b);
    if (b2) { if (b2.nominal) biaya.push(b2); else catatan.push(b2.nama); tertutup = null; continue; }
    if (KETERANGAN.test(b)) { catatan.push(b); continue; }

    if (AWAL_SIGNA.test(b) || (SIGNA_TANPA_S.test(b) && (blok.length || menunggu))) { pasangSigna(b); jeda = false; continue; }

    const sebaris = b.match(SIGNA_SEBARIS);
    const isi = sebaris ? sebaris[1] : b;
    if (RACIK.test(isi)) {
      if (menunggu) {   // "m.f. pulv" lalu "dtd No. XV" di baris berikutnya
        menunggu = { ...menunggu, obat: bacaRacikan(menunggu.bahan, menunggu.perintah + ' ' + isi), perintah: menunggu.perintah + ' ' + isi, asli: menunggu.asli + ' ' + isi };
      } else {
        // Bahan yang terpisah baris kosong tidak ikut ke racikan; racikan yang
        // kurang bahan tidak boleh kelihatan lengkap.
        const ragu = lepas || blok.length < 2 ? 'bahannya mungkin kurang; periksa baris di atas m.f.' : '';
        menunggu = { obat: bacaRacikan(blok, isi), bahan: blok, perintah: isi, asli: isi, ragu };
        blok = [];
      }
    } else if (!sebaris && tertutup && (CATATAN_PAKAI.test(isi) || !punyaCiriObat(isi))) {
      tertutup.instructions = [tertutup.instructions, rapi(isi.replace(/^\(|\)$/g, ''))].filter(Boolean).join(', ');
      tertutup.tulisan_asli += ' / ' + isi;
      if (!CATATAN_PAKAI.test(isi)) meragukan(tertutup, 'baris "' + isi + '" dianggap aturan pakai');
    } else if (!jeda && blok.length && LANJUTAN.test(isi)) {
      blok[blok.length - 1] += ' ' + isi;
    } else {
      // Baris kosong memisahkan resep; yang di atasnya bukan bahan racikan ini.
      if (menunggu || (jeda && blok.length)) lepasBlok();
      blok.push(isi);
      tertutup = null;
    }
    jeda = false;
    if (sebaris) pasangSigna(sebaris[2] || sebaris[3]);
  }
  lepasBlok();

  const beda = [...new Set(nama.map(n => n.toLowerCase()))].length > 1;
  return {
    nama: nama.join(' / '), catatan: catatan.join(' | '), obat, biaya,
    peringatan: beda ? 'Ada lebih dari satu nama pasien di teks ini. Centang hanya obat milik pasien ini.' : '',
  };
}
