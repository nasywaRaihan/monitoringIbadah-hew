# Catatan Internal: Arsitektur Mesin Tilawah, Pembagian Kuota & Kapasitas 250 Karyawan

## 1. Pembagian Mesin Suara (Dept HX vs Karyawan)

- **Halaman Dept HX (`dept-hx` / `hq-admin`) — Prioritas Utama:**
  - **Tahap 1 (Transkrip Awal):** Mendahulukan **`gemini-3.5-transcribe`** (kuota gratis **25 request/hari**). Jika batas 25/hari habis atau sedang cooldown, sistem otomatis beralih ke **`gemini-3.1-flash-lite`**, lalu ke **`gemini-4-hydrogen`**.
  - **Tahap 2 (Koreksi Harakat, Makhraj & Tajwid):** Menggunakan **`gemini-3.1-flash-lite`** (cadangan **`gemini-4-hydrogen`**).
- **Halaman Karyawan & Ustadz (`member` / `admin` — saat nanti dibuka):**
  - **Tahap 1:** Langsung memakai **`gemini-3.1-flash-lite`** (cadangan **`gemini-4-hydrogen`**) tanpa menyentuh `gemini-3.5-transcribe`, supaya kuota 25/hari tetap khusus untuk Dept HX.
  - **Tahap 2:** Tetap memakai **`gemini-3.1-flash-lite`** (cadangan **`gemini-4-hydrogen`**).

---

## 2. Pemberitahuan Ramah Non-IT ke Pengguna

- **Saat kuota 25/hari mesin utama habis & pindah ke cadangan (di Dept HX):**
  Di kartu hasil evaluasi muncul kotak info sederhana:
  > *"Batas pemakaian mesin pengenal suara utama hari ini (25 kali) sudah tercapai, sehingga bacaan ini otomatis diperiksa menggunakan mesin cadangan. Penilaian harakat, makhraj, dan tajwid tetap berjalan akurat."*
  *(Pesan ini tidak muncul di mode karyawan, karena karyawan memang langsung menggunakan mode standar).*
- **Saat seluruh kuota harian AI habis:**
  Rekaman suara tetap aman di layar (tidak diberi nilai 0% palsu) dan pengguna diminta menekan **"Analisis Ulang Rekaman Ini"** beberapa saat lagi atau mencoba kembali esok hari saat kuota pulih.

---

## 3. Analisis Keamanan Penyimpanan & Limit (±250 Karyawan)

| Komponen | Kapasitas / Limit Free Tier | Kondisi untuk ±250 Karyawan | Status |
| :--- | :--- | :--- | :--- |
| **Penyimpanan Database (Firestore)** | ±1 GiB (~1.000 MB) | Audio **tidak disimpan** di database. Yang disimpan hanya profil karyawan (~1–3 KB/orang) serta skor akhir & catatan evaluasi (~1 KB/tes). Total 250 karyawan + ribuan riwayat tes hanya beberapa MB (<1% batas). | **Sangat Aman** |
| **Limit Tulis Database (Firestore)** | 40.000 unit tulis/hari | Simpan nilai ujian 250 karyawan/hari hanya memakai ratusan unit tulis. | **Sangat Aman** |
| **Limit Baca & Real-Time Database (Firestore)** | 50.000 unit baca/hari & 50.000 update real-time/hari | Untuk **uji coba HX saja sangat aman**. Namun jika **250 karyawan membuka aplikasi berulang kali secara bersamaan**, daftar user & riwayat yang termuat *real-time* berpotensi mendekati kuota baca harian. | **Aman untuk HX; Perlu dipantau saat 250 karyawan aktif serentak** |
| **Kuota AI Tilawah (`gemini-3.1-flash-lite`)** | ~500 request/hari (reset harian) | 1 kali tes tilawah memakai 2 tahap = **2 request** -> efektif cukup untuk **±250 kali rekam tes/hari** (total semua user termasuk tes ulang). | **Cukup untuk 1x tes per karyawan/hari; penuh jika banyak tes ulang di hari yang sama** |

---

## 4. Rekomendasi Operasional Saat Halaman Karyawan Dibuka

1. **Jadwalkan setoran bergilir per halaqah/hari** jika masih memakai Free Tier, agar total tes harian tidak melebihi ±250 rekaman/hari.
2. **Aktifkan paket berbayar (Pay-as-you-go) pada Gemini API Key** jika nanti butuh lebih dari 250 tes/hari atau ingin semua user memakai `gemini-3.5-transcribe` tanpa batas 25/hari.
3. **Pantau kuota baca Firestore** saat 250 karyawan mulai aktif serentak; jika pemakaian harian padat, siapkan upgrade paket Firestore atau sederhanakan pembacaan *real-time* pada halaman daftar besar.
