import { mkdir, writeFile, readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";

export function objectPath(key: string) {
  if (!/^[a-f0-9-]{36}\/[a-f0-9]{64}\.pdf$/.test(key)) throw new Error("Invalid object key");
  const root = resolve(/* turbopackIgnore: true */ process.env.STORAGE_ROOT || ".private");
  const publicRoot = resolve("public");
  if (root === publicRoot || root.startsWith(publicRoot + sep)) throw new Error("Storage must be private");
  return resolve(root, key);
}
export async function storePdf(key: string, bytes: Buffer) {
  const path = objectPath(key);
  await mkdir(resolve(path, ".."), { recursive: true, mode: 0o700 });
  try { await writeFile(path, bytes, { flag: "wx", mode: 0o600 }); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    const existing = await readFile(/* turbopackIgnore: true */ path);
    if (!existing.equals(bytes)) throw new Error("Stored object mismatch");
  }
}
