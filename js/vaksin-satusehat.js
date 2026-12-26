// Mengenali produk vaksin dari nama yang diketik, untuk SATUSEHAT: kode CVX
// (jenis vaksin) dan kelompok vaksin KFA. Salinan logika yang sama ada di
// supabase/functions/satusehat-kirim; server yang menentukan isi kiriman.
const KELOMPOK = { hepb: ['VG45', 'HepB'], flu: ['VG88', 'FLU'], hpv: ['VG137', 'HPV'], var: ['VG21', 'VARICELLA'] };

export function produkVaksin(v, lahir) {
  const s = `${v.vaccine_name || ''} ${v.vaccine_brand || ''}`.toLowerCase();
  const p = (label, cari, cvx, cvxNama, jenis, duga = '') => ({ label, cari, cvx, cvxNama, grup: KELOMPOK[jenis][0], grupNama: KELOMPOK[jenis][1], duga });
  if (/twinrix|a\s*&\s*b/.test(s)) return null; // gabungan A+B: kodenya belum dipastikan
  if (/nusagard/.test(s)) return p('NusaGard', 'NusaGard', '62', 'HPV, quadrivalent', 'hpv');
  if (/cervarix/.test(s)) return p('Cervarix', 'Cervarix', '118', 'HPV, bivalent', 'hpv');
  if (/gardasil|hpv/.test(s)) {
    if (/gardasil[\s-]*9|hpv[\s-]*9/.test(s)) return p('Gardasil 9', 'Gardasil', '165', 'HPV9', 'hpv');
    return /gardasil/.test(s) ? p('Gardasil', 'Gardasil', '62', 'HPV, quadrivalent', 'hpv') : null;
  }
  if (/vaxigri|fluarix|influvac|flubio|influenza/.test(s)) {
    const merek = (/vaxigri/.test(s) && 'Vaxigrip') || (/fluarix/.test(s) && 'Fluarix') || (/influvac/.test(s) && 'Influvac') || (/flubio/.test(s) && 'Flubio');
    if (!merek) return null;
    if (/tetra|quad/.test(s)) return p(`${merek} Tetra`, merek, '150', 'Influenza, split virus, quadrivalent, injectable, preservative free', 'flu');
    if (/triv|tiv/.test(s)) return p(`${merek} Trivalent`, merek, '140', 'Influenza, split virus, trivalent, injectable, preservative free', 'flu');
    return null;
  }
  if (/varivax|varicella|varisela/.test(s)) return p('Varivax', 'Varivax', '21', 'varicella', 'var');
  if (/engerix|vecon|hep[a-z]*\s*-?\s*b\b/.test(s)) {
    const merek = /vecon/.test(s) ? 'Vecon' : /engerix/.test(s) ? 'Engerix' : '';
    if (!merek) return null;
    let dewasa = /(?<!\d)20(?!\d)|adult|dewasa/.test(s) ? true : /(?<!\d)10(?!\d)|anak|pedia/.test(s) ? false : null;
    let duga = '';
    if (dewasa === null) {
      const umur = lahir ? (new Date(v.date_given) - new Date(lahir)) / (365.25 * 86400000) : NaN;
      if (!(umur >= 0)) return null;
      dewasa = umur >= 20;
      duga = `Kekuatan ${merek} tidak tertulis, dianggap dosis ${dewasa ? 'dewasa' : 'anak'} menurut umur.`;
    }
    const label = merek === 'Vecon' ? `Vecon ${dewasa ? 'Adult' : 'Anak'}` : `Engerix-B ${dewasa ? 20 : 10}`;
    return p(label, merek, dewasa ? '43' : '08', dewasa ? 'Hep B, adult' : 'Hep B, adolescent or pediatric', 'hepb', duga);
  }
  return null;
}

export const kunciKfaVaksin = (p) => `vaksin ${p.label}`.toLowerCase();
export const kunciBatch = (p, batch) => `${p.label}|${String(batch || '').replace(/\s+/g, '').toLowerCase()}`;
