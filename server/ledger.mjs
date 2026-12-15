// Ledger SIMULASI "Solana Devnet Simulation".
// Menyimpan bukti (hash dokumen) dalam rantai hash append-only di memori.
// TIDAK melakukan transaksi blockchain nyata. Ganti modul ini dengan
// pemanggilan program Anchor di devnet saat integrasi on-chain sungguhan.
import { createHash, randomBytes } from "node:crypto";

export const HEX64 = /^[0-9a-f]{64}$/;

export function normalizeHash(input) {
  if (typeof input !== "string") return null;
  const h = input.trim().toLowerCase().replace(/^0x/, "");
  return HEX64.test(h) ? h : null;
}

export function sha256Hex(text) {
  return createHash("sha256").update(text).digest("hex");
}

export function createLedger() {
  const entries = [];
  return {
    record(hashHex, recorder, kind) {
      const h = normalizeHash(hashHex);
      if (!h) throw new Error("Hash tidak valid");
      const existing = entries.find((e) => e.hash === h);
      if (existing) return existing; // idempoten: hash yang sama tidak dicatat dua kali
      const prev = entries.length ? entries[entries.length - 1].chain : "0".repeat(64);
      const ts = new Date().toISOString();
      const entry = {
        hash: h,
        recorder,
        kind,
        ts,
        slot: 1000 + entries.length,
        sig: "SIM" + randomBytes(16).toString("hex"),
        chain: sha256Hex(prev + h + ts),
      };
      entries.push(entry);
      return entry;
    },
    find(hashHex) {
      const h = normalizeHash(hashHex);
      return h ? entries.find((e) => e.hash === h) ?? null : null;
    },
    all: () => entries.slice(),
    verifyChain() {
      let prev = "0".repeat(64);
      for (const e of entries) {
        if (sha256Hex(prev + e.hash + e.ts) !== e.chain) return false;
        prev = e.chain;
      }
      return true;
    },
  };
}
