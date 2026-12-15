import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./index.mjs";

async function boot(opts) {
  const srv = createApp(opts).listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (path, { token, body, method } = {}) => {
    const r = await fetch(base + path, { method: method ?? (body ? "POST" : "GET"), headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json() };
  };
  const login = async (role) => (await call("/api/auth/demo", { body: { role } })).json.token;
  return { srv, call, login };
}

test("otorisasi, validasi, idempotensi, audit publik, AI", async () => {
  const { srv, call, login } = await boot({ chatFn: async () => ({ choices: [{ message: { content: "ok" } }] }) });
  const admin = await login("admin"), pen = await login("penerima");
  assert.equal((await call("/api/recipients")).status, 401);
  assert.equal((await call("/api/recipients", { token: pen })).status, 403);
  assert.equal((await call("/api/recipients", { token: admin, body: { nama: "", kode: "x" } })).status, 400);
  assert.equal((await call("/api/recipients", { token: admin, body: { nama: "Gita Dummy", kode: "PNR-001", jenjang: "SMA" } })).status, 409);
  const list = (await call("/api/recipients", { token: admin })).json;
  const ok = list.find((r) => r.status === "verified" && r.kode === "PNR-001");
  const pend = list.find((r) => r.status === "pending");
  assert.equal((await call("/api/distributions", { token: admin, body: { recipientId: pend.id, program: "Prog Baru", jumlah: 1000, tanggal: "2026-11-01" } })).status, 409);
  const d = { recipientId: ok.id, program: "Prog Baru", jumlah: 1000, tanggal: "2026-11-01" };
  assert.equal((await call("/api/distributions", { token: admin, body: d })).status, 201);
  assert.equal((await call("/api/distributions", { token: admin, body: d })).status, 409);
  const pub = (await call("/api/public/audit")).json;
  assert.ok(!JSON.stringify(pub).includes("Aisyah"), "tidak boleh membocorkan nama");
  assert.equal(pub.stats.ledgerValid, true);
  const me = (await call("/api/saya", { token: pen })).json;
  assert.equal(me.penerima.kode, "PNR-001");
  assert.equal((await call("/api/tanya-rag", { token: pen, body: { pertanyaan: "Siapa presiden pertama?" } })).json.sumber.length, 0);
  assert.ok((await call("/api/tanya-rag", { token: pen, body: { pertanyaan: "Apa arti status pending?" } })).json.sumber.length > 0);
  assert.equal((await call("/api/agent", { token: pen, body: { pertanyaan: "cek", hashHex: "zz" } })).status, 400);
  assert.equal((await call("/api/tanya", { token: pen, body: { pertanyaan: "" } })).status, 400);
  srv.closeAllConnections(); srv.close();
});

test("demo mode nonaktif menolak login demo", async () => {
  const { srv, call } = await boot({ demoMode: false });
  assert.equal((await call("/api/auth/demo", { body: { role: "admin" } })).status, 403);
  srv.closeAllConnections(); srv.close();
});
