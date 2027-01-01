import { describe, expect, it } from 'vitest';
import type {
  CredentialSecret,
  Item,
  RunOptions,
  Workflow,
  WorkflowEdge,
  WorkflowNode,
  WorkflowSettings,
} from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { TEMPLATES, instantiateTemplate } from '../shared/templates';
import { runWorkflow } from '../server/engine';

let sequence = 0;

function makeNode(
  type: string,
  name: string,
  config: Record<string, unknown> = {},
  extra: Partial<WorkflowNode> = {},
): WorkflowNode {
  const def = getNodeType(type);
  if (!def) throw new Error(`Test helper: unknown node type ${type}`);
  sequence += 1;
  return {
    id: `q${sequence}`,
    type,
    name,
    position: { x: sequence * 260, y: 80 },
    config: { ...structuredClone(def.defaults), ...config },
    ...extra,
  };
}

function link(
  source: WorkflowNode,
  target: WorkflowNode,
  sourceHandle = 'main',
  targetHandle = 'main',
): WorkflowEdge {
  sequence += 1;
  return { id: `qe${sequence}`, source: source.id, target: target.id, sourceHandle, targetHandle };
}

function makeWorkflow(
  name: string,
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  settings: WorkflowSettings = {},
): Workflow {
  return {
    id: 'wf_quality',
    name,
    description: '',
    nodes,
    edges,
    active: false,
    tags: [],
    settings: { errorMode: 'stop', ...settings },
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  };
}

function jsonResponse(body: unknown, status = 200, statusText = 'OK'): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    statusText,
    headers: { 'content-type': 'application/json' },
  });
}

function templateWorkflow(id: string): Workflow {
  const template = TEMPLATES.find((entry) => entry.id === id);
  if (!template) throw new Error(`Missing template ${id}`);
  return instantiateTemplate(template, `wf_${id}`, '2027-01-01T00:00:00.000Z');
}

function firstJson(items: Item[]): Record<string, unknown> {
  expect(items.length).toBeGreaterThan(0);
  return items[0].json;
}

function words(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

function lines(text: string): string[] {
  return text.split('\n').map((line) => line.trim());
}

/** Placeholders or leaked template syntax that should never reach a shipped draft. */
const PLACEHOLDER_RE =
  /\[(?:name|company|your name|first name|insert[^\]]*)\]|\{\{[^}]+\}\}|\bundefined\b|\bnull\b|\bTODO\b/i;

/* --------------------------- Daily Signal mock --------------------------- */

const STORY_FIXTURES = [
  { id: 101, title: 'Show HN: A tiny open-source workflow engine', score: 299 },
  { id: 102, title: 'Why small teams are switching back to local AI', score: 298 },
  { id: 103, title: 'Postgres 19 ships incremental materialized views', score: 297 },
  { id: 104, title: 'The hidden cost of always-on meetings', score: 296 },
  { id: 105, title: 'A field guide to reliable webhooks', score: 295 },
];

function makeDailyFetch() {
  const calls: string[] = [];
  const fetchImpl = (async (input: unknown) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith('/topstories.json')) {
      return jsonResponse(STORY_FIXTURES.map((story) => story.id));
    }
    const match = /\/item\/(\d+)\.json/.exec(url);
    if (match) {
      const story = STORY_FIXTURES.find((entry) => entry.id === Number(match[1]));
      if (!story) throw new Error(`Unexpected story id ${match[1]}`);
      return jsonResponse({ ...story, url: `https://example.test/${story.id}` });
    }
    throw new Error(`Unexpected fetch ${url}`);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

async function runTemplate(id: string, options: RunOptions = {}) {
  const mode = id === 'support-triage' ? 'webhook' : id === 'daily-signal' ? 'schedule' : 'manual';
  return runWorkflow(templateWorkflow(id), { mode, ...options });
}

async function runDemoNode(
  type: string,
  config: Record<string, unknown>,
  payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify(payload) });
  const action = makeNode(type, 'Act', { provider: 'demo', ...config });
  const run = await runWorkflow(makeWorkflow('Demo node', [trigger, action], [link(trigger, action)]));
  expect(run.status, run.error).toBe('success');
  return firstJson(run.output);
}

function stepsByName(execution: { steps: { nodeName: string; status: string }[] }) {
  return Object.fromEntries(execution.steps.map((step) => [step.nodeName, step]));
}

/* ------------------------- Shipped template quality ---------------------- */

describe('shipped templates: polished, honest final outputs', () => {
  it('defines complete, wired, catalog-backed templates', () => {
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(6);
    for (const template of TEMPLATES) {
      const flowNodes = template.nodes.filter((node) => node.type !== 'core.note');
      expect(flowNodes.length, template.id).toBeGreaterThan(2);
      expect(template.edges.length, template.id).toBeGreaterThanOrEqual(flowNodes.length - 1);
      const ids = new Set(template.nodes.map((node) => node.id));
      for (const node of template.nodes) expect(getNodeType(node.type), `${template.id}:${node.type}`).toBeDefined();
      for (const edge of template.edges) {
        expect(ids.has(edge.source), `${template.id} edge source`).toBe(true);
        expect(ids.has(edge.target), `${template.id} edge target`).toBe(true);
      }
      expect(flowNodes.some((node) => getNodeType(node.type)?.trigger), `${template.id} trigger`).toBe(true);
      if (template.category !== 'Tutorial') {
        expect(flowNodes.some((node) => getNodeType(node.type)?.category === 'ai'), `${template.id} AI step`).toBe(true);
      }
    }
  });

  it('AI Lead Qualifier: qualified lead gets a warm, specific, send-ready reply', async () => {
    const execution = await runTemplate('lead-qualifier');
    expect(execution.status, execution.error).toBe('success');
    expect(execution.output).toHaveLength(1);
    const out = firstJson(execution.output);

    expect(out.status).toBe('qualified');
    expect(out.owner).toBe('Growth team');
    expect(out.data).toMatchObject({
      name: 'Maya Chen',
      email: 'maya@northwind.co',
      company: 'Northwind Labs',
      budget: 24000,
      timeline: '3 weeks',
      need: 'automate customer onboarding',
    });

    const reply = String(out.reply);
    expect(reply).toMatch(/^Hi Maya,/);
    expect(reply).toContain('Northwind Labs');
    expect(reply).toMatch(/automating customer onboarding/i);
    expect(reply).toContain('3 weeks');
    expect(reply).toMatch(/20-minute call/);
    expect(reply).toMatch(/Thursday or Friday/);
    expect(reply).toMatch(/Would .+\?/);
    expect(reply.trim().endsWith('The Terressamation Team')).toBe(true);
    expect(reply).not.toMatch(PLACEHOLDER_RE);
    expect(reply).not.toMatch(/Demo AI|Connect Ollama/i);
    expect(words(reply).length).toBeLessThanOrEqual(130);

    const byName = stepsByName(execution);
    expect(byName['Draft outreach'].status).toBe('success');
    expect(byName['Nurture'].status).toBe('skipped');
  });

  it('Support Ticket Triage: urgent ticket escalates with an empathetic, tailored reply', async () => {
    const execution = await runTemplate('support-triage');
    expect(execution.status, execution.error).toBe('success');
    expect(execution.output).toHaveLength(1);
    const out = firstJson(execution.output);

    expect(out.category).toBe('urgent');
    expect(Number(out.confidence)).toBeGreaterThanOrEqual(0.55);
    expect(Number(out.confidence)).toBeLessThanOrEqual(0.95);
    expect(String(out.reason)).toMatch(/^Demo classifier:/);
    expect(out.priority).toBe('P1');
    expect(out.status).toBe('escalated');
    expect(out.owner).toBe('On-call support');

    const reply = String(out.reply);
    expect(reply).toMatch(/^Hi Jordan,/);
    expect(reply).toMatch(/sorry for the trouble/i);
    expect(reply).toMatch(/urgent attention/i);
    expect(reply).toMatch(/billing lead/i);
    expect(reply).toMatch(/duplicate charge/i);
    expect(reply).toMatch(/restore your team's access/i);
    expect(reply).toMatch(/within the hour/i);
    expect(reply).not.toMatch(PLACEHOLDER_RE);
    expect(reply).not.toMatch(/Demo AI/i);

    const byName = stepsByName(execution);
    expect(byName['Draft apology'].status).toBe('success');
    expect(byName['Billing queue'].status).toBe('skipped');
    expect(byName['General queue'].status).toBe('skipped');
    expect(byName['Needs review'].status).toBe('skipped');
    expect(byName['Escalate · P1'].status).toBe('success');
  });

  it('Support Ticket Triage: billing and general tickets route to their own queues', async () => {
    const billing = await runTemplate('support-triage', {
      triggerData: {
        body: {
          customer: 'Sam Rivera',
          subject: 'Duplicate invoice',
          message: 'Please resend my invoice and refund the duplicate charge on my subscription.',
        },
        query: {},
        headers: {},
        method: 'POST',
      },
    });
    expect(billing.status, billing.error).toBe('success');
    const billingOut = firstJson(billing.output);
    expect(billingOut.category).toBe('billing');
    expect(billingOut.priority).toBe('P2');
    expect(billingOut.owner).toBe('Billing');
    expect(billingOut.reply).toBeUndefined();
    expect(stepsByName(billing)['Draft apology'].status).toBe('skipped');
    expect(stepsByName(billing)['Billing queue'].status).toBe('success');

    const general = await runTemplate('support-triage', {
      triggerData: {
        body: {
          customer: 'Avery Quinn',
          subject: 'Quick question',
          message: 'Hello, I have a question about a feature request for the dashboard.',
        },
        query: {},
        headers: {},
        method: 'POST',
      },
    });
    expect(general.status, general.error).toBe('success');
    const generalOut = firstJson(general.output);
    expect(generalOut.category).toBe('general');
    expect(generalOut.priority).toBe('P3');
    expect(generalOut.owner).toBe('Support');
    expect(generalOut.reply).toBeUndefined();
    expect(stepsByName(general)['General queue'].status).toBe('success');
  });

  it('Daily Signal: writes a three-story brief under 80 words with clean grammar', async () => {
    const { calls, fetchImpl } = makeDailyFetch();
    const execution = await runTemplate('daily-signal', { fetchImpl });
    expect(execution.status, execution.error).toBe('success');
    expect(calls).toHaveLength(4);
    expect(calls[0]).toMatch(/topstories\.json$/);
    for (const call of calls.slice(1)) expect(call).toMatch(/\/item\/10[1-3]\.json$/);
    expect(execution.output).toHaveLength(1);

    const out = firstJson(execution.output);
    expect(out.edition).toBe('Daily Signal');
    expect(out.digest).toBe(out.brief);
    expect(Array.isArray(out.stories)).toBe(true);
    expect(out.stories as unknown[]).toHaveLength(3);

    const digest = String(out.digest);
    expect(digest).toMatch(/^Good morning\. Three stories worth your coffee:/);
    expect(digest.trim().endsWith("That's your signal for today.")).toBe(true);
    expect(digest).not.toMatch(/A signal builders/);
    for (const story of STORY_FIXTURES.slice(0, 3)) expect(digest).toContain(story.title);

    const takeawayLines = lines(digest).filter((line) => /^\d+\.\s/.test(line));
    expect(takeawayLines).toHaveLength(3);
    for (const line of takeawayLines) {
      expect(line).toMatch(/^[1-3]\. .+ \(\d+ points?\) — \S/);
      expect(line).toMatch(/[.!?]$/);
    }
    expect(words(digest).length).toBeLessThanOrEqual(80);
    expect(digest).not.toMatch(PLACEHOLDER_RE);
    expect(digest).not.toMatch(/undefined|NaN/);
  });

  it('Content Repurposer: produces a clean summary and a distinct three-point social post', async () => {
    const execution = await runTemplate('content-repurposer');
    expect(execution.status, execution.error).toBe('success');
    const out = firstJson(execution.output);
    expect(out.format).toBe('LinkedIn post');
    expect(out.status).toBe('ready');

    const summary = String(out.summary);
    expect(summary).toMatch(/^Remote teams do their best work/);
    expect(summary).toContain('Async updates');
    expect(summary.trim()).toMatch(/[.!?]$/);
    expect(summary).not.toContain('…');
    expect(summary).not.toMatch(/\.\./);
    expect(words(summary).length).toBeLessThanOrEqual(45);
    expect(words(summary).length).toBeGreaterThan(20);

    const post = String(out.post);
    const postLines = lines(post);
    expect(postLines[0]).toMatch(/^Remote work doesn't need more meetings\. It needs better ones:$/);
    const summaryIdeas = summary
      .split(/(?<=[.!?])\s+/)
      .map((sentence) => sentence.replace(/[.!?]+$/, '').trim())
      .filter(Boolean);
    expect(summaryIdeas.length).toBeGreaterThanOrEqual(2);
    for (const idea of summaryIdeas) expect(post).toContain(idea);

    const bullets = postLines.filter((line) => line.startsWith('• '));
    expect(bullets).toHaveLength(3);
    const normalized = bullets.map((bullet) => bullet.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim());
    expect(new Set(normalized).size).toBe(3);
    for (const bullet of bullets) {
      expect(bullet).not.toContain('…');
      expect(bullet).not.toMatch(/\.\./);
      expect(bullet.trim()).toMatch(/[.!?]$/);
      expect(words(bullet).length).toBeGreaterThanOrEqual(5);
    }
    expect(bullets[0]).toMatch(/clear owner and a written outcome\.$/);
    expect(bullets[1]).toMatch(/contribute before the call\.$/);
    expect(post).toContain('Use live time only for decisions that need it.');
    expect(post.trim().endsWith('What would you add to this list?')).toBe(true);
    expect(words(post).length).toBeGreaterThan(35);
    expect(post).not.toMatch(PLACEHOLDER_RE);
    expect(post).not.toMatch(/Demo AI/i);

    const repeat = await runTemplate('content-repurposer');
    const repeatOut = firstJson(repeat.output);
    expect(repeatOut.summary).toBe(summary);
    expect(repeatOut.post).toBe(post);
  });

  it('Invoice Approver: large invoices wait for the finance lead; small ones auto-approve', async () => {
    const execution = await runTemplate('invoice-approver');
    expect(execution.status, execution.error).toBe('success');
    const out = firstJson(execution.output);
    expect(out.data).toMatchObject({
      vendor: 'Northwind Studio',
      invoice: 'INV-2048',
      amount: 4800,
      due: '2027-01-14',
      category: 'Design',
    });
    expect(out.decision).toBe('manual approval');
    expect(out.approver).toBe('Finance lead');
    expect(out.status).toBe('awaiting approval');
    const byName = stepsByName(execution);
    expect(byName['Needs approval'].status).toBe('success');
    expect(byName['Auto-approve'].status).toBe('skipped');

    const smallRun = await runTemplate('invoice-approver', {
      triggerData: {
        message: 'Vendor: Tiny Tools\nInvoice: INV-1\nAmount: 250\nDue: 2027-02-01\nCategory: Software',
      },
    });
    expect(smallRun.status, smallRun.error).toBe('success');
    const small = firstJson(smallRun.output);
    expect(small.decision).toBe('auto-approved');
    expect(small.status).toBe('scheduled for payment');
    expect(small.approver).toBeUndefined();
    const smallSteps = stepsByName(smallRun);
    expect(smallSteps['Needs approval'].status).toBe('skipped');
    expect(smallSteps['Auto-approve'].status).toBe('success');
  });

  it('Meeting Follow-up: turns notes into a recap email with clear owners', async () => {
    const execution = await runTemplate('meeting-followup');
    expect(execution.status, execution.error).toBe('success');
    const out = firstJson(execution.output);
    expect(out.status).toBe('draft ready');
    expect(out.subject).toBe('Recap and next steps');

    const email = String(out.email);
    expect(email).toMatch(/^Hi Maya, Jordan, and Sam,/);
    expect(email).toMatch(/quick recap and who owns what:/);
    const bullets = lines(email).filter((line) => line.startsWith('• '));
    expect(bullets).toHaveLength(3);
    expect(email).toContain('launch the onboarding flow on Thursday');
    expect(email).toContain('Jordan will finish the email sequence by Tuesday');
    expect(email).toContain('Sam will review the pricing copy');
    expect(email).toMatch(/Next step:/);
    expect(email.trim().endsWith('The Project Team')).toBe(true);
    expect(email).not.toMatch(PLACEHOLDER_RE);
    expect(email).not.toMatch(/Demo AI/i);
  });

  it('Review Responder: an unhappy review gets an accountable reply and a P1 follow-up', async () => {
    const execution = await runTemplate('review-responder');
    expect(execution.status, execution.error).toBe('success');
    const out = firstJson(execution.output);
    expect(out.sentiment).toBe('negative');
    expect(out.priority).toBe('P1');
    expect(out.status).toBe('recovery reply drafted');
    expect(out.owner).toBe('Customer care');
    const reply = String(out.reply);
    expect(reply).toMatch(/^Hi Elena,/);
    expect(reply).toMatch(/sorry for the trouble/i);
    expect(reply).not.toMatch(PLACEHOLDER_RE);
    const byName = stepsByName(execution);
    expect(byName['Send to customer care'].status).toBe('success');
    expect(byName['Thank the reviewer'].status).toBe('skipped');

    const happy = await runTemplate('review-responder', {
      triggerData: {
        author: 'Noah Williams',
        rating: 5,
        product: 'Pour-over kettle',
        message: 'Love the kettle! It works perfectly and arrived early. Thank you!',
      },
    });
    expect(happy.status, happy.error).toBe('success');
    const happyOut = firstJson(happy.output);
    expect(happyOut.sentiment).toBe('positive');
    expect(happyOut.status).toBe('ready to publish');
    expect(String(happyOut.reply)).toContain('Noah Williams');
    expect(String(happyOut.reply)).toContain('Pour-over kettle');
    expect(stepsByName(happy)['Draft recovery reply'].status).toBe('skipped');
    expect(stepsByName(happy)['Thank the reviewer'].status).toBe('success');
  });

  it('Applicant Screener: a strong candidate gets an interview invite; a weak fit stays on file', async () => {
    const execution = await runTemplate('applicant-screener');
    expect(execution.status, execution.error).toBe('success');
    const out = firstJson(execution.output);
    expect(out.candidate).toEqual({
      name: 'Priya Shah',
      email: 'priya@shah.dev',
    });
    expect(out.category).toBe('strong match');
    expect(out.stage).toBe('interview');
    expect(out.status).toBe('invite ready');
    const reply = String(out.reply);
    expect(reply).toMatch(/^Hi Priya,/);
    expect(reply).toContain('Senior React Engineer');
    expect(reply).toMatch(/30-minute intro call/);
    expect(reply).not.toMatch(PLACEHOLDER_RE);
    expect(stepsByName(execution)['Keep on file'].status).toBe('skipped');

    const hold = await runTemplate('applicant-screener', {
      triggerData: {
        body: {
          name: 'Alex Kim',
          email: 'alex@example.test',
          role: 'Senior React Engineer',
          experience: 'I have no experience yet and I am not a fit for a senior role.',
        },
      },
    });
    expect(hold.status, hold.error).toBe('success');
    const holdOut = firstJson(hold.output);
    expect(holdOut.category).toBe('not a fit');
    expect(holdOut.stage).toBe('talent pool');
    expect(String(holdOut.reply)).toContain('Alex Kim');
    expect(stepsByName(hold)['Draft interview invite'].status).toBe('skipped');
    expect(stepsByName(hold)['Keep on file'].status).toBe('success');
  });

  it('Bug Report Triage: a crash report escalates with a drafted reply; feature ideas go to product', async () => {
    const execution = await runTemplate('bug-report-triage');
    expect(execution.status, execution.error).toBe('success');
    const out = firstJson(execution.output);
    expect(out.category).toBe('critical bug');
    expect(out.priority).toBe('P1');
    expect(out.owner).toBe('On-call engineering');
    const reply = String(out.reply);
    expect(reply).toMatch(/^Hi Jordan,/);
    expect(reply).toMatch(/sorry for the trouble/i);
    expect(reply).not.toMatch(PLACEHOLDER_RE);
    expect(stepsByName(execution)['Add to bug backlog'].status).toBe('skipped');

    const feature = await runTemplate('bug-report-triage', {
      triggerData: {
        body: {
          name: 'Sam Rivera',
          email: 'sam@example.test',
          summary: 'Please add a dark mode',
          steps: 'It would be great to have a dark theme. I would love a toggle in settings.',
        },
      },
    });
    expect(feature.status, feature.error).toBe('success');
    const featureOut = firstJson(feature.output);
    expect(featureOut.category).toBe('feature request');
    expect(featureOut.owner).toBe('Product team');
    expect(featureOut.priority).toBe('P3');
    expect(stepsByName(feature)['Draft urgent reply'].status).toBe('skipped');
    expect(stepsByName(feature)['Share with product'].status).toBe('success');
  });

  it('Contract Reviewer: pulls terms, summarizes the scope, and sends big deals to legal', async () => {
    const execution = await runTemplate('contract-reviewer');
    expect(execution.status, execution.error).toBe('success');
    const out = firstJson(execution.output);
    expect(out.terms).toMatchObject({
      vendor: 'Northwind Studio',
      contract: 'MSA-118',
      renewal: '2027-03-01',
      value: 18000,
      notice: '60 days',
    });
    const summary = String(out.summary);
    expect(summary).toMatch(/^Northwind Studio will design and build the new marketing site/);
    expect(words(summary).length).toBeLessThanOrEqual(35);
    expect(out.status).toBe('needs legal review');
    expect(out.owner).toBe('Legal lead');
    expect(stepsByName(execution)['File the contract'].status).toBe('skipped');

    const small = await runTemplate('contract-reviewer', {
      triggerData: {
        document:
          'Tiny Tools will supply monthly coffee for the studio. Delivery starts on 3 February.\n\nVendor: Tiny Tools\nContract: PO-77\nRenewal: 2027-06-01\nValue: 900\nNotice: 14 days',
      },
    });
    expect(small.status, small.error).toBe('success');
    const smallOut = firstJson(small.output);
    expect(smallOut.terms).toMatchObject({ value: 900 });
    expect(smallOut.status).toBe('filed');
    expect(smallOut.owner).toBe('Operations');
    expect(stepsByName(small)['Send to legal'].status).toBe('skipped');
    expect(stepsByName(small)['File the contract'].status).toBe('success');
  });
});

/* ----------------------------- Demo AI quality --------------------------- */

describe('Demo AI: honest, deterministic, and useful offline', () => {
  const ARTICLE =
    'Remote teams do their best work when meetings have a clear owner and a written outcome. Async updates give quiet teammates a way to contribute before the call. The best teams treat documents as the source of truth, then use meetings only for decisions that need a live conversation.';

  it('summarizes within every word limit and prefers complete sentences', async () => {
    const article = ARTICLE;
    for (const maxWords of [1, 3, 10, 20, 45, 50, 100]) {
      const out = await runDemoNode(
        'ai.summarize',
        { text: '{{ $json.article }}', maxWords, outputField: 'summary' },
        { article },
      );
      const summary = String(out.summary);
      expect(summary.length, `maxWords=${maxWords}`).toBeGreaterThan(0);
      expect(words(summary).length, `maxWords=${maxWords}`).toBeLessThanOrEqual(maxWords);
      expect(summary).not.toMatch(/\s{2,}/);
      expect(summary).not.toMatch(/undefined|NaN/);
    }

    const at20 = await runDemoNode(
      'ai.summarize',
      { text: '{{ $json.article }}', maxWords: 20, outputField: 'summary' },
      { article },
    );
    expect(at20.summary).toBe(
      'Remote teams do their best work when meetings have a clear owner and a written outcome.',
    );

    const at45 = await runDemoNode(
      'ai.summarize',
      { text: '{{ $json.article }}', maxWords: 45, outputField: 'summary' },
      { article },
    );
    expect(String(at45.summary)).not.toContain('…');
    expect(String(at45.summary).trim()).toMatch(/[.!?]$/);
    expect(words(String(at45.summary)).length).toBeLessThanOrEqual(45);

    const full = await runDemoNode(
      'ai.summarize',
      { text: '{{ $json.article }}', maxWords: 80, outputField: 'summary' },
      { article },
    );
    expect(full.summary).toBe(article);

    const tiny = await runDemoNode(
      'ai.summarize',
      { text: '{{ $json.article }}', maxWords: 3, outputField: 'summary' },
      { article },
    );
    expect(tiny.summary).toBe('Remote teams do…');

    const empty = await runDemoNode(
      'ai.summarize',
      { text: '{{ $json.article }}', maxWords: 20, outputField: 'summary' },
      { article: '   ' },
    );
    expect(empty.summary).toBe('');
  });

  it('extracts aliased keys, messy lines, and currencies while preserving identifiers', async () => {
    const message = [
      '- Full Name: Maya Chen',
      '',
      '- E-mail: maya@northwind.co',
      '  Company Name : Northwind Labs  ',
      'Total Amount: USD 4,800.50',
      'Invoice Number: 1042',
      'Due Date: 2027-01-14',
      'Priority Level: High',
      'Phone: 5550100',
      'Budget (USD): 2.5k',
      'Website: https://northwind.example',
      'Ignored: should not appear',
    ].join('\n');

    const out = await runDemoNode(
      'ai.extract',
      {
        text: '{{ $json.message }}',
        schema: 'name, email, company, amount, invoice, due, priority, phone, budget, website',
        outputField: 'data',
      },
      { message },
    );

    expect(out.data).toEqual({
      name: 'Maya Chen',
      email: 'maya@northwind.co',
      company: 'Northwind Labs',
      amount: 4800.5,
      invoice: '1042',
      due: '2027-01-14',
      priority: 'High',
      phone: '5550100',
      budget: 2500,
      website: 'https://northwind.example',
    });
  });

  it('extracts from JSON, omits missing fields, and falls back to an email in prose', async () => {
    const jsonOut = await runDemoNode(
      'ai.extract',
      { text: '{{ $json.message }}', schema: 'name, email, amount', outputField: 'data' },
      {
        message: JSON.stringify({
          'Full Name': 'Ada Lovelace',
          'E-mail': 'ada@example.test',
          'Total Amount': '€1,200',
        }),
      },
    );
    expect(jsonOut.data).toEqual({ name: 'Ada Lovelace', email: 'ada@example.test', amount: 1200 });

    const partial = await runDemoNode(
      'ai.extract',
      { text: '{{ $json.message }}', schema: 'name, email, company', outputField: 'data' },
      { message: 'Name: Sam Rivera\nPhone: 555-0100' },
    );
    expect(partial.data).toEqual({ name: 'Sam Rivera' });

    const prose = await runDemoNode(
      'ai.extract',
      { text: '{{ $json.message }}', schema: 'name, email', outputField: 'data' },
      { message: 'No form here, just reach me at ada@lovelace.dev when you can.' },
    );
    expect(prose.data).toEqual({ email: 'ada@lovelace.dev' });
  });

  it('classifies preset labels, custom labels, multi-word labels, and no-signal text gracefully', async () => {
    const cases: {
      text: string;
      categories: string;
      expected: string;
      confident?: boolean;
    }[] = [
      {
        text: 'The export button throws a 500 error and crashes.',
        categories: 'bug report, billing, other',
        expected: 'bug report',
        confident: true,
      },
      {
        text: 'Our invoice was charged twice and we need a refund.',
        categories: 'bug report, billing, other',
        expected: 'billing',
        confident: true,
      },
      {
        text: 'I want to reset my password.',
        categories: 'reset, sales, other',
        expected: 'reset',
        confident: true,
      },
      {
        text: 'Can you share pricing for 40 seats?',
        categories: 'reset, sales, other',
        expected: 'sales',
        confident: true,
      },
      {
        text: 'This is a beta request for the new dashboard.',
        categories: 'alpha, beta, other',
        expected: 'beta',
        confident: true,
      },
      {
        text: 'Urgent: the site is down!',
        categories: 'Urgent Issue, Billing, Other',
        expected: 'Urgent Issue',
        confident: true,
      },
      {
        text: 'I have a question about your refunds policy.',
        categories: 'refund policy, shipping, other',
        expected: 'refund policy',
        confident: true,
      },
      {
        text: 'The package arrived on Tuesday.',
        categories: 'alpha, beta, other',
        expected: 'alpha',
        confident: false,
      },
      {
        text: 'Anything at all',
        categories: 'Other',
        expected: 'Other',
        confident: false,
      },
    ];

    for (const entry of cases) {
      const out = await runDemoNode(
        'ai.classify',
        { text: '{{ $json.message }}', categories: entry.categories, outputField: 'category' },
        { message: entry.text },
      );
      const allowed = entry.categories.split(',').map((label) => label.trim());
      expect(allowed, entry.text).toContain(out.category);
      expect(out.category, entry.text).toBe(entry.expected);
      const confidence = Number(out.confidence);
      expect(confidence).toBeGreaterThanOrEqual(0.55);
      expect(confidence).toBeLessThanOrEqual(0.95);
      const reason = String(out.reason);
      expect(reason).toMatch(/^Demo classifier:/);
      if (entry.confident) {
        expect(reason, entry.text).toMatch(/matched /);
        expect(confidence).toBeGreaterThan(0.6);
      } else {
        expect(reason).toMatch(/no strong keyword signals/);
        expect(confidence).toBe(0.6);
      }
    }
  });

  it('scores sentiment and explains the signals without inventing facts', async () => {
    const cases: { text: string; label: 'positive' | 'negative' | 'neutral'; sign: -1 | 0 | 1 }[] = [
      { text: 'I love this update, thank you — it works perfectly and the team is thrilled.', label: 'positive', sign: 1 },
      {
        text: 'This is terrible: I was charged twice, I am frustrated, and support has been awful.',
        label: 'negative',
        sign: -1,
      },
      { text: 'The package arrived on Tuesday.', label: 'neutral', sign: 0 },
    ];
    for (const entry of cases) {
      const out = await runDemoNode(
        'ai.sentiment',
        { text: '{{ $json.message }}', outputField: 'sentiment' },
        { message: entry.text },
      );
      expect(out.sentiment).toBe(entry.label);
      const score = Number(out.score);
      expect(score).toBeGreaterThanOrEqual(-1);
      expect(score).toBeLessThanOrEqual(1);
      if (entry.sign > 0) expect(score).toBeGreaterThan(0);
      if (entry.sign < 0) expect(score).toBeLessThan(0);
      if (entry.sign === 0) expect(score).toBe(0);
      expect(String(out.reason)).toMatch(/^Demo sentiment:/);
    }
  });

  it('is explicit that Demo AI cannot translate and returns the original text', async () => {
    const out = await runDemoNode(
      'ai.translate',
      { text: '{{ $json.message }}', targetLanguage: 'Japanese', outputField: 'translation' },
      { message: 'Good morning, team.' },
    );
    const text = String(out.translation);
    expect(text).toContain('Japanese');
    expect(text).toContain('Good morning, team.');
    expect(text).toMatch(/Connect Ollama/);
    expect(text).toMatch(/AI Horde/);
    expect(text).toMatch(/Original text:/);
    expect(text).toMatch(/can't translate/i);
    expect(text).not.toMatch(/こんにちは|おはよう/);
  });
});

/* ------------------------- Real provider paths --------------------------- */

describe('AI providers through the workflow engine (mocked HTTP)', () => {
  const openAiCredential: CredentialSecret = {
    id: 'conn_openai',
    name: 'Test OpenAI',
    type: 'ai-openai',
    data: { apiKey: 'sk-test-123', baseUrl: 'https://llm.example.test/v1/' },
  };
  const ollamaCredential: CredentialSecret = {
    id: 'conn_ollama',
    name: 'Local Ollama',
    type: 'ai-ollama',
    data: { baseUrl: 'http://ollama.example.test:11434/' },
  };

  it('calls an OpenAI-compatible provider for an AI Agent step and saves the answer', async () => {
    const trigger = makeNode('trigger.manual', 'Start', {
      samplePayload: JSON.stringify({ name: 'Ada', topic: 'release notes' }),
    });
    const agent = makeNode('ai.agent', 'Write note', {
      provider: 'openai',
      credentialId: 'conn_openai',
      model: 'test-model',
      temperature: 0.2,
      systemPrompt: 'You are concise.',
      prompt: 'Write a short note about {{ $json.topic }} for {{ $json.name }}.',
      outputField: 'answer',
    });
    const captured: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = (async (input: unknown, init?: RequestInit) => {
      captured.push({ url: String(input), init });
      return jsonResponse({
        model: 'test-model',
        choices: [{ message: { content: 'Hi Ada, here is the release note.' } }],
      });
    }) as typeof fetch;

    const execution = await runWorkflow(makeWorkflow('OpenAI agent', [trigger, agent], [link(trigger, agent)]), {
      fetchImpl,
      credentials: { conn_openai: openAiCredential },
    });
    expect(execution.status, execution.error).toBe('success');
    const out = firstJson(execution.output);
    expect(out.answer).toBe('Hi Ada, here is the release note.');
    expect(out.topic).toBe('release notes');

    expect(captured).toHaveLength(1);
    expect(captured[0].url).toBe('https://llm.example.test/v1/chat/completions');
    const headers = captured[0].init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer sk-test-123');
    expect(headers['Content-Type']).toBe('application/json');
    const body = JSON.parse(String(captured[0].init?.body));
    expect(body.model).toBe('test-model');
    expect(body.temperature).toBe(0.2);
    expect(body.messages).toEqual([
      { role: 'system', content: 'You are concise.' },
      { role: 'user', content: 'Write a short note about release notes for Ada.' },
    ]);
  });

  it('calls Ollama natively and parses fenced JSON from an AI Extract step', async () => {
    const trigger = makeNode('trigger.manual', 'Start', {
      samplePayload: JSON.stringify({ message: 'Name: Ada Lovelace\nEmail: ada@example.test' }),
    });
    const extract = makeNode('ai.extract', 'Read fields', {
      provider: 'ollama',
      credentialId: 'conn_ollama',
      model: 'qwen3:8b',
      text: '{{ $json.message }}',
      schema: 'name, email',
      outputField: 'data',
    });
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = (async (input: unknown, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return jsonResponse({
        model: 'qwen3:8b',
        message: {
          role: 'assistant',
          content: '```json\n{"name":"Ada Lovelace","email":"ada@example.test"}\n```',
        },
      });
    }) as typeof fetch;

    const execution = await runWorkflow(makeWorkflow('Ollama extract', [trigger, extract], [link(trigger, extract)]), {
      fetchImpl,
      credentials: { conn_ollama: ollamaCredential },
    });
    expect(execution.status, execution.error).toBe('success');
    const out = firstJson(execution.output);
    expect(out.data).toEqual({ name: 'Ada Lovelace', email: 'ada@example.test' });
    expect(out.message).toContain('Ada Lovelace');

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('http://ollama.example.test:11434/api/chat');
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
    const body = JSON.parse(String(calls[0].init?.body));
    expect(body.model).toBe('qwen3:8b');
    expect(body.stream).toBe(false);
    expect(body.messages.map((m: { role: string }) => m.role)).toEqual(['system', 'user']);
  });

  it('discovers a free AI Horde model, sends no auth header, and parses prose-wrapped JSON', async () => {
    const trigger = makeNode('trigger.manual', 'Start', {
      samplePayload: JSON.stringify({ message: 'Please add a dark mode to the dashboard.' }),
    });
    const classify = makeNode('ai.classify', 'Sort request', {
      provider: 'horde',
      model: 'auto',
      text: '{{ $json.message }}',
      categories: 'bug, feature, other',
      outputField: 'category',
    });
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = (async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.endsWith('/models')) return jsonResponse({ data: [{ id: 'free-model-1' }, { id: 'other' }] });
      return jsonResponse({
        choices: [
          {
            message: {
              content:
                'Here you go: {"category":"feature","confidence":0.88,"reason":"The user asks for a new option."}',
            },
          },
        ],
      });
    }) as typeof fetch;

    const execution = await runWorkflow(
      makeWorkflow('Horde classify', [trigger, classify], [link(trigger, classify)]),
      { fetchImpl },
    );
    expect(execution.status, execution.error).toBe('success');
    const out = firstJson(execution.output);
    expect(out.category).toBe('feature');
    expect(out.confidence).toBe(0.88);
    expect(out.reason).toBe('The user asks for a new option.');

    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe('https://oai.aihorde.net/v1/models');
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBeUndefined();
    expect(calls[1].url).toBe('https://oai.aihorde.net/v1/chat/completions');
    expect((calls[1].init?.headers as Record<string, string>).Authorization).toBeUndefined();
    expect(JSON.parse(String(calls[1].init?.body)).model).toBe('free-model-1');
  });

  it('surfaces a friendly provider error on the failing step', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"message":"Hi"}' });
    const agent = makeNode('ai.agent', 'Write reply', {
      provider: 'openai',
      credentialId: 'conn_openai',
      model: 'test-model',
      prompt: 'Say hello to {{ $json.message }}',
      outputField: 'reply',
    });
    const fetchImpl = (async () =>
      jsonResponse({ error: 'invalid api key' }, 401, 'Unauthorized')) as unknown as typeof fetch;

    const execution = await runWorkflow(makeWorkflow('Bad key', [trigger, agent], [link(trigger, agent)]), {
      fetchImpl,
      credentials: { conn_openai: openAiCredential },
    });
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/^Write reply: /);
    expect(execution.error).toMatch(/rejected the API key/);
    expect(execution.output).toEqual([]);
    expect(execution.steps.map((step) => step.status)).toEqual(['success', 'error']);
  });
});

/* ------------------- New practical and tutorial templates --------------- */

describe('new practical and tutorial templates', () => {
  it('starts the gallery with two guided Tutorial templates that explain the Studio', async () => {
    const tutorials = TEMPLATES.filter((template) => template.category === 'Tutorial');
    expect(tutorials).toHaveLength(2);
    expect(TEMPLATES.slice(0, 2).map((template) => template.id)).toEqual([
      'tutorial-first-workflow',
      'tutorial-ai-and-share',
    ]);

    for (const template of tutorials) {
      expect(template.featured, template.id).toBe(true);
      expect(template.description, template.id).toMatch(/no-code/i);
      const notes = template.nodes.filter((node) => node.type === 'core.note');
      expect(notes.length, `${template.id} sticky notes`).toBeGreaterThanOrEqual(4);
      for (const note of notes) {
        expect(String(note.config.text).trim().length, `${template.id}:${note.id}`).toBeGreaterThan(40);
        expect(['yellow', 'pink', 'blue', 'green'], `${template.id}:${note.id}`).toContain(note.config.color);
      }
      const flowNodes = template.nodes.filter((node) => node.type !== 'core.note');
      expect(flowNodes.length, template.id).toBeGreaterThan(2);
      expect(template.edges.length, template.id).toBeGreaterThanOrEqual(flowNodes.length - 1);
      expect(template.nodes.some((node) => node.type === 'core.code'), `${template.id} uses no Code step`).toBe(false);
      expect(flowNodes.some((node) => getNodeType(node.type)?.trigger), `${template.id} trigger`).toBe(true);
      const flowIds = new Set(flowNodes.map((node) => node.id));
      for (const edge of template.edges) {
        expect(flowIds.has(edge.source), `${template.id} edge source`).toBe(true);
        expect(flowIds.has(edge.target), `${template.id} edge target`).toBe(true);
      }
      const guide = notes.map((note) => String(note.config.text)).join('\n');
      for (const word of ['Run workflow', 'Inspector', 'Run panel', 'Checks', 'Templates', 'Connections']) {
        expect(guide, `${template.id} explains ${word}`).toContain(word);
      }
      const orderedNotes = [...notes].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
      const headings = orderedNotes.map((note) => String(note.config.text).split('\n')[0]);
      expect(headings[0], `${template.id} starts with intro note`).toBe('START HERE');
      const stepNumbers = headings.slice(1).map((line) => Number(line.match(/^(\d+)\./)?.[1]));
      expect(stepNumbers, `${template.id} notes read in order left to right, top to bottom`).toEqual(
        notes.slice(1).map((_, index) => index + 1),
      );
    }

    const first = await runTemplate('tutorial-first-workflow');
    expect(first.status, first.error).toBe('success');
    const firstOut = firstJson(first.output);
    expect(firstOut.greeting).toBe('Hello Ada! You just ran your first workflow.');
    expect(String(firstOut.tip)).toContain('Change Ada');
    expect(JSON.stringify(firstOut)).not.toMatch(PLACEHOLDER_RE);
    expect(stepsByName(first)['Try another topic'].status).toBe('skipped');

    const second = await runTemplate('tutorial-ai-and-share');
    expect(second.status, second.error).toBe('success');
    const secondOut = firstJson(second.output);
    expect(secondOut.reply).toMatch(/^Hi Jordan,/);
    expect(String(secondOut.reply)).toContain('billing lead');
    expect(secondOut.owner).toBe('Billing team');
    expect(secondOut.status).toBe('needs review');
    expect(secondOut.channel).toBe('email');
    expect(JSON.stringify(secondOut)).not.toMatch(PLACEHOLDER_RE);
    expect(stepsByName(second)['Route to support'].status).toBe('skipped');

    const other = await runTemplate('tutorial-ai-and-share', {
      triggerData: { customer: 'Sam Rivera', question: 'Hello, how do I change my display name?' },
    });
    expect(other.status, other.error).toBe('success');
    const otherOut = firstJson(other.output);
    expect(otherOut.owner).toBe('Support team');
    expect(otherOut.priority).toBe('normal');
    expect(otherOut.status).toBe('ready to send');
    expect(stepsByName(other)['Route to billing'].status).toBe('skipped');
  });

  it('adds practical no-code templates that run offline with useful results', async () => {
    const ids = ['meeting-action-list', 'receipt-sorter', 'weekly-meal-planner', 'interview-prep-coach'];
    for (const id of ids) {
      const template = TEMPLATES.find((entry) => entry.id === id);
      expect(template, id).toBeDefined();
      expect(template?.nodes.some((node) => node.type === 'core.code'), `${id} uses no Code step`).toBe(false);
    }

    const meeting = await runTemplate('meeting-action-list');
    expect(meeting.status, meeting.error).toBe('success');
    const meetingOut = firstJson(meeting.output);
    expect(meetingOut.status).toBe('ready to send');
    expect(meetingOut.subject).toBe('Follow-up: Weekly launch sync');
    const meetingReply = String(meetingOut.reply);
    expect(meetingReply).toMatch(/^Hi Maya and Jordan,/);
    expect(meetingReply).toContain('pricing page copy');
    expect(meetingReply).toContain('launch email draft');
    expect(meetingReply).toContain('customer webinar');
    expect(meetingReply).not.toMatch(PLACEHOLDER_RE);
    expect(meetingReply).not.toMatch(/Demo AI|Connect Ollama/);

    const receipt = await runTemplate('receipt-sorter');
    expect(receipt.status, receipt.error).toBe('success');
    const receiptOut = firstJson(receipt.output);
    expect(receiptOut.status).toBe('needs approval');
    expect(receiptOut.owner).toBe('Finance lead');
    expect(receiptOut.data).toMatchObject({
      merchant: 'Harbor Office Supply',
      date: '2027-01-08',
      amount: 184.5,
      category: 'Office supplies',
    });
    expect(String(receiptOut.nextStep)).toContain('finance tracker');
    expect(JSON.stringify(receiptOut)).not.toMatch(PLACEHOLDER_RE);
    expect(stepsByName(receipt)['Auto-file'].status).toBe('skipped');

    const small = await runTemplate('receipt-sorter', {
      triggerData: {
        message:
          'Merchant: Corner Cafe\nDate: 2027-01-09\nAmount: $18.20\nCategory: Meals\nPayment: Company card',
      },
    });
    expect(small.status, small.error).toBe('success');
    const smallOut = firstJson(small.output);
    expect(smallOut.status).toBe('auto-filed');
    expect(smallOut.data).toMatchObject({ merchant: 'Corner Cafe', amount: 18.2 });
    expect(stepsByName(small)['Needs approval'].status).toBe('skipped');

    const meal = await runTemplate('weekly-meal-planner');
    expect(meal.status, meal.error).toBe('success');
    const mealOut = firstJson(meal.output);
    expect(mealOut.title).toBe('7-day dinner plan');
    expect(mealOut.status).toBe('ready to review');
    const mealPlan = String(mealOut.plan);
    expect(mealPlan).toContain('2 adults');
    expect(mealPlan).toContain('vegetarian, no peanuts');
    expect(mealPlan).toContain('$90');
    expect(mealPlan).not.toMatch(PLACEHOLDER_RE);
    expect(mealPlan).not.toMatch(/Demo AI|Connect Ollama/);

    const interview = await runTemplate('interview-prep-coach');
    expect(interview.status, interview.error).toBe('success');
    const interviewOut = firstJson(interview.output);
    expect(interviewOut.title).toBe('Interview prep: Customer Success Manager');
    expect(interviewOut.status).toBe('ready');
    expect(String(interviewOut.checklist)).toContain('Re-read the job post');
    const coach = String(interviewOut.coach);
    expect(coach).toContain('Customer Success Manager');
    expect(coach).toContain('Northwind Labs');
    expect(coach).toContain('2027-01-20');
    expect(coach).not.toMatch(PLACEHOLDER_RE);
    expect(coach).not.toMatch(/Demo AI|Connect Ollama/);
  });
});

/* ----------------------- Small engine edge coverage ---------------------- */

describe('engine edge cases found during the quality pass', () => {
  it('combines uneven branches by position without dropping trailing items', async () => {
    const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"go":true}' });
    const left = makeNode('core.code', 'Left', { code: 'return [{a: 1}, {a: 2}, {a: 3}];' });
    const right = makeNode('core.code', 'Right', { code: "return [{b: 'x'}];" });
    const merge = makeNode('core.merge', 'Pair up', { mode: 'combineByPosition' });
    const execution = await runWorkflow(
      makeWorkflow('Uneven merge', [trigger, left, right, merge], [
        link(trigger, left),
        link(trigger, right),
        link(left, merge, 'main', 'input1'),
        link(right, merge, 'main', 'input2'),
      ]),
    );
    expect(execution.status, execution.error).toBe('success');
    expect(execution.output.map((item) => item.json)).toEqual([
      { a: 1, b: 'x' },
      { a: 2 },
      { a: 3 },
    ]);
  });

  it('skips the sleep call for a zero or negative Wait delay and passes items through', async () => {
    for (const seconds of [0, -5]) {
      const trigger = makeNode('trigger.manual', 'Start', { samplePayload: '{"go":true}' });
      const wait = makeNode('core.wait', 'Hold', { seconds });
      const calls: number[] = [];
      const execution = await runWorkflow(makeWorkflow('No wait', [trigger, wait], [link(trigger, wait)]), {
        sleep: async (ms) => {
          calls.push(ms);
        },
      });
      expect(execution.status, execution.error).toBe('success');
      expect(calls).toEqual([]);
      expect(firstJson(execution.output)).toEqual({ go: true });
    }
  });

  it('keeps a numeric invoice number as text while coercing money amounts', async () => {
    const out = await runDemoNode(
      'ai.extract',
      { text: '{{ $json.message }}', schema: 'invoice, amount', outputField: 'data' },
      { message: 'Invoice: 000123\nAmount: $99.95' },
    );
    expect(out.data).toEqual({ invoice: '000123', amount: 99.95 });
  });
});
