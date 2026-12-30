import crypto from "node:crypto";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import type { ChainWalletAccount } from "@payfair/shared";

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const MASK_64 = (1n << 64n) - 1n;

// --- Pure-TS Keccak-256 (Ethereum padding 0x01, NOT NIST SHA3 0x06) ---
const KECCAK_RC: readonly bigint[] = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];

const KECCAK_ROTC: readonly number[] = [
  1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 2, 14,
  27, 41, 56, 8, 25, 43, 62, 18, 39, 61, 20, 44,
];

const KECCAK_PILN: readonly number[] = [
  10, 7, 11, 17, 18, 3, 5, 16, 8, 21, 24, 4,
  15, 23, 19, 13, 12, 2, 20, 14, 22, 9, 6, 1,
];

function rotl64(x: bigint, n: number): bigint {
  const shift = BigInt(n);
  return ((x << shift) | (x >> (64n - shift))) & MASK_64;
}

function rotr64(x: bigint, n: number): bigint {
  const shift = BigInt(n);
  return ((x >> shift) | (x << (64n - shift))) & MASK_64;
}

function keccakF1600(st: bigint[]): void {
  const bc = new Array<bigint>(5);
  for (let round = 0; round < 24; round++) {
    for (let i = 0; i < 5; i++) {
      bc[i] = st[i] ^ st[i + 5] ^ st[i + 10] ^ st[i + 15] ^ st[i + 20];
    }
    for (let i = 0; i < 5; i++) {
      const t = bc[(i + 4) % 5] ^ rotl64(bc[(i + 1) % 5], 1);
      for (let j = 0; j < 25; j += 5) st[j + i] ^= t;
    }
    let t = st[1];
    for (let i = 0; i < 24; i++) {
      const j = KECCAK_PILN[i];
      bc[0] = st[j];
      st[j] = rotl64(t, KECCAK_ROTC[i]);
      t = bc[0];
    }
    for (let j = 0; j < 25; j += 5) {
      for (let i = 0; i < 5; i++) bc[i] = st[j + i];
      for (let i = 0; i < 5; i++) {
        st[j + i] ^= (~bc[(i + 1) % 5] & MASK_64) & bc[(i + 2) % 5];
      }
    }
    st[0] ^= KECCAK_RC[round];
  }
}

export function keccak256(input: Uint8Array): Buffer {
  const rate = 136; // 1088 bits for Keccak-256
  const st = new Array<bigint>(25).fill(0n);

  const paddedLen = Math.ceil((input.length + 1) / rate) * rate;
  const padded = Buffer.alloc(paddedLen);
  Buffer.from(input).copy(padded);
  padded[input.length] ^= 0x01;
  padded[paddedLen - 1] ^= 0x80;

  for (let offset = 0; offset < paddedLen; offset += rate) {
    for (let i = 0; i < rate / 8; i++) {
      st[i] ^= padded.readBigUInt64LE(offset + i * 8);
    }
    keccakF1600(st);
  }

  const out = Buffer.alloc(32);
  for (let i = 0; i < 4; i++) {
    out.writeBigUInt64LE(st[i], i * 8);
  }
  return out;
}

// --- Pure-TS BLAKE2b-256 (RFC 7693, 32-byte digest for Sui Ed25519 addresses) ---
const BLAKE2B_IV: readonly bigint[] = [
  0x6a09e667f3bcc908n, 0xbb67ae8584caa73bn, 0x3c6ef372fe94f82bn, 0xa54ff53a5f1d36f1n,
  0x510e527fade682d1n, 0x9b05688c2b3e6c1fn, 0x1f83d9abfb41bd6bn, 0x5be0cd19137e2179n,
];

const BLAKE2B_SIGMA: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
  [11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4],
  [7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8],
  [9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13],
  [2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9],
  [12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11],
  [13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10],
  [6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5],
  [10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
];

function blake2bG(v: bigint[], a: number, b: number, c: number, d: number, x: bigint, y: bigint): void {
  v[a] = (v[a] + v[b] + x) & MASK_64;
  v[d] = rotr64(v[d] ^ v[a], 32);
  v[c] = (v[c] + v[d]) & MASK_64;
  v[b] = rotr64(v[b] ^ v[c], 24);
  v[a] = (v[a] + v[b] + y) & MASK_64;
  v[d] = rotr64(v[d] ^ v[a], 16);
  v[c] = (v[c] + v[d]) & MASK_64;
  v[b] = rotr64(v[b] ^ v[c], 63);
}

function blake2bCompress(h: bigint[], block: Buffer, t: bigint, isLast: boolean): void {
  const v = new Array<bigint>(16);
  for (let i = 0; i < 8; i++) {
    v[i] = h[i];
    v[i + 8] = BLAKE2B_IV[i];
  }
  v[12] ^= t & MASK_64;
  v[13] ^= t >> 64n;
  if (isLast) v[14] ^= MASK_64;

  const m = new Array<bigint>(16);
  for (let i = 0; i < 16; i++) {
    m[i] = block.readBigUInt64LE(i * 8);
  }

  for (let r = 0; r < 12; r++) {
    const s = BLAKE2B_SIGMA[r];
    blake2bG(v, 0, 4, 8, 12, m[s[0]], m[s[1]]);
    blake2bG(v, 1, 5, 9, 13, m[s[2]], m[s[3]]);
    blake2bG(v, 2, 6, 10, 14, m[s[4]], m[s[5]]);
    blake2bG(v, 3, 7, 11, 15, m[s[6]], m[s[7]]);
    blake2bG(v, 0, 5, 10, 15, m[s[8]], m[s[9]]);
    blake2bG(v, 1, 6, 11, 12, m[s[10]], m[s[11]]);
    blake2bG(v, 2, 7, 8, 13, m[s[12]], m[s[13]]);
    blake2bG(v, 3, 4, 9, 14, m[s[14]], m[s[15]]);
  }

  for (let i = 0; i < 8; i++) {
    h[i] ^= v[i] ^ v[i + 8];
  }
}

export function blake2b256(input: Uint8Array): Buffer {
  const h = [...BLAKE2B_IV];
  h[0] ^= 0x01010020n; // fanout=1, depth=1, digest_len=32

  const data = Buffer.from(input);
  const blockCount = Math.max(1, Math.ceil(data.length / 128));
  for (let i = 0; i < blockCount; i++) {
    const start = i * 128;
    const end = Math.min(data.length, start + 128);
    const block = Buffer.alloc(128);
    data.copy(block, 0, start, end);
    const isLast = i === blockCount - 1;
    blake2bCompress(h, block, BigInt(end), isLast);
  }

  const out = Buffer.alloc(32);
  for (let i = 0; i < 4; i++) {
    out.writeBigUInt64LE(h[i], i * 8);
  }
  return out;
}

export function encodeBase58(bytes: Uint8Array): string {
  let num = 0n;
  for (const b of bytes) {
    num = (num << 8n) + BigInt(b);
  }
  let encoded = "";
  while (num > 0n) {
    const rem = Number(num % 58n);
    num = num / 58n;
    encoded = BASE58_ALPHABET[rem] + encoded;
  }
  for (const b of bytes) {
    if (b === 0) encoded = "1" + encoded;
    else break;
  }
  return encoded || "1";
}

// PKCS#8 DER prefix for a 32-byte raw Ed25519 private key seed
const ED25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

function ed25519PublicKeyFromSeed(seed32: Buffer): Buffer {
  const pkcs8 = Buffer.concat([ED25519_PKCS8_PREFIX, seed32]);
  const privKey = crypto.createPrivateKey({ key: pkcs8, format: "der", type: "pkcs8" });
  const pubKey = crypto.createPublicKey(privKey);
  const spki = pubKey.export({ type: "spki", format: "der" });
  return spki.subarray(spki.length - 32);
}

export function toEip55Address(rawHex40: string): string {
  const lower = rawHex40.toLowerCase();
  const hashHex = keccak256(Buffer.from(lower, "ascii")).toString("hex");
  let out = "0x";
  for (let i = 0; i < 40; i++) {
    out += parseInt(hashHex[i], 16) >= 8 ? lower[i].toUpperCase() : lower[i];
  }
  return out;
}

export function deriveEvmAddressFromSecret(secretHex: string): string | null {
  const clean = secretHex.startsWith("0x") ? secretHex.slice(2) : secretHex;
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) return null;
  try {
    const ecdh = crypto.createECDH("secp256k1");
    ecdh.setPrivateKey(Buffer.from(clean, "hex"));
    const uncompressed = ecdh.getPublicKey(); // 65 bytes: 0x04 || X(32) || Y(32)
    if (uncompressed.length !== 65 || uncompressed[0] !== 0x04) return null;
    const hash = keccak256(uncompressed.subarray(1));
    return toEip55Address(hash.subarray(12).toString("hex"));
  } catch {
    return null;
  }
}

export function deriveSolanaAddressFromSecret(secretHex: string): string | null {
  if (!/^[0-9a-fA-F]{64}$/.test(secretHex)) return null;
  try {
    const rawPub = ed25519PublicKeyFromSeed(Buffer.from(secretHex, "hex"));
    return encodeBase58(rawPub);
  } catch {
    return null;
  }
}

export function deriveSuiAddressFromSecret(secret: string): string | null {
  const clean = secret.startsWith("suiprivkey1") ? secret.slice("suiprivkey1".length) : secret;
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) return null;
  try {
    const rawPub = ed25519PublicKeyFromSeed(Buffer.from(clean, "hex"));
    const flagged = Buffer.concat([Buffer.from([0x00]), rawPub]);
    return `0x${blake2b256(flagged).toString("hex")}`;
  } catch {
    return null;
  }
}

/**
 * Generates a cryptographically valid keypair and derived address for supported chain families.
 * TON is intentionally left unprovisioned (empty address) until real TON wallet contract
 * derivation or non-custodial TON Connect is integrated.
 */
export function generateValidChainKeypair(family: ChainWalletAccount["family"]): {
  address: string;
  secretKey: string | null;
} {
  if (family === "EVM") {
    const ecdh = crypto.createECDH("secp256k1");
    ecdh.generateKeys();
    const secret = `0x${ecdh.getPrivateKey().toString("hex").padStart(64, "0")}`;
    const address = deriveEvmAddressFromSecret(secret);
    if (!address) throw new Error("Failed to derive valid EVM address.");
    return { address, secretKey: secret };
  }

  if (family === "SVM") {
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
    const spki = publicKey.export({ type: "spki", format: "der" });
    const rawPub = spki.subarray(spki.length - 32);
    const pkcs8 = privateKey.export({ type: "pkcs8", format: "der" });
    const rawSec = pkcs8.subarray(pkcs8.length - 32);
    return {
      address: encodeBase58(rawPub),
      secretKey: Buffer.from(rawSec).toString("hex"),
    };
  }

  if (family === "MOVE") {
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
    const spki = publicKey.export({ type: "spki", format: "der" });
    const rawPub = spki.subarray(spki.length - 32);
    const flagged = Buffer.concat([Buffer.from([0x00]), rawPub]);
    const suiAddr = `0x${blake2b256(flagged).toString("hex")}`;
    const pkcs8 = privateKey.export({ type: "pkcs8", format: "der" });
    const rawSec = pkcs8.subarray(pkcs8.length - 32);
    return {
      address: suiAddr,
      secretKey: `suiprivkey1${Buffer.from(rawSec).toString("hex")}`,
    };
  }

  if (family === "STELLAR") {
    const kp = Keypair.random();
    return { address: kp.publicKey(), secretKey: kp.secret() };
  }

  // TON: Do not generate simulated/unspendable random addresses.
  return { address: "", secretKey: null };
}

/**
 * Verifies that an address is cryptographically valid and (when a custodial secret is present)
 * matches the public address derived from that secret key.
 */
export function verifyChainAddressIntegrity(
  family: ChainWalletAccount["family"],
  address: string,
  plaintextSecret: string | null
): boolean {
  if (!address || typeof address !== "string") return false;

  if (family === "STELLAR") {
    if (!StrKey.isValidEd25519PublicKey(address)) return false;
    if (!plaintextSecret) return true; // External Freighter wallet
    if (!StrKey.isValidEd25519SecretSeed(plaintextSecret)) return false;
    try {
      return Keypair.fromSecret(plaintextSecret).publicKey() === address;
    } catch {
      return false;
    }
  }

  if (family === "EVM") {
    if (!/^0x[0-9a-fA-F]{40}$/.test(address)) return false;
    if (!plaintextSecret) return false;
    const derived = deriveEvmAddressFromSecret(plaintextSecret);
    return derived !== null && derived.toLowerCase() === address.toLowerCase();
  }

  if (family === "SVM") {
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) return false;
    if (!plaintextSecret) return false;
    return deriveSolanaAddressFromSecret(plaintextSecret) === address;
  }

  if (family === "MOVE") {
    if (!/^0x[0-9a-fA-F]{64}$/.test(address)) return false;
    if (!plaintextSecret) return false;
    const derived = deriveSuiAddressFromSecret(plaintextSecret);
    return derived !== null && derived.toLowerCase() === address.toLowerCase();
  }

  // TON addresses are not yet cryptographically provisioned/verifiable in PayEven.
  return false;
}
