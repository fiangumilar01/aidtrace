# AidTrace

Prototype transparansi distribusi bantuan pendidikan (React + TypeScript + Express + Groq).

## Masalah & pengguna
Distribusi bantuan sulit diaudit. Pengguna: Admin, Penerima, Auditor/Publik.

## Fitur
Connect Phantom (signMessage), role-based access di backend, CRUD penerima + status verifikasi, pencatatan distribusi (hash bukti), statistik, audit trail, Tanya AI (RAG) dan agent cek bukti.

## Menjalankan
```
npm install
cp server/.env.example server/.env   # isi GROQ_API_KEY sendiri; jangan di-commit
npm run server    # terminal 1 (127.0.0.1:3001)
npm run dev       # terminal 2
```
Tanpa Phantom, pakai tombol "Demo" (DEMO_MODE=true; matikan saat deploy). Admin nyata: isi `ADMIN_WALLETS` dengan public key.

## Data dummy & simulasi
Semua data dummy. Blockchain = **simulasi** (rantai hash di memori, `server/ledger.mjs`), bukan transaksi Solana nyata. On-chain (simulasi): hash bukti. Off-chain: nama, jenjang, status, data AI.

## Keamanan
Tanpa private key/seed phrase; API key hanya di `server/.env` (gitignore); otorisasi diperiksa di backend; validasi input; rate limit AI; AI read-only, ditolak di luar topik; distribusi ganda ditolak (idempoten).

## Batasan
Data hilang saat server restart; belum ada smart contract/devnet sungguhan.
