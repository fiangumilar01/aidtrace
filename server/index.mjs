import express from "express";
import { fileURLToPath } from "node:url";
import { createStore, seed, validateRecipientInput, STATUSES } from "./store.mjs";
import { createAuth } from "./auth.mjs";
import { cariCatatan, susunKonteks } from "./rag.mjs";
import { jalankanAgent } from "./agent.mjs";
import { chat, kirimError, pertanyaanValid, BATAS_PERTANYAAN, SYSTEM_TANYA, SYSTEM_RAG } from "./ai.mjs";
import { normalizeHash } from "./ledger.mjs";

export function createApp(opts = {}) {
  const store = seed(createStore());
  const adminWallets = (opts.adminWallets ?? process.env.ADMIN_WALLETS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const demoMode = opts.demoMode ?? process.env.DEMO_MODE !== "false";
  const auth = createAuth({ adminWallets, demoMode, store });
  const pencatatResmi = new Set(["DEMOADMIN1111111111111111111111111111111111", "seed", ...adminWallets]);
  const aiChat = opts.chatFn ?? chat;

  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "20kb" }));

  const hits = new Map();
  const limit = (req, res, next) => {
    const k = req.headers.authorization ?? req.ip;
    const now = Date.now();
    const arr = (hits.get(k) ?? []).filter((t) => now - t < 60_000);
    if (arr.length >= 10) return res.status(429).json({ error: "Terlalu banyak permintaan AI. Tunggu semenit." });
    arr.push(now); hits.set(k, arr); next();
  };
  const needAuth = (...roles) => (req, res, next) => {
    const t = (req.headers.authorization ?? "").replace(/^Bearer /, "");
    const s = auth.session(t);
    if (!s) return res.status(401).json({ error: "Belum login." });
    if (roles.length && !roles.includes(s.role)) return res.status(403).json({ error: "Akses ditolak untuk peran Anda." });
    req.s = s; req.token = t; next();
  };

  app.post("/api/auth/nonce", (req, res) => {
    const r = auth.nonce(String(req.body?.wallet ?? ""));
    r ? res.json(r) : res.status(400).json({ error: "Public key tidak valid." });
  });
  app.post("/api/auth/verify", (req, res) => {
    const r = auth.verify(String(req.body?.wallet ?? ""), String(req.body?.signature ?? ""));
    r ? res.json(r) : res.status(401).json({ error: "Tanda tangan tidak valid." });
  });
  app.post("/api/auth/demo", (req, res) => {
    const r = auth.demo(req.body?.role);
    r ? res.json(r) : res.status(403).json({ error: "Mode demo dinonaktifkan." });
  });
  app.post("/api/auth/logout", needAuth(), (req, res) => { auth.logout(req.token); res.json({ ok: true }); });
  app.get("/api/me", needAuth(), (req, res) => res.json(req.s));

  // Publik: tanpa data pribadi
  app.get("/api/public/audit", (_req, res) =>
    res.json({
      stats: store.stats(),
      distribusi: store.distributions.map(({ kode, program, jumlah, tanggal, hash, tx }) => ({ kode, program, jumlah, tanggal, hash, tx })),
      audit: store.audit.slice(-50).map(({ ts, action, target }) => ({ ts, action, target })),
    }));
  app.get("/api/public/verify/:hash", (req, res) => {
    const e = store.ledger.find(req.params.hash);
    res.json(e ? { tercatat: true, waktu: e.ts, slot: e.slot, simulasi: true } : { tercatat: false });
  });

  // Admin
  app.get("/api/stats", needAuth("admin"), (_q, res) => res.json(store.stats()));
  app.get("/api/recipients", needAuth("admin"), (_q, res) => res.json(store.recipients));
  app.post("/api/recipients", needAuth("admin"), (req, res) => {
    const v = validateRecipientInput(req.body ?? {});
    if (!v.ok) return res.status(400).json({ error: "Input tidak valid.", fields: v.errors });
    try { res.status(201).json(store.addRecipient(v.value, req.s.wallet)); }
    catch (e) { res.status(e.status ?? 500).json({ error: e.message, fields: e.field ? { [e.field]: e.message } : undefined }); }
  });
  app.patch("/api/recipients/:id", needAuth("admin"), (req, res) => {
    const body = req.body ?? {};
    const v = validateRecipientInput(body, { partial: true });
    if (!v.ok) return res.status(400).json({ error: "Input tidak valid.", fields: v.errors });
    if (body.status !== undefined && !STATUSES.includes(body.status)) return res.status(400).json({ error: "Status tidak valid." });
    try {
      let r = Object.keys(v.value).length ? store.updateRecipient(req.params.id, v.value, req.s.wallet) : store.recipients.find((x) => x.id === req.params.id);
      if (r && body.status) r = store.setStatus(r.id, body.status, req.s.wallet);
      r ? res.json(r) : res.status(404).json({ error: "Penerima tidak ditemukan." });
    } catch (e) { res.status(e.status ?? 500).json({ error: e.message }); }
  });
  app.delete("/api/recipients/:id", needAuth("admin"), (req, res) => {
    try { store.deleteRecipient(req.params.id, req.s.wallet) ? res.json({ ok: true }) : res.status(404).json({ error: "Tidak ditemukan." }); }
    catch (e) { res.status(e.status ?? 500).json({ error: e.message }); }
  });
  app.get("/api/distributions", needAuth("admin"), (_q, res) => res.json(store.distributions));
  app.post("/api/distributions", needAuth("admin"), (req, res) => {
    try { res.status(201).json(store.addDistribution(req.body ?? {}, req.s.wallet)); }
    catch (e) { res.status(e.status ?? 500).json({ error: e.message }); }
  });
  app.get("/api/audit", needAuth("admin"), (_q, res) => res.json(store.audit));

  // Penerima: hanya data miliknya
  app.get("/api/saya", needAuth("penerima"), (req, res) => {
    const r = store.recipients.find((x) => x.id === req.s.recipientId);
    if (!r) return res.status(404).json({ error: "Data penerima tidak ditemukan." });
    res.json({ penerima: r, distribusi: store.distributions.filter((d) => d.recipientId === r.id) });
  });

  // AI
  const guard = (req, res) => {
    if (!pertanyaanValid(req.body?.pertanyaan)) { res.status(400).json({ error: BATAS_PERTANYAAN }); return false; }
    return true;
  };
  app.post("/api/tanya", needAuth(), limit, async (req, res) => {
    if (!guard(req, res)) return;
    try {
      const r = await aiChat([{ role: "system", content: SYSTEM_TANYA }, { role: "user", content: req.body.pertanyaan }], { temperature: 0.3 });
      res.json({ jawaban: r.choices[0].message.content });
    } catch (e) { kirimError(res, e); }
  });
  app.post("/api/tanya-rag", needAuth(), limit, async (req, res) => {
    if (!guard(req, res)) return;
    const hasil = cariCatatan(req.body.pertanyaan);
    if (!hasil.length) return res.json({ jawaban: "Belum ada catatan yang cocok dengan pertanyaan itu.", sumber: [] });
    try {
      const r = await aiChat([{ role: "system", content: SYSTEM_RAG(susunKonteks(hasil)) }, { role: "user", content: req.body.pertanyaan }], { temperature: 0.2 });
      res.json({ jawaban: r.choices[0].message.content, sumber: hasil.map(({ id, judul }) => ({ id, judul })) });
    } catch (e) { kirimError(res, e); }
  });
  app.post("/api/agent", needAuth(), limit, async (req, res) => {
    if (!guard(req, res)) return;
    let hashHex = null;
    if (req.body.hashHex) {
      hashHex = normalizeHash(req.body.hashHex);
      if (!hashHex) return res.status(400).json({ error: "Hash harus 64 karakter heksadesimal." });
    }
    try { res.json(await jalankanAgent({ pertanyaan: req.body.pertanyaan, hashHex, ledger: store.ledger, pencatatResmi, chatFn: aiChat })); }
    catch (e) { kirimError(res, e); }
  });

  app.use((err, _req, res, _next) => res.status(err.status === 413 ? 413 : 400).json({ error: "Request tidak valid." }));
  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const s = createApp().listen(3001, "127.0.0.1", () => console.log("Server AidTrace jalan di http://127.0.0.1:3001"));
  s.on("error", (e) => { console.error("Server gagal jalan:", e.message); process.exit(1); });
}
