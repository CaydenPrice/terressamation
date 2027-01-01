/**
 * Find likely secrets left in exported workflow JSON. Findings only name the
 * kind of secret and the field that holds it; secret values are never returned.
 */

export interface ExportSecretFinding {
  /** Step and field label, for example `Step “Draft email” · prompt`. */
  where: string;
  /** Short labels for the kinds of secret found, such as `API key`. */
  kinds: string[];
}

interface SecretRule {
  kind: string;
  pattern: RegExp;
}

const KNOWN_SECRET_RULES: SecretRule[] = [
  { kind: 'API key', pattern: /\bsk-(?:live-|test-|proj-)?[A-Za-z0-9_-]{16,}\b/ },
  { kind: 'API key', pattern: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/ },
  { kind: 'webhook secret', pattern: /\bwhsec_[A-Za-z0-9]{16,}\b/ },
  { kind: 'access token', pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { kind: 'access token', pattern: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { kind: 'access token', pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { kind: 'API key', pattern: /\bAIza[0-9A-Za-z_-]{20,}\b/ },
  { kind: 'AWS access key', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { kind: 'access token', pattern: /\bya29\.[A-Za-z0-9_-]{20,}\b/ },
  { kind: 'access token', pattern: /\bglpat-[A-Za-z0-9_-]{16,}\b/ },
  { kind: 'access token', pattern: /\bnpm_[A-Za-z0-9]{20,}\b/ },
  { kind: 'API key', pattern: /\bSG\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
  { kind: 'JWT', pattern: /\beyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
  { kind: 'private key', pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { kind: 'Slack webhook', pattern: /hooks\.slack\.com\/(?:services|workflows|triggers)\/[A-Za-z0-9/_-]{8,}/i },
  { kind: 'Discord webhook', pattern: /discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9._-]{8,}/i },
];

const BEARER_RE = /\b(Bearer|Basic)\s+([A-Za-z0-9._~+/=-]{12,})/g;
const URL_RE = /https?:\/\/(?:\{\{[^}]*\}\}|[^\s"'<>])+/gi;
const ASSIGNMENT_RE =
  /\b([A-Za-z][A-Za-z0-9_-]{2,40})(\s*[:=]\s*)(?:"([^"\n]{4,})"|'([^'\n]{4,})'|([^\s"'&,;<>()\[\]{}]+))/g;
const TYPE_WORDS = /^(?:string|number|boolean|unknown|any|null|undefined|true|false|object|void|never)$/i;

function compactName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isSensitiveKeyName(name: string): boolean {
  const compact = compactName(name);
  if (!compact) return false;
  if (
    /secret|password|passwd|passcode|passphrase|credential|apikey|authkey|clientkey|consumerkey|privatekey|accesskey|signingkey|encryptionkey|masterkey|licensekey|servicekey|subscriptionkey|sessionkey|sharedkey|accountkey|storagekey|webhookurl|webhookuri/.test(
      compact,
    )
  ) {
    return true;
  }
  if (/authtoken|accesstoken|refreshtoken|idtoken|bearertoken|sessiontoken|oauthtoken/.test(compact)) return true;
  if (compact === 'token' || compact === 'pwd' || compact.endsWith('pwd')) return true;
  if (compact.endsWith('token') && !compact.endsWith('tokens')) return true;
  if (/^(authorization|proxyauthorization|cookie|setcookie)$/.test(compact)) return true;
  return false;
}

function isSensitiveQueryName(name: string): boolean {
  const compact = compactName(name);
  if (!compact) return false;
  if (
    compact === 'key' ||
    compact === 'code' ||
    compact === 'sig' ||
    compact === 'signature' ||
    compact === 'auth' ||
    compact === 'session' ||
    compact === 'sessionid' ||
    compact === 'cookie' ||
    compact === 'setcookie'
  ) {
    return true;
  }
  if (
    /secret|password|passwd|passcode|passphrase|credential|apikey|authkey|clientkey|consumerkey|privatekey|accesskey|signingkey|encryptionkey|masterkey|licensekey|servicekey|subscriptionkey|sessionkey|sharedkey|accountkey|storagekey/.test(
      compact,
    )
  ) {
    return true;
  }
  if (/token|signature/.test(compact)) return true;
  if (compact === 'pwd' || compact.endsWith('pwd')) return true;
  return false;
}

function hasBearerToken(text: string): boolean {
  for (const match of text.matchAll(BEARER_RE)) {
    const token = match[2];
    if (!token || token === '[redacted]' || /[{}]/.test(token)) continue;
    const looksLikeToken = /[0-9._~+/=-]/.test(token) || (/[a-z]/.test(token) && /[A-Z]/.test(token));
    if (looksLikeToken) return true;
  }
  return false;
}

function decodePart(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
}

function hasUrlSecret(text: string): boolean {
  for (const match of text.matchAll(URL_RE)) {
    const url = match[0];
    if (/^https?:\/\/[^/\s?#@]+@/i.test(url)) return true;
    const queryStart = url.indexOf('?');
    if (queryStart < 0) continue;
    const hashStart = url.indexOf('#', queryStart);
    const query = url.slice(queryStart + 1, hashStart >= 0 ? hashStart : undefined);
    for (const part of query.split('&')) {
      const eq = part.indexOf('=');
      if (eq <= 0) continue;
      const key = decodePart(part.slice(0, eq));
      const value = decodePart(part.slice(eq + 1));
      if (!isSensitiveQueryName(key)) continue;
      if (!value || value === '[redacted]' || /\{\{[\s\S]*?\}\}/.test(value)) continue;
      return true;
    }
  }
  return false;
}

function looksLikeLiteralAssignmentValue(value: string, quoted: boolean): boolean {
  if (!value || value === '[redacted]' || /\{\{[\s\S]*?\}\}/.test(value)) return false;
  if (/^[\[{$]/.test(value)) return false;
  if (TYPE_WORDS.test(value)) return false;
  if (quoted) return true;
  if (/[.$]/.test(value)) return false;
  const hasDigitOrSymbol = /[0-9_\-/+=~^*!@#%]/.test(value);
  const mixedCase = /[a-z]/.test(value) && /[A-Z]/.test(value);
  return hasDigitOrSymbol || mixedCase;
}

function hasInlineSecretAssignment(text: string): boolean {
  for (const match of text.matchAll(ASSIGNMENT_RE)) {
    if (!isSensitiveKeyName(match[1])) continue;
    if (match[3] !== undefined) {
      if (looksLikeLiteralAssignmentValue(match[3], true)) return true;
    } else if (match[4] !== undefined) {
      if (looksLikeLiteralAssignmentValue(match[4], true)) return true;
    } else if (match[5] !== undefined) {
      if (looksLikeLiteralAssignmentValue(match[5], false)) return true;
    }
  }
  return false;
}

/** Return short labels for likely secret shapes left in one string. */
export function findSecretKinds(text: string): string[] {
  if (!text) return [];
  const kinds = new Set<string>();
  for (const rule of KNOWN_SECRET_RULES) {
    if (rule.pattern.test(text)) kinds.add(rule.kind);
  }
  if (hasBearerToken(text)) kinds.add('Bearer token');
  if (hasUrlSecret(text)) kinds.add('URL secret');
  if (hasInlineSecretAssignment(text)) kinds.add('inline secret');
  return [...kinds];
}

function clip(value: string, limit: number): string {
  const clean = value.replace(/[\r\n\t]+/g, ' ').trim();
  return clean.length > limit ? `${clean.slice(0, limit - 1)}…` : clean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Scan a workflow export (Terressamation or n8n JSON) for likely secrets that
 * remained after scrubbing. Values are never included in the result.
 */
export function scanExportedSecrets(jsonText: string): ExportSecretFinding[] {
  const found = new Map<string, Set<string>>();
  const add = (where: string, kinds: string[]) => {
    if (!kinds.length) return;
    let set = found.get(where);
    if (!set) {
      set = new Set<string>();
      found.set(where, set);
    }
    for (const kind of kinds) set.add(kind);
  };

  const scannedStrings = new WeakSet<object>();

  const scanText = (text: string, where: string) => {
    add(where, findSecretKinds(text));
  };

  const walk = (value: unknown, path: string, fieldName: string, where: string, depth: number, seen: WeakSet<object>) => {
    if (depth > 32 || value === null || value === undefined) return;
    if (typeof value === 'string') {
      scanText(value, path ? `${where} · ${clip(path, 80)}` : where);
      return;
    }
    if (Array.isArray(value)) {
      if (seen.has(value)) return;
      seen.add(value);
      value.forEach((entry, index) => {
        const nextPath = `${path}[${index}]`;
        walk(entry, nextPath, fieldName, where, depth + 1, seen);
      });
      return;
    }
    if (isRecord(value)) {
      if (seen.has(value)) return;
      seen.add(value);
      for (const [key, child] of Object.entries(value)) {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
        const nextPath = path ? `${path}.${key}` : key;
        walk(child, nextPath, key, where, depth + 1, seen);
      }
    }
  };

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    const kinds = findSecretKinds(jsonText);
    return kinds.length ? [{ where: 'Export file', kinds }] : [];
  }

  const root = isRecord(parsed) ? parsed : {};
  const workflow = isRecord(root.workflow) ? root.workflow : root;
  const nodes = Array.isArray(workflow.nodes) ? workflow.nodes : [];

  if (Array.isArray(nodes)) {
    for (const candidate of nodes) {
      if (!isRecord(candidate)) continue;
      const rawName = typeof candidate.name === 'string' && candidate.name.trim() ? candidate.name.trim() : 'Untitled step';
      const where = `Step “${clip(rawName, 48)}”`;
      for (const field of ['config', 'parameters', 'notes', 'customDef', 'pinnedData']) {
        if (!(field in candidate)) continue;
        const value = candidate[field];
        if (typeof value === 'string') scanText(value, `${where} · ${field}`);
        else if (value !== undefined) {
          const prefix = field === 'config' || field === 'parameters' ? '' : field;
          walk(value, prefix, field, where, 0, scannedStrings);
        }
      }
    }
  }

  if (isRecord(root.pinData)) {
    for (const [nodeName, items] of Object.entries(root.pinData)) {
      walk(items, 'pinnedData', 'pinnedData', `Pinned data · “${clip(nodeName, 48)}”`, 0, scannedStrings);
    }
  }

  if (typeof workflow.description === 'string') {
    scanText(workflow.description, 'Workflow description');
  }

  return [...found.entries()].map(([where, kinds]) => ({ where, kinds: [...kinds] }));
}
