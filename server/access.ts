import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

export interface AccessKeyResolution {
  accessKey?: string;
  /** True when this call created the key file. */
  generated: boolean;
  /** Path of the generated key file, when one is used. */
  keyFile?: string;
}

/**
 * Resolve the studio access key.
 * - TERRESSAMATION_ACCESS_KEY always wins.
 * - In production a key is generated and saved to <dataDir>/access-key.txt
 *   (mode 600) unless TERRESSAMATION_ALLOW_OPEN=true is set explicitly.
 * - Development stays open unless TERRESSAMATION_ACCESS_KEY is set.
 */
export function resolveAccessKey(
  dataDir: string,
  isProd: boolean,
  env: NodeJS.ProcessEnv = process.env,
): AccessKeyResolution {
  const fromEnv = env.TERRESSAMATION_ACCESS_KEY?.trim();
  if (fromEnv) return { accessKey: fromEnv, generated: false };
  if (!isProd || env.TERRESSAMATION_ALLOW_OPEN === 'true') return { generated: false };

  const keyFile = path.join(path.resolve(dataDir), 'access-key.txt');
  try {
    const existing = fs.readFileSync(keyFile, 'utf8').trim();
    if (existing) return { accessKey: existing, generated: false, keyFile };
  } catch {
    // Not created yet, or unreadable. A new key is generated below.
  }

  const accessKey = randomBytes(24).toString('base64url');
  fs.mkdirSync(path.dirname(keyFile), { recursive: true, mode: 0o700 });
  fs.writeFileSync(keyFile, `${accessKey}\n`, { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(keyFile, 0o600);
  } catch {
    // Some filesystems do not support chmod.
  }
  return { accessKey, generated: true, keyFile };
}
