import { CONFIG } from './config.js';

const SUPA_URL = CONFIG.SUPABASE_URL;
const SUPA_KEY = CONFIG.SUPABASE_ANON_KEY;
const TIMEOUT_MS = 6000;

// Prefer: return=representation cuma dipahami PostgREST (rest/v1/...) --
// Edge Function (functions/v1/...) tidak mengenalnya, dan mengirim header
// yang tidak diminta membuat pre-flight CORS-nya minta izin untuk header
// itu. Kalau Edge Function-nya tidak mendaftarkan header itu di
// Access-Control-Allow-Headers, browser membatalkan requestnya sebelum
// sempat terkirim -- munculnya cuma "Failed to fetch" tanpa penjelasan.
function headers(token, opts = {}) {
  const h = {
    'apikey': SUPA_KEY,
    'Authorization': `Bearer ${token || SUPA_KEY}`,
    'Content-Type': 'application/json',
  };
  if (!opts.noPrefer) h['Prefer'] = 'return=representation';
  return h;
}

// Wraps fetch with a hard timeout so a flaky connection falls back to local
// data quickly instead of hanging indefinitely.
function fetchWithTimeout(url, { timeoutMs = TIMEOUT_MS, ...options } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
}

// Supabase access tokens expire (~1h by default). A doctor who leaves a tab
// open past that (a late shift running past midnight, say) would otherwise
// have every read/write silently rejected with 401 for the rest of the
// session, since nothing here ever re-authenticates. Concurrent 401s share
// one in-flight refresh instead of each firing their own.
let refreshing = null;
function refreshSession() {
  const refreshToken = sessionStorage.getItem('sb_refresh_token');
  if (!refreshToken) return Promise.resolve(null);
  if (!refreshing) {
    refreshing = fetchWithTimeout(`${SUPA_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { 'apikey': SUPA_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken })
    }).then(r => r.json()).then(result => {
      if (!result.access_token) return null;
      sessionStorage.setItem('sb_token', result.access_token);
      if (result.refresh_token) sessionStorage.setItem('sb_refresh_token', result.refresh_token);
      return result.access_token;
    }).catch(() => null).finally(() => { refreshing = null; });
  }
  return refreshing;
}

// Fetch with the current session token; on 401 (expired access token),
// refreshes once and retries the same request before giving up.
async function authedFetch(url, options = {}, isRetry = false) {
  const { noPrefer, ...rest } = options;
  const token = sessionStorage.getItem('sb_token') || SUPA_KEY;
  const res = await fetchWithTimeout(url, { ...rest, headers: headers(token, { noPrefer }) });
  if (res.status === 401 && !isRetry) {
    const newToken = await refreshSession();
    if (newToken) return authedFetch(url, options, true);
  }
  return res;
}

export const supabase = {
  // Auth
  async signUp(email, password) {
    const res = await fetchWithTimeout(`${SUPA_URL}/auth/v1/signup`, {
      method: 'POST', headers: { 'apikey': SUPA_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    return res.json();
  },

  async signIn(email, password) {
    const res = await fetchWithTimeout(`${SUPA_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST', headers: { 'apikey': SUPA_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    return res.json();
  },

  async signOut(token) {
    await fetchWithTimeout(`${SUPA_URL}/auth/v1/logout`, {
      method: 'POST', headers: headers(token)
    }).catch(() => {});
  },

  async resetPassword(email) {
    const res = await fetchWithTimeout(`${SUPA_URL}/auth/v1/recover`, {
      method: 'POST', headers: { 'apikey': SUPA_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });
    return res.json();
  },

  // Generic CRUD
  async select(table, query = {}) {
    let url = `${SUPA_URL}/rest/v1/${table}?`;
    const params = [];
    if (query.select) params.push(`select=${query.select}`);
    else params.push('select=*');
    if (query.eq) Object.entries(query.eq).forEach(([k, v]) => params.push(`${k}=eq.${encodeURIComponent(v)}`));
    if (query.neq) Object.entries(query.neq).forEach(([k, v]) => params.push(`${k}=neq.${encodeURIComponent(v)}`));
    if (query.gte) Object.entries(query.gte).forEach(([k, v]) => params.push(`${k}=gte.${encodeURIComponent(v)}`));
    if (query.lte) Object.entries(query.lte).forEach(([k, v]) => params.push(`${k}=lte.${encodeURIComponent(v)}`));
    if (query.like) Object.entries(query.like).forEach(([k, v]) => params.push(`${k}=ilike.*${encodeURIComponent(v)}*`));
    if (query.order) params.push(`order=${query.order}`);
    if (query.limit) params.push(`limit=${query.limit}`);
    url += params.join('&');
    try {
      const res = await authedFetch(url);
      if (!res.ok) return [];
      return res.json();
    } catch { return []; }
  },

  // Seperti select(), tetapi kegagalan DILAPORKAN, tidak disamarkan jadi daftar
  // kosong. Untuk data yang 'kosong' dan 'gagal dimuat'-nya beda arti.
  async selectStrict(table, eq, gte = {}) {
    const params = [...Object.entries(eq).map(([k, v]) => `${k}=eq.${encodeURIComponent(v)}`), ...Object.entries(gte).map(([k, v]) => `${k}=gte.${encodeURIComponent(v)}`)].join('&');
    try {
      const res = await authedFetch(`${SUPA_URL}/rest/v1/${table}?select=*&${params}`);
      const body = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(body)) return { error: (body && body.message) || `Gagal memuat (${res.status})`, missingTable: res.status === 404 };
      return { rows: body };
    } catch (e) { return { error: e.message || 'Network error' }; }
  },

  // Permintaan tabel dengan kegagalan yang bisa dibedakan. jalur: 'tabel?saringan'.
  async tabel(method, jalur, body, { timeoutMs = 60000 } = {}) {
    try {
      const res = await authedFetch(`${SUPA_URL}/rest/v1/${jalur}`, { method, timeoutMs, ...(body ? { body: JSON.stringify(body) } : {}) });
      const isi = await res.json().catch(() => null);
      if (!res.ok) return { error: (isi && isi.message) || `Gagal (${res.status})`, status: res.status };
      return { rows: Array.isArray(isi) ? isi : [] };
    } catch (e) { return { error: e.message || 'Network error', status: 0 }; }
  },

  // Menyimpan tanpa meminta barisnya kembali.
  async insertSaja(table, data) {
    const res = await authedFetch(`${SUPA_URL}/rest/v1/${table}`, { method: 'POST', body: JSON.stringify(data), noPrefer: true });
    return { success: res.ok };
  },
  async insert(table, data) {
    const body = Array.isArray(data) ? data : [data];
    try {
      const res = await authedFetch(`${SUPA_URL}/rest/v1/${table}`, {
        method: 'POST', body: JSON.stringify(body)
      });
      if (!res.ok) { const err = await res.json().catch(() => ({})); return { error: err.message || 'Insert failed' }; }
      const result = await res.json();
      return Array.isArray(data) ? result : result[0];
    } catch (e) { return { error: e.message || 'Network error' }; }
  },

  async update(table, id, data) {
    try {
      const res = await authedFetch(`${SUPA_URL}/rest/v1/${table}?id=eq.${id}`, {
        method: 'PATCH', body: JSON.stringify(data)
      });
      if (!res.ok) { const err = await res.json().catch(() => ({})); return { error: err.message || 'Update failed' }; }
      const result = await res.json();
      return result[0] || { success: true };
    } catch (e) { return { error: e.message || 'Network error' }; }
  },

  async delete(table, id) {
    await authedFetch(`${SUPA_URL}/rest/v1/${table}?id=eq.${id}`, {
      method: 'DELETE'
    }).catch(() => {});
  },

  async deleteWhere(table, eq) {
    const params = Object.entries(eq).map(([k, v]) => `${k}=eq.${v}`).join('&');
    await authedFetch(`${SUPA_URL}/rest/v1/${table}?${params}`, {
      method: 'DELETE'
    }).catch(() => {});
  },

  // `jaringan: true` = jawabannya tidak sampai, jadi belum tentu gagal di
  // server. Fungsi tanpa jawaban (void) mengembalikan null.
  async rpc(fn, params = {}, { timeoutMs } = {}) {
    try {
      const res = await authedFetch(`${SUPA_URL}/rest/v1/rpc/${fn}`, {
        method: 'POST', body: JSON.stringify(params), timeoutMs
      });
      const isi = await res.text();
      return isi ? JSON.parse(isi) : null;
    } catch (e) { return { error: e.message || 'Network error', jaringan: true }; }
  },

  // Edge Function -- server-side kode yang jalan di Supabase, dipakai untuk
  // apa pun yang perlu menyimpan rahasia (mis. client_secret SATUSEHAT) yang
  // tidak boleh ada di kode yang berjalan di browser siapa pun.
  async invoke(fn, body = {}, { timeoutMs } = {}) {
    try {
      const res = await authedFetch(`${SUPA_URL}/functions/v1/${fn}`, {
        method: 'POST', body: JSON.stringify(body), noPrefer: true, timeoutMs
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return { error: json.error || `Gagal memanggil ${fn} (${res.status})`, status: res.status };
      return json;
    } catch (e) { return { error: e.message || 'Network error' }; }
  },

  // Seperti invoke(), tetapi yang dikirim berkas mentah (mis. rekaman suara) dan
  // batas waktunya panjang. Boleh juga FormData. 404 berarti fungsinya belum dipasang di Supabase.
  async invokeBerkas(fn, blob, { timeoutMs = 60000 } = {}) {
    const kirim = token => {
      const c = new AbortController();
      const timer = setTimeout(() => c.abort(), timeoutMs);
      return fetch(`${SUPA_URL}/functions/v1/${fn}`, {
        method: 'POST', body: blob, signal: c.signal,
        headers: { 'apikey': SUPA_KEY, 'Authorization': `Bearer ${token || SUPA_KEY}`, ...(blob instanceof FormData ? {} : { 'Content-Type': blob.type }) },
      }).finally(() => clearTimeout(timer));
    };
    try {
      let res = await kirim(sessionStorage.getItem('sb_token'));
      if (res.status === 401) {
        const baru = await refreshSession();
        if (baru) res = await kirim(baru);
      }
      const json = await res.json().catch(() => ({}));
      if (res.status === 404) return { error: `Fungsi ${fn} belum dipasang di Supabase.` };
      if (!res.ok) return { error: json.error || `Gagal memanggil ${fn} (${res.status})` };
      return json;
    } catch (e) {
      return { error: e.name === 'AbortError' ? 'Terlalu lama menunggu jawaban server. Coba lagi.' : 'Koneksi internet terputus. Coba lagi.' };
    }
  },

  // ---- Storage (private buckets, accessed via signed URLs) ----
  async uploadFile(bucket, path, file) {
    const token = sessionStorage.getItem('sb_token') || SUPA_KEY;
    try {
      const res = await fetchWithTimeout(`${SUPA_URL}/storage/v1/object/${bucket}/${path}`, {
        method: 'POST',
        headers: { 'apikey': SUPA_KEY, 'Authorization': `Bearer ${token}`, 'Content-Type': file.type || 'application/octet-stream', 'x-upsert': 'true' },
        body: file,
      });
      if (!res.ok) { const e = await res.json().catch(() => ({})); return { error: e.message || 'Upload gagal' }; }
      return await res.json(); // { Key: 'bucket/path' }
    } catch (e) { return { error: e.message || 'Kesalahan jaringan saat upload' }; }
  },

  // Short-lived signed URL to view/download a private file.
  async signedUrl(bucket, path, expiresIn = 3600) {
    const token = sessionStorage.getItem('sb_token') || SUPA_KEY;
    try {
      const res = await fetchWithTimeout(`${SUPA_URL}/storage/v1/object/sign/${bucket}/${path}`, {
        method: 'POST',
        headers: { 'apikey': SUPA_KEY, 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ expiresIn }),
      });
      if (!res.ok) return { error: 'Gagal membuat tautan berkas' };
      const j = await res.json(); // { signedURL: '/object/sign/...' }
      return { url: `${SUPA_URL}/storage/v1${j.signedURL}` };
    } catch (e) { return { error: e.message || 'Kesalahan jaringan' }; }
  },

  // URL tetap untuk berkas di bucket PUBLIK. Logo kop harus memakai ini, bukan
  // signedUrl: tautan bertanda tangan kedaluwarsa dalam hitungan jam, sedangkan
  // logo pada kop resep harus tetap tampil kapan pun lembarnya dicetak ulang.
  publicUrl(bucket, path) {
    if (!path) return '';
    return `${SUPA_URL}/storage/v1/object/public/${bucket}/${String(path).replace(/^\/+/, '')}`;
  },

  async removeFile(bucket, path) {
    const token = sessionStorage.getItem('sb_token') || SUPA_KEY;
    try {
      await fetchWithTimeout(`${SUPA_URL}/storage/v1/object/${bucket}/${path}`, {
        method: 'DELETE', headers: { 'apikey': SUPA_KEY, 'Authorization': `Bearer ${token}` },
      });
    } catch (e) { /* best-effort */ }
  }
};
