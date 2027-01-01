/**
 * Update docs/CONNECTIONS.md so every app integration has simple setup steps.
 * Hand-written sections stay; the generated "More app integration setup"
 * section is rebuilt from the service definitions.
 * Run with: npx tsx scripts/update-connections-docs.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { INTEGRATIONS } from '../shared/integrations/index';

const file = path.resolve(process.cwd(), 'docs/CONNECTIONS.md');
let markdown = fs.readFileSync(file, 'utf8');

markdown = markdown.replace(/\b\d+ app and integration nodes\b/, `${INTEGRATIONS.length} app and integration nodes`);

const marker = '\n## More app integration setup\n';
const markerIndex = markdown.indexOf(marker);
const base = markerIndex === -1 ? markdown.trimEnd() : markdown.slice(0, markerIndex).trimEnd();

const missing = INTEGRATIONS.filter((def) => !base.includes(`app.${def.id}`));
let next = base;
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
    const credentialStep =
      def.auth.kind === 'none'
        ? 'Fill any site, account, or token field the operation needs. Some operations need no key.'
        : def.auth.kind === 'bearer'
          ? `Get your ${def.auth.tokenLabel.toLowerCase()} from your ${def.label} account and paste it in the node settings, or pick a saved HTTP connection.`
          : def.auth.kind === 'basic'
            ? `Enter your ${def.auth.usernameLabel.toLowerCase()} and ${def.auth.passwordLabel.toLowerCase()}, or pick a saved HTTP connection.`
            : `Get your ${def.auth.tokenLabel.toLowerCase()} and paste it as the ${def.auth.headerName} value, or pick a saved HTTP connection.`;
    return [
      `### ${def.label}`,
      '',
      `\`app.${def.id}\` · Base URL: \`${def.baseUrl}\``,
      '',
      `**What it does.** ${def.description}`,
      '',
      `**How to use.** 1. Add the ${def.label} node from the palette. 2. Pick an operation. 3. ${credentialStep} Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.`,
      '',
      `**Auth.** ${authLines.join(' ')}`,
      '',
      ...(notes.length ? ['**Field notes.**', '', ...notes, ''] : []),
      '**Operations.** ' + def.operations.map((op) => `${op.label} (${op.method} ${op.path})`).join(', ') + '.',
      '',
    ].join('\n');
  });
  next = `${base}\n${marker}\n${sections.join('\n')}`;
}

fs.writeFileSync(file, next);
console.log(`CONNECTIONS.md checked: ${INTEGRATIONS.length} integrations, ${missing.length} generated setup notes.`);
