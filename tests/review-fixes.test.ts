import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function read(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8');
}

describe('review-driven UX fixes stay wired', () => {
  it('shows plain next-step hints on errors in the builder and runs page', () => {
    const runPanel = read('src/builder/RunPanel.tsx');
    expect(runPanel).toContain('explainError');
    expect(runPanel).toContain('run-error-help');
    expect(runPanel).toContain('preferredStepTab');
    expect(runPanel).toContain('stripStepPrefix');

    const inspector = read('src/builder/Inspector.tsx');
    expect(inspector).toContain('explainError(step.error)');
    expect(inspector).toContain('explainError(latestStep.error)');

    const executions = read('src/pages/Executions.tsx');
    expect(executions).toContain('explainError');
    expect(executions).toContain('stripStepPrefix');
  });

  it('does not hide partial failures behind a plain success state', () => {
    const runPanel = read('src/builder/RunPanel.tsx');
    expect(runPanel).toContain('Run finished with errors');
    expect(runPanel).toContain('is-partial');

    const executions = read('src/pages/Executions.tsx');
    expect(executions).toContain('Finished with errors');
    expect(executions).toContain('run-status-warn');
    expect(executions).toContain('preferredStepTab');
  });

  it('lets check results jump to the step they mention', () => {
    const lintPanel = read('src/builder/LintPanel.tsx');
    expect(lintPanel).toContain('onSelectNode');
    expect(lintPanel).toContain('Go to step');

    const topbar = read('src/builder/BuilderTopbar.tsx');
    expect(topbar).toContain('onSelectNode={');

    const builder = read('src/builder/Builder.tsx');
    expect(builder).toContain('onSelectNode={handleSelectNodeFromRun}');
  });

  it('gives a useful draft when a prompt matches no template', () => {
    const dashboard = read('src/pages/Dashboard.tsx');
    expect(dashboard).toContain("getNodeType('core.note')");
    expect(dashboard).toContain('Goal: ${query}');
    expect(dashboard).toContain('workflow: { name, description:');
  });

  it('keeps guide counts and coverage lists current', () => {
    const guide = read('src/pages/Guide.tsx');
    expect(guide).toContain('TEMPLATES.length');
    expect(guide).not.toContain('<strong>8</strong>');
    expect(guide).not.toContain('Error output branch on a node');
    expect(guide).not.toContain('Pin data and replay a step');
    expect(guide).toContain('Tavily');
  });
});
