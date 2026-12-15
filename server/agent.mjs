// AI agent read-only: AI MEMINTA tool, kode backend yang MENJALANKAN dan memutuskan.
import { cariCatatan, susunKonteks } from "./rag.mjs";
import { normalizeHash } from "./ledger.mjs";
import { chat, SYSTEM_AGENT } from "./ai.mjs";

const TOOLS = [
  {
    type: "function",
    function: {
      name: "cek_bukti_ledger",
      description: "Cek apakah hash SHA-256 (64 hex) tercatat di ledger bukti AidTrace (simulasi devnet).",
      parameters: {
        type: "object",
        properties: { hash_hex: { type: "string" } },
        required: ["hash_hex"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "cari_pengetahuan_lokal",
      description: "Cari aturan/catatan sistem AidTrace berdasarkan kata kunci.",
      parameters: {
        type: "object",
        properties: { kata_kunci: { type: "string" } },
        required: ["kata_kunci"],
      },
    },
  },
];

export function buatTools(ledger, pencatatResmi) {
  return {
    cek_bukti_ledger({ hash_hex }, hashHexUser) {
      const h = normalizeHash(hash_hex);
      if (!h) return { error: "hash_hex harus 64 karakter heksadesimal." };
      if (hashHexUser && h !== hashHexUser)
        return { error: "Hash berbeda dengan yang diberikan pengguna. Pakai hash dari pesan pengguna." };
      const e = ledger.find(h);
      if (!e) return { tercatat: false };
      return {
        tercatat: true,
        pencatat_resmi: pencatatResmi.has(e.recorder), // ditentukan KODE, bukan model
        waktu: e.ts,
        slot: e.slot,
        simulasi: true,
      };
    },
    cari_pengetahuan_lokal({ kata_kunci }) {
      return { catatan: susunKonteks(cariCatatan(String(kata_kunci ?? ""))) || "Tidak ada catatan yang cocok." };
    },
  };
}

export async function jalankanAgent({ pertanyaan, hashHex, ledger, pencatatResmi, chatFn = chat }) {
  const tools = buatTools(ledger, pencatatResmi);
  const jejak = [];
  const messages = [
    { role: "system", content: SYSTEM_AGENT },
    { role: "user", content: hashHex ? `${pertanyaan}\n\nHash dokumen: ${hashHex}` : pertanyaan },
  ];
  for (let putaran = 0; putaran < 5; putaran++) {
    const res = await chatFn(messages, { tools: TOOLS, tool_choice: "auto", temperature: 0.2 });
    const msg = res.choices[0].message;
    if (!msg.tool_calls?.length) return { jawaban: msg.content ?? "", jejak };
    messages.push(msg);
    for (const call of msg.tool_calls) {
      let output;
      try {
        const args = JSON.parse(call.function.arguments || "{}");
        const fn = tools[call.function.name];
        output = fn ? fn(args, hashHex) : { error: "Tool tidak dikenal." };
      } catch (e) {
        output = { error: "Argumen tool tidak valid." };
      }
      jejak.push({ tool: call.function.name, output });
      messages.push({ role: "tool", tool_call_id: call.id, name: call.function.name, content: JSON.stringify(output) });
    }
  }
  return { jawaban: "Agent berhenti karena terlalu banyak langkah. Coba pertanyaan yang lebih spesifik.", jejak };
}
