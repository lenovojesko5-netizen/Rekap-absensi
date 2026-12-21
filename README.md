# Rekap-absensi

## Google Sheets otomatis (tanpa XAMPP)

Frontend aplikasi hanya berada di folder `frontend/`. Folder tersebut adalah
satu-satunya sumber untuk tampilan Node.js maupun saat menghasilkan file
Google Apps Script. Jangan membuat atau mengedit copy frontend di folder
`backend/`.

Aplikasi dapat dijalankan sebagai Google Apps Script yang membaca dan menulis
langsung ke tab absensi. Google Sheet tetap privat; jangan mengaktifkan akses
publik untuk data absensi siswa.
Tidak ada impor atau ekspor CSV; semua absensi dicatat langsung ke aplikasi
dan disimpan pada data sumber.

1. Pastikan baris pertama tab absensi berisi header seperti `Nama Trainee`,
   `Tanggal Absen`, dan `Status Kehadiran`. Tab yang dipakai adalah tab dengan
   ID `576951172`.
2. Buka Sheet, pilih **Ekstensi > Apps Script**. Buat/ganti file `Code.gs`
   dengan isi `google-apps-script/Code.gs`.
3. Di editor Apps Script, tambahkan file HTML bernama `Index`, `Styles`, dan
   `Script`. Salin isi dari file bernama sama di folder `google-apps-script/`.
4. Pilih **Deploy > New deployment > Web app**. Pilih **Execute as: User
   accessing the web app**. Batasi akses ke akun Google yang memang diberi
   akses ke Sheet; jangan pilih akses anonim/publik.
5. Deploy, izinkan akses Google Sheets saat diminta, lalu buka URL web app.
   Pengguna yang perlu mencatat absensi harus punya izin **Editor** pada Sheet.

Setelah deploy, dashboard dan rekap membaca data Sheet saat dibuka, dan
**Simpan Absensi** menambahkan baris ke Sheet. XAMPP dan server Node lokal tidak
diperlukan untuk versi Apps Script. Perubahan berikutnya pada frontend perlu
diikuti dengan menjalankan `npm --prefix backend run build:apps-script` dari
root repository lalu menyalin ulang file HTML terkait.

Jika daftar siswa lokal belum ada, aplikasi membentuk daftar awal dari nama yang
sudah tercatat di tab absensi. Data siswa baru yang ditambahkan dari menu **Data
Siswa** tetap tersimpan lokal di browser; sinkronisasi dua arah di sini berlaku
untuk data absensi.

Versi Node.js lokal tetap tersedia untuk pengembangan melalui `npm run dev`
dari folder `backend`; versi itu memakai backend dan konfigurasi lokal yang ada.

