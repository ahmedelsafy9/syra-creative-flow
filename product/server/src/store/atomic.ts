import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

let n = 0;

/** Writes a file so a crash leaves either the old or the new content, never half of it. */
export async function writeFileAtomic(file: string, data: string | Uint8Array): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${++n}.tmp`;
  await writeFile(tmp, data);
  await rename(tmp, file);
}

export function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  return writeFileAtomic(file, JSON.stringify(value, null, 1));
}
