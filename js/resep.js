import { teksUsia } from './usia.js';
import { store } from './store.js';
import { CONFIG } from './config.js';
import { barisRacik, tanpaJumlah } from './teks-resep.js';
import { hrefWaBisnis } from './wa.js';

// Kertas resep yang bisa dicetak (kop klinik + format R/ + SIP + QR verifikasi).
// Sama seperti SKD/sertifikat vaksin: nomor unik dicatat sebagai certificate
// bertipe 'resep' agar QR-nya bisa diverifikasi publik lewat /verify/<id>.

const ROMAN = ['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'];

function pad4(n) { return String(n).padStart(4, '0'); }

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// Sama seperti esc(), tapi setiap ENTER pada teks menjadi baris baru.
// HTML menggabungkan baris secara default, sehingga komposisi racikan yang
// diketik per-baris akan menyambung jadi satu paragraf panjang tanpa ini.
function escMultiline(s) {
  return esc(s).replace(/\r\n|\r|\n/g, '<br>');
}

function fmtDate(d) {
  if (!d) return '-';
  const dt = new Date(d);
  if (isNaN(dt)) return d;
  return dt.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
}

function calcAge(birth) {
  if (!birth) return null;
  const b = new Date(birth);
  if (isNaN(b)) return null;
  return Math.floor((Date.now() - b) / (365.25 * 24 * 60 * 60 * 1000));
}

// Jumlah obat pada resep ditulis dengan angka Romawi (konvensi kefarmasian):
// No. XV, bukan No. 15.
function toRoman(n) {
  const num = parseInt(n, 10);
  if (!num || num < 1 || num > 3999) return String(n == null ? '' : n);
  const map = [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']];
  let out = '', v = num;
  for (const [val, sym] of map) { while (v >= val) { out += sym; v -= val; } }
  return out;
}

// Satuan -> singkatan sediaan pada signatura (huruf besar, spt kaidah resep).
const UNIT_ABBR = {
  'tablet': 'TAB', 'strip': 'TAB', 'kapsul': 'CAPS', 'kapsul racikan': 'CAPS',
  'puyer': 'PULV', 'sachet': 'PULV', 'botol': 'CTH', 'sendok': 'CTH',
  'tube': 'UE', 'ampul': 'AMP',
};

// Bangun signatura gaya resep: "S 2 dd TAB I Sesudah makan (PC)".
// (frekuensi '2 x 1' + satuan Tablet + waktu apa adanya).
function signatura(item) {
  const freq = String(item.frequency || '').trim();
  const unit = UNIT_ABBR[String(item.unit || '').toLowerCase()] || '';
  let core = '';
  const m = freq.match(/^(\d+)\s*x\s*(\d+)$/i);
  if (m) {
    core = m[1] + ' dd' + (unit ? ' ' + unit : '') + ' ' + toRoman(m[2]);
  } else if (/prn/i.test(freq)) {
    core = 'prn' + (unit ? ' ' + unit + ' I' : '');
  } else {
    core = freq;
  }
  const tail = item.time || '';
  return ('S ' + core + (tail ? ' ' + tail : '')).replace(/\s+/g, ' ').trim();
}

// Aturan pakai yang ditulis bebas menggantikan "Sesuai petunjuk dokter".
function bagianSigna(i) {
  const bebas = i.frequency === 'Sesuai petunjuk dokter' && i.instructions;
  return (bebas ? ['S ' + i.instructions, i.time, i.duration] : [signatura(i), i.duration, i.instructions]).filter(Boolean);
}

// Resep sebagai teks untuk ditempel di WhatsApp. Bentuknya sama dengan yang
// dibaca Tempel Teks (js/teks-resep.js), jadi bisa ditempel balik.
export function teksResepWa({ nomor, pasien, umur, items, catatan, jasa, alamat, dokter }) {
  const obat = (items || []).filter(i => i.drug_name || i.compound_details).map(i => {
    const qty = i.quantity ? 'No. ' + toRoman(i.quantity) : '';
    let isi = [i.drug_name, i.dosage, i.unit, qty].filter(Boolean).join(' ');
    if (i.is_compound) {
      const k = komposisiCetak(i, qty);
      isi = (k.teks || i.drug_name) + (k.lengkap || !qty ? '' : '\n' + qty);
    }
    return 'R/ ' + isi + '\n' + bagianSigna(i).join(', ')
      + (i.is_compound && i.drug_name && i.drug_name !== 'Obat Racikan' && i.compound_details ? '\n(' + i.drug_name + ')' : '');
  });
  const kepala = [nomor ? '*E-Resep ' + nomor + '*' : '*Resep*', 'Nama: ' + (pasien || '-'), umur && 'Umur: ' + umur];
  const kaki = [Number(jasa) > 0 && 'Jasa dokter: Rp' + Number(jasa).toLocaleString('id-ID'), catatan && 'Catatan: ' + catatan, alamat && 'Dikirim ke: ' + alamat];
  return [kepala, obat.join('\n\n'), kaki, [dokter]]
    .map(b => (Array.isArray(b) ? b.filter(Boolean).join('\n') : b)).filter(Boolean).join('\n\n');
}

export async function salinTeks(teks) {
  try { await navigator.clipboard.writeText(teks); return true; } catch (e) { /* browser lama */ }
  const t = document.createElement('textarea');
  t.value = teks; t.style.cssText = 'position:fixed;opacity:0';
  document.body.appendChild(t); t.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { /* tidak didukung */ }
  t.remove();
  return ok;
}
export { hrefWaBisnis };
if (typeof window !== 'undefined') window.__resepWa = { teks: teksResepWa, salin: salinTeks, href: (teks) => hrefWaBisnis(teks) };

function doctorInitials(name) {
  if (!name) return 'DR';
  const cleaned = String(name).replace(/\b(dr|drg|dr\.|drg\.)\b/gi, '').replace(/\./g, '').trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map(w => w[0]).join('').toUpperCase() || 'DR';
}

// Susun ISI kertas resep dari data resep yang BERLAKU SAAT INI.
// Dipisah dari pembuatan nomor supaya bisa dipanggil ulang setiap kali dicetak
// — lihat ensureResepCert di bawah.
function buildResepDetails(rx, patient, doctor, items) {
  const issueDate = (rx.created_at || new Date().toISOString()).split('T')[0];

  // Berat badan diambil dari TTV kunjungan terkait — wajib pada resep anak.
  const linkedRecord = (store.data.medical_records || []).find(r => r.id === rx.record_id);
  const vs = (linkedRecord && linkedRecord.vital_signs) || {};

  return {
    rx_id: rx.id,
    rx_number: rx.rx_number || '',
    rx_target: rx.rx_target || 'apotek',
    no_rm: (patient && patient.rm_number) || '',
    tgl_lahir: (patient && patient.birth_date) || '',
    tgl_lahir_perkiraan: !!(patient && patient.birth_date_estimated),
    gender: (patient && patient.gender) || '',
    alamat: (patient && patient.address) || '',
    // Apotek luar (rx_target 'luar') cuma punya lembar ini -- tidak ada
    // akses ke dashboard apotek dalam yang sudah menampilkan kontak & jasa.
    // Tanpa kontak di sini, apotek luar tidak ada cara menghubungi pasien
    // kalau ada obat yang perlu dikonfirmasi/tidak tersedia.
    phone: (patient && patient.phone) || '',
    family_name: (patient && patient.family_name) || '',
    family_phone: (patient && patient.family_phone) || '',
    family_relation: (patient && patient.family_relation) || '',
    berat_badan: vs.bb || '',
    tinggi_badan: vs.tb || '',
    // Tempat praktik saat resep ditulis (Klinik / Home Care / Telemedicine) —
    // bagian dari Inscriptio, bisa berbeda tiap kunjungan.
    practice_place: (linkedRecord && linkedRecord.location) || '',
    doctor_id: (doctor && doctor.id) || (rx && rx.doctor_id) || '',
    doctor_name: (doctor && doctor.full_name) || '',
    // SIP yang tercetak mengikuti TEMPAT kop resep ini — SIP diterbitkan per
    // tempat praktik, jadi dokter yang praktik di dua tempat punya dua nomor.
    doctor_sip: store.doctorSipFor((doctor && doctor.id) || (rx && rx.doctor_id) || '', rx && rx.kop_location_id)
      || (doctor && doctor.sip_number) || '',
    // Kop resep ikut DOKTERNYA (lihat store.getKopFor), lalu dibekukan di sini
    // supaya cetak ulang bertahun kemudian tetap menghasilkan lembar yang sama
    // persis — walau kop dokternya sudah diubah sejak itu.
    kop: store.getKopFor((doctor && doctor.id) || (rx && rx.doctor_id) || '',
      (linkedRecord && linkedRecord.location) || '', rx && rx.kop_location_id),
    letter_date: issueDate,
    notes: rx.notes || '',
    service_fee_enabled: !!rx.service_fee_enabled,
    service_fee: rx.service_fee || 0,
    items: (items || []).map(i => ({
      drug_name: i.drug_name || '', dosage: i.dosage || '', quantity: i.quantity || '',
      unit: i.unit || '', frequency: i.frequency || '', time: i.time || '',
      duration: i.duration || '', instructions: i.instructions || '',
      is_compound: !!i.is_compound, compound_details: i.compound_details || '',
    })),
  };
}

// Satu resep = satu nomor surat seumur hidupnya. Mencetak ulang HARUS memakai
// nomor & QR yang sama supaya lembar yang sudah beredar tetap terverifikasi,
// dan supaya tidak ada nomor kembar untuk resep yang sama.
//
// TAPI isinya tidak boleh ikut membeku: dulu sertifikat yang sudah ada
// langsung dikembalikan apa adanya, sehingga resep yang diedit dokter tetap
// tercetak dengan obat yang lama. Sekarang isinya selalu disusun ulang dari
// data terkini, lalu disimpan balik ke sertifikat itu — nomornya tetap, isinya
// ikut. Halaman verifikasi QR pun jadi menampilkan isi yang sama dengan kertas.
async function ensureResepCert(rx, patient, doctor, items) {
  const details = buildResepDetails(rx, patient, doctor, items);
  const patientName = (patient && patient.full_name) || '';
  const doctorName = (doctor && doctor.full_name) || '';

  const existing = await store.getCertificateForPrescription(rx.id);
  if (existing) {
    const changed = JSON.stringify(existing.details || {}) !== JSON.stringify(details)
      || (existing.patient_name || '') !== patientName
      || (existing.doctor_name || '') !== doctorName;
    if (changed && !String(existing.id || '').startsWith('local-')) {
      try { await store.updateCertificate(existing.id, { details, patient_name: patientName, doctor_name: doctorName }); }
      catch (e) { /* gagal menyimpan pembaruan — kertasnya tetap dicetak dari data terkini */ }
    }
    return { ...existing, details, patient_name: patientName, doctor_name: doctorName };
  }

  const issueDate = details.letter_date;
  const year = new Date(issueDate).getFullYear();
  const monthRoman = ROMAN[new Date(issueDate).getMonth()] || 'I';
  const initials = doctorInitials(doctorName);

  let certNum;
  try {
    const seq = await store.getNextDocNumber('RSP', year);
    certNum = `${pad4(seq)}/${monthRoman}/RSP/${initials}/${String(year).slice(2)}`;
  } catch (e) {
    certNum = rx.rx_number || `0001/${monthRoman}/RSP/${initials}/${String(year).slice(2)}`;
  }

  const safePatientId = String(rx.patient_id || '').startsWith('id_') ? null : rx.patient_id;
  try {
    return await store.logCertificate({
      cert_number: certNum, cert_type: 'resep', perihal: 'RESEP',
      patient_id: safePatientId, patient_name: patientName,
      doctor_name: doctorName, details,
    });
  } catch (e) {
    return { id: 'local-' + Date.now(), cert_number: certNum, cert_type: 'resep', patient_name: patientName, doctor_name: doctorName, details, issued_at: new Date().toISOString() };
  }
}

// Perintah racik bila dokter tidak menuliskannya (foto, ketik manual, resep
// lama). Hanya untuk satuan yang bentuk racikannya pasti.
const PERINTAH_RACIK = { 'kapsul racikan': 'Mfla da in caps', 'kapsul': 'Mfla da in caps', 'puyer': 'Mfla pulv' };

// Komposisi racikan untuk dicetak, ditutup "Mfla da in caps No. XII". Jumlahnya
// selalu dari kolom Jumlah. `lengkap` = jumlah sudah tertulis di baris itu.
function komposisiCetak(i, qty) {
  const baris = String(i.compound_details || '').split(/\r\n|\r|\n/).map(b => b.trim()).filter(Boolean);
  if (!baris.length) return { teks: '', lengkap: false };
  let letak = baris.findIndex(barisRacik);
  if (letak === -1) {
    const perintah = PERINTAH_RACIK[String(i.unit || '').toLowerCase()];
    if (!perintah) return { teks: baris.join('\n'), lengkap: false };
    letak = baris.push(perintah) - 1;
  }
  if (qty) baris[letak] = tanpaJumlah(baris[letak]) + ' ' + qty;
  return { teks: baris.join('\n'), lengkap: !!qty };
}

// Bagian-bagian satu obat seperti ditulis di resep. Dipakai kertas cetak dan
// tampilan di layar, supaya keduanya tidak pernah berbeda. Teksnya belum di-escape.
function bagianResep(i, idx) {
  const qty = i.quantity ? 'No. ' + toRoman(i.quantity) : '';
  const signa = bagianSigna(i).join(' · ');
  if (i.is_compound) {
    // Pada racikan, yang ditulis sebagai isi resep adalah KOMPOSISInya.
    // Nama tampil ("Obat Batuk") hanya keterangan untuk pasien/apoteker.
    const { teks, lengkap } = komposisiCetak(i, qty);
    return { isi: teks || i.drug_name || ('Racikan ' + (idx + 1)), qty: lengkap ? '' : qty, signa, ket: i.drug_name || '' };
  }
  // Sediaan (TABLET/KAPSUL/...) ditulis setelah nama+dosis, sebelum "No. VI".
  return { isi: [i.drug_name, i.dosage, String(i.unit || '').toUpperCase()].filter(Boolean).join(' '), qty, signa, ket: '' };
}

function itemHtml(i, idx) {
  const r = bagianResep(i, idx);
  return `
      <div class="rx-item">
        <div class="rx-line"><span class="rx-mark">R/</span><span class="rx-name">${escMultiline(r.isi)}</span><span class="rx-qty">${r.qty}</span></div>
        <div class="rx-sig">${esc(r.signa)}</div>
        ${r.ket ? `<div class="rx-sub">Ket: ${esc(r.ket)}</div>` : ''}
      </div>`;
}

// Bentuk resep yang sama untuk Terapi Farmakologis di layar.
export function resepTulis(items) {
  return `<div data-resep-tulis class="divide-y divide-dashed divide-gray-200">${(items || []).map((i, idx) => {
    const r = bagianResep(i, idx);
    return `<div class="py-2 text-sm">
        <div class="flex items-baseline gap-2"><span class="w-6 shrink-0 font-extrabold text-teal-700">R/</span><span class="flex-1 min-w-0 break-words font-semibold text-gray-800 leading-relaxed">${escMultiline(r.isi)}</span><span class="shrink-0 whitespace-nowrap font-semibold text-gray-800">${esc(r.qty)}</span></div>
        <p class="ml-8 mt-0.5 italic text-gray-700 break-words">${esc(r.signa)}</p>
        ${r.ket && r.ket !== 'Obat Racikan' ? `<p class="ml-8 mt-0.5 text-xs text-gray-500 break-words">Ket: ${esc(r.ket)}</p>` : ''}
      </div>`;
  }).join('')}</div>`;
}
if (typeof window !== 'undefined') window.__resepTulis = resepTulis;

function writeResep(w, cert) {
  if (!w) return;
  const d = cert.details || {};
  const origin = window.location.origin;
  const verifyUrl = `${origin}/#/verify/${cert.id}`;
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&margin=4&data=${encodeURIComponent(verifyUrl)}`;
  const age = calcAge(d.tgl_lahir);
  const isLuar = (d.rx_target || 'apotek') === 'luar';
  const items = d.items || [];
  // Kontak pasien/wali dan jasa dokter -- apotek LUAR cuma punya lembar ini
  // untuk menghubungi pasien atau memastikan jasanya (lihat komentar di
  // buildResepDetails). Jasa SELALU dicetak walau Rp 0, dengan alasan yang
  // sama seperti di dashboard apotek: nol yang tidak dicetak terbaca seperti
  // datanya belum ada, bukan seperti kepastian tidak ada jasa.
  const kontakBagian = [];
  if (d.phone) kontakBagian.push('HP: ' + esc(d.phone));
  if (d.family_phone || d.family_name) {
    kontakBagian.push('Wali' + (d.family_relation ? ' (' + esc(d.family_relation) + ')' : '') + ': '
      + esc(d.family_name || '-') + (d.family_phone ? ' - ' + esc(d.family_phone) : ''));
  }
  const kontakTxt = kontakBagian.length ? kontakBagian.join(' &nbsp;|&nbsp; ') : '-';
  const jasaAda = !!d.service_fee_enabled && (d.service_fee || 0) > 0;
  const jasaTxt = 'Rp ' + (jasaAda ? (d.service_fee || 0) : 0).toLocaleString('id-ID') + (jasaAda ? ' (mohon ditarik dari pasien)' : '');
  // Kop surat mengikuti tempat praktik resep ini. Kalau tempatnya terdaftar di
  // master Lokasi Praktik DAN alamatnya diisi, alamat itu yang dicetak; kalau
  // tidak (mis. Home Care / Telemedicine yang alamatnya kosong), jatuh kembali
  // ke alamat & kontak klinik utama.
  // Kop yang dibekukan saat resep diterbitkan. Resep lama (terbit sebelum kop
  // per dokter ada) tidak punya d.kop, jadi disusun ulang di sini dari data
  // yang berlaku sekarang — hasilnya sama dengan perilaku lama.
  const kop = d.kop && d.kop.name
    ? d.kop
    : store.getKopFor(d.doctor_id || '', d.practice_place || '');
  const kopAddr = kop.address || CONFIG.CLINIC_ADDRESS || '';
  const kopPhone = kop.phone || CONFIG.CLINIC_WHATSAPP_DISPLAY || '';
  // Logo boleh berupa URL penuh (logo apotek mitra) atau path lokal.
  const kopLogo = /^https?:\/\//i.test(kop.logo || '') ? kop.logo : (kop.logo ? `${origin}/${String(kop.logo).replace(/^\//, '')}` : '');

  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Resep - ${esc(cert.patient_name)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
  <style>
  :root{ --ink:#111827; --muted:#6b7280; --rule:#d1d5db; --accent:#1c3980; }
  *{margin:0;padding:0;box-sizing:border-box}
  /* --s = faktor skala; semua ukuran ikut mengecil saat kertas lebih kecil. */
  body{font-family:'Inter',sans-serif;background:#e5e7eb;padding:84px 16px 28px;display:flex;flex-direction:column;align-items:center;color:var(--ink);--s:1;--pw:210mm;--ph:297mm;--pad:16mm 18mm}
  body[data-size="a5"]{--s:.78;--pw:148mm;--ph:210mm;--pad:9mm 11mm}
  /* Blanko resep klasik: sempit & tinggi, dipotong dari sisi panjang kertas.
       1/3 A4 = 297/3 = 99mm  x 210mm
       1/3 F4 = 330/3 = 110mm x 215mm   (F4/Folio Indonesia = 215 x 330mm)
     F4 lebih lebar ~11mm, jadi skalanya boleh sedikit lebih besar.
     Keduanya memakai penataan sempit yang sama lewat atribut data-narrow:
     kop & blok tanda tangan ditumpuk vertikal agar tidak berdesakan. */
  body[data-size="a4-3"]{--s:.55;--pw:99mm;--ph:210mm;--pad:6mm 6mm}
  body[data-size="f4-3"]{--s:.60;--pw:110mm;--ph:215mm;--pad:6mm 7mm}
  /* Logo tetap di kiri (tidak ditumpuk) supaya nama klinik dapat ruang lebar
     dan bisa dicetak lebih besar. */
  body[data-narrow] .kop{gap:calc(10px*var(--s))}
  body[data-narrow] .kop img{height:calc(15mm*var(--s))}
  body[data-narrow] .kop-name{font-size:calc(30px*var(--s));line-height:1.1}
  body[data-narrow] .kop-sub{font-size:calc(13px*var(--s))}
  body[data-narrow] .doc-line{flex-direction:column;align-items:flex-start;gap:1px}
  body[data-narrow] .ident td.k{width:auto;padding-right:calc(4px*var(--s))}
  body[data-narrow] .sign-row{flex-direction:column;align-items:stretch;gap:calc(12px*var(--s))}
  body[data-narrow] .verify{max-width:none;justify-content:center}
  body[data-narrow] .sign{min-width:0}
  .page{width:var(--pw);min-height:var(--ph);background:white;padding:var(--pad);box-shadow:0 8px 28px rgba(0,0,0,.14);display:flex;flex-direction:column;position:relative}
  .kop{display:flex;align-items:center;gap:calc(16px*var(--s));border-bottom:3px double var(--accent);padding-bottom:calc(12px*var(--s))}
  .kop img{height:calc(20mm*var(--s));width:auto;object-fit:contain}
  .kop-text{flex:1;text-align:center}
  .kop-name{font-size:calc(19px*var(--s));font-weight:800;color:var(--accent);letter-spacing:.02em;line-height:1.15}
  .kop-sub{font-size:calc(11px*var(--s));font-weight:600;color:var(--muted);margin-top:1px}
  .kop-addr{font-size:calc(10.5px*var(--s));color:#4b5563;margin-top:calc(5px*var(--s));line-height:1.45}
  .doc-line{display:flex;justify-content:space-between;align-items:baseline;margin-top:calc(10px*var(--s));font-size:calc(12px*var(--s))}
  .doc-line b{font-size:calc(13px*var(--s))}
  .badge-luar{display:inline-block;margin-top:calc(8px*var(--s));padding:calc(5px*var(--s)) calc(12px*var(--s));border-radius:6px;background:#fff7ed;border:1px solid #fdba74;color:#9a3412;font-size:calc(11px*var(--s));font-weight:700}
  .ident{margin:calc(12px*var(--s)) 0 calc(8px*var(--s));border:1px solid var(--rule);border-radius:8px;padding:calc(9px*var(--s)) calc(12px*var(--s));background:#f9fafb}
  .ident table{border-collapse:collapse;width:100%}
  .ident td{font-size:calc(12.5px*var(--s));padding:calc(2px*var(--s)) 0;vertical-align:top}
  .ident td.k{width:calc(30mm*var(--s));color:#374151}
  .ident td.s{width:calc(5mm*var(--s))}
  .ident td.v{font-weight:600}
  .rx-list{flex:1;display:flex;flex-direction:column}
  /* Sisa ruang kosong di bawah obat terakhir dicoret menyilang — praktik baku
     pada kertas resep supaya tidak ada yang bisa menambahkan obat setelah
     dokter menandatangani. Ikut mengempis sendiri saat obatnya banyak. */
  /* Coretan penutupnya digambar sebagai GARIS SVG, bukan background gradient.
     Versi sebelumnya memakai dua linear-gradient, dan itu berarti coretannya
     adalah gambar LATAR — peramban tidak mencetak latar kecuali kotak
     "Background graphics" dicentang di dialog cetak, dan kotak itu mati secara
     bawaan. Akibatnya coretannya terlihat di layar lalu hilang begitu ditekan
     Ctrl+P: resep tercetak tanpa penutup, persis keadaan yang coretan itu ada
     untuk mencegahnya. Goresan SVG adalah isi halaman, bukan latar, jadi ia
     selalu ikut tercetak. */
  .rx-end{flex:1;min-height:0;margin:calc(2px*var(--s)) 0 0 calc(6mm*var(--s))}
  .rx-end svg{display:block;width:100%;height:100%}
  .rx-end line{stroke:var(--rule);stroke-width:1;vector-effect:non-scaling-stroke}
  .rx-end-label{display:flex;align-items:center;gap:calc(8px*var(--s));margin-top:calc(5px*var(--s));
    font-size:calc(9px*var(--s));font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
  /* border, bukan background: garis tipis berlatar juga ikut hilang saat cetak. */
  .rx-end-label::before,.rx-end-label::after{content:'';flex:1;height:0;border-top:1px solid var(--rule)}
  .tips{margin-top:calc(10px*var(--s));padding:calc(6px*var(--s)) calc(9px*var(--s));border-radius:5px;
    background:#f8fafc;border:1px solid var(--rule);font-size:calc(9.5px*var(--s));color:#4b5563;line-height:1.5}
  .tips b{color:var(--ink)}
  .rx-item{margin:0 0 calc(11px*var(--s)) calc(6mm*var(--s));padding-bottom:calc(7px*var(--s));border-bottom:1px dashed #e5e7eb}
  .rx-line{display:flex;align-items:baseline;gap:calc(8px*var(--s))}
  .rx-mark{font-weight:800;color:var(--accent);font-size:calc(15px*var(--s));min-width:calc(22px*var(--s))}
  .rx-name{font-weight:700;font-size:calc(14px*var(--s));flex:1}
  .rx-qty{font-size:calc(13px*var(--s));font-weight:600;white-space:nowrap}
  .rx-sub{font-size:calc(11.5px*var(--s));color:#4b5563;margin:3px 0 0 calc(30px*var(--s));line-height:1.45}
  .rx-sig{font-size:calc(12.5px*var(--s));font-style:italic;color:#374151;margin:3px 0 0 calc(30px*var(--s))}
  .notes{margin-top:calc(6px*var(--s));padding:calc(7px*var(--s)) calc(10px*var(--s));border-radius:6px;background:#fffbeb;border:1px solid #fde68a;font-size:calc(11.5px*var(--s));color:#92400e}
  .sign-row{display:flex;justify-content:space-between;align-items:flex-end;margin-top:calc(16px*var(--s));gap:calc(20px*var(--s))}
  .verify{display:flex;align-items:center;gap:calc(10px*var(--s));max-width:78mm}
  .verify img{width:calc(70px*var(--s));height:calc(70px*var(--s));border:1px solid var(--rule);border-radius:6px;padding:calc(4px*var(--s));background:white}
  .verify-t{font-size:calc(9.5px*var(--s));color:var(--muted);line-height:1.45}
  .verify-t b{color:var(--ink);font-size:calc(10.5px*var(--s))}
  .sign{text-align:center;min-width:calc(60mm*var(--s))}
  .sign .place{font-size:calc(12.5px*var(--s));margin-bottom:2px}
  .sign .name{font-size:calc(14px*var(--s));font-weight:800;text-decoration:underline;text-underline-offset:3px}
  .sign .sip{font-size:calc(11px*var(--s));color:#374151;margin-top:2px}
  .foot{margin-top:calc(10px*var(--s));padding-top:calc(7px*var(--s));border-top:1px solid var(--rule);font-size:calc(9.5px*var(--s));color:var(--muted);text-align:center;line-height:1.45}
  /* Toolbar menempel di atas layar supaya langsung terlihat tanpa scroll
     (halaman A4 tingginya ~1100px, kalau toolbar di bawah pasti terlewat). */
  .bar{position:fixed;top:0;left:0;right:0;z-index:50;display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:center;font-family:Inter,sans-serif;background:#f8fafc;border-bottom:1px solid #cbd5e1;padding:12px;box-shadow:0 2px 10px rgba(0,0,0,.08)}
  .bar span{font-size:12px;color:#4b5563;font-weight:600;margin-right:2px}
  .bar button{background:white;color:#374151;border:1px solid #cbd5e1;padding:8px 14px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;font-family:Inter,sans-serif}
  .bar button.active{background:var(--accent);color:white;border-color:var(--accent)}
  .bar button.print{background:var(--accent);color:white;border-color:var(--accent);padding:8px 24px}
  /* Panel bertinta (identitas, tips, catatan, badge) memang berlatar. Keduanya
     sudah punya garis tepi sehingga tetap terbaca walau latarnya tidak ikut
     tercetak, tapi bila perambannya mengizinkan, warnanya dipertahankan. */
  @media print{
    body{background:white;padding:0} .page{box-shadow:none} .no-print{display:none!important}
    .ident,.tips,.notes,.badge-luar{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  }
  </style>
  <style id="pagesize">@page{size:210mm 297mm;margin:0}</style>
  </head><body>
  <div class="bar no-print">
    <span>Ukuran kertas:</span>
    <button type="button" data-sz="a4">A4</button>
    <button type="button" data-sz="a5">A5</button>
    <button type="button" data-sz="a4-3">&#8531; A4 (99&times;210mm)</button>
    <button type="button" data-sz="f4-3">&#8531; F4 (110&times;215mm)</button>
    <button type="button" class="print" onclick="window.print()">Cetak / PDF</button>
  </div>
  <div class="page">
    <div class="kop">
      ${kopLogo ? `<img src="${esc(kopLogo)}" alt="${esc(kop.name)}">` : ''}
      <div class="kop-text">
        <div class="kop-name">${esc(kop.name)}</div>
        ${kop.sub ? `<div class="kop-sub">${esc(kop.sub)}</div>` : ''}
        <div class="kop-addr">${esc(kopAddr)}<br>No. HP / WA : ${esc(kopPhone)}${kop.email ? ' &nbsp;|&nbsp; email: ' + esc(kop.email) : ''}</div>
      </div>
    </div>

    <div class="doc-line">
      <span>No. Resep : <b>${esc(cert.cert_number)}</b>${d.rx_number ? ' <span style="color:#6b7280">(' + esc(d.rx_number) + ')</span>' : ''}</span>
      <span>Pontianak, ${fmtDate(d.letter_date)}</span>
    </div>
    ${d.practice_place ? `<div class="doc-line" style="margin-top:2px"><span style="color:#6b7280">Tempat Praktik : <b style="color:#111827">${esc(d.practice_place)}</b></span><span></span></div>` : ''}
    ${isLuar ? '<div class="badge-luar">RESEP LUAR &mdash; dapat ditebus di apotek pilihan pasien</div>' : ''}

    <div class="ident"><table>
      <tr><td class="k">Nama Pasien</td><td class="s">:</td><td class="v">${esc(cert.patient_name).toUpperCase()}</td></tr>
      <tr><td class="k">No. RM</td><td class="s">:</td><td class="v">${esc(d.no_rm || '-')}</td></tr>
      <tr><td class="k">Tgl. Lahir / Umur</td><td class="s">:</td><td class="v">${d.tgl_lahir_perkiraan && d.tgl_lahir ? '&plusmn; ' + teksUsia(d.tgl_lahir) + ' (perkiraan)' : (d.tgl_lahir ? fmtDate(d.tgl_lahir) : '-') + (age !== null ? ' (' + age + ' tahun)' : '')}</td></tr>
      <tr><td class="k">Jenis Kelamin</td><td class="s">:</td><td class="v">${esc(d.gender || '-')}</td></tr>
      <tr><td class="k">Berat Badan</td><td class="s">:</td><td class="v">${d.berat_badan ? esc(d.berat_badan) + ' kg' : '-'}${d.tinggi_badan ? ' &nbsp;|&nbsp; TB: ' + esc(d.tinggi_badan) + ' cm' : ''}</td></tr>
      <tr><td class="k">Alamat</td><td class="s">:</td><td class="v">${esc(d.alamat || '-')}</td></tr>
      <tr><td class="k">Kontak</td><td class="s">:</td><td class="v">${kontakTxt}</td></tr>
      <tr><td class="k">Jasa Dokter</td><td class="s">:</td><td class="v">${jasaTxt}</td></tr>
    </table></div>

    <div class="rx-list">
      ${items.length ? items.map(itemHtml).join('') : '<p style="margin-left:6mm;color:#6b7280;font-size:13px">(tidak ada item obat)</p>'}
      ${d.notes ? `<div class="notes"><b>Catatan:</b> ${escMultiline(d.notes)}</div>` : ''}
      <div class="rx-end"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><line x1="0" y1="0" x2="100" y2="100"></line><line x1="100" y1="0" x2="0" y2="100"></line></svg></div>
      <div class="rx-end-label">Akhir resep</div>
    </div>

    <div class="tips"><b>Untuk pasien:</b> minum obat sesuai aturan pakai di atas. Antibiotik harus dihabiskan meski keluhan sudah membaik. Simpan di tempat sejuk &amp; kering, jauh dari jangkauan anak. Hubungi klinik bila timbul keluhan setelah minum obat.</div>

    <div class="sign-row">
      <div class="verify">
        <img src="${qrUrl}" alt="QR Verifikasi">
        <div class="verify-t"><b>Verifikasi Keaslian</b><br>Pindai QR untuk memverifikasi keabsahan resep ini secara online melalui MedConnect.</div>
      </div>
      <div class="sign">
        <div class="place">Dokter Penulis Resep,</div>
        <div class="name">${esc(cert.doctor_name || d.doctor_name || '-').toUpperCase()}</div>
        <div class="sip">SIP: ${esc(d.doctor_sip || '-')}</div>
        <div class="sip" style="font-style:italic;color:#9ca3af;margin-top:3px">Sah tanpa tanda tangan basah &mdash; diverifikasi via QR</div>
      </div>
    </div>

    <div class="foot">Dokumen ini diterbitkan secara digital oleh Klinik Prima melalui platform myprima.id &middot; No. ${esc(cert.cert_number)}</div>
  </div>
  <script>
    (function(){
      var SIZES = { 'a4':'210mm 297mm', 'a5':'148mm 210mm', 'a4-3':'99mm 210mm', 'f4-3':'110mm 215mm' };
      var NARROW = { 'a4-3':1, 'f4-3':1 };
      function apply(sz){
        if (!SIZES[sz]) sz = 'f4-3';
        document.body.setAttribute('data-size', sz);
        // Penataan sempit dipakai bersama oleh kedua blanko 1/3.
        if (NARROW[sz]) document.body.setAttribute('data-narrow', '1');
        else document.body.removeAttribute('data-narrow');
        document.getElementById('pagesize').textContent = '@page{size:' + SIZES[sz] + ';margin:0}';
        var btns = document.querySelectorAll('.bar button[data-sz]');
        for (var i=0;i<btns.length;i++) btns[i].className = (btns[i].getAttribute('data-sz')===sz ? 'active' : '');
        try { localStorage.setItem('medconnect_resep_size', sz); } catch(e){}
      }
      var btns = document.querySelectorAll('.bar button[data-sz]');
      for (var i=0;i<btns.length;i++) (function(b){ b.onclick = function(){ apply(b.getAttribute('data-sz')); }; })(btns[i]);
      // Blanko F4 1/3 dipakai sehari-hari di klinik, jadi itu bawaannya.
      var saved = 'f4-3';
      try { saved = localStorage.getItem('medconnect_resep_size') || 'f4-3'; } catch(e){}
      apply(saved);
    })();
  </script>
  </body></html>`;

  w.document.open();
  w.document.write(html);
  w.document.close();
}

const LOADING_DOC = '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Menyiapkan resep...</title></head><body style="font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;color:#1c3980">Menyiapkan kertas resep...</body></html>';

// Print a prescription as a proper prescription sheet. The window is opened
// synchronously (before any await) so popup blockers allow it.
export async function printResepById(rxId) {
  const w = window.open('', '_blank');
  if (w) w.document.write(LOADING_DOC);
  const rx = (store.data.prescriptions || []).find(r => r.id === rxId);
  if (!rx) { if (w) w.close(); alert('Resep tidak ditemukan.'); return; }
  const patient = store.getPatient(rx.patient_id);
  const doctor = store.getDoctor(rx.doctor_id);
  const items = store.getPrescriptionItems(rx.id);
  const cert = await ensureResepCert(rx, patient, doctor, items);
  if (!cert) { if (w) w.close(); alert('Gagal menyiapkan kertas resep.'); return; }

  // Nomor & QR sengaja dipakai ulang, TAPI identitas pasien selalu diambil
  // ulang dari data terkini saat mencetak. Tanpa ini, resep yang sertifikatnya
  // dibuat sebelum alamat/tgl lahir/BB terisi akan selamanya mencetak "-".
  const linked = (store.data.medical_records || []).find(r => r.id === rx.record_id);
  const vs = (linked && linked.vital_signs) || {};
  const fresh = {
    no_rm: (patient && patient.rm_number) || '',
    tgl_lahir: (patient && patient.birth_date) || '',
    tgl_lahir_perkiraan: !!(patient && patient.birth_date_estimated),
    gender: (patient && patient.gender) || '',
    alamat: (patient && patient.address) || '',
    phone: (patient && patient.phone) || '',
    family_name: (patient && patient.family_name) || '',
    family_phone: (patient && patient.family_phone) || '',
    family_relation: (patient && patient.family_relation) || '',
    berat_badan: vs.bb || '',
    tinggi_badan: vs.tb || '',
    practice_place: (linked && linked.location) || '',
    doctor_id: (doctor && doctor.id) || (rx && rx.doctor_id) || '',
    doctor_name: (doctor && doctor.full_name) || '',
    doctor_sip: store.doctorSipFor((doctor && doctor.id) || (rx && rx.doctor_id) || '', rx && rx.kop_location_id)
      || (doctor && doctor.sip_number) || '',
    kop: store.getKopFor((doctor && doctor.id) || (rx && rx.doctor_id) || '',
      (linked && linked.location) || '', rx && rx.kop_location_id),
    rx_target: rx.rx_target || 'apotek',
    notes: rx.notes || '',
  };
  const merged = Object.assign({}, cert.details || {});
  // Hanya timpa bila data terkini benar-benar ada, supaya tidak menghapus
  // data lama yang mungkin sudah benar.
  Object.keys(fresh).forEach(k => { if (fresh[k]) merged[k] = fresh[k]; });
  // Tandanya mengikuti tanggalnya: begitu tanggal asli diisi, tanda lama gugur.
  if (fresh.tgl_lahir) merged.tgl_lahir_perkiraan = fresh.tgl_lahir_perkiraan;
  writeResep(w, Object.assign({}, cert, {
    details: merged,
    patient_name: (patient && patient.full_name) || cert.patient_name,
    doctor_name: (doctor && doctor.full_name) || cert.doctor_name,
  }));
}
