// RAG sederhana berbasis kata kunci (tanpa database vektor).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const catatan = JSON.parse(
  readFileSync(fileURLToPath(new URL("./data/pengetahuan-lokal.json", import.meta.url)), "utf8"),
);

const STOP = new Set(
  "yang dan dari ini itu apa apakah gimana bagaimana dengan untuk atau nggak tidak kalau ada adalah saya aku kamu bisa aidtrace sistem masih siapa kapan mana juga".split(" "),
);

const tokens = (t) =>
  t
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(" ")
    .filter((w) => w.length >= 3 && !STOP.has(w));

const cocok = (a, b) => a === b || (a.length >= 4 && b.startsWith(a)) || (b.length >= 4 && a.startsWith(b));

export function cariCatatan(pertanyaan, maks = 3) {
  const q = tokens(pertanyaan);
  return catatan
    .map((c) => {
      const kata = new Set([...tokens(c.judul), ...c.kata_kunci.flatMap(tokens), ...tokens(c.isi)]);
      const skor = q.filter((w) => [...kata].some((k) => cocok(w, k))).length;
      return { c, skor };
    })
    .filter((x) => x.skor > 0)
    .sort((a, b) => b.skor - a.skor)
    .slice(0, maks)
    .map((x) => x.c);
}

export const susunKonteks = (daftar) =>
  daftar.map((c) => `[${c.id}] ${c.judul} (${c.jenis}; sumber: ${c.sumber})\n${c.isi}`).join("\n\n");
