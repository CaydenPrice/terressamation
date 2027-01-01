import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowNode } from '../shared/types';
import { findSecretKinds } from '../shared/export-secrets';
import { exportN8nJson, exportTerressamationJson, scanExportedSecrets } from '../src/lib/n8n';

function node(id: string, type: string, name: string, config: Record<string, unknown> = {}): WorkflowNode {
  return { id, type, name, position: { x: 0, y: 0 }, config };
}

function workflow(nodes: WorkflowNode[]): Workflow {
  return {
    id: 'wf_scan',
    name: 'Secret scan test',
    description: '',
    active: false,
    tags: [],
    settings: {},
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    nodes,
    edges: [],
  };
}

function terrNodes(text: string): { config: Record<string, unknown>; notes?: string }[] {
  return (JSON.parse(text) as { workflow: { nodes: { config: Record<string, unknown>; notes?: string }[] } }).workflow.nodes;
}

function assertNoSecrets(text: string, secrets: string[]): void {
  for (const secret of secrets) {
    expect(text, `export leaked ${secret}`).not.toContain(secret);
  }
}

describe('export secret scrubbing in free text and look-alike keys', () => {
  it('scrubs Slack and Discord webhook URLs and URL secrets inside prompts, notes, and URLs', () => {
    const flow = workflow([
      node('http', 'core.http', 'Call API', {
        method: 'POST',
        url: 'https://hooks.slack.com/services/T000/B000/SLACK_URL_SECRET',
        prompt:
          'Post to https://discord.com/api/webhooks/123456789/DISCORD_SECRET_TOKEN or https://api.example.com/hook?api_key=PROMPT_QUERY_SECRET&page=2 using https://alice:PASS_SECRET@api.example.com/data',
        body: '{"page":2,"note":"Keep this text"}',
      }),
      node('note', 'core.set', 'Draft', {
        note: 'Use https://hooks.slack.com/workflows/T111/B222/W333/WORKFLOW_SECRET and https://discordapp.com/api/webhooks/987654321/OLD_DISCORD_SECRET',
      }),
      node('httpTwo', 'core.http', 'HTTP URL expression', {
        method: 'GET',
        url: 'https://api.example.com/search?token={{ $json.token }}&page=3',
      }),
    ]);
    flow.nodes[1].notes = 'Webhook: https://hooks.slack.com/triggers/T1/B2/W3/NOTE_TRIGGER_SECRET';

    const terr = exportTerressamationJson(flow);
    const n8n = exportN8nJson(flow);
    const secrets = [
      'SLACK_URL_SECRET',
      'DISCORD_SECRET_TOKEN',
      'PROMPT_QUERY_SECRET',
      'PASS_SECRET',
      'WORKFLOW_SECRET',
      'OLD_DISCORD_SECRET',
      'NOTE_TRIGGER_SECRET',
      'alice:',
    ];
    assertNoSecrets(terr, secrets);
    assertNoSecrets(n8n, secrets);

    const exported = terrNodes(terr);
    expect(exported[0].config.url).toBe('https://hooks.slack.com/services/[redacted]');
    expect(String(exported[0].config.prompt)).toContain('https://discord.com/api/webhooks/[redacted]');
    expect(String(exported[0].config.prompt)).toContain('https://api.example.com/hook?api_key=[redacted]&page=2');
    expect(String(exported[0].config.prompt)).toContain('https://api.example.com/data');
    expect(String(exported[0].config.body)).toBe('{"page":2,"note":"Keep this text"}');
    expect(String(exported[2].config.url)).toBe('https://api.example.com/search?token={{ $json.token }}&page=3');
    expect(exported[1].notes).toContain('https://hooks.slack.com/services/[redacted]');
    expect(String(exported[1].config.note)).toContain('https://hooks.slack.com/services/[redacted]');
    expect(String(exported[1].config.note)).toContain('https://discord.com/api/webhooks/[redacted]');

    const parsedN8n = JSON.parse(n8n) as { nodes: { name: string; parameters: Record<string, unknown> }[] };
    const n8nHttp = parsedN8n.nodes.find((entry) => entry.name === 'HTTP URL expression')!;
    expect(String(n8nHttp.parameters.url)).toContain('={{ $json.token }}');
    expect(String(n8nHttp.parameters.url)).toContain('page=3');
  });

  it('removes look-alike secret keys from bodies, queries, and nested config', () => {
    const flow = workflow([
      node('http', 'core.http', 'Call API', {
        method: 'POST',
        url: 'https://api.example.com/items',
        body: JSON.stringify({
          authKey: 'BODY_AUTH_KEY_SECRET',
          client_key: 'BODY_CLIENT_KEY_SECRET',
          passphrase: 'BODY_PASSPHRASE_SECRET',
          passcode: 'BODY_PASSCODE_SECRET',
          apiKey: 'BODY_API_KEY_SECRET',
          keep: 'visible',
        }),
        bodyType: 'json',
        headers: [
          { name: 'X-Signing-Key', value: 'HEADER_SIGNING_KEY_SECRET' },
          { name: 'X-Trace', value: 'trace-123' },
        ],
        query: [
          { name: 'auth_key', value: 'QUERY_AUTH_KEY_SECRET' },
          { name: 'passphrase', value: 'QUERY_PASSPHRASE_SECRET' },
          { name: 'page', value: '2' },
        ],
        authKey: 'CONFIG_AUTH_KEY_SECRET',
      }),
      node('extra', 'core.set', 'Nested', {
        fields: [{ name: 'keep', value: 'yes' }],
        extra: { clientKey: 'NESTED_CLIENT_KEY_SECRET', passcode: 'NESTED_PASSCODE_SECRET', keep: true },
      }),
    ]);

    const terr = exportTerressamationJson(flow);
    const n8n = exportN8nJson(flow);
    const secrets = [
      'BODY_AUTH_KEY_SECRET',
      'BODY_CLIENT_KEY_SECRET',
      'BODY_PASSPHRASE_SECRET',
      'BODY_PASSCODE_SECRET',
      'BODY_API_KEY_SECRET',
      'HEADER_SIGNING_KEY_SECRET',
      'QUERY_AUTH_KEY_SECRET',
      'QUERY_PASSPHRASE_SECRET',
      'CONFIG_AUTH_KEY_SECRET',
      'NESTED_CLIENT_KEY_SECRET',
      'NESTED_PASSCODE_SECRET',
    ];
    assertNoSecrets(terr, secrets);
    assertNoSecrets(n8n, secrets);

    const exported = terrNodes(terr);
    expect(JSON.parse(String(exported[0].config.body))).toEqual({ keep: 'visible' });
    expect(exported[0].config.headers).toEqual([{ name: 'X-Trace', value: 'trace-123' }]);
    expect(exported[0].config.query).toEqual([{ name: 'page', value: '2' }]);
    expect(exported[0].config.authKey).toBeUndefined();
    expect((exported[1].config.extra as Record<string, unknown>).keep).toBe(true);
    expect((exported[1].config.extra as Record<string, unknown>).clientKey).toBeUndefined();
  });

  it('scrubs inline key assignments in free text but leaves Code steps and expressions alone', () => {
    const code = [
      'const apiKey = "CODE_LITERAL_SECRET";',
      'const password = process.env.PASSWORD;',
      'const token = input.token;',
      'return $input.all();',
    ].join('\n');
    const flow = workflow([
      node('code', 'core.code', 'Code', { mode: 'all', code }),
      node('set', 'core.set', 'Prompt step', {
        fields: [{ name: 'note', value: 'password=hunter2secret api_key: "PROMPT_QUOTED_SECRET" api_key = "{{ $json.apiKey }}" keep page=2' }],
      }),
    ]);

    const terr = exportTerressamationJson(flow);
    assertNoSecrets(terr, ['hunter2secret', 'PROMPT_QUOTED_SECRET']);
    const exported = terrNodes(terr);
    expect(exported[0].config.code).toBe(code);
    const note = String((exported[1].config.fields as { value: string }[])[0].value);
    expect(note).toContain('password=[redacted]');
    expect(note).toContain('api_key: "[redacted]"');
    expect(note).toContain('{{ $json.apiKey }}');
    expect(note).toContain('page=2');

    const findings = scanExportedSecrets(terr);
    expect(findings).toEqual([{ where: 'Step “Code” · code', kinds: ['inline secret'] }]);
    expect(JSON.stringify(findings)).not.toContain('CODE_LITERAL_SECRET');
  });
});

describe('export secret scanning warnings', () => {
  it('finds likely secrets in exported files without returning their values', () => {
    const secretToken = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEifQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
    const flow = workflow([
      node('code', 'core.code', 'Code', {
        mode: 'all',
        code: `const password = "CODE_PASSWORD_SECRET";\nconst j = "${secretToken}";\nreturn $input.all();`,
      }),
      node('prompt', 'core.set', 'Draft', {
        prompt: '-----BEGIN PRIVATE KEY-----\nnot a valid key body\nUse password=hunter2secret here',
      }),
      node('http', 'core.http', 'Call API', {
        method: 'GET',
        url: 'https://api.example.com/data?page=2',
        body: 'plain text',
      }),
    ]);
    const text = exportTerressamationJson(flow);
    // Structured and free-text scrubbing removes the JWT and the inline prompt password first.
    expect(text).not.toContain(secretToken);
    expect(text).not.toContain('hunter2secret');
    const findings = scanExportedSecrets(text);
    expect(findings.some((entry) => entry.where === 'Step “Draft” · prompt')).toBe(true);
    const draft = findings.find((entry) => entry.where === 'Step “Draft” · prompt')!;
    expect(draft.kinds).toEqual(['private key']);
    const codeFindings = findings.find((entry) => entry.where === 'Step “Code” · code');
    expect(codeFindings?.kinds).toEqual(['inline secret']);
    const serialized = JSON.stringify(findings);
    for (const secret of [secretToken, 'CODE_PASSWORD_SECRET', 'not a valid key body']) {
      expect(serialized).not.toContain(secret);
    }
    expect(findSecretKinds(`token ${secretToken}`)).toContain('JWT');
  });

  it('finds chat webhooks and URL secrets in n8n exports and ignored harmless text', () => {
    const zeroWidth = 'https://hooks.slack.com/services/T000/B000/SLACK_SCAN_SECRET';
    expect(findSecretKinds(`Send to ${zeroWidth}`)).toContain('Slack webhook');
    expect(findSecretKinds('See https://discord.com/api/webhooks/123456789/DISCORD_SCAN_SECRET')).toContain('Discord webhook');
    expect(findSecretKinds('Open https://alice:pass@example.com/a?token=URL_SCAN_SECRET')).toEqual(
      expect.arrayContaining(['URL secret']),
    );
    expect(findSecretKinds('api_key=API_SCAN_SECRET')).toContain('inline secret');
    expect(findSecretKinds('Write a friendly note about tools')).toEqual([]);
    expect(findSecretKinds('See https://example.com/items?page=2&q=tools')).toEqual([]);
    expect(findSecretKinds('https://api.example.com/?token=[redacted]')).toEqual([]);

    const flow = workflow([node('http', 'core.http', 'Call API', { method: 'GET', url: 'https://api.example.com/items?page=2' })]);
    expect(scanExportedSecrets(exportTerressamationJson(flow))).toEqual([]);
    expect(scanExportedSecrets(exportN8nJson(flow))).toEqual([]);
  });

  it('handles malformed export text without throwing or leaking secrets', () => {
    const findings = scanExportedSecrets('not json but contains api_key=API_BROKEN_SECRET and nothing else');
    expect(findings).toEqual([{ where: 'Export file', kinds: ['inline secret'] }]);
    expect(JSON.stringify(findings)).not.toContain('API_BROKEN_SECRET');
  });
});
