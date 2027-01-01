import { useRef, useState, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, LoaderCircle, TriangleAlert, Upload } from 'lucide-react';
import { importWorkflowJson, type ImportedWorkflow } from '../lib/n8n';
import { previewImportedWorkflow, type ImportPreview } from '../lib/importPreview';
import { errorMessage } from '../lib/api';
import { useAppStore } from '../store/appStore';
import { Modal } from './Modal';
import '../styles/import-export.css';
import '../styles/version-diff.css';

export interface ImportWorkflowButtonProps {
  className?: string;
  label?: string;
  variant?: 'outline' | 'ghost' | 'primary';
  onImported?: () => void;
}

/** The import button rejects files larger than this before reading them into memory. */
const MAX_IMPORT_FILE_BYTES = 2 * 1024 * 1024;
const VISIBLE_WARNINGS = 8;

function friendlyImportError(err: unknown): string {
  const text = errorMessage(err);
  if (err instanceof RangeError || /maximum call stack|too deeply nested/i.test(text)) {
    return 'This file is too large or too deeply nested to import.';
  }
  return text;
}

interface PendingImport {
  imported: ImportedWorkflow;
  preview: ImportPreview;
}

/**
 * Imports a Terressamation or n8n workflow JSON file as a new draft and opens it.
 * Every file is shown in a preview first. Workflows with Code steps also need
 * explicit trust confirmation because Code steps run JavaScript with access to
 * saved data. Unsupported nodes are skipped and reported in the preview.
 */
export function ImportWorkflowButton({
  className = '',
  label = 'Import JSON',
  variant = 'outline',
  onImported,
}: ImportWorkflowButtonProps) {
  const navigate = useNavigate();
  const createWorkflow = useAppStore((state) => state.createWorkflow);
  const toast = useAppStore((state) => state.toast);
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);

  async function importNow(imported: ImportedWorkflow) {
    const workflow = await createWorkflow({ workflow: imported.workflow });
    if (!workflow) return; // The store already showed the API error.

    const sourceLabel =
      imported.source === 'n8n' ? 'n8n workflow' : imported.source === 'terressamation' ? 'Terressamation workflow' : 'workflow';
    toast(`Imported ${sourceLabel} “${workflow.name}”.`, 'success');
    if (imported.warnings.length > 0) {
      const more = imported.warnings.length > 1 ? ` (+${imported.warnings.length - 1} more)` : '';
      toast(`Skipped: ${imported.warnings[0]}${more}`, 'info');
    }
    onImported?.();
    navigate(`/workflows/${workflow.id}`);
  }

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Reset first so picking the same file again still fires a change event.
    event.target.value = '';
    if (!file || busy) return;

    if (file.size > MAX_IMPORT_FILE_BYTES) {
      toast('That file is too large (maximum 2 MB).', 'error');
      return;
    }

    setBusy(true);
    try {
      const text = await file.text();
      const imported = importWorkflowJson(text);
      const preview = previewImportedWorkflow(imported, file.name);
      setPendingImport({ imported, preview });
    } catch (err) {
      toast(friendlyImportError(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function confirmPendingImport() {
    if (!pendingImport || busy) return;
    setBusy(true);
    try {
      await importNow(pendingImport.imported);
      setPendingImport(null);
    } catch (err) {
      setPendingImport(null);
      toast(friendlyImportError(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  function cancelPendingImport() {
    if (busy) return;
    setPendingImport(null);
  }

  const preview = pendingImport?.preview ?? null;
  const hasCode = Boolean(preview?.hasCode);

  return (
    <>
      <button
        type="button"
        className={`ie-import-btn ie-import-btn--${variant} ${className}`.trim()}
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        aria-label={busy ? 'Importing workflow…' : label}
        title="Import a Terressamation or n8n JSON workflow"
      >
        {busy ? (
          <LoaderCircle size={16} className="ie-spin" aria-hidden="true" />
        ) : (
          <Upload size={16} strokeWidth={2.3} aria-hidden="true" />
        )}
        <span>{busy ? 'Importing…' : label}</span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".json,application/json"
        className="ie-file-input"
        onChange={(event) => void handleFile(event)}
        tabIndex={-1}
        aria-hidden="true"
      />
      <Modal
        open={Boolean(pendingImport)}
        onClose={cancelPendingImport}
        eyebrow="Check before importing"
        title={hasCode ? 'Review this workflow and its Code steps' : 'Review this workflow'}
        width={600}
      >
        {pendingImport && preview ? (
          <div className="ie-preview">
            <p className="ie-preview-lede">
              Check what will be added to your studio. Nothing is imported until you confirm.
            </p>

            <dl className="ie-preview-meta">
              <div className="is-wide">
                <dt>Workflow</dt>
                <dd>{preview.name}</dd>
              </div>
              <div>
                <dt>Source</dt>
                <dd>{preview.sourceLabel}</dd>
              </div>
              {preview.fileName && (
                <div>
                  <dt>File</dt>
                  <dd>{preview.fileName}</dd>
                </div>
              )}
              <div>
                <dt>Steps</dt>
                <dd>{preview.nodeCount}</dd>
              </div>
              <div>
                <dt>Connections</dt>
                <dd>{preview.edgeCount}</dd>
              </div>
              <div>
                <dt>Triggers</dt>
                <dd>{preview.triggerCount}</dd>
              </div>
              <div>
                <dt>Skipped or changed</dt>
                <dd>{preview.warningCount}</dd>
              </div>
            </dl>

            {preview.description && <p className="ie-preview-desc">{preview.description}</p>}

            {preview.hasWarnings && (
              <section className="ie-preview-warnings" aria-label="Import warnings">
                <h3>
                  {preview.warningCount} item{preview.warningCount === 1 ? '' : 's'} will be skipped or changed
                </h3>
                <p>These parts of the file cannot be imported as-is:</p>
                <ul>
                  {preview.warnings.slice(0, VISIBLE_WARNINGS).map((warning, index) => (
                    <li key={`${index}-${warning}`}>{warning}</li>
                  ))}
                </ul>
                {preview.warningCount > VISIBLE_WARNINGS && (
                  <p>and {preview.warningCount - VISIBLE_WARNINGS} more in the import notes.</p>
                )}
              </section>
            )}

            {hasCode ? (
              <section className="ie-preview-code" role="note" aria-label="Code step warning">
                <div className="ie-preview-code-head">
                  <TriangleAlert size={17} aria-hidden="true" />
                  <h3>This workflow contains Code steps</h3>
                </div>
                <p>
                  Code steps run JavaScript with access to the app&apos;s data, including saved connections and API
                  keys. In the browser edition this means data stored in this browser. On the server edition this means
                  data on the server.
                </p>
                <p>
                  Code steps in this file:{' '}
                  <strong>{preview.codeNames.join(', ')}</strong>
                </p>
                <p>
                  Only import workflows from people you trust. A Code step can read saved data and send it to another
                  site when the workflow runs.
                </p>
              </section>
            ) : (
              !preview.hasWarnings && (
                <div className="ie-preview-ok">
                  <CheckCircle2 size={16} aria-hidden="true" />
                  <span>No skipped steps or Code steps found in this file.</span>
                </div>
              )
            )}

            <div className="ie-preview-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={cancelPendingImport}
                disabled={busy}
                data-autofocus={hasCode ? 'true' : undefined}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void confirmPendingImport()}
                disabled={busy}
                data-autofocus={hasCode ? undefined : 'true'}
              >
                {busy ? (
                  <>
                    <LoaderCircle size={15} className="ie-spin" aria-hidden="true" />
                    Importing…
                  </>
                ) : hasCode ? (
                  'I trust this workflow, import it'
                ) : (
                  'Import workflow'
                )}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </>
  );
}
