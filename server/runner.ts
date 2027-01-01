import type { Execution, RunOptions, Workflow } from '../shared/types';
import type { Store } from './store';
import { setDataDir } from './file-node';
import { runWorkflow } from './engine';

/**
 * Run a workflow with the store's credentials, variables, and sub-workflow lookup.
 * Saves the execution. If the workflow fails and has an error handler workflow,
 * that handler runs too with the failure details.
 */
export async function runWorkflowWithStore(
  store: Store,
  workflow: Workflow,
  options: RunOptions = {},
): Promise<Execution> {
  if (options.dataDir) setDataDir(options.dataDir);
  else setDataDir(store.dataDir);
  const credentials = options.credentials ?? store.getCredentialSecrets();
  const variables = options.variables ?? store.getVariableMap();
  const resolveWorkflow =
    options.resolveWorkflow ??
    ((key: string) => {
      const trimmed = key.trim();
      return (
        store.getWorkflow(trimmed) ??
        store.listWorkflows().find((entry) => entry.name === trimmed || entry.name.toLowerCase() === trimmed.toLowerCase())
      );
    });

  const execution = await runWorkflow(workflow, {
    ...options,
    credentials,
    variables,
    resolveWorkflow,
  });
  store.addExecution(execution);

  const errorWorkflowId = workflow.settings?.errorWorkflowId;
  if (
    execution.status === 'error' &&
    errorWorkflowId &&
    options.mode !== 'error' &&
    !options.skipErrorWorkflow &&
    errorWorkflowId !== workflow.id
  ) {
    const handler = store.getWorkflow(errorWorkflowId);
    if (handler) {
      const failedStep = execution.steps.find((step) => step.status === 'error');
      try {
        const handlerExecution = await runWorkflow(handler, {
          mode: 'error',
          credentials,
          variables,
          resolveWorkflow,
          fetchImpl: options.fetchImpl,
          skipErrorWorkflow: true,
          dataDir: options.dataDir ?? store.dataDir,
          triggerData: {
            error: execution.error ?? 'Workflow failed',
            workflowId: execution.workflowId,
            workflowName: execution.workflowName,
            executionId: execution.id,
            failedNode: failedStep?.nodeName ?? '',
            failedNodeType: failedStep?.nodeType ?? '',
            failedAt: failedStep?.finishedAt ?? execution.finishedAt,
          },
        });
        store.addExecution(handlerExecution);
      } catch {
        // An error handler must never hide the original failure.
      }
    }
  }

  return execution;
}
