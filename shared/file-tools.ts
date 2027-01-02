/** Safe path helpers for the File node. The actual file I/O stays in server/file-node.ts. */

export function normalizeFilePath(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!raw) throw new Error('File path is empty.');
  if (raw.length > 512) throw new Error('File path is too long.');
  if (raw.includes('\u0000')) throw new Error('File path has an invalid character.');
  const slashed = raw.replace(/\\/g, '/');
  if (slashed.startsWith('/')) {
    throw new Error('File path must be relative to the files folder, without a leading "/".');
  }
  if (/^[A-Za-z]:/.test(slashed)) {
    throw new Error('File path must be relative to the files folder, without a drive letter.');
  }
  const normalized = slashed.replace(/^\.\/+/, '');
  const parts = normalized.split('/').filter((part) => part.length > 0);
  if (!parts.length) throw new Error('File path is empty.');
  if (parts.some((part) => part === '..' || part === '.')) throw new Error('File path cannot contain ".." or "." segments.');
  if (parts.length > 12) throw new Error('File path is too deep.');
  return parts.join('/');
}

export const FILE_CONTENT_LIMIT = 1024 * 1024;
export const FILE_NAME_LIMIT = 255;

export function checkFileContent(value: unknown): string {
  const text = String(value ?? '');
  if (text.length > FILE_CONTENT_LIMIT) throw new Error('File content is too large (limit 1 MB).');
  return text;
}
