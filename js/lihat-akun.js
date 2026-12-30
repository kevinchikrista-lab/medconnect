// LIHAT TAMPILAN AKUN: owner melihat aplikasi seperti yang dilihat akun lain.
//
// Hanya melihat. Selama mode ini menyala, semua permintaan jaringan lewat satu
// gerbang di bawah: pembacaan dijalankan server dengan aturan akses akun yang
// dilihat (supabase-lihat-akun.sql, transaksi hanya-baca), selain itu ditolak.
// Tidak ada token akun lain yang dipakai; yang tersimpan tetap token owner.
import { CONFIG } from './config.js';

const KUNCI = 'medconnect_lihat';
const PESAN = 'Mode lihat: tidak ada yang diubah atau dikirim.';
const LABEL = { superadmin: 'Admin', manager: 'Manager', kasir: 'Admin (terbatas)', apoteker: 'Apoteker', pharmacy: 'Apotek', doctor: 'Dokter', patient: 'Pasien' };

function baca(k) { try { return JSON.parse(sessionStorage.getItem(k) || 'null'); } catch (e) { return null; } }

// Dibaca sekali saat halaman dimuat: masuk dan keluar mode ini selalu memuat ulang.
const pemilik = baca(KUNCI);
const dilihat = pemilik ? baca('medconnect_user') : null;
export function sedangMelihat() { return !!pemilik; }

// Hanya akun staf/pasien aktif yang punya login; tanpa login tidak ada tampilannya.
export function bisaDilihat(u) { return !!u && u.role !== 'owner' && u.is_active !== false && !!u.auth_id; }

function muatUlangKe(hash) {
  // replaceState, bukan location.hash: router tidak boleh sempat menggambar
  // halaman akun lain sebelum gerbangnya terpasang.
  history.replaceState(null, '', location.pathname + location.search + hash);
  location.reload();
}

export async function lihatSebagai(user, profil, rpc) {
  const r = await rpc('lihat_sebagai_baca', { p_akun: user.id, p_tabel: 'profiles', p_isi: { batas: 1 } });
  if (!Array.isArray(r)) {
    const belum = r && r.code === 'PGRST202';
    return { error: belum ? 'Fitur ini belum dipasang di server (supabase-lihat-akun.sql).' : (r && (r.message || r.error)) || 'Server tidak menjawab.' };
  }
  sessionStorage.setItem(KUNCI, JSON.stringify({ user: baca('medconnect_user'), profile: baca('medconnect_profile'), hash: location.hash }));
  sessionStorage.setItem('medconnect_user', JSON.stringify(user));
  sessionStorage.setItem('medconnect_profile', JSON.stringify(profil || null));
  muatUlangKe('#/');
  return { success: true };
}

export function berhentiMelihat() {
  sessionStorage.setItem('medconnect_user', JSON.stringify(pemilik.user));
  sessionStorage.setItem('medconnect_profile', JSON.stringify(pemilik.profile));
  sessionStorage.removeItem(KUNCI);
  muatUlangKe(pemilik.hash || '#/');
}

// Alamat PostgREST yang disusun js/supabase.js -> isi untuk lihat_sebagai_baca.
export function uraikanBaca(url) {
  const isi = { kolom: null, saring: [], sertakan: [] };
  const daftar = s => s.split(',').map(k => k.trim()).filter(Boolean);
  for (const [k, v] of url.searchParams) {
    if (k === 'select') {
      const sisa = v.replace(/(\w+)\(([^)]*)\)/g, (_, tabel, kolom) => {
        isi.sertakan.push({ tabel, kolom: kolom.trim() === '*' ? null : daftar(kolom) });
        return '';
      });
      if (!daftar(sisa).includes('*')) isi.kolom = daftar(sisa);
    } else if (k === 'order') isi.urut = v;
    else if (k === 'limit') isi.batas = Number(v);
    else { const t = v.indexOf('.'); isi.saring.push([k, v.slice(0, t), v.slice(t + 1)]); }
  }
  return isi;
}

function jawab(status, isi) {
  return new Response(JSON.stringify(isi), { status, headers: { 'Content-Type': 'application/json' } });
}

function pasangGerbang() {
  const asli = window.fetch.bind(window);
  const REST = CONFIG.SUPABASE_URL + '/rest/v1/';
  let terakhir = 0;
  // Diberitahukan hanya kalau orangnya baru menekan sesuatu; penyimpanan latar
  // yang ditolak tidak perlu memunculkan pesan terus-menerus.
  const beriTahu = () => {
    if ((navigator.userActivation && !navigator.userActivation.isActive) || Date.now() - terakhir < 3000) return;
    terakhir = Date.now();
    if (window.__showToast) window.__showToast('Hanya melihat', PESAN);
  };
  const tolak = () => { beriTahu(); return jawab(403, { message: PESAN, error: PESAN }); };

  window.fetch = async (masukan, opsi = {}) => {
    const url = new URL(typeof masukan === 'string' ? masukan : masukan.url || String(masukan), location.href);
    const metode = String(opsi.method || (masukan && masukan.method) || 'GET').toUpperCase();
    const membaca = metode === 'GET' || metode === 'HEAD';

    if (url.href.startsWith(REST)) {
      const nama = url.pathname.slice('/rest/v1/'.length);
      const lewat = (fn, isi) => asli(REST + 'rpc/' + fn, { ...opsi, method: 'POST', body: JSON.stringify({ p_akun: dilihat.id, ...isi }) });
      if (nama.startsWith('rpc/')) {
        const r = await lewat('lihat_sebagai_fungsi', { p_nama: nama.slice(4), p_args: JSON.parse(opsi.body || '{}') });
        if (r.ok) return r;
        const galat = await r.json().catch(() => ({}));
        return galat.code === '25006' ? tolak() : jawab(r.status, galat);
      }
      return membaca ? lewat('lihat_sebagai_baca', { p_tabel: nama, p_isi: uraikanBaca(url) }) : tolak();
    }
    if (url.origin === CONFIG.SUPABASE_URL) {
      const boleh = url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token'
        || url.pathname.startsWith('/storage/v1/object/') && (membaca || url.pathname.startsWith('/storage/v1/object/sign/'));
      return boleh ? asli(masukan, opsi) : tolak();
    }
    return membaca ? asli(masukan, opsi) : tolak();
  };

  // Cetakan ikut dimatikan: tanpa menyimpan, nomor surat dan resepnya tidak sah.
  const buka = window.open.bind(window), peringatan = window.alert.bind(window);
  let cetakDitolak = 0;
  window.open = (alamat, ...sisa) => {
    if (alamat) return buka(alamat, ...sisa);
    cetakDitolak = Date.now();
    if (window.__showToast) window.__showToast('Hanya melihat', 'Mencetak dimatikan di mode lihat.');
    return null;
  };
  // Halaman mengira jendelanya diblokir browser; pesan itu keliru di sini.
  window.alert = pesan => { if (Date.now() - cetakDitolak > 3000) peringatan(pesan); };

  // Simpanan perangkat milik akun owner tidak boleh tertimpa data akun lain, dan
  // tombol Keluar pada akun yang dilihat berarti kembali, bukan logout owner.
  const simpan = Storage.prototype.setItem, hapusSemua = Storage.prototype.clear;
  Storage.prototype.setItem = function (k, v) { if (this !== window.localStorage) simpan.call(this, k, v); };
  Storage.prototype.clear = function () { if (this === window.sessionStorage) berhentiMelihat(); else hapusSemua.call(this); };
}

function pasangPalang() {
  const profil = baca('medconnect_profile') || {};
  const el = document.createElement('div');
  el.id = '__palang_lihat';
  el.setAttribute('role', 'status');
  const teks = document.createElement('p');
  const nama = document.createElement('b');
  nama.textContent = profil.full_name || profil.name || dilihat.full_name || dilihat.email;
  teks.append('Tampilan ', nama, ' (' + (LABEL[dilihat.role] || dilihat.role) + '). Hanya melihat.');
  const tombol = document.createElement('button');
  tombol.type = 'button';
  tombol.textContent = 'Kembali ke akun saya';
  tombol.onclick = berhentiMelihat;
  el.append(teks, tombol);
  const gaya = document.createElement('style');
  gaya.textContent = `
    :root{--palang:calc(52px + env(safe-area-inset-bottom, 0px))}
    #__palang_lihat{position:fixed;left:0;right:0;bottom:0;z-index:10001;height:var(--palang);padding:0 14px env(safe-area-inset-bottom,0px);display:flex;align-items:center;justify-content:center;gap:14px;background:#7a4a00;color:#fff;font:500 13px/1.3 'Plus Jakarta Sans',Inter,system-ui,sans-serif}
    #__palang_lihat p{margin:0;min-width:0}
    #__palang_lihat button{flex:none;border:0;border-radius:9px;padding:9px 14px;background:#fff;color:#7a4a00;font:700 13px/1 inherit;font-family:inherit;cursor:pointer}
    body{padding-bottom:var(--palang)}
    #app .fixed.bottom-0,#app .fixed.inset-0,#app .fixed.inset-y-0{bottom:var(--palang)}
    #app .fixed.h-full,#app .fixed.h-screen{height:calc(100% - var(--palang))}`;
  document.head.appendChild(gaya);
  document.body.appendChild(el);
}

if (pemilik && dilihat) { pasangGerbang(); pasangPalang(); }
