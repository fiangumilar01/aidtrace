// Autentikasi berbasis tanda tangan wallet (signMessage). Server TIDAK pernah
// memegang private key; hanya memverifikasi tanda tangan dengan public key.
import { randomBytes } from "node:crypto";
import nacl from "tweetnacl";
import bs58 from "bs58";

const NONCE_TTL = 5 * 60_000;
const SESSION_TTL = 60 * 60_000;

export function createAuth({ adminWallets = [], demoMode = false, store }) {
  const nonces = new Map(); // publicKey -> {nonce, exp}
  const sessions = new Map(); // token -> {role, wallet, recipientId, exp}

  const issue = (role, wallet, recipientId = null) => {
    const token = randomBytes(32).toString("hex");
    sessions.set(token, { role, wallet, recipientId, exp: Date.now() + SESSION_TTL });
    return { token, role, wallet, recipientId };
  };

  const roleFor = (wallet) => {
    if (adminWallets.includes(wallet)) return { role: "admin", recipientId: null };
    const r = store.recipients.find((x) => x.wallet === wallet);
    if (r) return { role: "penerima", recipientId: r.id };
    return { role: "publik", recipientId: null };
  };

  const message = (nonce) => `Masuk ke AidTrace.\nNonce: ${nonce}\nTanda tangan ini TIDAK mengirim transaksi.`;

  return {
    demoMode,
    nonce(wallet) {
      try {
        if (bs58.decode(wallet).length !== 32) throw new Error();
      } catch {
        return null;
      }
      const nonce = randomBytes(16).toString("hex");
      nonces.set(wallet, { nonce, exp: Date.now() + NONCE_TTL });
      return { nonce, message: message(nonce) };
    },
    verify(wallet, signatureB58) {
      const n = nonces.get(wallet);
      if (!n || n.exp < Date.now()) return null;
      nonces.delete(wallet); // sekali pakai
      try {
        const ok = nacl.sign.detached.verify(
          new TextEncoder().encode(message(n.nonce)),
          bs58.decode(signatureB58),
          bs58.decode(wallet),
        );
        if (!ok) return null;
      } catch {
        return null;
      }
      const { role, recipientId } = roleFor(wallet);
      return issue(role, wallet, recipientId);
    },
    demo(role) {
      if (!demoMode) return null;
      if (role === "admin") return issue("admin", "DEMOADMIN1111111111111111111111111111111111");
      if (role === "penerima") {
        const r = store.recipients.find((x) => x.kode === "PNR-001");
        return issue("penerima", "DEMOPENERIMA11111111111111111111111111111111", r?.id ?? null);
      }
      return issue("publik", "DEMOPUBLIK111111111111111111111111111111111");
    },
    session(token) {
      const s = sessions.get(token);
      if (!s) return null;
      if (s.exp < Date.now()) {
        sessions.delete(token);
        return null;
      }
      return s;
    },
    logout: (token) => sessions.delete(token),
  };
}
