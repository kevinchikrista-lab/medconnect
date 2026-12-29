// Memastikan aplikasi yang terbuka memakai versi terbaru. PWA di HP bisa
// berhari-hari hanya "tertidur" di latar tanpa pernah dimuat ulang, jadi setiap
// kali dibuka lagi kita tanya server apakah berkasnya sudah berganti.
import { sebelumPergi } from './jaga-draf.js';

const JEDA_CEK = 60 * 1000;
const LAMA_DI_LATAR = 30 * 1000;
// Server-server GitHub Pages mencatat waktu tayang yang berselisih beberapa
// detik untuk versi yang sama.
const TOLERANSI = 60 * 1000;
const KUNCI = 'medconnect_versi_dimuat';

export function adaVersiBaru(terpasang, diServer) {
  return Number.isFinite(terpasang) && Number.isFinite(diServer) && diServer - terpasang > TOLERANSI;
}

let disentuh = false;
let mulaiSembunyi = 0;
let cekTerakhir = 0;

// Muat ulang sendiri hanya bila tidak ada yang bisa hilang: halaman belum
// disentuh sejak dibuka dan tidak punya isian (termasuk foto dan rekaman suara).
function amanDimuatUlang() {
  return !disentuh && !document.querySelector('#app textarea, #app input[type=file]');
}

function tawarkan(muat) {
  if (document.getElementById('__versi_baru')) return;
  const el = document.createElement('div');
  el.id = '__versi_baru';
  el.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom, 0px));z-index:9998;max-width:440px;margin:0 auto;background:#fff;border:1px solid #cbd5e1;border-radius:14px;box-shadow:0 8px 24px rgba(0,0,0,.18);padding:12px 14px;display:flex;align-items:center;gap:10px;font-family:Inter,system-ui,sans-serif';
  el.innerHTML = '<div style="flex:1;font-size:13px;color:#111827;line-height:1.4"><b>Versi baru tersedia.</b><br>Simpan dulu isian Anda, lalu muat ulang.</div>'
    + '<button type="button" data-nanti style="padding:10px 8px;border:0;background:none;color:#4b5563;font-size:13px">Nanti</button>'
    + '<button type="button" data-muat style="padding:10px 14px;border:0;border-radius:9px;background:#2b7ee0;color:#fff;font-size:13px;font-weight:700">Muat Ulang</button>';
  el.querySelector('[data-nanti]').onclick = () => el.remove();
  el.querySelector('[data-muat]').onclick = () => sebelumPergi(muat, { muat: true });
  document.body.appendChild(el);
}

async function cek(bolehOtomatis) {
  if (Date.now() - cekTerakhir < JEDA_CEK) return;
  cekTerakhir = Date.now();
  let diServer;
  try {
    const r = await fetch('index.html', { method: 'HEAD', cache: 'no-store' });
    if (!r.ok) return;
    diServer = Date.parse(r.headers.get('last-modified'));
  } catch { return; } // sedang luring
  if (!adaVersiBaru(Date.parse(document.lastModified), diServer)) return;
  let pernah = false;
  try { pernah = sessionStorage.getItem(KUNCI) === String(diServer); } catch {}
  const muat = () => {
    try { sessionStorage.setItem(KUNCI, String(diServer)); } catch {}
    window.location.reload();
  };
  // Sudah dimuat ulang untuk versi ini tetapi masih lama: jangan berputar-putar.
  if (pernah) return;
  if (bolehOtomatis && amanDimuatUlang()) muat(); else tawarkan(muat);
}

export function pantauPembaruan() {
  const sentuh = (e) => { if (e.target.closest && e.target.closest('#app')) disentuh = true; };
  document.addEventListener('input', sentuh, true);
  document.addEventListener('click', sentuh, true);
  window.addEventListener('hashchange', () => { disentuh = false; cek(false); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { mulaiSembunyi = Date.now(); return; }
    cek(Date.now() - mulaiSembunyi >= LAMA_DI_LATAR);
  });
  cek(true);
}
