# Berkas uji yang ikut disimpan di repo

Berkas uji di sini dijalankan langsung dengan Node, tanpa kerangka uji apa
pun. Tiruannya (`window`, `document`, `sessionStorage`, `fetch`) dipasang di
kepala tiap berkas, lalu modul aplikasi yang SUNGGUHAN diimpor dan
dijalankan. Halaman diuji dari HTML yang benar-benar dirender — bukan dari
salinan logikanya, karena berkas uji yang menyalin logika hanya menguji
salinannya sendiri.

## Menjalankannya

    cd tools/verify
    node lab-surat.mjs          # pemeriksaannya
    python3 bait-lab-surat.py   # membuktikan pemeriksaannya menggigit

## Kenapa ada berkas `bait-*`

Berkas uji yang hijau belum tentu menguji apa pun. Pelari umpan merusak kode
produksi satu per satu, menjalankan ulang pemeriksaannya, dan menuntut tiap
kerusakan tertangkap. Yang lolos berarti ada lubang di pemeriksaannya, bukan
kode yang kebetulan benar. Berkasnya selalu dikembalikan ke semula.

Aturannya berpatokan pada jalan tanpa umpan: matinya proses baru boleh
dihitung sebagai terdeteksi kalau tanpa umpan berkas ujinya terbukti hijau
DAN sampai ke baris kesimpulan. Tanpa patokan itu, berkas uji yang rapuh
akan terlihat seperti berkas uji yang peka terhadap segalanya.

## Kenapa di dalam repo

Sebelumnya berkas-berkas ini hidup di direktori sementara di luar repo.
Direktori itu terhapus, dan bersamanya hilang pula seluruh riwayat
pemeriksaan yang sudah dikerjakan — sehingga tidak ada lagi cara membuktikan
bahwa perubahan berikutnya tidak merusak yang sudah jalan. Yang tidak ikut
tersimpan bersama kodenya tidak bisa diandalkan menjaga kodenya.

## Aturan server POS: `stok-keuangan.sql`

Uji ini berjalan di Postgres KOSONG milik sendiri, jangan pernah di production.
Siapkan dulu peran `anon`/`authenticated`, fungsi `auth.uid()` yang membaca
`app.uid`, dan tabel dasar (`profiles`, `doctors`, `patients`, `vaccinations`,
`notifications`, `tasks`), lalu jalankan berturut-turut `supabase-pos.sql`,
`supabase-umroh-sales.sql`, `supabase-role-manager.sql`,
`supabase-pos-persetujuan.sql`, `supabase-stok-keuangan.sql`, dan terakhir

    psql -d uji -f tools/verify/stok-keuangan.sql    # berakhir "SEMUA LOLOS"

Semuanya di dalam satu transaksi yang dibatalkan di akhir.

`apoteker.sql` diuji dengan cara yang sama seperti `stok-keuangan.sql`, di database uji yang juga sudah menjalankan `supabase-apotek-tanpa-pos.sql` dan `supabase-apoteker.sql`.

`rm-hapus.sql` membuat tabel dasarnya sendiri; cukup siapkan peran `anon`/`authenticated` dan `auth.uid()` di database kosong.

`kasir-admin-depan.sql` diuji di database yang sama dengan `alur-kunjungan.sql`, sesudah `supabase-kasir-admin-depan.sql`.

`alur-kunjungan.sql` diuji di database yang sama dengan `stok-keuangan.sql`, sesudah `supabase-alur-kunjungan.sql`. `konfirmasi-jadwal.sql` cukup dengan tabel dasar dan `supabase-konfirmasi-jadwal.sql`.

`arus-kas-peringatan.sql` diuji di database yang sama, sesudah `supabase-arus-kas-peringatan.sql`.

`resep-foto.sql` cukup dengan `auth.users`, `profiles`, `is_doctor()`, `is_rm_manager()`, dan `supabase-resep-foto.sql` di database kosong.
