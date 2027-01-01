import { useRef, useState, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { LoaderCircle, Upload } from 'lucide-react';
import { importWorkflowJson, type ImportedWorkflow } from '../lib/n8n';
import { errorMessage } from '../lib/api';
import { useAppStore } from '../store/appStore';
import { Modal } from './Modal';
import '../styles/import-export.css';

export interface ImportWorkflowButtonProps {
  className?: string;
  label?: string;
  variant?: 'outline' | 'ghost' | 'primary';
  onImported?: () => void;
}

/** The import button rejects files larger than this before reading them into memory. */
const MAX_IMPORT_FILE_BYTES = 2 * 1024 * 1024;

function friendlyImportError(err: unknown): string {
  const text = errorMessage(err);
  if (err instanceof RangeError || /maximum call stack|too deeply nested/i.test(text)) {
    return 'This file is too large or too deeply nested to import.';
  }
  return text;
}

function codeNodeNames(imported: ImportedWorkflow): string[] {
  const nodes = Array.isArray(imported.workflow.nodes) ? imported.workflow.nodes : [];
  return nodes
    .filter((node) => node && node.type === 'core.code')
    .map((node, index) => (typeof node.name === 'string' && node.name.trim() ? node.name.trim() : `Code step ${index + 1}`));
}

/**
 * Imports a Terressamation or n8n workflow JSON file as a new draft and opens it.
 * Workflows with Code steps need explicit confirmation because Code steps run
 * JavaScript with access to saved data. Unsupported nodes are skipped and
 * reported through a toast.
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
  const [pendingImport, setPendingImport] = useState<{
    imported: ImportedWorkflow;
    codeNames: string[];
  } | null>(null);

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
      const codeNames = codeNodeNames(imported);
      if (codeNames.length > 0) {
        setPendingImport({ imported, codeNames });
        return;
      }
      await importNow(imported);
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
        title="This workflow contains Code steps"
        width={560}
      >
        {pendingImport ? (
          <div>
            <p>
              Code steps run JavaScript with access to the app&apos;s data, including saved connections and API
              keys. In the browser edition this means data stored in this browser. On the server edition this means
              data on the server.
            </p>
            <p>
              Code steps in this file:{' '}
              <strong>{pendingImport.codeNames.join(', ')}</strong>
            </p>
            <p>
              Only import workflows from people you trust. A Code step can read saved data and send it to another
              site when the workflow runs.
            </p>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'flex-end',
                gap: 10,
                marginTop: 20,
              }}
            >
              <button type="button" className="btn btn-ghost" onClick={cancelPendingImport} disabled={busy}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void confirmPendingImport()}
                disabled={busy}
                data-autofocus="true"
              >
                {busy ? 'Importing…' : 'I trust this workflow, import it'}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </>
  );
}
