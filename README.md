# Portal Layanan Dishub — Versi Web

Halaman awal (Beranda) berisi menu layanan. Arsip Sekretariat adalah menu
pertama: versi web statis untuk mencari, melihat, dan mengunduh arsip
Sekretariat Dinas Perhubungan setelah pengguna masuk dan aksesnya disetujui
admin. Menu kedua adalah Alat PDF tanpa login: gabung, pisah/ambil halaman,
hapus & urutkan halaman, putar, gambar jadi PDF, PDF jadi gambar, nomor
halaman, watermark, dan kompres sederhana. Semua proses PDF berjalan lokal
di browser pengguna (file tidak diunggah ke server) memakai pdf-lib dan
PDF.js yang ditanam di folder `vendor/`; tidak ada library yang dimuat dari
CDN/server luar. Menu lain ditambah bertahap satu per satu.

Rute halaman (hash routing, tanpa memindahkan file):

- `#/` — Beranda/menu layanan
- `#/arsip` — Arsip Sekretariat (login Google + persetujuan admin)
- `#/alat-pdf` — Alat PDF (tanpa login, proses lokal di browser)
- `#/kegiatan` — rute lama, diarahkan ke `#/alat-pdf`

## Konfigurasi publik

Sebelum diterbitkan, isi `config.js`:

- `BACKEND_URL`: URL Web App backend privat (Apps Script), saat ini
  `https://script.google.com/macros/s/AKfycbx3VEDB_JrEqIthZ7rInL2vMVu0SY2mGXDYYynsYrfTT2y7muCZZQjEtbK_ntw_V335/exec`
  (deployment v2.1.2 Versi 2, 10 Des 2026 06:02 WIB).
- `GOOGLE_CLIENT_ID`: OAuth Client ID publik untuk Google Identity Services.
  Origin JavaScript resmi aplikasi web ini harus didaftarkan pada OAuth client
  tersebut di Google Cloud Console.

Kedua nilai itu adalah konfigurasi publik untuk aplikasi statis. Jangan simpan
password, client secret, token sesi, API key rahasia, atau file kredensial di
repository ini. Bila salah satu nilai masih kosong/tidak valid, aplikasi
menampilkan pesan pengaturan dan tidak memuat data arsip.

## Alur akses dan data

- Masuk memakai Google Identity Services. ID token dikirim ke backend untuk
  diperiksa; aplikasi web tidak menentukan sendiri siapa yang disetujui.
- Status dari backend dapat berupa `approved`, `pending`, `rejected`, atau
  `revoked`. UI arsip tetap tersembunyi sampai statusnya `approved`.
- Pengguna `pending` dapat menekan **Cek akses lagi** setelah admin menyetujui,
  lalu masuk kembali dengan akun yang sama. Untuk status belum disetujui,
  browser hanya menyimpan email/nama/status terakhir, bukan token sesi.
- Indeks dan isi file hanya dimuat melalui backend privat. Kode web tidak lagi
  membaca spreadsheet atau file dokumen secara langsung.
- Pratinjau, buka dokumen, dan download memakai isi file dari backend yang
  diubah menjadi Blob/object URL di browser. Jenis file yang tidak aman untuk
  dibuka langsung (misalnya HTML/SVG) diarahkan ke download.

## Kontrak backend

Semua permintaan adalah `POST` ke `BACKEND_URL` dengan body JSON yang dikirim
sebagai `text/plain;charset=utf-8` (agar sesuai batasan Apps Script/CORS).
Respons berbentuk `{ "ok": true, "data": { ... } }` atau
`{ "ok": false, "error": { "code": "...", "message": "..." } }`.

| Action | Permintaan | Data respons utama |
| --- | --- | --- |
| `login` | `{ idToken }` | `{ status, email, name, sessionToken?, sessionExpiresAt? }` |
| `session` | `{ sessionToken }` | status akses dan token sesi hasil rotasi |
| `logout` | `{ sessionToken }` | konfirmasi keluar |
| `index` | `{ sessionToken }` | `{ rows }` dengan kolom A:O |
| `fileContent` | `{ sessionToken, fileId }` | `{ name, mimeType, size, base64 }` |

## Catatan sesi di browser

Aplikasi ini statis (misalnya GitHub Pages) dan backend-nya Apps Script pada
origin lain, sehingga backend tidak dapat memasang cookie `HttpOnly` untuk
origin aplikasi web. Karena itu token sesi yang disetujui disimpan di
`localStorage` browser ini agar pengguna tidak perlu masuk setiap kali membuka
aplikasi. Konsekuensinya, token dapat dibaca oleh JavaScript pada origin yang
sama bila terjadi XSS; CSP ketat, rotasi token, masa berlaku sesi dari backend,
dan tombol **Keluar** dipakai untuk mengurangi risiko tersebut. Keluar akan
memanggil backend, menghapus sesi lokal, membersihkan data arsip dari halaman,
dan menonaktifkan pemilihan akun otomatis Google bila tersedia. Pada perangkat
bersama, pengguna harus menekan **Keluar** setelah selesai.
