// Pembaruan aplikasi: kapan versi di server dianggap lebih baru, dan berkas
// aplikasi selalu ditanyakan ulang ke server oleh service worker.
import fs from 'fs';
import vm from 'vm';
import { adaVersiBaru } from '../../js/pembaruan.js';

let gagal = 0;
const ok = (nama, benar) => { console.log((benar ? '✅ ' : '❌ ') + nama); if (!benar) gagal++; };

const t = Date.parse('Wed, 23 Dec 2026 09:28:58 GMT');
ok('versi yang tayang 10 menit kemudian: baru', adaVersiBaru(t, t + 600000));
ok('selisih beberapa detik antar server: bukan versi baru', !adaVersiBaru(t, t + 2000));
ok('server lebih lama atau tidak memberi waktu: bukan versi baru', !adaVersiBaru(t, t - 600000) && !adaVersiBaru(t, NaN));

const akar = new URL('../../', import.meta.url);
const pendengar = {}; const diambil = []; const jawaban = [];
const kotak = { URL, Promise, Response, Headers, console,
  self: { location: { origin: 'https://myprima.id' }, addEventListener: (n, f) => { pendengar[n] = f; }, skipWaiting() {}, clients: { claim() {} } },
  caches: { open: async () => ({ put() {}, addAll: async () => {} }), match: async () => undefined, keys: async () => [] },
  fetch: async (r, o) => { diambil.push([r.url, o && o.cache]); return new Response('x', { headers: { 'Cache-Control': 'max-age=600' } }); } };
vm.runInNewContext(fs.readFileSync(new URL('sw.js', akar), 'utf8'), kotak);
const minta = (url, destination = 'script', mode = 'cors') => pendengar.fetch({ request: { url, destination, mode, method: 'GET' }, respondWith(j) { jawaban.push(j); } });
minta('https://myprima.id/js/pages/doctor.js'); minta('https://myprima.id/', 'document', 'navigate'); minta('https://cdn.jsdelivr.net/npm/alpinejs');
ok('berkas dan halaman aplikasi selalu ditanyakan ulang', diambil[0][1] === 'no-cache' && diambil[1][1] === 'no-cache');
ok('skrip pihak ketiga tetap boleh dari simpanan browser', diambil[2][1] === undefined);
ok('browser diminta tidak memakai simpanan memorinya', (await jawaban[0]).headers.get('cache-control') === 'no-cache');

process.exit(gagal ? 1 : 0);
