# Auto Input Balita – Sigizi Kesga

Ekstensi Chrome (Manifest V3) untuk membersihkan Excel posyandu dan mengisi form **Tambah Balita**
di `sigizikesga.kemkes.go.id` secara otomatis. Semua data diproses di komputer ini.

## Memasang (Windows, Chrome)

1. Buka `chrome://extensions`
2. Aktifkan **Developer mode** (pojok kanan atas)
3. Klik **Load unpacked**, pilih folder `D:\PROJECT\autoinputGizi`
4. Klik ikon ekstensi di toolbar → side panel terbuka di samping halaman
5. Setelah mengubah kode: klik tombol **Reload** pada kartu ekstensi, lalu muat ulang (F5) halaman Sigizi

## Cara pakai

1. **Pilih file**: Excel (.xlsx/.xls), Word (.docx), atau PDF berisi data balita, atau file "Balita_bersih_*.xlsx" hasil unduhan sebelumnya.
   - **Excel**: semua sheet diperiksa; sheet tanpa tabel balita dilaporkan beserta alasannya, sisanya digabung menjadi **satu sheet bersih**.
   - **Word**: semua tabel dan judul dibaca berurutan (RT diambil dari judul seperti "DATA BALITA RT. 64").
   - **PDF**: hanya PDF yang punya teks (hasil ekspor Word/Excel). PDF hasil scan/foto **tidak bisa** dibaca (tanpa OCR). Teks yang terpotong ke baris berikutnya digabung kembali dan diberi tanda "Perlu dicek".
   - Format **.doc** lama belum didukung: simpan sebagai .docx.
2. Popup **Ringkasan**: lihat berapa data lengkap / kosong / perlu dicek.
   - *Input semua*: yang kosong dibiarkan kosong; NIK kosong/tidak valid → kotak "belum punya NIK" dicentang.
   - *Hanya yang lengkap*: baris dengan data kosong atau perlu dicek dilewati.
   - *Unduh Excel bersih*: simpan hasil cleaning dulu (3 sheet: Data Bersih, Perlu Dicek, Log Perubahan).
3. Tabel **Jenis kelamin**: hanya berisi anak yang jenis kelaminnya belum ada (tabel/sheet tanpa kolom L/P, atau kolom L/P yang kosong). Kolom "Saran NIK" dibaca dari tanggal di NIK (tanggal + 40 = perempuan) dan sudah terpilih; periksa, lalu Simpan. Baris tanpa pilihan **tidak diinput**.
4. Login ke Sigizi **manual** di Chrome. Ekstensi tidak menyimpan kata sandi.
5. Di panel: pilih **Desa/Kelurahan**. Buka halaman Tambah Balita, klik **Muat daftar** untuk memilih Posyandu.
6. Klik **Mulai**.
   - **Semi-otomatis** (bawaan): form terisi, kolom wajib yang belum ada di Excel diberi tanda merah. Anda lengkapi lalu klik **Simpan** sendiri; ekstensi lanjut ke balita berikutnya.
   - **Otomatis penuh** (bawaan): langsung terisi dan tersimpan tanpa banner. Data yang ditolak website ditandai *gagal* dan dilewati; berhenti jika 3 data berturut-turut ditolak.

## Aturan data

- File asli tidak diubah. Perubahan hanya format (tanggal serial Excel → `dd-mm-yyyy`, NIK → teks, spasi berlebih), semuanya tercatat di sheet **Log Perubahan**.
- NIK yang bukan 16 digit, tidak cocok dengan tanggal lahir, atau ganda **tidak diperbaiki**; hanya ditandai di sheet **Perlu Dicek**.
- Nama, alamat, dan nama orang tua dikirim huruf besar (sesuai form website, yang memang `text-transform: uppercase`).
- **Kolom wajib website** yang tidak ada di file (Usia kehamilan 34, BB 3.0, PB 50, LK 33, Anak ke, No KK, NIK Orang Tua, HP Orang Tua) dilengkapi **di tahap clean**: nilainya tampil sebagai kolom di Excel bersih, lalu itulah yang diinput. No KK / NIK Orang Tua / HP memakai angka nol pengisi karena kolom itu hanya menerima angka (huruf dibuang website). Nama orang tua/alamat kosong diisi `xxxxxxxxx` saat input. Data pengisi ini **tersimpan di sistem resmi**; perbaiki di Sigizi bila perlu.
- Data yang sudah **terkirim tidak pernah dikirim ulang** otomatis, walaupun hasilnya belum pasti.

## Yang belum bisa dipastikan tanpa halaman asli Sigizi

Ini diuji terhadap tiruan form (HTML yang Anda kirim), bukan situs aslinya. Karena itu uji dulu 3 data di mode semi:

| Hal | Cara ekstensi menangani | Yang perlu dicek |
|---|---|---|
| `checkForm()` menolak bila field wajib lain kosong | Mode semi: field wajib kosong ditandai merah. Mode otomatis: berhenti dan menampilkan pesan website | Apakah website mau menerima tanpa field itu? |
| Hasil setelah Simpan | Teks notifikasi halaman dicari kata "berhasil/gagal/sudah terdaftar". Jika tidak ada kata itu → status **terkirim** (belum terverifikasi) | Cocokkan dengan menu *Daftar Balita* |
| Checkbox "belum punya NIK" | Dicentang, lalu `generateNIK()` milik website yang mengisi NIK | NIK sementara yang dibuat website |
| Tombol Simpan | Dicari tombol bertuliskan "Simpan" | Jika tidak ketemu, ekstensi berhenti dengan pesan |

Kalau status **terkirim** terus muncul padahal data tersimpan, kirimkan isi kolom *Pesan Input* di Excel bersih; pola kata sukses di `content/content.js` (konstanta `POS`/`NEG`) tinggal disesuaikan.

## Struktur

```
manifest.json            izin dan pendaftaran skrip
background.js            klik ikon → buka side panel
sidepanel/               antarmuka (upload, popup, pengaturan, kontrol)
core/clean.js            pembersihan Excel (tanpa ketergantungan ke website)
content/content.js       pengisi form + antrean (jalan di halaman Sigizi)
content/bridge.js        jembatan ke jQuery/Select2/datepicker milik halaman
core/readers.js          pembaca Word (.docx) dan PDF → grid yang sama dengan sheet Excel
lib/xlsx.full.min.js     SheetJS 0.18.5 (lokal)
lib/jszip.min.js         JSZip 3.10.1 (membuka .docx)
lib/pdf.min.js, pdf.worker.min.js   pdf.js 3.11.174 (membaca PDF)
```
