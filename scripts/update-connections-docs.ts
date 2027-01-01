/**
 * Update docs/CONNECTIONS.md so every app integration has setup notes.
 * Run with: npx tsx scripts/update-connections-docs.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { INTEGRATIONS } from '../shared/integrations/index';

const file = path.resolve(process.cwd(), 'docs/CONNECTIONS.md');
let markdown = fs.readFileSync(file, 'utf8');

markdown = markdown.replace(/\b\d+ app and integration nodes\b/, `${INTEGRATIONS.length} app and integration nodes`);

const missing = INTEGRATIONS.filter((def) => !markdown.includes(`app.${def.id}`));
if (missing.length) {
  const sections = missing.map((def) => {
    const authLines: string[] = [];
    if (def.auth.kind === 'none') {
      authLines.push('No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.');
    } else if (def.auth.kind === 'bearer') {
      authLines.push(`Auth: **${def.auth.tokenLabel}** (sent as Bearer token).${def.auth.tokenHelp ? ` ${def.auth.tokenHelp}` : ''}`);
    } else if (def.auth.kind === 'header') {
      authLines.push(`Auth: **${def.auth.tokenLabel}** in the \`${def.auth.headerName}\` header.${def.auth.tokenHelp ? ` ${def.auth.tokenHelp}` : ''}`);
    } else {
      authLines.push(`Auth: **${def.auth.usernameLabel}** and **${def.auth.passwordLabel}**.${def.auth.help ? ` ${def.auth.help}` : ''}`);
    }
    if (def.baseUrlField) {
      authLines.push(`Base URL setting: **${def.baseUrlField.label}**. ${def.baseUrlField.help}`);
    }
    const fields = [
      ...(def.sharedFields ?? []),
      ...def.operations.flatMap((op) => op.fields ?? []),
    ].filter((field) => field.help);
    const seen = new Set<string>();
    const notes = fields
      .filter((field) => {
        if (seen.has(field.key)) return false;
        seen.add(field.key);
        return true;
      })
      .map((field) => `- **${field.label}** (\`${field.key}\`): ${field.help}`);
    return [
      `### ${def.label}`,
      '',
      `\`app.${def.id}\` · Base URL: \`${def.baseUrl}\``,
      '',
      `**What it does.** ${def.description}`,
      '',
      `**Auth.** ${authLines.join(' ')}`,
      '',
      ...(notes.length ? ['**Field notes.**', '', ...notes, ''] : []),
      '**Operations.** ' + def.operations.map((op) => `${op.label} (${op.method} ${op.path})`).join(', ') + '.',
      '',
    ].join('\n');
  });
  markdown = `${markdown.trimEnd()}\n\n## More app integration setup\n\n${sections.join('\n')}`;
}

fs.writeFileSync(file, markdown);
console.log(`CONNECTIONS.md checked: ${INTEGRATIONS.length} integrations, ${missing.length} setup notes added.`);
