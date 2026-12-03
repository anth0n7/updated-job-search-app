import { createHmac } from "node:crypto";
import { isIPv6 } from "node:net";
import type { Request } from "express";

// The client's address. Vercel sets X-Real-IP to the address it saw, overwriting any value
// the client sent, so it can't be spoofed there. Locally the socket address is the client.
export function clientAddress(req: Request): string {
  const header = req.headers["x-real-ip"];
  return (typeof header === "string" && header) || req.socket.remoteAddress || "unknown";
}

// What demo limits count a client as: an IPv4 address, or an IPv6 address's /64 network,
// since one connection is usually handed a whole /64 and can pick any address in it.
function limitKey(address: string): string {
  const mappedV4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mappedV4) return mappedV4[1]!;
  if (!isIPv6(address)) return address;
  const [head = "", tail] = address.toLowerCase().split("::");
  const headGroups = head ? head.split(":") : [];
  const tailGroups = tail ? tail.split(":") : [];
  const zeros = Array<string>(8 - headGroups.length - tailGroups.length).fill("0");
  const groups = tail === undefined ? headGroups : [...headGroups, ...zeros, ...tailGroups];
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

// A keyed hash of a client address, so demo limits can count addresses without storing them.
// The key is derived from the session secret: anyone without it can't test guessed addresses.
export function createAddressHasher(secret: string): (address: string) => string {
  const key = createHmac("sha256", secret).update("demo-ip-hash").digest();
  return (address) => createHmac("sha256", key).update(limitKey(address)).digest("base64url");
}
