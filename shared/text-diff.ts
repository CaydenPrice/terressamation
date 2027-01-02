/**
 * Local line-by-line text diff for the Text Diff node. No network calls and
 * no third-party dependencies.
 */

export const DIFF_LIMITS = {
  maxChars: 1_000_000,
  maxLines: 2000,
};

export interface TextDiffResult {
  changed: boolean;
  added: number;
  removed: number;
  summary: string;
  diff: string;
}

function toDiffText(value: unknown, side: string): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  try {
    const text = JSON.stringify(value, null, 2);
    return text === undefined ? String(value) : text;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`${side} value cannot be turned into text: ${message}`);
  }
}

function splitLines(text: string, side: string): string[] {
  if (text.length > DIFF_LIMITS.maxChars) {
    throw new Error(`${side} text is too large to compare (max 1 MB).`);
  }
  if (text === '') return [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines.length > DIFF_LIMITS.maxLines) {
    throw new Error(`${side} text has too many lines to compare (max ${DIFF_LIMITS.maxLines}).`);
  }
  return lines;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** Compare two values line by line and return counts, a summary, and a readable diff. */
export function diffText(left: unknown, right: unknown): TextDiffResult {
  const leftText = toDiffText(left, 'Left');
  const rightText = toDiffText(right, 'Right');
  const a = splitLines(leftText, 'Left');
  const b = splitLines(rightText, 'Right');
  const n = a.length;
  const m = b.length;

  if (n === 0 && m === 0) {
    return { changed: false, added: 0, removed: 0, summary: 'No changes', diff: '' };
  }

  // lcs[i][j] is the longest common subsequence length of a[i..] and b[j..].
  const width = m + 1;
  const lcs = new Int32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      lcs[i * width + j] =
        a[i] === b[j]
          ? lcs[(i + 1) * width + j + 1] + 1
          : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1]);
    }
  }

  const out: string[] = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push(` ${a[i]}`);
      i += 1;
      j += 1;
    } else if (lcs[(i + 1) * width + j] >= lcs[i * width + j + 1]) {
      out.push(`-${a[i]}`);
      removed += 1;
      i += 1;
    } else {
      out.push(`+${b[j]}`);
      added += 1;
      j += 1;
    }
  }
  while (i < n) {
    out.push(`-${a[i]}`);
    removed += 1;
    i += 1;
  }
  while (j < m) {
    out.push(`+${b[j]}`);
    added += 1;
    j += 1;
  }

  const changed = added > 0 || removed > 0;
  const summary = changed
    ? `${plural(added, 'line')} added, ${plural(removed, 'line')} removed`
    : 'No changes';
  return { changed, added, removed, summary, diff: out.join('\n') };
}
