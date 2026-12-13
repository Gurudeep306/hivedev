// Secrets at rest (API keys, GitHub token): AES-256-GCM.
import crypto from "node:crypto";

export function makeVault(key) {
  return {
    seal(plain) {
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv("aes-256-gcm", key, iv);
      const enc = Buffer.concat([c.update(String(plain), "utf8"), c.final()]);
      return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), enc.toString("base64")].join(":");
    },
    open(sealed) {
      const [v, iv, tag, data] = String(sealed || "").split(":");
      if (v !== "v1" || !iv || !tag || !data) throw new Error("Unreadable secret");
      const d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
      d.setAuthTag(Buffer.from(tag, "base64"));
      return Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
    },
  };
}

export const last4 = (s) => String(s || "").trim().slice(-4);
