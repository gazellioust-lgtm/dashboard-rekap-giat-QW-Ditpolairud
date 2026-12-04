# Absensi Quick Wins — Dashboard Direktorat & Satres Polairud Kalsel

Dashboard monitoring interaktif kegiatan **Quick Wins 2026** untuk **Direktorat (Ditpolairud)** dan **Satres (Satpolairud)** Polda Kalimantan Selatan yang terhubung langsung ke Google Sheets (`ABSENSI QUICK WINS 2026`).

## Fitur Utama
- **Default Bulan Berjalan Otomatis:** Saat dibuka, dashboard otomatis menampilkan data bulan berjalan (**Desember 2026**), dengan perpindahan 1 klik ke **Nov 2026** atau **Gabungan**.
- **2 Tab Utama:** **Giat Direktorat (Ditpolairud — 26 Kapal)** dan **Giat Satres (Satpolairud — 6 Satuan)** (`#direktorat` / `#satres`).
- **Sinkronisasi Live Google Sheets:** Memuat data terbaru via Google Visualization JSONP setiap 20 detik dengan fallback snapshot terverifikasi.
- **3 Mode Visualisasi:** Grafik Batang Bertumpuk, Heatmap Harian (Matriks Kapal/Satuan × Tanggal), dan Tabel Lengkap.
- **Analitik Harian & Mingguan:** Grafik Batang / Tren Area, garis rata-rata, detail per tanggal, dan filter per minggu.
- **Perbandingan Antar Kegiatan + Donat Interaktif** + **9 Kartu Peringkat Mini**.
- **Panel Detail & Perbandingan Head-to-Head** + **Mode Terang/Gelap** + **Ekspor CSV**.

---

## Cara Upload ke GitHub & Hubungkan ke Vercel

### 1. Upload ke GitHub
**Opsi A — Langsung lewat Web GitHub (tanpa perlu install Git):**
1. Buka https://github.com/new lalu buat repository baru (misal: `dashboard-quick-wins-ditpolairud`), pilih **Public** atau **Private**, lalu klik **Create repository**.
2. Di halaman repository baru, klik **"uploading an existing file"**.
3. Drag & drop semua file dan folder dari proyek ini (`index.html`, `vercel.json`, `.gitignore`, `README.md`, folder `css/`, folder `js/`) — *file `server.js` dan `netlify.toml` boleh disertakan atau diabaikan*.
4. Klik **Commit changes**.

**Opsi B — Melalui Git CLI (jika Git sudah terpasang di komputer):**
```powershell
git init
git branch -M main
git add .
git commit -m "Initial commit: Dashboard Absensi Quick Wins Ditpolairud & Satres"
git remote add origin https://github.com/<USERNAME_ANDA>/<NAMA_REPO>.git
git push -u origin main
```

### 2. Hubungkan ke Vercel (Auto-Deploy Setiap Edit)
1. Buka https://vercel.com/new dan login dengan akun GitHub Anda.
2. Pilih repository `dashboard-quick-wins-ditpolairud` lalu klik **Import**.
3. Pada bagian konfigurasi:
   - **Framework Preset:** `Other`
   - **Root Directory:** `./`
   - **Build Command:** *(kosongkan)*
   - **Output Directory:** *(kosongkan / `.`)*
4. Klik **Deploy**. Dalam ±15 detik dashboard langsung online di `https://<nama-proyek>.vercel.app`.
5. Setiap kali Anda mengedit file langsung di GitHub (atau `git push`), Vercel otomatis melakukan deploy ulang dalam hitungan detik.

---

## Cara Edit Cepat di GitHub
- **Ubah Spreadsheet ID / Nama Sheet Bulan Baru:** Edit bagian atas [`js/sheets.js`](js/sheets.js) (`SPREADSHEET_ID` dan `SHEET_MAP`) serta fungsi `getInitialPeriod()` di [`js/app.js`](js/app.js).
- **Ubah Warna / Tema / Tampilan:** Edit variabel CSS di bagian atas [`css/styles.css`](css/styles.css).
- **Ubah Judul / Navigasi / Label:** Edit [`index.html`](index.html).

## Menjalankan Secara Lokal
```powershell
node server.js
# Buka http://127.0.0.1:4173
```
