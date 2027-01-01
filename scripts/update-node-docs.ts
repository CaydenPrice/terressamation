/**
 * Update docs/NODES.md so every catalog node has a section. Existing sections
 * are left alone; missing app nodes get a generated section from node-docs.ts.
 * Run with: npx tsx scripts/update-node-docs.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { NODE_TYPES } from '../shared/catalog';
import { NODE_DOCS } from '../shared/node-docs';
import { INTEGRATIONS } from '../shared/integrations/index';

const file = path.resolve(process.cwd(), 'docs/NODES.md');
let markdown = fs.readFileSync(file, 'utf8');

// Keep the intro count in step with the catalog.
markdown = markdown.replace(/\b\d+ app integration nodes\b/, `${INTEGRATIONS.length} app integration nodes`);

const missing = NODE_DOCS.filter((entry) => !markdown.includes(`\`${entry.type}\``));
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
  markdown = `${markdown.trimEnd()}\n\n## App integrations added in the catalog\n\n${sections.join('\n')}`;
}

fs.writeFileSync(file, markdown);
console.log(`NODES.md checked: ${NODE_DOCS.length} docs entries, ${missing.length} added.`);
