import type { Execution, StepRun } from './types';

/**
 * Remove the "Step name: " prefix the engine adds, so the UI can show the step name
 * once in a heading instead of twice in a row.
 */
export function stripStepPrefix(message: string, nodeName?: string | null): string {
  if (!nodeName) return message;
  const prefix = `${nodeName}: `;
  return message.startsWith(prefix) ? message.slice(prefix.length).trim() : message;
}

const HINTS: { test: RegExp; hint: string }[] = [
  {
    test: /http 401|http 403|unauthorized|forbidden|access token|api key|not valid|invalid.*(key|token)|missing.*(key|token)|token.*(expired|missing|invalid)/i,
    hint: 'Check the connection or key for this app. Open Connections, pick the right account, then run again.',
  },
  {
    test: /http 404|not found/i,
    hint: 'Check the URL or ID for typos. The thing this step looks for may have been deleted or never existed.',
  },
  {
    test: /http 429|rate limit|too many requests/i,
    hint: 'The app is rate limiting you. Wait a minute, or add a Wait step before this one.',
  },
  {
    test: /http 5\d\d|bad gateway|service unavailable|gateway timeout/i,
    hint: 'The other service had a problem. Wait a moment and retry the run. If it keeps failing, check that service’s status page.',
  },
  {
    test: /timed? ?out|timeout|aborted/i,
    hint: 'The request took too long. Raise the timeout on this step, or check that the service is reachable.',
  },
  {
    test: /private|loopback|localhost|not allowed|blocked|outbound|internal address|resolve/i,
    hint: 'Outbound calls only reach public addresses. Use a public URL, or add the host to the server’s allow list in the server edition.',
  },
  {
    test: /unexpected token|json|parse|is not valid json/i,
    hint: 'The response was not valid JSON. Check the URL, or set the response format in the step.',
  },
  {
    test: /missing required|is required|required field|must have|cannot be empty/i,
    hint: 'A required field is empty. Open this step in the Inspector and fill in the field named in the error.',
  },
  {
    test: /not configured|no .*connection|credential/i,
    hint: 'Connect an account on the Connections page, then pick it in this step.',
  },
  {
    test: /referenceerror|is not defined|syntaxerror|unexpected identifier/i,
    hint: 'Check the expression or code for a typo, and make sure every field you reference exists in the input.',
  },
  {
    test: /spawn.*enoent|econnrefused|econnreset|enotfound|fetch failed|socket hang up/i,
    hint: 'The other service did not answer. Check the URL, your network, and that the service is running.',
  },
];

/**
 * Turn a raw run error into up to three plain next steps.
 * Pattern based and offline, so it works in both editions.
 */
export function explainError(message: string | undefined | null): string[] {
  const text = String(message ?? '');
  if (text.trim().length < 3) return [];
  const hints: string[] = [];
  for (const { test, hint } of HINTS) {
    if (test.test(text) && !hints.includes(hint)) hints.push(hint);
    if (hints.length >= 3) break;
  }
  return hints;
}

export interface RunErrorInfo {
  /** Steps that ended with an unhandled error. */
  failedSteps: StepRun[];
  /** Steps that failed and sent their items to an error output branch. */
  routedSteps: StepRun[];
  /** The step where the run stopped, when the run failed. */
  stoppedAt: StepRun | null;
  /** True when the run status says success but one or more steps failed without an error branch. */
  partial: boolean;
}

/** Split a run into the failure facts the UI needs to explain what happened. */
export function splitRunError(execution: Execution | null | undefined): RunErrorInfo {
  const steps = execution?.steps ?? [];
  const routedSteps = steps.filter((step) => step.status === 'error' && step.routedToError === true);
  const failedSteps = steps.filter((step) => step.status === 'error' && step.routedToError !== true);
  const stoppedAt =
    execution?.status === 'error'
      ? failedSteps[0] ?? steps.find((step) => step.status === 'error') ?? null
      : null;
  const partial = Boolean(execution && execution.status === 'success' && failedSteps.length > 0);
  return { failedSteps, routedSteps, stoppedAt, partial };
}

/** Best first tab to show for a step, so failed steps do not land on an empty output. */
export function preferredStepTab(step: Pick<StepRun, 'status' | 'input' | 'logs'> | null | undefined): 'input' | 'output' | 'logs' {
  if (step && step.status === 'error') {
    if (step.logs && step.logs.length > 0) return 'logs';
    if (step.input && step.input.length > 0) return 'input';
  }
  return 'output';
}
