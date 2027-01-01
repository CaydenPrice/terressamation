import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  FlaskConical,
  LoaderCircle,
  Play,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import type { Workflow } from '../../shared/types';
import { api, errorMessage } from '../lib/api';
import {
  MAX_CASES_BYTES,
  MAX_TEST_CASES,
  casesTemplate,
  evaluateTestCase,
  formatTestCaseReport,
  loadDraftCases,
  parseTestCases,
  saveDraftCases,
  summarizeResults,
  type TestCaseResult,
} from '../lib/testCases';
import { formatDuration } from '../lib/workflow';
import { CopyButton } from '../components/ui';
import { Modal } from '../components/Modal';
import type { SaveStatus } from './useEditor';
import '../styles/test-cases.css';

export interface TestCasesPanelProps {
  open: boolean;
  workflow: Workflow;
  saveStatus: SaveStatus;
  onClose: () => void;
}

/**
 * Builder modal for running a cases JSON file against the saved workflow.
 * Cases match the workflow CLI format. Drafts stay in this browser only.
 */
export function TestCasesPanel({ open, workflow, saveStatus, onClose }: TestCasesPanelProps) {
  const baseId = useId().replace(/:/g, '');
  const textareaId = `${baseId}-cases`;
  const helpId = `${textareaId}-help`;
  const fileRef = useRef<HTMLInputElement>(null);

  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<TestCaseResult[] | null>(null);
  const [draftSaved, setDraftSaved] = useState(true);

  useEffect(() => {
    if (!open) return;
    const stored = loadDraftCases(workflow.id);
    setText(stored && stored.trim() ? stored : casesTemplate());
    setError(null);
    setRunError(null);
    setProgress(null);
    setRunning(false);
    setResults(null);
    setDraftSaved(true);
  }, [open, workflow.id]);

  const saveReady = saveStatus === 'saved';
  const summary = useMemo(() => (results ? summarizeResults(results) : null), [results]);
  const report = useMemo(
    () => (results && results.length > 0 ? formatTestCaseReport(workflow.name, results) : ''),
    [results, workflow.name],
  );

  function handleClose() {
    if (running) return;
    onClose();
  }

  function updateDraft(next: string) {
    setText(next);
    setError(null);
    setRunError(null);
    setResults(null);
    setDraftSaved(saveDraftCases(workflow.id, next));
  }

  function handleChange(event: ChangeEvent<HTMLTextAreaElement>) {
    updateDraft(event.target.value);
  }

  function handleResetTemplate() {
    if (running) return;
    updateDraft(casesTemplate());
  }

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || running) return;
    if (file.size > MAX_CASES_BYTES) {
      setError('That file is too large. Cases files can be up to 256 KB.');
      return;
    }
    try {
      const content = await file.text();
      updateDraft(content);
    } catch {
      setError('Could not read that file. Try again.');
    }
  }

  async function handleRun() {
    if (running) return;
    setError(null);
    setRunError(null);

    const parsed = parseTestCases(text);
    if (parsed.error) {
      setError(parsed.error);
      setResults(null);
      return;
    }
    if (!saveReady) {
      setRunError(
        saveStatus === 'error'
          ? 'Save failed. Fix the save error before running test cases.'
          : 'Wait for autosave to finish. Cases run the saved workflow.',
      );
      return;
    }

    setRunning(true);
    setResults([]);
    const collected: TestCaseResult[] = [];
    try {
      for (let index = 0; index < parsed.cases.length; index += 1) {
        const testCase = parsed.cases[index];
        setProgress(`Running case ${index + 1} of ${parsed.cases.length}: ${testCase.name}`);
        try {
          const execution = await api.runWorkflow(
            workflow.id,
            testCase.input !== undefined ? { triggerData: testCase.input } : {},
          );
          collected.push(evaluateTestCase(execution, testCase));
        } catch (err) {
          const message = errorMessage(err);
          collected.push({
            name: testCase.name,
            pass: false,
            status: 'error',
            expectedStatus:
              testCase.expectStatus ?? (testCase.expectErrorIncludes !== undefined ? 'error' : 'success'),
            mismatches: [`run error: ${message}`],
            error: message,
          });
        }
        setResults([...collected]);
      }
    } finally {
      setRunning(false);
      setProgress(null);
    }
  }

  return (
    <Modal
      open={open}
      onClose={handleClose}
      eyebrow="Preflight tests"
      title="Workflow test cases"
      width={840}
      className="tc-modal"
    >
      <div className="tc-panel">
        <p className="tc-intro">
          Run a cases file against the saved workflow. Each case can pass a trigger input and check status,
          error text, or output. The JSON format matches the workflow CLI.
        </p>
        <p className="tc-storage-note" role="note">
          <ShieldAlert size={15} aria-hidden="true" />
          <span>Cases stay in this browser on this device. Do not store secrets in test inputs.</span>
        </p>

        <div className={`tc-save-note ${saveReady ? '' : 'is-warning'}`.trim()} role="status">
          {saveReady
            ? 'Cases run the saved version of this workflow.'
            : saveStatus === 'error'
              ? 'Save failed. Fix the save error before running test cases.'
              : 'Wait for autosave to finish before running cases. Cases run the saved workflow.'}
        </div>

        <div className="field tc-field">
          <div className="tc-label-row">
            <label className="label" htmlFor={textareaId}>
              Cases JSON
            </label>
            <span className="tc-limits">
              Up to {MAX_TEST_CASES} cases · 256 KB
            </span>
          </div>
          <textarea
            id={textareaId}
            className="input tc-textarea"
            rows={12}
            value={text}
            onChange={handleChange}
            readOnly={running}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            placeholder={casesTemplate()}
            aria-describedby={helpId}
            data-autofocus="true"
          />
          <p id={helpId} className="field-help">
            Use a JSON object with a <code>cases</code> array. Each case has <code>name</code>, optional{' '}
            <code>input</code> (an object), optional <code>expect</code> (an object that matches part of the
            first output item, or an array that matches every output item), optional <code>expectStatus</code>{' '}
            (<code>success</code> or <code>error</code>), and optional <code>expectErrorIncludes</code> text.
          </p>
        </div>

        {error && (
          <div className="form-error tc-alert" role="alert">
            <AlertCircle size={16} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        {runError && (
          <div className="form-error tc-alert" role="alert">
            <AlertCircle size={16} aria-hidden="true" />
            <span>{runError}</span>
          </div>
        )}
        {!draftSaved && (
          <p className="tc-draft-note" role="status">
            This draft could not be saved in this browser. You can still run the cases while this tab stays
            open.
          </p>
        )}

        <div className="tc-actions">
          <div className="tc-actions-left">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => fileRef.current?.click()}
              disabled={running}
            >
              <Upload size={15} aria-hidden="true" />
              Load file
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handleResetTemplate}
              disabled={running}
            >
              <FlaskConical size={15} aria-hidden="true" />
              Reset to example
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="tc-file-input"
              onChange={(event) => void handleFile(event)}
              tabIndex={-1}
              aria-hidden="true"
            />
          </div>
          <button
            type="button"
            className="btn btn-primary tc-run-btn"
            onClick={() => void handleRun()}
            disabled={running || !saveReady}
            title={!saveReady ? 'Wait for the workflow to finish saving' : 'Run every case against the saved workflow'}
          >
            {running ? (
              <LoaderCircle size={16} className="tc-spin" aria-hidden="true" />
            ) : (
              <Play size={15} fill="currentColor" aria-hidden="true" />
            )}
            {running ? 'Running cases…' : 'Run cases'}
          </button>
        </div>

        {progress && (
          <p className="tc-progress" role="status" aria-live="polite">
            <LoaderCircle size={14} className="tc-spin" aria-hidden="true" />
            {progress}
          </p>
        )}

        {results && results.length > 0 && summary && (
          <section className="tc-results" aria-label="Test case results">
            <div className="tc-results-head">
              <h3 className={`tc-summary ${summary.ok ? 'is-pass' : 'is-fail'}`} role="status" aria-live="polite">
                Passed {summary.passed} of {summary.total} cases
              </h3>
              <CopyButton text={report} label="Copy results" copiedLabel="Copied results" />
            </div>
            <ul className="tc-result-list">
              {results.map((result, index) => (
                <li
                  key={`${result.name}-${index}`}
                  className={`tc-result ${result.pass ? 'is-pass' : 'is-fail'}`.trim()}
                >
                  <div className="tc-result-head">
                    <span className={`tc-badge ${result.pass ? 'is-pass' : 'is-fail'}`.trim()}>
                      {result.pass ? 'PASS' : 'FAIL'}
                    </span>
                    <span className="tc-result-name">{result.name}</span>
                    <span className="tc-result-meta">
                      {result.status}
                      {typeof result.durationMs === 'number' ? ` · ${formatDuration(result.durationMs)}` : ''}
                    </span>
                  </div>
                  {result.error && (
                    <p className="tc-result-error">
                      <strong>Error:</strong> {result.error}
                    </p>
                  )}
                  {result.mismatches.length > 0 && (
                    <ul className="tc-mismatches">
                      {result.mismatches.map((mismatch, mismatchIndex) => (
                        <li key={mismatchIndex}>{mismatch}</li>
                      ))}
                    </ul>
                  )}
                  {result.outputSummary && (
                    <details className="tc-output-details">
                      <summary>Output preview</summary>
                      <pre className="tc-output">{result.outputSummary}</pre>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="tc-footer">
          <button type="button" className="btn btn-ghost" onClick={handleClose} disabled={running}>
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}
