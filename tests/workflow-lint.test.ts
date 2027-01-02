import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getNodeType } from '../shared/catalog';
import { formatLintReport, lintWorkflow, summarizeLint, type LintIssue } from '../shared/lint';
import { TEMPLATES, instantiateTemplate } from '../shared/templates';
import type { CustomNodeDef, Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';

let sequence = 0;

function makeNode(
  type: string,
  name: string,
  config: Record<string, unknown> = {},
  extra: Partial<WorkflowNode> = {},
): WorkflowNode {
  const def = getNodeType(type);
  sequence += 1;
  return {
    id: extra.id ?? `n${sequence}`,
    type,
    name,
    position: { x: sequence * 240, y: 80 },
    config: { ...(def ? structuredClone(def.defaults) : {}), ...config },
    ...extra,
  };
}

function rawNode(node: Partial<WorkflowNode> & { type: string; name: string; id: string }): WorkflowNode {
  return {
    position: { x: 0, y: 0 },
    config: {},
    ...node,
  };
}

function link(source: WorkflowNode, target: WorkflowNode, sourceHandle = 'main'): WorkflowEdge {
  sequence += 1;
  return { id: `e${sequence}`, source: source.id, target: target.id, sourceHandle, targetHandle: 'main' };
}

function makeWorkflow(nodes: WorkflowNode[], edges: WorkflowEdge[] = [], patch: Partial<Workflow> = {}): Workflow {
  return {
    id: 'wf_lint',
    name: 'Lint test',
    description: '',
    nodes,
    edges,
    active: false,
    tags: [],
    settings: { errorMode: 'stop' },
    createdAt: '2026-12-31T00:00:00.000Z',
    updatedAt: '2026-12-31T00:00:00.000Z',
    ...patch,
  };
}

function codes(issues: LintIssue[]): string[] {
  return issues.map((issue) => issue.code);
}

describe('workflow linter rules', () => {
  it('flags an empty workflow as an error', () => {
    const issues = lintWorkflow(makeWorkflow([]));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ severity: 'error', code: 'empty-workflow' });
    expect(summarizeLint(issues)).toEqual({ errors: 1, warnings: 0, infos: 0, total: 1 });
  });

  it('warns when a workflow has no trigger and skips connection noise', () => {
    const set = makeNode('core.set', 'Mark done');
    const draft = lintWorkflow(makeWorkflow([set]));
    expect(codes(draft)).toContain('no-trigger');
    expect(draft.find((issue) => issue.code === 'no-trigger')?.severity).toBe('warning');
    expect(codes(draft)).not.toContain('orphan-node');

    const live = lintWorkflow(makeWorkflow([set], [], { active: true }));
    expect(live.find((issue) => issue.code === 'no-trigger')?.message).toMatch(/Live/);
  });

  it('warns about disabled triggers and Live workflows with every trigger disabled', () => {
    const hook = makeNode('trigger.webhook', 'Hook', { path: 'hook', method: 'POST' }, { disabled: true });
    const set = makeNode('core.set', 'Save');
    const issues = lintWorkflow(makeWorkflow([hook, set], [link(hook, set)], { active: true }));
    expect(codes(issues)).toContain('disabled-trigger');
    expect(codes(issues)).toContain('all-triggers-disabled');
    // Disabled triggers do not also raise missing-path or orphan errors.
    expect(codes(issues)).not.toContain('missing-path');
    expect(codes(issues)).not.toContain('orphan-node');
  });

  it('finds missing and invalid public paths without a duplicate required-field error', () => {
    const form = makeNode('trigger.form', 'Blank form', { path: '' });
    const missing = lintWorkflow(makeWorkflow([form]));
    expect(missing.filter((issue) => issue.code === 'missing-path')).toHaveLength(1);
    expect(codes(missing)).not.toContain('missing-field');
    expect(missing.find((issue) => issue.code === 'missing-path')?.severity).toBe('error');

    const badChat = makeNode('trigger.chat', 'Bad chat', { path: 'room/one' });
    const invalidChat = lintWorkflow(makeWorkflow([badChat]));
    expect(codes(invalidChat)).toContain('invalid-path');

    const spacedHook = makeNode('trigger.webhook', 'Spaced hook', { path: 'bad path' });
    expect(codes(lintWorkflow(makeWorkflow([spacedHook])))).toContain('invalid-path');

    // Slashes are fine in webhook paths but not in form paths.
    const nestedHook = makeNode('trigger.webhook', 'Nested hook', { path: 'team/hook' });
    expect(codes(lintWorkflow(makeWorkflow([nestedHook])))).not.toContain('invalid-path');
    const nestedForm = makeNode('trigger.form', 'Nested form', { path: 'team/form' });
    expect(codes(lintWorkflow(makeWorkflow([nestedForm])))).toContain('invalid-path');
  });

  it('finds duplicate public paths inside one workflow', () => {
    const first = makeNode('trigger.form', 'First form', { path: 'feedback' });
    const second = makeNode('trigger.chat', 'Chat', { path: 'feedback-ok' });
    const secondForm = makeNode('trigger.form', 'Second form', { path: '/feedback/' });
    const issues = lintWorkflow(makeWorkflow([first, second, secondForm]));
    const dup = issues.filter((issue) => issue.code === 'duplicate-path');
    expect(dup).toHaveLength(1);
    expect(dup[0].nodeId).toBe(secondForm.id);
    expect(dup[0].message).toContain('First form');

    const post = makeNode('trigger.webhook', 'Post hook', { path: 'shared', method: 'POST' });
    const get = makeNode('trigger.webhook', 'Get hook', { path: 'shared', method: 'GET' });
    expect(codes(lintWorkflow(makeWorkflow([post, get])))).not.toContain('duplicate-path');

    const postTwo = makeNode('trigger.webhook', 'Post hook 2', { path: 'shared', method: 'ANY' });
    expect(codes(lintWorkflow(makeWorkflow([post, postTwo])))).toContain('duplicate-path');
  });

  it('finds public path clashes across Live workflows only', () => {
    const hook = makeNode('trigger.webhook', 'Hook', { path: 'shared-hook', method: 'POST' }, { id: 'hook-a' });
    const current = makeWorkflow([hook], [], { id: 'wf_a', name: 'Current', active: true });

    const otherActive = makeWorkflow(
      [makeNode('trigger.webhook', 'Other hook', { path: '/shared-hook', method: 'ANY' }, { id: 'hook-b' })],
      [],
      { id: 'wf_b', name: 'Live Support', active: true },
    );
    const issues = lintWorkflow(current, { otherWorkflows: [current, otherActive] });
    const clash = issues.filter((issue) => issue.code === 'live-duplicate-path');
    expect(clash).toHaveLength(1);
    expect(clash[0].message).toContain('Live Support');
    expect(clash[0].message).toContain('/shared-hook');

    const otherDraft = { ...otherActive, active: false };
    expect(codes(lintWorkflow(current, { otherWorkflows: [otherDraft] }))).not.toContain('live-duplicate-path');

    const otherGet = makeWorkflow(
      [makeNode('trigger.webhook', 'Other hook', { path: 'shared-hook', method: 'GET' })],
      [],
      { id: 'wf_c', name: 'GET flow', active: true },
    );
    expect(codes(lintWorkflow(current, { otherWorkflows: [otherGet] }))).not.toContain('live-duplicate-path');

    const draftCurrent = { ...current, active: false };
    expect(codes(lintWorkflow(draftCurrent, { otherWorkflows: [otherActive] }))).not.toContain(
      'live-duplicate-path',
    );
  });

  it('requires fields on enabled steps, including custom nodes, and skips disabled nodes', () => {
    const trigger = makeNode('trigger.manual', 'Start');
    const http = makeNode('core.http', 'Call API', { url: '' });
    const slack = makeNode('action.slack', 'Notify Slack', { webhookUrl: 'https://hooks.slack.com/services/T000/B000/XXXXXXXXXXXX' });
    const disabledHttp = makeNode('core.http', 'Parked call', { url: '' }, { disabled: true });
    const issues = lintWorkflow(
      makeWorkflow([trigger, http, slack, disabledHttp], [link(trigger, http), link(trigger, slack)]),
    );
    const missing = issues.filter((issue) => issue.code === 'missing-field');
    expect(missing.some((issue) => issue.nodeId === http.id && /URL/.test(issue.message))).toBe(true);
    expect(missing.some((issue) => issue.nodeId === disabledHttp.id)).toBe(false);
    // The Slack webhook URL is present, so it must not be reported as a missing field.
    expect(missing.some((issue) => issue.nodeId === slack.id)).toBe(false);
    // The literal Slack webhook URL is a likely secret warning instead.
    expect(issues.some((issue) => issue.nodeId === slack.id && issue.code === 'possible-secret')).toBe(true);

    const customDef: CustomNodeDef = {
      id: 'crm',
      name: 'CRM',
      description: '',
      method: 'POST',
      url: 'https://crm.example/contacts',
      fields: [{ key: 'accountId', label: 'Account ID', required: true }],
    };
    const custom = rawNode({
      id: 'custom-1',
      type: 'custom.crm',
      name: 'Create contact',
      config: { accountId: '' },
      customDef,
    });
    const customIssues = lintWorkflow(makeWorkflow([trigger, custom], [link(trigger, custom)]));
    expect(
      customIssues.some(
        (issue) => issue.code === 'missing-field' && issue.nodeId === 'custom-1' && /Account ID/.test(issue.message),
      ),
    ).toBe(true);
  });

  it('flags orphan nodes and dead ends but ignores terminal nodes', () => {
    const trigger = makeNode('trigger.manual', 'Start');
    const orphan = makeNode('core.set', 'Lonely');
    const set = makeNode('core.set', 'Mark done');
    const respond = makeNode('core.respond', 'Reply');

    const orphanIssues = lintWorkflow(makeWorkflow([trigger, orphan, set, respond], [link(trigger, set), link(trigger, respond)]));
    expect(orphanIssues.find((issue) => issue.code === 'orphan-node')?.nodeId).toBe(orphan.id);
    expect(orphanIssues.some((issue) => issue.code === 'dead-end' && issue.nodeId === orphan.id)).toBe(false);
    // set has no next step, respond is an endpoint and is skipped.
    const setDeadEnd = orphanIssues.find((issue) => issue.code === 'dead-end' && issue.nodeId === set.id);
    expect(setDeadEnd?.severity).toBe('info');
    expect(orphanIssues.some((issue) => issue.code === 'dead-end' && issue.nodeId === respond.id)).toBe(false);

    const clean = lintWorkflow(makeWorkflow([trigger, set], [link(trigger, set)]));
    expect(clean.filter((issue) => issue.severity !== 'info')).toHaveLength(0);
  });

  it('flags likely secrets in literals and header rows but not expressions or credential fields', () => {
    const trigger = makeNode('trigger.manual', 'Start');
    const tokenSamples = [
      'sk-abcdefghijklmnopqrstuvwx',
      'ghp_abcdefghijklmnopqrstuvwxyz0123456789',
      'xoxb-123456789012-abcdefghijkl',
      'AIzaSyABCDEFGHIJKLMNOPQRSTUVWXYZ12345',
      'AKIAABCDEFGHIJKLMNOP',
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop',
    ];
    for (const token of tokenSamples) {
      const code = makeNode('core.code', 'Snippet', { mode: 'all', code: `const value = "${token}";` });
      const issues = lintWorkflow(makeWorkflow([trigger, code], [link(trigger, code)]));
      const secret = issues.find((issue) => issue.nodeId === code.id && issue.code === 'possible-secret');
      expect(secret, token).toBeTruthy();
      expect(secret?.severity).toBe('warning');
    }

    const http = makeNode('core.http', 'Call API', {
      url: 'https://api.example.com',
      headers: [{ name: 'Authorization', value: 'Bearer abcdefghijklmnopqrstuvwx' }],
    });
    const headerIssues = lintWorkflow(makeWorkflow([trigger, http], [link(trigger, http)]));
    expect(headerIssues.some((issue) => issue.code === 'possible-secret' && issue.nodeId === http.id)).toBe(true);

    const keyName = makeNode('core.set', 'Hard-coded key', { apiKey: 'live_secret_value_123' });
    const keyIssues = lintWorkflow(makeWorkflow([trigger, keyName], [link(trigger, keyName)]));
    expect(
      keyIssues.some(
        (issue) =>
          issue.code === 'possible-secret' && issue.nodeId === keyName.id && /apiKey/.test(issue.message),
      ),
    ).toBe(true);

    const safe = makeNode('core.set', 'Uses variables', {
      apiKey: '{{ $vars.API_KEY }}',
      password: '{{ $vars.PASSWORD }}',
      credentialId: 'cred_123456789',
      headers: [{ name: 'Authorization', value: '{{ "Bearer " + $vars.TOKEN }}' }],
    });
    const safeIssues = lintWorkflow(makeWorkflow([trigger, safe], [link(trigger, safe)]));
    expect(safeIssues.some((issue) => issue.code === 'possible-secret')).toBe(false);

    const duplicateSecrets = makeNode('core.set', 'Two secrets', {
      apiKey: 'sk-aaaaaaaaaaaaaaaaaaaaaaaa',
      password: 'supersecretpassword123',
    });
    const deduped = lintWorkflow(makeWorkflow([trigger, duplicateSecrets], [link(trigger, duplicateSecrets)]));
    expect(deduped.filter((issue) => issue.nodeId === duplicateSecrets.id && issue.code === 'possible-secret')).toHaveLength(1);
  });

  it('warns about duplicate step names and revoked public links', () => {
    const trigger = makeNode('trigger.manual', 'Start');
    const first = makeNode('core.set', 'Save');
    const second = makeNode('core.set', ' Save ');
    const issues = lintWorkflow(
      makeWorkflow([trigger, first, second], [link(trigger, first), link(first, second)]),
    );
    const duplicates = issues.filter((issue) => issue.code === 'duplicate-name');
    expect(duplicates).toHaveLength(1);
    expect(duplicates[0]).toMatchObject({ severity: 'warning', nodeId: second.id });
    expect(duplicates[0].message).toContain('Save');

    const hook = makeNode('trigger.form', 'Signup', { path: 'old-signup', revoked: true });
    const set = makeNode('core.set', 'Done');
    const revokedIssues = lintWorkflow(makeWorkflow([hook, set], [link(hook, set)]));
    const revoked = revokedIssues.find((issue) => issue.code === 'revoked-trigger');
    expect(revoked).toMatchObject({ severity: 'warning', nodeId: hook.id });
    expect(revoked?.message).toMatch(/HTTP 410/);

    const disabled = makeNode('trigger.form', 'Paused form', { path: 'paused', revoked: true }, { disabled: true });
    const disabledIssues = lintWorkflow(makeWorkflow([disabled, set], [link(disabled, set)]));
    expect(codes(disabledIssues)).not.toContain('revoked-trigger');
  });

  it('flags invalid schedules, timezone settings, and Lookup Table JSON', () => {
    const trigger = makeNode('trigger.schedule', 'Broken cron', { frequency: 'cron', cronExpression: 'every day' });
    const cronIssues = lintWorkflow(makeWorkflow([trigger]));
    const cronError = cronIssues.find((issue) => issue.code === 'invalid-schedule');
    expect(cronError).toMatchObject({ severity: 'error', nodeId: trigger.id });
    expect(cronError?.message).toMatch(/cron expression/);

    const daily = makeNode('trigger.schedule', 'Broken daily', { frequency: 'daily', atTime: '25:99' });
    const dailyIssues = lintWorkflow(makeWorkflow([daily]));
    expect(dailyIssues.some((issue) => issue.code === 'invalid-schedule' && issue.severity === 'error')).toBe(true);

    const interval = makeNode('trigger.schedule', 'Broken interval', { frequency: 'minutes', interval: 0 });
    const intervalIssues = lintWorkflow(makeWorkflow([interval]));
    expect(intervalIssues.some((issue) => issue.code === 'invalid-schedule' && issue.severity === 'warning')).toBe(true);

    const valid = makeNode('trigger.schedule', 'Good cron', { frequency: 'cron', cronExpression: '0 9 * * 1-5' });
    expect(codes(lintWorkflow(makeWorkflow([valid])))).not.toContain('invalid-schedule');
    const goodDaily = makeNode('trigger.schedule', 'Good daily', { frequency: 'daily', atTime: '09:30' });
    expect(codes(lintWorkflow(makeWorkflow([goodDaily])))).not.toContain('invalid-schedule');

    const badZone = lintWorkflow(makeWorkflow([valid], [], { settings: { errorMode: 'stop', timezone: 'Mars/Olympus' } }));
    const zoneIssue = badZone.find((issue) => issue.code === 'invalid-timezone');
    expect(zoneIssue).toMatchObject({ severity: 'warning' });
    expect(zoneIssue?.message).toContain('Mars/Olympus');
    const goodZone = lintWorkflow(makeWorkflow([valid], [], { settings: { errorMode: 'stop', timezone: 'Europe/Paris' } }));
    expect(codes(goodZone)).not.toContain('invalid-timezone');

    const lookup = makeNode('logic.lookup', 'Bad table', { table: 'not json' });
    const set = makeNode('core.set', 'After');
    const lookupIssues = lintWorkflow(makeWorkflow([valid, lookup, set], [link(valid, lookup), link(lookup, set)]));
    const tableError = lookupIssues.find((issue) => issue.code === 'invalid-lookup');
    expect(tableError).toMatchObject({ severity: 'error', nodeId: lookup.id });
    expect(tableError?.message).toMatch(/not valid JSON/);

    const arrayLookup = makeNode('logic.lookup', 'Array table', { table: '["a"]' });
    const arrayIssues = lintWorkflow(makeWorkflow([valid, arrayLookup, set], [link(valid, arrayLookup), link(arrayLookup, set)]));
    expect(arrayIssues.some((issue) => issue.code === 'invalid-lookup' && /JSON object/.test(issue.message))).toBe(true);

    const goodLookup = makeNode('logic.lookup', 'Good table', { table: '{"active":"Customer"}' });
    const goodIssues = lintWorkflow(makeWorkflow([valid, goodLookup, set], [link(valid, goodLookup), link(goodLookup, set)]));
    expect(codes(goodIssues)).not.toContain('invalid-lookup');
  });

  it('keeps every built-in template free of errors and warnings', () => {
    expect(TEMPLATES.length).toBeGreaterThan(0);
    for (const template of TEMPLATES) {
      const workflow = instantiateTemplate(template, `wf_${template.id}`);
      const issues = lintWorkflow(workflow);
      const blocking = issues.filter((issue) => issue.severity === 'error' || issue.severity === 'warning');
      expect(blocking, `${template.id}: ${blocking.map((issue) => issue.message).join(' | ')}`).toEqual([]);
    }
  });

  it('summarizes issues and builds a plain-text report', () => {
    const issues: LintIssue[] = [
      { id: 'a', severity: 'error', code: 'missing-path', message: 'No path.', nodeId: 'n1', nodeName: 'Hook', hint: 'Add one.' },
      { id: 'b', severity: 'warning', code: 'no-trigger', message: 'No trigger.' },
      { id: 'c', severity: 'info', code: 'dead-end', message: 'Ends here.', nodeName: 'Last step' },
    ];
    expect(summarizeLint(issues)).toEqual({ errors: 1, warnings: 1, infos: 1, total: 3 });
    const report = formatLintReport('My flow', issues);
    expect(report).toContain('Terressamation workflow checks — My flow');
    expect(report).toContain('Errors: 1 · Warnings: 1 · Notes: 1');
    expect(report).toContain('[ERROR] No path. (step: Hook) Hint: Add one.');
    expect(report).toContain('[INFO] Ends here. (step: Last step)');

    const clean = formatLintReport('Clean flow', []);
    expect(clean).toContain('No issues found. This workflow looks ready.');
  });
});

describe('checks panel and publish preflight wiring', () => {
  const read = (file: string) => fs.readFileSync(file, 'utf8');

  it('adds a Checks control, panel, and publish confirmation to the builder topbar', () => {
    const topbar = read('src/builder/BuilderTopbar.tsx');
    expect(topbar).toContain("from '../../shared/lint'");
    expect(topbar).toContain('lintWorkflow(workflow');
    expect(topbar).toContain('<LintPanel');
    expect(topbar).toContain('>Checks<');
    expect(topbar).toContain('lintBadgeCount');
    expect(topbar).toContain('handleToggleActiveClick');
    expect(topbar).toContain('Fix these issues before publishing?');
    expect(topbar).toContain('Publish anyway');
    expect(topbar).toContain('data-autofocus="true"');
  });

  it('renders an accessible panel with grouped issues, copy, and re-check', () => {
    const panel = read('src/builder/LintPanel.tsx');
    expect(panel).toContain('role="dialog"');
    expect(panel).toContain('aria-label="Workflow checks"');
    expect(panel).toContain('aria-live="polite"');
    expect(panel).toContain('No issues found');
    expect(panel).toContain('Copy report');
    expect(panel).toContain('Re-check');
    expect(panel).toContain('Step:');
    expect(panel).toContain('aria-hidden="true"');

    const css = read('src/styles/lint.css');
    expect(css).toContain('.lint-panel');
    expect(css).toContain('.tb-lint-count');
    expect(css).toContain('prefers-reduced-motion: reduce');
    expect(css).toContain('forced-colors: active');
    expect(css).toContain('@media (max-width: 620px)');
    expect(css).toContain('focus-visible');
  });
});
