/**
 * Parse and build JSON Lines (newline-delimited JSON). Pure functions with
 * size limits and clear errors. No network calls.
 */

export const JSONL_LIMITS = {
  maxChars: 1_000_000,
  maxLines: 10_000,
  maxItems: 10_000,
  maxOutputChars: 1_000_000,
};

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Parse one JSON value per non-empty line. Line numbers in errors match the input text. */
export function parseJsonLines(text: string): unknown[] {
  const source = String(text ?? '');
  if (source.length > JSONL_LIMITS.maxChars) {
    throw new Error('JSON Lines text is too large (max 1 MB).');
  }
  const lines = source.replace(/^\uFEFF/, '').split(/\r?\n/);
  const values: unknown[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line.trim()) continue;
    if (values.length >= JSONL_LIMITS.maxLines) {
      throw new Error(`JSON Lines text has too many lines (max ${JSONL_LIMITS.maxLines}).`);
    }
    try {
      values.push(JSON.parse(line));
    } catch (err) {
      throw new Error(`JSON Lines line ${index + 1} is not valid JSON: ${errorMessage(err)}`);
    }
  }
  return values;
}

/** Write one compact JSON value per line. Each value must fit on one line. */
export function stringifyJsonLines(values: unknown[]): string {
  if (!Array.isArray(values)) throw new Error('JSON Lines output needs a list of items.');
  if (values.length > JSONL_LIMITS.maxItems) {
    throw new Error(`Too many items for JSON Lines (max ${JSONL_LIMITS.maxItems}).`);
  }
  const lines: string[] = [];
  for (let index = 0; index < values.length; index += 1) {
    let line: string | undefined;
    try {
      line = JSON.stringify(values[index]);
    } catch (err) {
      throw new Error(`Item ${index + 1} cannot be written as JSON: ${errorMessage(err)}`);
    }
    if (line === undefined) {
      throw new Error(`Item ${index + 1} is empty and cannot be written as JSON.`);
    }
    lines.push(line);
  }
  const text = lines.join('\n');
  if (text.length > JSONL_LIMITS.maxOutputChars) {
    throw new Error('JSON Lines output is too large (max 1 MB).');
  }
  return text;
}
