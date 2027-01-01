/** File-node helpers. On the server, file-node-host.ts replaces the stubs. */

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { checkFileContent, normalizeFilePath } from '../shared/file-tools';

export const dataDirStore = { value: '' };

export function setDataDir(dir: string): void {
  dataDirStore.value = dir;
}

export function currentDataDir(): string {
  return dataDirStore.value;
}

export async function fileRoot(dataDir: string): Promise<string> {
  const root = path.resolve(dataDir, 'files');
  await fs.mkdir(root, { recursive: true });
  return root;
}

export function resolveInside(root: string, relative: string): string {
  const candidate = path.resolve(root, relative);
  const rootWithSep = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  if (candidate !== root && !candidate.startsWith(rootWithSep)) {
    throw new Error('File path escapes the files folder.');
  }
  return candidate;
}

export async function readDataFile(dataDirOverride: string | undefined, relativePath: unknown): Promise<string> {
  const dataDir = dataDirOverride || dataDirStore.value;
  if (!dataDir) throw new Error('File access is only available in the server edition.');
  const root = await fileRoot(dataDir);
  const rel = normalizeFilePath(relativePath);
  const target = resolveInside(root, rel);
  let stat;
  try {
    stat = await fs.stat(target);
  } catch {
    throw new Error(`File "${rel}" was not found.`);
  }
  if (!stat.isFile()) throw new Error(`"${rel}" is not a file.`);
  if (stat.size > 1024 * 1024) throw new Error('File is too large (limit 1 MB).');
  return fs.readFile(target, 'utf8');
}

export async function writeDataFile(dataDirOverride: string | undefined, relativePath: unknown, content: unknown): Promise<{ path: string; bytes: number }> {
  const dataDir = dataDirOverride || dataDirStore.value;
  if (!dataDir) throw new Error('File access is only available in the server edition.');
  const root = await fileRoot(dataDir);
  const rel = normalizeFilePath(relativePath);
  const target = resolveInside(root, rel);
  const text = checkFileContent(content);
  await fs.mkdir(path.dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(temp, text, { encoding: 'utf8', mode: 0o600 });
  await fs.rename(temp, target);
  return { path: rel, bytes: Buffer.byteLength(text, 'utf8') };
}

export async function listDataFiles(dataDirOverride: string | undefined, prefix?: unknown): Promise<Array<{ path: string; size: number }>> {
  const dataDir = dataDirOverride || dataDirStore.value;
  if (!dataDir) throw new Error('File access is only available in the server edition.');
  const root = await fileRoot(dataDir);
  const relPrefix = prefix ? normalizeFilePath(prefix) : '';
  const base = relPrefix ? resolveInside(root, relPrefix) : root;
  const out: Array<{ path: string; size: number }> = [];
  async function walk(dir: string, depth: number) {
    if (depth > 12 || out.length >= 2000) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      if (relPrefix) throw new Error(`Folder "${relPrefix}" was not found.`);
      return;
    }
    for (const entry of entries) {
      if (out.length >= 2000) break;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full, depth + 1);
      else if (entry.isFile()) {
        const stat = await fs.stat(full);
        out.push({ path: path.relative(root, full).split(path.sep).join('/'), size: stat.size });
      }
    }
  }
  await walk(base, 0);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}
