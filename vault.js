// Per-user encrypted storage: IndexedDB + AES-256-GCM, key derived from a passphrase.
const DB = "codementor", DAY = 86400000, enc = new TextEncoder(), dec = new TextDecoder();
export const ITERATIONS = 600000;

let dbp;
function db() {
  return dbp ??= new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("users", { keyPath: "id" });
      r.result.createObjectStore("entries", { keyPath: "id" }).createIndex("user", "user");
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
async function tx(store, mode, fn) {
  const t = (await db()).transaction(store, mode);
  const req = fn(t.objectStore(store));
  return new Promise((ok, no) => {
    t.oncomplete = () => ok(req?.result);
    t.onerror = t.onabort = () => no(t.error);
  });
}
async function deriveKey(passphrase, salt) {
  const base = await crypto.subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
// The record id is bound in as additional data so ciphertexts cannot be swapped around.
async function seal(key, value, aad) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(aad) }, key, enc.encode(JSON.stringify(value)));
  return { iv, data };
}
async function open(key, box, aad) {
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: box.iv, additionalData: enc.encode(aad) }, key, box.data);
  return JSON.parse(dec.decode(plain));
}

export const getUser = id => tx("users", "readonly", s => s.get(id));

export async function createVault(id, passphrase) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(passphrase, salt);
  await tx("users", "readwrite", s => s.put({ id, salt, days: 7, check: null }));
  const user = await getUser(id);
  user.check = await seal(key, "ok", id);
  await tx("users", "readwrite", s => s.put(user));
  return { id, key, days: user.days };
}
export async function unlockVault(id, passphrase) {
  const user = await getUser(id);
  const key = await deriveKey(passphrase, user.salt);
  await open(key, user.check, id); // throws if the passphrase is wrong
  return { id, key, days: user.days };
}
// A private value such as an API key, encrypted with the same passphrase key.
export async function setSecret(vault, value) {
  const user = await getUser(vault.id);
  const secret = value ? await seal(vault.key, value, vault.id + "secret") : null;
  await tx("users", "readwrite", s => s.put({ ...user, secret }));
}
export async function getSecret(vault) {
  const { secret } = await getUser(vault.id);
  return secret ? open(vault.key, secret, vault.id + "secret") : null;
}
const records = userId => tx("entries", "readonly", s => s.index("user").getAll(userId));

export async function saveEntry(vault, value, created = Date.now()) {
  const id = crypto.randomUUID();
  const box = await seal(vault.key, value, vault.id + id);
  await tx("entries", "readwrite", s => s.put({ id, user: vault.id, created, expires: created + vault.days * DAY, ...box }));
  return id;
}
export async function updateEntry(vault, id, value) {
  const row = await tx("entries", "readonly", s => s.get(id));
  if (!row || row.user !== vault.id) return;
  const box = await seal(vault.key, value, vault.id + id);
  await tx("entries", "readwrite", s => s.put({ ...row, ...box }));
}
export const deleteEntry = id => tx("entries", "readwrite", s => s.delete(id));
export async function loadEntries(vault) {
  await purgeExpired();
  const rows = (await records(vault.id)).sort((a, b) => a.created - b.created);
  return Promise.all(rows.map(async r => ({ ...await open(vault.key, r, vault.id + r.id), id: r.id, created: r.created })));
}
// Expiry dates are not secret, so old data of every user can be removed without any key.
export async function purgeExpired(now = Date.now()) {
  const all = await tx("entries", "readonly", s => s.getAll());
  const old = all.filter(r => r.expires <= now);
  if (old.length) await tx("entries", "readwrite", s => { old.forEach(r => s.delete(r.id)); });
  return old.length;
}
export async function setRetention(vault, days) {
  vault.days = days;
  const user = await getUser(vault.id);
  await tx("users", "readwrite", s => s.put({ ...user, days }));
  const rows = await records(vault.id);
  await tx("entries", "readwrite", s => { rows.forEach(r => s.put({ ...r, expires: r.created + days * DAY })); });
  await purgeExpired();
}
export async function clearEntries(userId) {
  const rows = await records(userId);
  await tx("entries", "readwrite", s => { rows.forEach(r => s.delete(r.id)); });
}
export async function eraseUser(userId) {
  await clearEntries(userId);
  await tx("users", "readwrite", s => s.delete(userId));
}
