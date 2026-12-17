# Portal Layanan Dishub — Versi Web

Halaman awal (Beranda) berisi menu layanan. Arsip Sekretariat adalah menu
pertama: versi web statis untuk mencari, melihat, dan mengunduh arsip
Sekretariat Dinas Perhubungan setelah pengguna masuk dan aksesnya disetujui
admin. Menu kedua adalah Alat PDF tanpa login: gabung, pisah/ambil halaman,
hapus & urutkan halaman, putar, gambar jadi PDF, PDF jadi gambar, nomor
halaman, watermark, kompres sederhana, Word (.docx) ke PDF, PDF ke Word
(.docx), tanda tangan PDF, hapus latar foto, penjernih foto, dan
pembuat QR Code. Semua proses
berjalan lokal di browser pengguna (file dan isi QR tidak diunggah/dikirim
ke server) memakai pdf-lib, PDF.js, mammoth, dan qrcode-generator yang ditanam di
folder `vendor/`; tidak ada library yang dimuat dari CDN/server luar.
Konversi Word<->PDF bersifat sederhana dan jujur di UI: Word ke PDF
menggambar ulang isi .docx ke PDF A4 berteks (bukan render persis Word —
font standar, header/footer/nomor halaman asli tidak ikut, tabel rumit
bisa berubah); PDF ke Word hanya mengambil lapisan teks menjadi paragraf
.docx sederhana (tata letak/tabel/gambar tidak utuh, PDF scan tanpa teks
tidak menghasilkan apa-apa karena tanpa OCR). Tanda tangan PDF menempelkan
gambar tanda tangan (digambar di kanvas sentuh/mouse atau diunggah PNG/JPG
dengan latar putih dibuat transparan) pada halaman dan posisi yang dipilih
di pratinjau; tanda tangan terakhir disimpan di localStorage perangkat itu
saja dan bisa dihapus. Ini tempelan gambar, bukan tanda tangan elektronik
tersertifikasi (TTE/PSrE). Hapus latar foto membaca warna latar dari
tepi foto lalu membuat daerah latar yang menyambung ke tepi menjadi
transparan (PNG), dengan toleransi, kehalusan tepi, klik titik latar,
dan kuas hapus/pulihkan; tanpa model AI besar/API pihak ketiga, jadi
terbaik untuk latar polos/kontras dan kurang rapi pada latar ramai atau
rambut halus. Penjernih foto adalah peningkatan lokal sederhana
(level/kontras/saturasi/ketajaman/denoise ringan, pratinjau
sebelum/sesudah, unduh JPG/PNG), bukan AI super-resolution. Foto
diproses di perangkat pengguna, sisi terpanjang maks. 2400 px.
Menu ketiga adalah Template format surat/dokumen kantor,
memakai login dan persetujuan admin yang sama persis seperti Arsip (sesi
backend yang sama). Menu lain ditambah bertahap satu per satu.

Rute halaman (hash routing, tanpa memindahkan file):

- `#/` — Beranda/menu layanan
- `#/arsip` — Arsip Sekretariat (login Google + persetujuan admin)
- `#/alat-pdf` — Alat PDF (tanpa login, proses lokal di browser)
- `#/template` — Template format surat (login Google + persetujuan admin,
  sama seperti Arsip)
- `#/dashboard` — Dashboard statistik arsip (login sama seperti Arsip;
  tombol Dashboard di bar pengguna dekat Keluar)
- `#/kegiatan` — rute lama, diarahkan ke `#/alat-pdf`

Fitur Arsip: pencarian metadata, pilihan "Cari juga di isi dokumen"
(action backend `searchFullText`, teks terindeks Google Drive termasuk OCR
Drive — dokumen yang teksnya belum terbaca mungkin tidak ditemukan),
thumbnail halaman pertama yang dimuat malas hanya untuk kartu yang terlihat
(action `fileThumbnail`, maks. 3 permintaan bersamaan, cache per sesi,
dilewati pada mode hemat data), serta panel "Filter lainnya" berisi filter
Pengirim/Tujuan dengan saran nama dari indeks. Seluruh portal mendukung
mode gelap (tombol di menu navigasi; kunjungan pertama mengikuti sistem,
pilihan disimpan di localStorage perangkat).

## Menu Template: menambah format asli

Daftar template adalah manifest `TEMPLATE_KATEGORI` di `template.js`
(kategori → entri `{ nama, keterangan, format, fileId, contoh }`). Lima
format asli sudah terisi dan dapat diunduh setelah login: Surat Keluar
Biasa, Nota Dinas, Surat Undangan, Surat Perintah Tugas (SPT), dan Laporan
Perjalanan Dinas. Entri lain masih contoh (`fileId` kosong, `contoh: true`,
tombol Unduh nonaktif) menunggu format asli dari admin.

Untuk mengisi format asli nanti:

1. Upload file format ke folder Drive khusus template milik akun arsip.
   **Jangan** menaruh file template (terutama berkop resmi) di repository
   publik ini — siapa pun yang tahu alamatnya bisa mengunduh.
2. Isi `fileId` entri terkait dengan ID file Drive tersebut, hapus
   `contoh: true`, sesuaikan nama/keterangan/format. Entri/kategori baru
   tinggal ditambah ke manifest.
3. Tombol Unduh memanggil `window.PortalDownloadDriveFile` (di `app.js`)
   yang meminta isi file ke backend lewat action `templateContent` dengan
   sesi login; backend memeriksa status Disetujui dan hanya melayani file
   di folder Drive khusus template. Jangan menambahkan folder template ke
   Pengaturan folder arsip: folder itu ikut dipindai ScanWorker dan file
   template akan terindeks sebagai arsip.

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

## Update aplikasi Android

Folder `update/` melayani auto-update aplikasi Android Arsip:
`update/version.json` (versionCode, versionName, urlApk, catatan, ukuran,
sha256 — tanpa rahasia) dan APK rilis `update/Arsip-Dishub-v<versi>.apk`.
Aplikasi memeriksa berkas ini saat dibuka; menerbitkan versi baru cukup
mengunggah APK baru dan memperbarui version.json.

Tombol "Download aplikasi android" di kiri atas header (di bawah label
Dinas Perhubungan) hanya tampil setelah pengguna login; tautannya mengarah
ke salinan APK v2.2.0 di Google Drive akun arsip
(`Arsip-Dishub-v2.2.0.apk`, anyone-with-link reader — APK yang sama sudah
publik di folder `update/`). Bila APK di Drive diganti versi baru,
perbarui href tombol `#androidDownload` di `index.html`.
