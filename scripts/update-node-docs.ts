/**
 * Update docs/NODES.md so every catalog node has a section. Hand-written
 * sections in the base file are kept; generated app integration sections are
 * rebuilt from node-docs.ts with current How to use steps and tips.
 * Run with: npx tsx scripts/update-node-docs.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { NODE_TYPES } from '../shared/catalog';
import { NODE_DOCS } from '../shared/node-docs';
import { INTEGRATIONS } from '../shared/integrations/index';

const file = path.resolve(process.cwd(), 'docs/NODES.md');
let markdown = fs.readFileSync(file, 'utf8');

markdown = markdown.replace(/\b\d+ app integration nodes\b/, `${INTEGRATIONS.length} app integration nodes`);

const marker = '\n## App integrations added in the catalog\n';
const markerIndex = markdown.indexOf(marker);
const base = markerIndex === -1 ? markdown.trimEnd() : markdown.slice(0, markerIndex).trimEnd();

const missing = NODE_DOCS.filter((entry) => entry.type.startsWith('app.') && !base.includes(`\`${entry.type}\``));
let next = base;
if (missing.length) {
  const sections = missing.map((entry) => {
    const fields = (entry.fields ?? [])
      .map(
        (field) =>
          `| \`${field.key}\` | ${field.label} |${field.required ? ' Required.' : ''}${field.description ? ` ${field.description}` : ''} |`,
      )
      .join('\n');
    return [
      `### ${entry.name}`,
      '',
      `\`${entry.type}\` · Integrations`,
      '',
      `**What it does.** ${entry.summary}`,
      '',
      `**How it works.** ${entry.howItWorks}`,
      '',
      `**In the code.** ${entry.code}`,
      '',
      '**Settings.**',
      '',
      '| Key | Label | Notes |',
      '| --- | --- | --- |',
      fields,
      '',
      `**Output.** ${entry.outputs ?? 'main: one item per record.'}`,
      '',
      '**Tips.**',
      '',
      ...(entry.tips ?? []).map((tip) => `- ${tip}`),
      '',
    ].join('\n');
  });
  next = `${base}\n${marker}\n${sections.join('\n')}`;
}

fs.writeFileSync(file, next);
console.log(`NODES.md checked: ${NODE_DOCS.length} docs entries, ${missing.length} generated sections.`);
