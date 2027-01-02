/**
 * Browser stand-in for server/file-node.ts. The web build aliases ./file-node
 * to this module so the static bundle has no Node fs or path code. File steps
 * need the server edition and stop with a clear message.
 */

const SERVER_ONLY = 'File access is only available in the server edition.';

export const dataDirStore = { value: '' };

export function setDataDir(_dir: string): void {
  // The browser edition has no data folder.
}

export function currentDataDir(): string {
  return '';
}

export async function fileRoot(_dataDir: string): Promise<string> {
  throw new Error(SERVER_ONLY);
}

export function resolveInside(_root: string, _relative: string): string {
  throw new Error(SERVER_ONLY);
}

export async function readDataFile(_dataDirOverride: string | undefined, _relativePath: unknown): Promise<string> {
  throw new Error(SERVER_ONLY);
}

export async function writeDataFile(
  _dataDirOverride: string | undefined,
  _relativePath: unknown,
  _content: unknown,
): Promise<{ path: string; bytes: number }> {
  throw new Error(SERVER_ONLY);
}

export async function listDataFiles(
  _dataDirOverride: string | undefined,
  _prefix?: unknown,
): Promise<Array<{ path: string; size: number }>> {
  throw new Error(SERVER_ONLY);
}
