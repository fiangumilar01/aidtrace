// Penyimpanan off-chain (memori) berisi DATA DUMMY. Tidak ada data pribadi nyata.
import { randomUUID } from "node:crypto";
import { createLedger, sha256Hex } from "./ledger.mjs";

export const STATUSES = ["pending", "verified", "rejected"];
export const JENJANG = ["SD", "SMP", "SMA", "Kuliah"];
const NAMA_REGEX = /^[\p{L}\p{M}'. -]{2,60}$/u;
const KODE_REGEX = /^[A-Z0-9-]{3,20}$/;

export function validateRecipientInput(body, { partial = false } = {}) {
  const errors = {};
  const out = {};
  if (!partial || body.nama !== undefined) {
    if (typeof body.nama !== "string" || !NAMA_REGEX.test(body.nama.trim()))
      errors.nama = "Nama wajib diisi (2-60 huruf, tanpa angka atau simbol aneh).";
    else out.nama = body.nama.trim();
  }
  if (!partial || body.kode !== undefined) {
    if (typeof body.kode !== "string" || !KODE_REGEX.test(body.kode.trim().toUpperCase()))
      errors.kode = "Kode wajib diisi (3-20 karakter: huruf besar, angka, strip).";
    else out.kode = body.kode.trim().toUpperCase();
  }
  if (!partial || body.jenjang !== undefined) {
    if (!JENJANG.includes(body.jenjang)) errors.jenjang = `Jenjang harus salah satu dari ${JENJANG.join(", ")}.`;
    else out.jenjang = body.jenjang;
  }
  if (body.institusi !== undefined) {
    if (typeof body.institusi !== "string" || body.institusi.length > 80)
      errors.institusi = "Institusi maksimal 80 karakter.";
    else out.institusi = body.institusi.trim();
  }
  return { errors, value: out, ok: Object.keys(errors).length === 0 };
}

export function createStore() {
  const ledger = createLedger();
  const recipients = [];
  const distributions = [];
  const audit = [];

  const log = (actor, action, target, detail = "") => {
    audit.push({ id: randomUUID(), ts: new Date().toISOString(), actor, action, target, detail });
  };

  const api = {
    ledger,
    recipients,
    distributions,
    audit,
    log,
    addRecipient(input, actor) {
      if (recipients.some((r) => r.kode === input.kode)) {
        const e = new Error("Kode penerima sudah dipakai.");
        e.status = 409;
        e.field = "kode";
        throw e;
      }
      const r = {
        id: randomUUID(),
        nama: input.nama,
        kode: input.kode,
        jenjang: input.jenjang,
        institusi: input.institusi ?? "",
        status: "pending",
        wallet: input.wallet ?? null,
        createdAt: new Date().toISOString(),
      };
      recipients.push(r);
      log(actor, "RECIPIENT_CREATED", r.kode);
      return r;
    },
    updateRecipient(id, patch, actor) {
      const r = recipients.find((x) => x.id === id);
      if (!r) return null;
      if (patch.kode && patch.kode !== r.kode && recipients.some((x) => x.kode === patch.kode)) {
        const e = new Error("Kode penerima sudah dipakai.");
        e.status = 409;
        throw e;
      }
      Object.assign(r, patch);
      log(actor, "RECIPIENT_UPDATED", r.kode);
      return r;
    },
    setStatus(id, status, actor) {
      const r = recipients.find((x) => x.id === id);
      if (!r) return null;
      const before = r.status;
      r.status = status;
      log(actor, "STATUS_CHANGED", r.kode, `${before} -> ${status}`);
      return r;
    },
    deleteRecipient(id, actor) {
      const i = recipients.findIndex((x) => x.id === id);
      if (i < 0) return false;
      if (distributions.some((d) => d.recipientId === id)) {
        const e = new Error("Penerima yang sudah punya distribusi tidak boleh dihapus (jejak audit).");
        e.status = 409;
        throw e;
      }
      const [r] = recipients.splice(i, 1);
      log(actor, "RECIPIENT_DELETED", r.kode);
      return true;
    },
    addDistribution({ recipientId, program, jumlah, tanggal }, actor) {
      const r = recipients.find((x) => x.id === recipientId);
      const fail = (status, message) => Object.assign(new Error(message), { status });
      if (!r) throw fail(404, "Penerima tidak ditemukan.");
      if (r.status !== "verified") throw fail(409, "Hanya penerima berstatus verified yang boleh menerima distribusi.");
      if (typeof program !== "string" || program.trim().length < 3 || program.length > 80)
        throw fail(400, "Nama program wajib diisi (3-80 karakter).");
      if (!Number.isInteger(jumlah) || jumlah <= 0 || jumlah > 100_000_000)
        throw fail(400, "Jumlah harus bilangan bulat positif (maksimal 100.000.000).");
      if (typeof tanggal !== "string" || Number.isNaN(Date.parse(tanggal)))
        throw fail(400, "Tanggal tidak valid.");
      // Idempotency: satu penerima hanya sekali per program.
      if (distributions.some((d) => d.recipientId === r.id && d.program === program.trim()))
        throw fail(409, "Distribusi untuk program ini sudah tercatat (mencegah pencatatan ganda).");
      // Hanya HASH yang dicatat ke ledger; data detail tetap off-chain.
      const hash = sha256Hex(JSON.stringify({ kode: r.kode, program: program.trim(), jumlah, tanggal }));
      const tx = ledger.record(hash, actor, "distribusi");
      const d = {
        id: randomUUID(),
        recipientId: r.id,
        kode: r.kode,
        program: program.trim(),
        jumlah,
        tanggal,
        hash,
        tx: tx.sig,
        createdAt: new Date().toISOString(),
      };
      distributions.push(d);
      log(actor, "DISTRIBUTION_RECORDED", r.kode, `${d.program}; hash ${hash.slice(0, 10)}…`);
      return d;
    },
    stats() {
      const byStatus = { pending: 0, verified: 0, rejected: 0 };
      for (const r of recipients) byStatus[r.status]++;
      const perBulan = {};
      for (const d of distributions) {
        const k = d.tanggal.slice(0, 7);
        perBulan[k] = (perBulan[k] ?? 0) + d.jumlah;
      }
      return {
        totalPenerima: recipients.length,
        byStatus,
        totalDistribusi: distributions.length,
        totalDana: distributions.reduce((s, d) => s + d.jumlah, 0),
        perBulan: Object.entries(perBulan)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([bulan, jumlah]) => ({ bulan, jumlah })),
        ledgerValid: ledger.verifyChain(),
      };
    },
  };
  return api;
}

export function seed(store) {
  const rows = [
    ["Aisyah Putri", "PNR-001", "SMA", "SMA Dummy 1", "verified"],
    ["Budi Santoso", "PNR-002", "SMP", "SMP Dummy 2", "verified"],
    ["Citra Lestari", "PNR-003", "Kuliah", "Universitas Dummy", "pending"],
    ["Dimas Pratama", "PNR-004", "SD", "SD Dummy 3", "rejected"],
    ["Eka Wulandari", "PNR-005", "SMA", "SMA Dummy 4", "verified"],
    ["Fajar Nugroho", "PNR-006", "Kuliah", "Universitas Dummy", "pending"],
  ];
  for (const [nama, kode, jenjang, institusi, status] of rows) {
    const r = store.addRecipient({ nama, kode, jenjang, institusi }, "seed");
    store.setStatus(r.id, status, "seed");
  }
  const byKode = (k) => store.recipients.find((r) => r.kode === k);
  store.addDistribution({ recipientId: byKode("PNR-001").id, program: "Beasiswa Semester Genap", jumlah: 2_500_000, tanggal: "2026-08-12" }, "seed");
  store.addDistribution({ recipientId: byKode("PNR-002").id, program: "Beasiswa Semester Genap", jumlah: 1_500_000, tanggal: "2026-09-03" }, "seed");
  store.addDistribution({ recipientId: byKode("PNR-005").id, program: "Beasiswa Semester Genap", jumlah: 2_500_000, tanggal: "2026-10-21" }, "seed");
  return store;
}
