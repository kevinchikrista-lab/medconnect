// Password awal acak untuk akun yang dibuatkan staf. Kode aplikasi ini bisa
// dibaca siapa saja, jadi password bawaan yang tetap sama dengan tanpa password.
export function sandiAwal() {
  const huruf = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from(crypto.getRandomValues(new Uint32Array(12)), n => huruf[n % huruf.length]).join('');
}
