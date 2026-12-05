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

## Memperbarui ekstensi (tanpa zip)

Pembaruan diambil dari repo GitHub `wahyualfrq/autoInputGizi` (cabang `main`). Di panel, baris kecil di bawah tab menampilkan versi terpasang.

- Saat panel dibuka, ekstensi mengecek versi di GitHub. Bila ada yang lebih baru muncul tulisan "Versi X tersedia" dan tombol **Perbarui**.
- **Pertama kali**: Chrome meminta Anda memilih folder ekstensi (folder yang berisi `manifest.json`, mis. `D:\PROJECT\autoinputGizi`). Cukup sekali; izin diingat. Bila Chrome menolak folder tertentu (mis. langsung di Downloads/Documents), pindahkan folder ekstensi ke tempat lain, mis. `C:\autoinputGizi`, lalu muat ulang lewat Load unpacked.
- Klik **Perbarui**: hanya file yang berbeda yang diunduh dari satu commit yang sama, hash tiap file diperiksa, baru ditulis ke folder (`manifest.json` paling akhir). Bila ada yang gagal saat mengunduh, folder tidak diubah. File tidak pernah dihapus; folder `tester/` tidak disentuh, dan di `data/` hanya file acuan pertumbuhan (`Data_Pertumbuhan_Anak_2022-2026_New.xlsx`) yang ikut diperbarui.
- Setelah selesai ekstensi memuat ulang sendiri. Buka panel lagi, lalu tekan **F5** di halaman Sigizi.
- Pembaruan ditolak selama ada proses input yang berjalan.
- Repo private: simpan token baca (fine-grained, izin Contents: Read-only) lewat konsol panel: `chrome.storage.local.set({ ghToken: 'github_pat_...' })`.
- Langkah untuk yang merilis: commit, lalu `git push origin main`. Naikkan `version` di `manifest.json` (dan `VERSION` di `content/content.js`) setiap rilis, karena itulah yang dibandingkan.
- Pemasangan pertama di laptop baru tetap lewat Load unpacked (salin folder proyek atau `git clone`).

## Fitur 2: Tambah Pengukuran

Pilih tab **Tambah Pengukuran** di bagian atas panel. File balita yang sama dipakai ulang (data bersih tersimpan di browser, tidak perlu upload lagi; boleh juga upload ulang).

1. **Hasil ukur:** berat/tinggi badan **hanya** dari hasil timbang dan ukur asli yang Anda isi di Excel. Klik *Unduh template hasil ukur* (satu baris per anak, kolom BB/TB tiap bulan), isi setelah mengukur, lalu *Pilih file hasil ukur*. Pencocokan lewat NIK, lalu Nama + Tgl Lahir. Kolom BB/TB di file balita (mis. `BB Agu (kg)`, `TB Sep`) juga terbaca dan disimpan di sheet **Data Ukur** pada Excel bersih. Anak tanpa hasil ukur dilewati; tidak ada angka yang dibuat atau diperkirakan.
2. **Jadwal dan isian:** pilih bulan dan tahun; isi tanggal posyandu tiap bulan (awal: Pelita Hati 17, Sawit Ceria 25, Bersatu 16, Borang Indah 20, Sangkuriang 11). Tanggal yang jatuh pada Minggu otomatis jadi Senin. Cara ukur: usia ≥ 24 bulan = berdiri, di bawahnya = terlentang. Vitamin A "Ya" hanya di bulan yang ditulis dan untuk anak ≥ 6 bulan. Kelas ibu dan MBG berlaku untuk semua anak; isi sesuai kenyataan. Pitting edema dibiarkan bawaan.
3. **Pratinjau:** daftar pengukuran yang akan dikirim, dan daftar yang dilewati beserta alasannya.
4. **Jalankan:** ekstensi membuka Daftar Balita, lalu per anak: halaman Pengukuran (lewat NIK; bila NIK bukan NIK asli, dicari dulu di Daftar Balita lewat nama + tgl lahir) → Tambah Pengukuran → isi → Simpan. Bila profil anak di halaman Pengukuran kosong (NIK dan nama kosong, atau umur 0 tahun 0 bulan 0 hari), balita itu belum diinput di Sigizi dan seluruh pengukurannya dilewati. Bulan + tahun yang sudah ada pengukurannya di halaman anak (diinput siapa pun, tanggal berapa pun) dilewati, jadi tidak dobel; bulan yang belum ada tetap diinput dengan BB/TB yang disambungkan ke bulan yang sudah ada, supaya tetap naik sedikit. Berhenti bila 3 pengukuran berturut-turut gagal.
   Angka di luar batas wajar (salah ketik: BB < 1,5 atau > 35 kg, TB < 40 atau > 130 cm) tidak dikirim dan ditandai "perlu dicek".

Belum diuji di situs asli: bentuk tanggal di tabel pengukuran (dipakai untuk mendeteksi duplikat), dan pesan hasil simpan. Coba 2-3 anak dulu.

## Format file yang dikenali

Sudah diuji pada kelima file posyandu asli (Sawit Ceria, Pelita Hati, Borang Indah: Excel; Sangkuriang: Word; Bersatu: PDF).
- Nama kolom beragam: `Nama`, `Nama Bayi`, `nama_lengkap`; `Tgl.Lahir`, `Tanggal Lahir`, `tanggal_lahir`; `NIK`, `NIK Anak`, `identity_code`; `L/P`, `Jenis Kelamin`, `gender`; `Nama Ortu`, `Nama Orang Tua`. Bila ada dua kolom NIK, yang terisi dipakai.
- Baris petunjuk template ("Tuliskan nama penerima...") diabaikan.
- Tabel/sheet **ibu** dilewati: sheet bernama Bumil/Busui, tabel berheader "Nama Ibu ..." / "NIK Ibu", kolom `KET` berisi Busui/Bumil, dan tanggal lahir bertanda "(busui)" / "(bumil ...)".
- Baris **duplikat** (NIK atau nama + tgl lahir sama dengan baris sebelumnya, mis. Sheet1 dan Sheet2 berisi data sama) otomatis dilewati; yang pertama dipakai. Anak **≥ 60 bulan** otomatis dilewati (kotak di popup ringkasan, bisa dicabut).
- PDF: teks yang terlipat ke beberapa baris (termasuk nama di sel rata tengah) digabung kembali dan diberi tanda "Perlu dicek".
- Folder `tester/` berisi 3 file uji (1 anak per sheet/tabel): `Tester_Posyandu_Campuran.xlsx`, `Tester_Posyandu_Sangkuriang.docx`, `Tester_Posyandu_Bersatu.pdf`.

## Aturan data

- **Tabel balita vs ibu:** header tabel diperiksa. Kolom `Nama`, `Nama Balita/Anak/Bayi` diambil; tabel yang hanya punya `Nama Ibu` dilewati, begitu pula sheet bernama ibu/bumil/busui tanpa judul balita. `Nama Ibu` di tabel balita dipakai sebagai Nama Orang Tua bila tidak ada kolom orang tua.
- **Desa & Posyandu otomatis:** desa bawaan **SAKO**. Nama posyandu dicari berurutan dari kolom `Posyandu` di header, judul tabel/nama sheet ("POSYANDU DELIMA"), lalu nama file; jika tidak ada → `xxxxx`. Nama dicocokkan dengan daftar posyandu desa SAKO; bila tidak ada, dicoba di SAKO BARU. Bila tetap tidak ada, posyandu tidak dipilih (daftar website tidak bisa diisi teks) dan dicatat di Pesan Input. Pilihan manual di panel menimpa semua ini.
- **RT/RW:** dibaca dari kolom `RT`, `RW`, atau `RT/RW`, lalu judul tabel ("RT. 05 RW. 02"), lalu nama sheet. RW kosong → `000`.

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
core/ukur.js             jadwal tanggal ukur + penyusun antrean pengukuran
content/ukur.js          pengisi form Tambah Pengukuran (jalan di halaman Sigizi)
sidepanel/ukurpanel.js   panel fitur 2 + pilihan fitur
core/updater.js          pembaruan dari GitHub (cek versi, bandingkan hash, tulis file)
sidepanel/updatepanel.js tombol Perbarui di panel
core/readers.js          pembaca Word (.docx) dan PDF → grid yang sama dengan sheet Excel
lib/xlsx.full.min.js     SheetJS 0.18.5 (lokal)
lib/jszip.min.js         JSZip 3.10.1 (membuka .docx)
lib/pdf.min.js, pdf.worker.min.js   pdf.js 3.11.174 (membaca PDF)
```
