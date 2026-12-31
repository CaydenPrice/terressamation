import type { Store } from './store';
import { runWorkflowWithStore } from './runner';
import { getTemplate, instantiateTemplate } from '../shared/templates';
import { newId } from '../shared/catalog';

function parseJsonObject(value: unknown): Record<string, unknown> {
  if (typeof value !== 'string' || !value.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/**
 * Populate a fresh data directory with real, runnable examples and real executions.
 * Returns true when seeding happened.
 */
export async function seedStore(store: Store): Promise<boolean> {
  if (store.listWorkflows().length > 0) return false;

  const leadTemplate = getTemplate('lead-qualifier');
  const supportTemplate = getTemplate('support-triage');
  const signalTemplate = getTemplate('daily-signal');
  if (!leadTemplate || !supportTemplate || !signalTemplate) return false;

  const lead = instantiateTemplate(leadTemplate, newId('wf'));
  lead.name = 'AI Lead Qualifier';
  lead.active = false;

  const support = instantiateTemplate(supportTemplate, newId('wf'));
  support.name = 'Support Ticket Triage';
  support.active = true;

  const signal = instantiateTemplate(signalTemplate, newId('wf'));
  signal.name = 'Daily Signal';
  signal.active = false;

  const savedLead = store.createWorkflow(lead);
  const savedSupport = store.createWorkflow(support);
  store.createWorkflow(signal);

  try {
    await runWorkflowWithStore(store, savedLead, { mode: 'manual' });
  } catch {
    // Seeding must never stop the server from starting.
  }

  try {
    const triggerNode = savedSupport.nodes.find((node) => node.type === 'trigger.webhook');
    if (triggerNode) {
      const body = parseJsonObject(triggerNode.config.sampleBody);
      const method = String(triggerNode.config.method ?? 'POST').toUpperCase();
      await runWorkflowWithStore(store, savedSupport, {
        mode: 'webhook',
        startNodeId: triggerNode.id,
        triggerData: {
          body,
          query: {},
          headers: { 'content-type': 'application/json' },
          method: method === 'ANY' ? 'POST' : method,
        },
      });
    }
  } catch {
    // Same as above: a failed seed run is reported through the UI when the user runs it.
  }

  return true;
}
