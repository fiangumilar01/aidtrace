import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api, rupiah, setToken, sha256File, type Session } from "./api";

type Rec = { id: string; nama: string; kode: string; jenjang: string; institusi: string; status: "pending" | "verified" | "rejected" };
type Tab = "dashboard" | "penerima" | "distribusi" | "audit" | "ai";

const badge: Record<string, string> = { verified: "bg-emerald-100 text-emerald-800", pending: "bg-amber-100 text-amber-800", rejected: "bg-rose-100 text-rose-800" };
const Badge = ({ s }: { s: string }) => <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${badge[s]}`}>{s}</span>;
const Card = ({ title, children }: { title?: string; children: ReactNode }) => (
  <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">{title && <h2 className="mb-3 font-semibold">{title}</h2>}{children}</section>
);
const Err = ({ m }: { m: string }) => m ? <p role="alert" className="mt-2 text-sm text-rose-700">{m}</p> : null;
const Empty = ({ t }: { t: string }) => <p className="py-6 text-center text-sm text-slate-500">{t}</p>;
const SIM = <p className="text-xs text-slate-500">Fitur blockchain berupa <b>simulasi (Solana Devnet Simulation)</b>, belum transaksi nyata. Semua data dummy.</p>;

declare global { interface Window { solana?: any } }

export default function App() {
  const [s, setS] = useState<Session | null>(null);
  const [tab, setTab] = useState<Tab>("audit");
  const [err, setErr] = useState("");
  const login = (x: Session) => { setToken(x.token); setS(x); setTab(x.role === "admin" ? "dashboard" : x.role === "penerima" ? "dashboard" : "audit"); };
  const logout = async () => { try { await api("/api/auth/logout", {}); } catch {} setToken(null); setS(null); setTab("audit"); };

  async function phantom() {
    setErr("");
    try {
      const p = window.solana;
      if (!p?.isPhantom) throw new Error("Phantom tidak ditemukan. Pasang Phantom (mode Devnet) atau pakai mode demo.");
      const { publicKey } = await p.connect();
      const wallet = publicKey.toString();
      const { message } = await api("/api/auth/nonce", { wallet });
      const { signature } = await p.signMessage(new TextEncoder().encode(message), "utf8"); // hanya tanda tangan pesan, bukan transaksi
      const bs58 = (await import("bs58")).default;
      login(await api("/api/auth/verify", { wallet, signature: bs58.encode(signature) }));
    } catch (e: any) { setErr(e.message ?? "Gagal connect wallet."); }
  }
  async function demo(role: string) { setErr(""); try { login(await api("/api/auth/demo", { role })); } catch (e: any) { setErr(e.message); } }

  const tabs: [Tab, string][] = s?.role === "admin"
    ? [["dashboard", "Dashboard"], ["penerima", "Penerima"], ["distribusi", "Distribusi"], ["audit", "Audit publik"], ["ai", "Tanya AI"]]
    : s?.role === "penerima" ? [["dashboard", "Bantuan saya"], ["audit", "Audit publik"], ["ai", "Tanya AI"]]
    : s ? [["audit", "Audit publik"], ["ai", "Tanya AI"]] : [["audit", "Audit publik"]];

  return (
    <div className="min-h-screen md:flex">
      <aside className="border-b border-slate-200 bg-slate-900 p-4 text-white md:w-56 md:border-b-0">
        <h1 className="text-xl font-bold">AidTrace</h1>
        <p className="mb-3 text-xs text-slate-300">Transparansi bantuan pendidikan</p>
        <nav className="flex gap-1 overflow-x-auto md:flex-col" aria-label="Navigasi">
          {tabs.map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`whitespace-nowrap rounded px-3 py-2 text-left text-sm ${tab === k ? "bg-slate-700" : "hover:bg-slate-800"}`}>{l}</button>)}
        </nav>
        <div className="mt-4 text-xs text-slate-300">
          {s ? <><p>Peran: <b>{s.role}</b></p><p className="break-all">{s.wallet.slice(0, 8)}…</p><button onClick={logout} className="mt-2 underline">Disconnect</button></>
            : <p>Belum terhubung</p>}
        </div>
      </aside>
      <main className="flex-1 space-y-4 p-4 md:p-6">
        {!s && (
          <Card title="Connect wallet">
            <p className="mb-3 text-sm text-slate-600">Aplikasi tidak pernah meminta private key atau seed phrase. Anda hanya menandatangani pesan login.</p>
            <div className="flex flex-wrap gap-2">
              <button onClick={phantom} className="rounded bg-violet-600 px-4 py-2 text-white">Connect Phantom</button>
              <button onClick={() => demo("admin")} className="rounded border px-3 py-2 text-sm">Demo: Admin</button>
              <button onClick={() => demo("penerima")} className="rounded border px-3 py-2 text-sm">Demo: Penerima</button>
              <button onClick={() => demo("publik")} className="rounded border px-3 py-2 text-sm">Demo: Auditor/Publik</button>
            </div>
            <Err m={err} />
          </Card>
        )}
        {tab === "dashboard" && s?.role === "admin" && <Dashboard />}
        {tab === "dashboard" && s?.role === "penerima" && <Saya />}
        {tab === "penerima" && s?.role === "admin" && <Penerima />}
        {tab === "distribusi" && s?.role === "admin" && <Distribusi />}
        {tab === "audit" && <Audit />}
        {tab === "ai" && s && <AI />}
        {SIM}
      </main>
    </div>
  );
}

function useLoad<T>(path: string, dep: unknown = 0) {
  const [d, setD] = useState<T | null>(null); const [e, setE] = useState(""); const [l, setL] = useState(true);
  useEffect(() => { setL(true); api<T>(path).then((x) => { setD(x); setE(""); }).catch((x) => setE(x.message)).finally(() => setL(false)); }, [path, dep]);
  return { d, e, l };
}

function Bars({ data }: { data: { bulan: string; jumlah: number }[] }) {
  if (!data.length) return <Empty t="Belum ada distribusi." />;
  const max = Math.max(...data.map((x) => x.jumlah));
  return <div className="flex h-40 items-end gap-3">{data.map((x) => (
    <div key={x.bulan} className="flex flex-1 flex-col items-center gap-1 text-xs">
      <div className="w-full rounded-t bg-violet-500" style={{ height: `${(x.jumlah / max) * 100}%` }} title={rupiah(x.jumlah)} /><span>{x.bulan}</span></div>))}</div>;
}

function Dashboard() {
  const { d, e, l } = useLoad<any>("/api/stats");
  if (l) return <p>Memuat…</p>; if (e) return <Err m={e} />; if (!d) return null;
  const tiles = [["Penerima", d.totalPenerima], ["Verified", d.byStatus.verified], ["Pending", d.byStatus.pending], ["Distribusi", d.totalDistribusi], ["Total dana", rupiah(d.totalDana)]];
  return <>
    <div className="grid grid-cols-2 gap-3 md:grid-cols-5">{tiles.map(([k, v]) => <Card key={k as string}><p className="text-xs text-slate-500">{k}</p><p className="text-lg font-bold">{v}</p></Card>)}</div>
    <Card title="Dana per bulan"><Bars data={d.perBulan} /></Card>
    <p className="text-sm">Integritas rantai bukti: {d.ledgerValid ? "✅ valid" : "❌ rusak"}</p>
  </>;
}

function Penerima() {
  const [v, setV] = useState(0);
  const { d, e, l } = useLoad<Rec[]>("/api/recipients", v);
  const [q, setQ] = useState(""); const [f, setF] = useState("");
  const [form, setForm] = useState({ nama: "", kode: "", jenjang: "SMA", institusi: "" });
  const [fe, setFe] = useState<Record<string, string>>({}); const [msg, setMsg] = useState(""); const [er, setEr] = useState("");
  async function add(ev: FormEvent) {
    ev.preventDefault(); setFe({}); setMsg(""); setEr("");
    try { await api("/api/recipients", form); setMsg("Penerima berhasil ditambahkan."); setForm({ nama: "", kode: "", jenjang: "SMA", institusi: "" }); setV(v + 1); }
    catch (x: any) { setFe(x.fields ?? {}); setEr(x.fields ? "" : x.message); }
  }
  async function status(id: string, st: string) { try { await api(`/api/recipients/${id}`, { status: st }, "PATCH"); setV(v + 1); } catch (x: any) { setEr(x.message); } }
  async function del(id: string) { try { await api(`/api/recipients/${id}`, undefined, "DELETE"); setV(v + 1); } catch (x: any) { setEr(x.message); } }
  const rows = (d ?? []).filter((r) => (!f || r.status === f) && (r.nama + r.kode).toLowerCase().includes(q.toLowerCase()));
  const inp = "w-full rounded border px-2 py-1.5 text-sm";
  return <>
    <Card title="Tambah penerima (data dummy)">
      <form onSubmit={add} className="grid gap-2 md:grid-cols-5" noValidate>
        {(["nama", "kode", "institusi"] as const).map((k) => <label key={k} className="text-sm capitalize">{k}<input className={inp} value={form[k]} onChange={(x) => setForm({ ...form, [k]: x.target.value })} />{fe[k] && <Err m={fe[k]} />}</label>)}
        <label className="text-sm">Jenjang<select className={inp} value={form.jenjang} onChange={(x) => setForm({ ...form, jenjang: x.target.value })}>{["SD", "SMP", "SMA", "Kuliah"].map((j) => <option key={j}>{j}</option>)}</select></label>
        <button className="self-end rounded bg-violet-600 px-3 py-2 text-white">Tambah</button>
      </form>
      {msg && <p role="status" className="mt-2 text-sm text-emerald-700">{msg}</p>}<Err m={er} />
    </Card>
    <Card title="Daftar penerima">
      <div className="mb-3 flex gap-2"><input className={inp} placeholder="Cari nama/kode" value={q} onChange={(x) => setQ(x.target.value)} />
        <select className={inp + " max-w-40"} value={f} onChange={(x) => setF(x.target.value)}><option value="">Semua status</option><option>pending</option><option>verified</option><option>rejected</option></select></div>
      {l ? <p>Memuat…</p> : e ? <Err m={e} /> : !rows.length ? <Empty t="Tidak ada penerima." /> :
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b text-slate-500"><th className="p-2">Kode</th><th>Nama</th><th>Jenjang</th><th>Status</th><th>Aksi</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id} className="border-b"><td className="p-2">{r.kode}</td><td>{r.nama}</td><td>{r.jenjang}</td><td><Badge s={r.status} /></td>
            <td className="space-x-2"><button className="text-emerald-700 underline" onClick={() => status(r.id, "verified")}>Verifikasi</button><button className="text-rose-700 underline" onClick={() => status(r.id, "rejected")}>Tolak</button><button className="text-slate-500 underline" onClick={() => del(r.id)}>Hapus</button></td></tr>)}</tbody></table></div>}
    </Card>
  </>;
}

function Distribusi() {
  const [v, setV] = useState(0);
  const recs = useLoad<Rec[]>("/api/recipients");
  const ds = useLoad<any[]>("/api/distributions", v);
  const [form, setForm] = useState({ recipientId: "", program: "", jumlah: "", tanggal: new Date().toISOString().slice(0, 10) });
  const [msg, setMsg] = useState(""); const [er, setEr] = useState("");
  async function add(ev: FormEvent) {
    ev.preventDefault(); setMsg(""); setEr("");
    if (!form.recipientId || !form.program || !form.jumlah) return setEr("Penerima, program, dan jumlah wajib diisi.");
    try { const d = await api("/api/distributions", { ...form, jumlah: Number(form.jumlah) }); setMsg(`Tercatat. Hash bukti: ${d.hash}`); setV(v + 1); } catch (x: any) { setEr(x.message); }
  }
  const inp = "w-full rounded border px-2 py-1.5 text-sm";
  const ok = (recs.d ?? []).filter((r) => r.status === "verified");
  return <>
    <Card title="Catat distribusi">
      <form onSubmit={add} className="grid gap-2 md:grid-cols-5" noValidate>
        <label className="text-sm">Penerima (verified)<select className={inp} value={form.recipientId} onChange={(x) => setForm({ ...form, recipientId: x.target.value })}><option value="">Pilih…</option>{ok.map((r) => <option key={r.id} value={r.id}>{r.kode} — {r.nama}</option>)}</select></label>
        <label className="text-sm">Program<input className={inp} value={form.program} onChange={(x) => setForm({ ...form, program: x.target.value })} /></label>
        <label className="text-sm">Jumlah (Rp)<input className={inp} inputMode="numeric" value={form.jumlah} onChange={(x) => setForm({ ...form, jumlah: x.target.value })} /></label>
        <label className="text-sm">Tanggal<input type="date" className={inp} value={form.tanggal} onChange={(x) => setForm({ ...form, tanggal: x.target.value })} /></label>
        <button className="self-end rounded bg-violet-600 px-3 py-2 text-white">Catat</button>
      </form>
      {msg && <p role="status" className="mt-2 break-all text-sm text-emerald-700">{msg}</p>}<Err m={er} />
    </Card>
    <Card title="Riwayat distribusi">{ds.l ? <p>Memuat…</p> : !ds.d?.length ? <Empty t="Belum ada distribusi." /> :
      <ul className="divide-y text-sm">{ds.d.map((d) => <li key={d.id} className="py-2"><b>{d.kode}</b> · {d.program} · {rupiah(d.jumlah)} · {d.tanggal}<br /><span className="break-all text-xs text-slate-500">hash {d.hash} · tx {d.tx}</span></li>)}</ul>}</Card>
  </>;
}

function Saya() {
  const { d, e, l } = useLoad<any>("/api/saya");
  if (l) return <p>Memuat…</p>; if (e) return <Err m={e} />; if (!d) return null;
  return <Card title="Status bantuan saya"><p>{d.penerima.kode} · {d.penerima.jenjang} · <Badge s={d.penerima.status} /></p>
    {!d.distribusi.length ? <Empty t="Belum ada distribusi untuk Anda." /> : <ul className="mt-3 text-sm">{d.distribusi.map((x: any) => <li key={x.id}>{x.program} — {rupiah(x.jumlah)} ({x.tanggal})</li>)}</ul>}</Card>;
}

function Audit() {
  const { d, e, l } = useLoad<any>("/api/public/audit");
  if (l) return <p>Memuat…</p>; if (e) return <Err m={e} />; if (!d) return null;
  return <>
    <Card title="Ringkasan transparansi"><p className="text-sm">{d.stats.totalDistribusi} distribusi · {rupiah(d.stats.totalDana)} · rantai bukti {d.stats.ledgerValid ? "valid ✅" : "rusak ❌"}</p><div className="mt-3"><Bars data={d.stats.perBulan} /></div></Card>
    <Card title="Distribusi (tanpa data pribadi)">{!d.distribusi.length ? <Empty t="Belum ada data." /> :
      <ul className="divide-y text-sm">{d.distribusi.map((x: any) => <li key={x.hash} className="py-2">{x.kode} · {x.program} · {rupiah(x.jumlah)}<br /><span className="break-all text-xs text-slate-500">{x.hash}</span></li>)}</ul>}</Card>
    <Card title="Audit trail"><ul className="space-y-1 text-xs">{d.audit.map((a: any, i: number) => <li key={i}>{new Date(a.ts).toLocaleString("id-ID")} · {a.action} · {a.target}</li>)}</ul></Card>
  </>;
}

function AI() {
  const [mode, setMode] = useState<"/api/tanya-rag" | "/api/agent">("/api/tanya-rag");
  const [q, setQ] = useState("Apa arti status pending?"); const [hash, setHash] = useState("");
  const [r, setR] = useState<any>(null); const [er, setEr] = useState(""); const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true); setEr(""); setR(null);
    try { setR(await api(mode, { pertanyaan: q, ...(mode === "/api/agent" && hash ? { hashHex: hash } : {}) })); } catch (x: any) { setEr(x.message); } finally { setBusy(false); }
  }
  return <Card title="Tanya AI (saran, bukan keputusan)">
    <div className="mb-2 flex gap-2 text-sm"><button onClick={() => setMode("/api/tanya-rag")} className={`rounded border px-2 py-1 ${mode === "/api/tanya-rag" ? "bg-slate-200" : ""}`}>Basis pengetahuan (RAG)</button>
      <button onClick={() => setMode("/api/agent")} className={`rounded border px-2 py-1 ${mode === "/api/agent" ? "bg-slate-200" : ""}`}>Cek bukti (agent)</button></div>
    {mode === "/api/agent" && <div className="mb-2 text-sm"><input type="file" onChange={async (x) => { const f = x.target.files?.[0]; setHash(f ? await sha256File(f) : ""); }} /><p className="text-xs text-slate-500">File tidak dikirim; hanya hash SHA-256: <span className="break-all">{hash || "-"}</span></p></div>}
    <textarea maxLength={500} className="w-full rounded border p-2 text-sm" rows={3} value={q} onChange={(x) => setQ(x.target.value)} />
    <button disabled={!q.trim() || busy} onClick={go} className="mt-2 rounded bg-violet-600 px-4 py-2 text-white disabled:opacity-50">{busy ? "Mikir dulu..." : "Tanya"}</button>
    <Err m={er} />
    {r && <div className="mt-3 text-sm"><p className="whitespace-pre-wrap break-words">{r.jawaban}</p>
      {r.sumber?.length > 0 && <p className="mt-1 text-xs text-slate-500">Sumber: {r.sumber.map((s: any) => `${s.id} ${s.judul}`).join(", ")}</p>}
      {r.jejak?.map((j: any, i: number) => <p key={i} className="break-all text-xs text-slate-500">AI memanggil {j.tool}: {JSON.stringify(j.output).slice(0, 120)}</p>)}</div>}
  </Card>;
}
