# Pelanggan

[Memulai](README.md)

Pada kunjungan pertama, periksa organisasi Anda di bilah sisi dan buka **Ringkasan**. Gunakan ringkasan ketersediaan dan kartu unit untuk mengenali AC, koneksi terakhir, dan status daya. Jika Anda pemilik akun pelanggan, periksa juga properti serta pengguna organisasi Anda.

![Ringkasan pelanggan dengan unit dan kondisi operasi](../assets/id-customer-overview.png)

*Ringkasan pelanggan dengan unit dan kondisi operasi*

## Temukan unit dan periksa status

1. Buka **Unit & lokasi**. Pilih properti dan ruangan atau cari nama AC. Misalnya, cari `Bedroom AC` pada data contoh lokal.
2. Buka unit. Periksa koneksi, daya, dan waktu pembacaan terakhir. Jika unit offline atau daya tidak diketahui, keadaan terkini belum diketahui. Buka **Peringatan** untuk menemukan peringatan yang belum selesai untuk unit itu.
3. Jika unit tidak muncul, kosongkan pencarian dan periksa properti atau ruangan. Tanyakan kepada pemilik akun pelanggan atau HQ apakah unit terdaftar untuk organisasi Anda. Kontrol bergantung pada kemampuan unit, izin, koneksi, dan pembatasan.

## Minta servis dan lacak kunjungan

1. Buka **Perawatan** → **Permintaan saya** → **Permintaan perawatan baru**. Pilih **Unit** yang terdaftar dan **Jenis**, misalnya **Perbaikan**.
2. Isi **Gejala (10–2000 karakter)**, misalnya “Air menetes dari unit dalam ruangan setelah sepuluh menit.” Di **3 waktu pilihan Anda**, pilih tiga slot berbeda mulai besok, masing-masing satu sampai empat jam, misalnya tiga hari kerja pukul 09:00–11:00. Jika perlu, isi **Jendela kontak (opsional)** seperti `Weekdays 09:00-18:00`. Masukkan waktu saja, tanpa nomor telepon atau email.
3. Pilih **Kirim permintaan**. Permintaan terbuka dengan ID dan status **Diminta**. HQ meninjau waktu dan mengatur teknisi internal atau menawarkan pekerjaan kepada mitra. Simpan ID untuk tindak lanjut.
4. Jika HQ mengusulkan waktu di luar pilihan Anda, buka permintaan dan pilih **Terima waktu ini** untuk menyetujui, atau tolak dengan alasan dan pilihan baru. Setelah dipesan, periksa **Terjadwal** dan waktu kunjungan yang dikonfirmasi. Nama teknisi muncul setelah teknisi menerima penugasan.
5. Setelah peninjau menerima laporan, buka permintaan **Selesai** untuk membaca laporan yang diterbitkan. Pilih **Konfirmasi & beri nilai**, pilih satu sampai lima bintang dan tambahkan komentar bila perlu, lalu pilih **Konfirmasi & kirim**. Periksa bintang yang disimpan. Jika masalah berlanjut, pilih **Laporkan masalah**, isi detail, lalu kirim. HQ meninjau tindak lanjut.

![Formulir permintaan perawatan baru dengan unit, gejala, dan tiga waktu pilihan](../assets/id-customer-maintenance-form.png)

*Formulir permintaan perawatan baru dengan unit, gejala, dan tiga waktu pilihan*

![Permintaan selesai dengan penilaian dan riwayat pekerjaan](../assets/en-customer-completed-rating.png)

*Layar berbahasa Inggris. Permintaan selesai setelah pelanggan memberikan penilaian.*

## Periksa kontrak atau tagihan dan kirim pertanyaan

1. Buka **Kontrak & pembayaran**, pilih kontrak aktif, lalu buka tagihan dari **Faktur untuk kontrak ini**. Gunakan **Semua**, **Belum dibayar**, **Terlambat**, **Diproses**, atau **Dibayar** untuk menemukannya. Jika kontrak belum muncul, tanyakan kepada HQ apakah kontrak sudah disiapkan.
2. Periksa jumlah tagihan, jatuh tempo, dan status pembayaran. Untuk bertanya tentang tagihan, buka **Pertanyaan**. Di **Pesan Anda**, ketik pesan seperti “Mohon jelaskan biaya pemeliharaan bulan Agustus”, lalu pilih **Kirim pertanyaan**.
3. Periksa **Pertanyaan terkirim ke HQ** dan pesan baru dalam daftar. HQ menjawab melalui **Penagihan**. Untuk membayar, gunakan penyedia yang ditawarkan pada tagihan dan periksa status **Dibayar** setelah konfirmasi. Jika layar menandakan pembayaran demo, pilih **Kartu kredit (demo)** → **Lanjut ke pembayaran — Demo**, tunggu pemrosesan, lalu pilih **Konfirmasi penerimaan**. Tagihan menunjukkan **Dibayar**. Latihan ini memakai pembayaran simulasi. Di lingkungan Stripe, tagihan diperbarui setelah penyedia mengonfirmasi penerimaan.

## Minta instalasi atau temukan alat lain

1. Sebagai pemilik akun pelanggan, buka **Instalasi** → **Permintaan baru**. Pilih **Properti** dan **Ruang (opsional)** jika diperlukan. Di **Apa yang akan dipasang**, jika memilih **Pendingin udara baru**, isi **Jumlah unit (1–10)**, misalnya `2`, dan pilih **Pasang perangkat IoT pada setiap unit** bila perlu. Pilih **Model** jika sudah diketahui dan tiga slot pilihan. Tambahkan **Catatan (opsional)** bila perlu, misalnya “Periksa ruang rapat terlebih dahulu.” Jika memilih **Perangkat IoT pada pendingin udara yang ada**, pilih unit yang ada.
2. Pilih **Kirim permintaan**. Baris menampilkan **Diserahkan** dan ID. HQ akan memutuskan. Jika disetujui, periksa pekerjaan yang ditautkan dan jadwalnya. Jika ditolak, baris akan menampilkan **Ditolak** beserta alasannya. Jika menu tidak muncul, periksa bahwa Anda menggunakan akun pemilik.

| Menu | Hal yang dapat diperiksa |
|---|---|
| **Otomasi & jadwal** | Periksa aturan aktif dan sasarannya. Pengujian menyimulasikan pemicu. Aturan yang disimpan berjalan pada waktu atau peristiwa yang diatur jika unit dan kebijakan mengizinkan. |
| **Energi & biaya** | Pilih periode dan AC untuk memeriksa kWh terukur, cakupan data, perkiraan biaya, dan laporan yang tersedia. |
| **Kualitas udara** | Pilih ruangan dan periode. Periksa pembacaan mana yang tersedia sebelum menafsirkan grafik. |
| **Peringatan** | Buka peringatan untuk melihat tingkat keparahan dan pembacaan yang tersedia. Periksa unit sebelum memutuskan untuk meminta servis. |
| **Perawatan** → **Perawatan filter** | Periksa status perawatan filter dan pengingat. Gunakan formulir permintaan bila memerlukan bantuan. |
| **Pengguna** | Pemilik akun pelanggan dapat meninjau dan mengelola pengguna di organisasinya. Hubungi pemilik akun atau HQ jika peran tidak muncul atau keliru. |
