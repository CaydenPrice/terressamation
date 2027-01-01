import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode, WorkflowSettings } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { runWorkflow } from '../server/engine';

let sequence = 0;

function makeNode(type: string, name: string, config: Record<string, unknown> = {}): WorkflowNode {
  const def = getNodeType(type);
  if (!def) throw new Error(`Test helper: unknown node type ${type}`);
  sequence += 1;
  return {
    id: `n${sequence}`,
    type,
    name,
    position: { x: sequence * 260, y: 80 },
    config: { ...structuredClone(def.defaults), ...config },
  };
}

function link(source: WorkflowNode, target: WorkflowNode): WorkflowEdge {
  sequence += 1;
  return { id: `e${sequence}`, source: source.id, target: target.id, sourceHandle: 'main', targetHandle: 'main' };
}

function makeWorkflow(name: string, nodes: WorkflowNode[], edges: WorkflowEdge[], settings: WorkflowSettings = {}): Workflow {
  return {
    id: 'wf_verify',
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

interface CapturedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

function captureFetch(handler: (call: CapturedCall) => Response | Promise<Response>) {
  const calls: CapturedCall[] = [];
  const fetchImpl = (async (input: unknown, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    if (init?.headers) {
      const raw = init.headers as Record<string, string>;
      for (const [key, value] of Object.entries(raw)) headers[key.toLowerCase()] = value;
    }
    const call: CapturedCall = {
      url: String(input),
      method: (init?.method ?? 'GET').toUpperCase(),
      headers,
      body: typeof init?.body === 'string' ? init.body : undefined,
    };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

function jsonResponse(body: unknown, status = 200, statusText = 'OK'): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText,
    headers: { 'content-type': 'application/json' },
  });
}

function stepOutput(execution: Awaited<ReturnType<typeof runWorkflow>>, nodeType: string) {
  const step = execution.steps.find((entry) => entry.nodeType === nodeType);
  if (!step) throw new Error(`Missing step for ${nodeType}`);
  return step as typeof step & { output: { main?: { json: Record<string, any> }[] } };
}

function runIntegrationNode(type: string, config: Record<string, unknown>, fetchImpl: typeof fetch) {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ email: 'ada@example.com' }) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow('Integration test', [trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData: { email: 'ada@example.com' } });
}

describe('verification integrations', () => {
  it('Numverify validates a phone number and lists supported countries with the access key query', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/countries')) {
        return jsonResponse({ success: true, countries: [{ code: 'US', name: 'United States' }] });
      }
      return jsonResponse({
        valid: true,
        number: '14158586273',
        country_code: 'US',
        carrier: 'AT&T Mobility',
        line_type: 'mobile',
      });
    });

    const validate = await runIntegrationNode(
      'app.numverify',
      { operation: 'validate', token: 'nv-key', number: '14158586273', countryCode: 'US' },
      fetchImpl,
    );
    expect(validate.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://apilayer.net/api/validate');
    expect(url.searchParams.get('access_key')).toBe('nv-key');
    expect(url.searchParams.get('number')).toBe('14158586273');
    expect(url.searchParams.get('country_code')).toBe('US');
    expect(calls[0].method).toBe('GET');
    expect(stepOutput(validate, 'app.numverify').output.main?.[0].json).toMatchObject({
      valid: true,
      carrier: 'AT&T Mobility',
      line_type: 'mobile',
    });

    const countries = await runIntegrationNode(
      'app.numverify',
      { operation: 'countries', token: 'nv-key' },
      fetchImpl,
    );
    expect(countries.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/api/countries');
    expect(stepOutput(countries, 'app.numverify').output.main?.[0].json.countries).toHaveLength(1);
  });

  it('Mailboxlayer checks one email and bulk-checks a list with smtp options', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/bulk_check')) {
        return jsonResponse([
          { email: 'ada@example.com', status: 'deliverable', score: 0.95 },
          { email: 'bad@example.com', status: 'undeliverable', score: 0.02 },
        ]);
      }
      return jsonResponse({
        email: 'ada@example.com',
        format_valid: true,
        mx_found: true,
        smtp_check: true,
        status: 'deliverable',
        score: 0.95,
      });
    });

    const check = await runIntegrationNode(
      'app.mailboxlayer',
      { operation: 'check', token: 'ml-key', email: 'ada@example.com', smtp: '1', catchAll: '0' },
      fetchImpl,
    );
    expect(check.status).toBe('success');
    const checkUrl = new URL(calls[0].url);
    expect(checkUrl.origin + checkUrl.pathname).toBe('https://apilayer.net/api/check');
    expect(checkUrl.searchParams.get('access_key')).toBe('ml-key');
    expect(checkUrl.searchParams.get('email')).toBe('ada@example.com');
    expect(checkUrl.searchParams.get('smtp')).toBe('1');
    expect(checkUrl.searchParams.get('catch_all')).toBe('0');
    expect(stepOutput(check, 'app.mailboxlayer').output.main?.[0].json.status).toBe('deliverable');

    const bulk = await runIntegrationNode(
      'app.mailboxlayer',
      {
        operation: 'bulkCheck',
        token: 'ml-key',
        emails: 'ada@example.com,bad@example.com',
        smtp: '0',
      },
      fetchImpl,
    );
    expect(bulk.status).toBe('success');
    const bulkUrl = new URL(calls[1].url);
    expect(bulkUrl.pathname).toBe('/api/bulk_check');
    expect(bulkUrl.searchParams.get('emails')).toBe('ada@example.com,bad@example.com');
    expect(bulkUrl.searchParams.get('smtp')).toBe('0');
    expect(stepOutput(bulk, 'app.mailboxlayer').output.main?.map((item) => item.json.status)).toEqual([
      'deliverable',
      'undeliverable',
    ]);
  });

  it('ZeroBounce validates an email and reads the credit balance', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/getcredits')) return jsonResponse({ Credits: 950 });
      return jsonResponse({ address: 'ada@example.com', status: 'valid', sub_status: '', score: 97 });
    });

    const validate = await runIntegrationNode(
      'app.zerobounce',
      { operation: 'validate', token: 'zb-key', email: 'ada@example.com', ipAddress: '203.0.113.10' },
      fetchImpl,
    );
    expect(validate.status).toBe('success');
    const validateUrl = new URL(calls[0].url);
    expect(validateUrl.pathname).toBe('/v2/validate');
    expect(validateUrl.searchParams.get('api_key')).toBe('zb-key');
    expect(validateUrl.searchParams.get('email')).toBe('ada@example.com');
    expect(validateUrl.searchParams.get('ip_address')).toBe('203.0.113.10');
    expect(stepOutput(validate, 'app.zerobounce').output.main?.[0].json.status).toBe('valid');

    const credits = await runIntegrationNode('app.zerobounce', { operation: 'getCredits', token: 'zb-key' }, fetchImpl);
    expect(credits.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/v2/getcredits');
    expect(stepOutput(credits, 'app.zerobounce').output.main?.[0].json.Credits).toBe(950);
  });

  it('NeverBounce verifies a single email and returns account info', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/account/info')) {
        return jsonResponse({ status: 'success', credits_info: { paid_credits_remaining: 995 } });
      }
      return jsonResponse({
        status: 'success',
        result: 'valid',
        flags: ['has_dns', 'has_dns_mx'],
        suggested_correction: '',
      });
    });

    const check = await runIntegrationNode(
      'app.neverbounce',
      { operation: 'singleCheck', token: 'nb-key', email: 'ada@example.com', addressInfo: '1', creditsInfo: '0' },
      fetchImpl,
    );
    expect(check.status).toBe('success');
    const checkUrl = new URL(calls[0].url);
    expect(checkUrl.origin + checkUrl.pathname).toBe('https://api.neverbounce.com/v4/single/check');
    expect(checkUrl.searchParams.get('key')).toBe('nb-key');
    expect(checkUrl.searchParams.get('email')).toBe('ada@example.com');
    expect(checkUrl.searchParams.get('address_info')).toBe('1');
    expect(stepOutput(check, 'app.neverbounce').output.main?.[0].json.result).toBe('valid');

    const info = await runIntegrationNode('app.neverbounce', { operation: 'accountInfo', token: 'nb-key' }, fetchImpl);
    expect(info.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/v4/account/info');
    expect(stepOutput(info, 'app.neverbounce').output.main?.[0].json.credits_info.paid_credits_remaining).toBe(995);
  });

  it('Kickbox verifies an email and reads the credit balance', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/balance')) return jsonResponse({ balance: 1337, success: true });
      return jsonResponse({ result: 'deliverable', reason: 'accepted_email', sendex: 1, success: true });
    });

    const verify = await runIntegrationNode(
      'app.kickbox',
      { operation: 'verify', token: 'kb-key', email: 'ada@example.com', timeout: 5000 },
      fetchImpl,
    );
    expect(verify.status).toBe('success');
    const verifyUrl = new URL(calls[0].url);
    expect(verifyUrl.origin + verifyUrl.pathname).toBe('https://api.kickbox.com/v2/verify');
    expect(verifyUrl.searchParams.get('apikey')).toBe('kb-key');
    expect(verifyUrl.searchParams.get('email')).toBe('ada@example.com');
    expect(verifyUrl.searchParams.get('timeout')).toBe('5000');
    expect(stepOutput(verify, 'app.kickbox').output.main?.[0].json.result).toBe('deliverable');

    const balance = await runIntegrationNode('app.kickbox', { operation: 'balance', token: 'kb-key' }, fetchImpl);
    expect(balance.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/v2/balance');
    expect(stepOutput(balance, 'app.kickbox').output.main?.[0].json.balance).toBe(1337);
  });

  it('IPQualityScore checks email, phone, and IP addresses with the key in the path', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/phone/')) return jsonResponse({ success: true, valid: true, fraud_score: 12 });
      if (call.url.includes('/ip/')) return jsonResponse({ success: true, fraud_score: 5, proxy: false });
      return jsonResponse({ success: true, valid: true, disposable: false, fraud_score: 1 });
    });

    const email = await runIntegrationNode(
      'app.ipqualityscore',
      { operation: 'email', token: 'ipqs-key', email: 'ada@example.com', fast: 'true', timeout: 5 },
      fetchImpl,
    );
    expect(email.status).toBe('success');
    const emailUrl = new URL(calls[0].url);
    expect(decodeURIComponent(emailUrl.pathname)).toBe('/api/json/email/ipqs-key/ada@example.com');
    expect(emailUrl.searchParams.get('fast')).toBe('true');
    expect(emailUrl.searchParams.get('timeout')).toBe('5');
    expect(stepOutput(email, 'app.ipqualityscore').output.main?.[0].json.fraud_score).toBe(1);

    const phone = await runIntegrationNode(
      'app.ipqualityscore',
      { operation: 'phone', token: 'ipqs-key', phone: '14158586273', country: 'US' },
      fetchImpl,
    );
    expect(phone.status).toBe('success');
    const phoneUrl = new URL(calls[1].url);
    expect(decodeURIComponent(phoneUrl.pathname)).toBe('/api/json/phone/ipqs-key/14158586273');
    expect(phoneUrl.searchParams.get('country')).toBe('US');
    expect(stepOutput(phone, 'app.ipqualityscore').output.main?.[0].json.fraud_score).toBe(12);

    const ip = await runIntegrationNode(
      'app.ipqualityscore',
      { operation: 'ip', token: 'ipqs-key', ip: '203.0.113.10', strictness: 1 },
      fetchImpl,
    );
    expect(ip.status).toBe('success');
    const ipUrl = new URL(calls[2].url);
    expect(decodeURIComponent(ipUrl.pathname)).toBe('/api/json/ip/ipqs-key/203.0.113.10');
    expect(ipUrl.searchParams.get('strictness')).toBe('1');
    expect(stepOutput(ip, 'app.ipqualityscore').output.main?.[0].json.proxy).toBe(false);
  });

  it('EmailRep checks reputation with the Key header and posts abuse reports', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.endsWith('/report')) return jsonResponse({ status: 'ok' });
      return jsonResponse({
        email: 'ada@example.com',
        reputation: 'high',
        suspicious: false,
        references: 4,
        summary: 'High reputation address.',
      });
    });

    const query = await runIntegrationNode(
      'app.emailrep',
      { operation: 'query', token: 'er-key', email: 'ada@example.com', summary: 'true' },
      fetchImpl,
    );
    expect(query.status).toBe('success');
    const queryUrl = new URL(calls[0].url);
    expect(decodeURIComponent(queryUrl.pathname)).toBe('/ada@example.com');
    expect(queryUrl.searchParams.get('summary')).toBe('true');
    expect(calls[0].headers.key).toBe('er-key');
    expect(stepOutput(query, 'app.emailrep').output.main?.[0].json.reputation).toBe('high');

    const report = await runIntegrationNode(
      'app.emailrep',
      {
        operation: 'report',
        token: 'er-key',
        email: 'abuse@example.com',
        tags: '["phishing","bec"]',
        description: 'Phishing email reported by a workflow',
      },
      fetchImpl,
    );
    expect(report.status).toBe('success');
    expect(calls[1].method).toBe('POST');
    expect(calls[1].headers['content-type']).toBe('application/json');
    expect(calls[1].headers.key).toBe('er-key');
    expect(JSON.parse(calls[1].body ?? '{}')).toEqual({
      email: 'abuse@example.com',
      tags: ['phishing', 'bec'],
      description: 'Phishing email reported by a workflow',
    });
    expect(stepOutput(report, 'app.emailrep').output.main?.[0].json.status).toBe('ok');
  });

  it('Hunter verifies an email, searches a domain, and reads account details', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/email-verifier')) {
        return jsonResponse({ data: { status: 'valid', score: 100, email: 'ada@example.com' } });
      }
      if (call.url.includes('/domain-search')) {
        return jsonResponse({
          data: { domain: 'example.com', organization: 'Example', emails: [{ value: 'ada@example.com', confidence: 92 }] },
        });
      }
      return jsonResponse({ data: { email: 'owner@example.com', plan_name: 'free' } });
    });

    const verify = await runIntegrationNode(
      'app.hunter',
      { operation: 'emailVerifier', token: 'hu-key', email: 'ada@example.com' },
      fetchImpl,
    );
    expect(verify.status).toBe('success');
    const verifyUrl = new URL(calls[0].url);
    expect(verifyUrl.origin + verifyUrl.pathname).toBe('https://api.hunter.io/v2/email-verifier');
    expect(verifyUrl.searchParams.get('api_key')).toBe('hu-key');
    expect(verifyUrl.searchParams.get('email')).toBe('ada@example.com');
    expect(stepOutput(verify, 'app.hunter').output.main?.[0].json.data.status).toBe('valid');

    const domain = await runIntegrationNode(
      'app.hunter',
      { operation: 'domainSearch', token: 'hu-key', domain: 'example.com', limit: 5 },
      fetchImpl,
    );
    expect(domain.status).toBe('success');
    const domainUrl = new URL(calls[1].url);
    expect(domainUrl.pathname).toBe('/v2/domain-search');
    expect(domainUrl.searchParams.get('domain')).toBe('example.com');
    expect(domainUrl.searchParams.get('limit')).toBe('5');
    expect(stepOutput(domain, 'app.hunter').output.main?.[0].json.data.organization).toBe('Example');

    const account = await runIntegrationNode('app.hunter', { operation: 'account', token: 'hu-key' }, fetchImpl);
    expect(account.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/v2/account');
    expect(stepOutput(account, 'app.hunter').output.main?.[0].json.data.plan_name).toBe('free');
  });

  it('fails with a clear message when a required secret is missing', async () => {
    const { fetchImpl } = captureFetch(() => jsonResponse({}));
    const pathCheck = await runIntegrationNode(
      'app.ipqualityscore',
      { operation: 'email', token: '', email: 'ada@example.com' },
      fetchImpl,
    );
    expect(pathCheck.status).toBe('error');
    expect(pathCheck.error).toMatch(/IPQS API key/);

    const headerCheck = await runIntegrationNode(
      'app.emailrep',
      { operation: 'query', token: '', email: 'ada@example.com' },
      fetchImpl,
    );
    expect(headerCheck.status).toBe('error');
    expect(headerCheck.error).toMatch(/EmailRep API key/);
  });
});
