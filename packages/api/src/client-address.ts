import { createHmac } from "node:crypto";
import type { Request } from "express";

// The client's address. Vercel sets X-Real-IP to the address it saw, overwriting any value
// the client sent, so it can't be spoofed there. Locally the socket address is the client.
export function clientAddress(req: Request): string {
  const header = req.headers["x-real-ip"];
  return (typeof header === "string" && header) || req.socket.remoteAddress || "unknown";
}

// A keyed hash of a client address, so demo limits can count addresses without storing them.
// The key is derived from the session secret: anyone without it can't test guessed addresses.
export function createAddressHasher(secret: string): (address: string) => string {
  const key = createHmac("sha256", secret).update("demo-ip-hash").digest();
  return (address) => createHmac("sha256", key).update(address).digest("base64url");
}
