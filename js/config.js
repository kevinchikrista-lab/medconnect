export const CONFIG = {
  APP_NAME: 'Klinik Kasih Anugerah Prima',
  APP_TAGLINE: 'Platform Kesehatan Digital',
  DOMAIN: 'prima.id',

  SUPABASE_URL: 'https://fnnviaibqnduczrrgcfa.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZubnZpYWlicW5kdWN6cnJnY2ZhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI2NDAzMzIsImV4cCI6MjA5ODIxNjMzMn0.mBGLVHpMp2Cqji8h94jjgT-Xigr93z0gCPDRGZ0_ug0',

  // Mode: true = localStorage (demo), false = Supabase (production)
  DEMO_MODE: false,

  // Google Sheet ("Publish to web" > CSV) berisi daftar harga BMHP & Jasa untuk
  // klaim home care. Ganti dengan URL asli setelah sheet dipublish.
  HOMECARE_PRICE_SHEET_CSV_URL: 'https://docs.google.com/spreadsheets/d/e/2PACX-1vSysnB7-noF-xICJu4CAepc2W4iO8Kwn4ysPQE7QPOT69PYSKK2H-Vz3pj1gil8VJK5ZS-r5JnGR2e_/pub?gid=745153631&single=true&output=csv',

  CLINIC_ADDRESS: 'Jl. Dr. Wahidin, Gg. Sepakat 8 No. 88BC, Pontianak',
  CLINIC_WHATSAPP: '6289518824216',
  CLINIC_WHATSAPP_DISPLAY: '0895-1882-4216',
  CLINIC_HOURS: 'Setiap hari · 08.00 – 21.00 WIB',

  // Panel "To-Do & Tugas" (#/admin/tasks) sengaja dibatasi: semua akun
  // Admin, ditambah akun pemilik klinik yang disebut di sini. Akun lain
  // — termasuk Owner lain bila suatu saat ada — tidak melihat menunya sama
  // sekali. Staf yang menerima delegasi tetap punya halaman "Tugas Saya".
  TASK_MANAGER_EMAILS: ['kevinchikrista@gmail.com'],

  // Catatan Bisnis (#/catatan) lebih tertutup daripada panel tugas: isinya
  // omzet & strategi, jadi Admin pun tidak diikutkan. Aturannya juga
  // ditegakkan di server — lihat supabase-business-notes.sql.
  NOTES_MANAGER_EMAILS: ['kevinchikrista@gmail.com'],

  // Halaman Hak Akses (#/admin/hak-akses: ubah peran, nonaktifkan akun) hanya
  // untuk pemilik klinik. Ditegakkan juga di server: supabase-role-manager.sql.
  HAK_AKSES_EMAILS: ['kevinchikrista@gmail.com'],

  // Halaman /admin yang boleh dibuka peran 'manager'. Dipakai penjaga rute DAN
  // menu samping, supaya keduanya tidak pernah berbeda. Sub-halaman tertutup,
  // kecuali kalender (tahun/bulan) — lihat store.canOpenAdminPath.
  // Isi rekam medis per pasien (/admin/patients/:id) sengaja tidak termasuk.
  MANAGER_MENU: ['dashboard', 'tasks', 'patients', 'kunjungan', 'rm-debt', 'jadwal', 'reminders', 'vaksin',
    'vaksin-jadwal', 'recap', 'bookings', 'calendar', 'umroh', 'stock', 'notifications'],

  // Menu yang tertutup untuk Admin (peran 'superadmin'). Tempat membatasi
  // fitur Admin nanti: tambahkan nama menunya, seperti 'recap' atau 'users'.
  ADMIN_TERTUTUP: ['satusehat'],

  // Admin terbatas (peran 'kasir'): menerima pasien dan mengisi TTV.
  // Selain ini, POS, dan Buat Surat Sehat, semua menu tertutup.
  KASIR_MENU: ['patients', 'kunjungan', 'notifications'],

  // Yang boleh menandai cashback travel SUDAH / BELUM dibayar (#/admin/umroh).
  // Sengaja lebih sempit daripada yang boleh membuka halamannya: Admin
  // boleh melihat dan mengisi data jemaah, tapi keputusan "uangnya sudah
  // keluar" hanya di tangan pemilik klinik.
  CASHBACK_MANAGER_EMAILS: ['kevinchikrista@gmail.com'],

  // Vaksin yang dihitung sebagai layanan jemaah umroh/haji. Dicocokkan ke
  // vaccine_name DAN vaccine_brand sekaligus, karena di lapangan yang tertulis
  // kadang merknya ('Menivax') dan kadang nama vaksinnya ('Meningitis ACYW135').
  // Tidak memakai flag terpisah supaya laporannya selalu ikut apa yang
  // benar-benar disuntikkan, bukan ikut centang yang bisa lupa diisi.
  UMROH_VACCINES: [
    { key: 'meningitis', label: 'Meningitis', match: /meningi|menivax|mencevax|menveo|menactra|acyw/i },
    { key: 'polio', label: 'Polio', match: /polio|\bopv\b|\bipv\b|novapol/i },
  ],

  // HARGA DASAR klinik per jenis layanan. Cashback travel dihitung otomatis
  // dari selisihnya:  cashback = harga yang dibayar jemaah - harga dasar.
  //
  // Satu rumus ini menjelaskan semua kesepakatan yang berlaku:
  //   combo 500.000 -> 50.000   (500.000 - 450.000)
  //   combo 445.000 -> 0        (di bawah harga dasar, tidak ada cashback)
  //   combo 600.000 -> 150.000  (selebihnya memang hak travel)
  //   polio 280.000 -> 20.000   (280.000 - 260.000)
  //
  // null = harga dasarnya belum ditentukan; cashback-nya tidak dihitung
  // otomatis dan harus diisi tangan, bukan ditebak.
  UMROH_CASHBACK_BASE: {
    combo: 450000,
    polio: 260000,
    meningitis: null,
  },

  ROLES: {
    SUPERADMIN: 'superadmin',
    OWNER: 'owner',
    DOCTOR: 'doctor',
    PATIENT: 'patient',
    PHARMACY: 'pharmacy',
    KASIR: 'kasir',
    APOTEKER: 'apoteker',
    MANAGER: 'manager',
  },

  PRESCRIPTION_STATUS: {
    SENT: 'sent',
    RECEIVED: 'received',
    PREPARING: 'preparing',
    READY: 'ready',
    DELIVERING: 'delivering',
    COMPLETED: 'completed',
    REJECTED: 'rejected',
  },

  PRESCRIPTION_STATUS_LABELS: {
    sent: 'Dikirim',
    received: 'Diterima',
    preparing: 'Sedang Disiapkan',
    ready: 'Siap Diambil',
    delivering: 'Sedang Dikirim',
    completed: 'Selesai',
    rejected: 'Ditolak',
    cancelled: 'Dibatalkan',
  },

  SIGNA_OPTIONS: [
    '1 x 1', '2 x 1', '3 x 1', '4 x 1',
    '1 x 2', '2 x 2', '3 x 2',
    'Bila perlu (prn)', 'Sesuai petunjuk dokter',
  ],

  SIGNA_TIME: [
    'Sebelum makan (AC)',
    'Sesudah makan (PC)',
    'Pagi',
    'Siang',
    'Malam',
    'Pagi & malam',
    'Sebelum tidur',
  ],

  DRUG_UNITS: ['Tablet', 'Kapsul', 'Botol', 'Tube', 'Ampul', 'Sachet', 'Strip', 'Sendok', 'Puyer', 'Kapsul Racikan'],

  VISIT_TYPES: {
    consultation: 'Konsultasi',
    vaccination: 'Vaksinasi',
    both: 'Konsultasi + Vaksinasi',
  },

  LOCATIONS: [
    'Klinik Utama Prima',
    'Klinik Cabang Kemang',
    'Home Care',
    'Telemedicine',
  ],

  // Jam janji temu yang ditawarkan ke pasien saat minta ganti hari.
  APPOINTMENT_SLOTS: ['08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '13:00', '13:30', '14:00', '14:30', '15:00', '15:30', '16:00', '16:30'],

  // Physical examination (SOAP "Objective") systems shown in the EMR form.
  // Each is optional; the doctor marks it "DBN" (dalam batas normal) or notes a
  // finding. Edit this list to change which systems appear.
  PHYSICAL_EXAM_SYSTEMS: [
    { key: 'keadaan_umum', label: 'Keadaan Umum' },
    { key: 'kepala_leher', label: 'Kepala & Leher' },
    { key: 'mata', label: 'Mata' },
    { key: 'tht', label: 'THT' },
    { key: 'mulut_gigi', label: 'Mulut / Gigi' },
    { key: 'thorax_jantung', label: 'Thorax — Jantung' },
    { key: 'thorax_paru', label: 'Thorax — Paru' },
    { key: 'abdomen', label: 'Abdomen' },
    { key: 'ekstremitas', label: 'Ekstremitas' },
    { key: 'kulit', label: 'Kulit' },
    { key: 'neurologis', label: 'Neurologis' },
  ],

  // Fitur Vaksin Anak yang DIHITUNG dari jadwal IDAI: menu Vaksin Anak & Jadwal
  // Vaksin IDAI, dan jadwal hitungannya di Pengingat Kontrol serta Jadwal 1
  // Bulan. Disembunyikan 26 Des 2026 atas permintaan pemilik klinik: hampir
  // semua pasien anak belum punya riwayat vaksin di sini, sehingga semuanya
  // terbaca 'terlewat'. Datanya tidak dihapus; ubah ke true untuk menampilkan
  // lagi. Dosis berikutnya yang tanggalnya ditulis petugas tetap tampil.
  VAKSIN_ANAK_AKTIF: false,

  // CRM — tahapan pipeline calon pasien (prospek). Urutan = alur pipeline.
  // 'won' = berhasil jadi pasien; 'lost' = batal/hilang. Edit sesuai kebutuhan.
  CRM_STAGES: [
    { key: 'baru',      label: 'Lead Masuk',              dot: '#94a3b8' },
    { key: 'dihubungi', label: 'Dihubungi',               dot: '#3b82f6' },
    { key: 'nurture',   label: 'Nurture / Belum Siap',    dot: '#f59e0b' },
    { key: 'tertarik',  label: 'Tertarik / Jadwal Konsul', dot: '#14b8a6' },
    { key: 'booking',   label: 'Booking / DP',            dot: '#6366f1' },
    { key: 'datang',    label: 'Datang / Konsultasi',     dot: '#a855f7' },
    { key: 'pasien',    label: 'Jadi Pasien',             dot: '#22c55e', won: true },
    { key: 'batal',     label: 'Batal / Hilang',          dot: '#ef4444', lost: true },
  ],

  // Sumber datangnya calon pasien.
  CRM_SOURCES: ['WhatsApp', 'Instagram', 'Facebook', 'TikTok', 'Referral', 'Walk-in', 'Iklan', 'Website', 'Lainnya'],

  // Hubungan kontak keluarga/wali dengan pasien (mis. pasien anak -> Ibu).
  FAMILY_RELATIONS: ['Ayah', 'Ibu', 'Suami', 'Istri', 'Anak', 'Saudara Kandung', 'Kakek/Nenek', 'Wali', 'Lainnya'],
};
