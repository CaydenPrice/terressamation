import { useRef, useState, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { LoaderCircle, Upload } from 'lucide-react';
import { importWorkflowJson } from '../lib/n8n';
import { errorMessage } from '../lib/api';
import { useAppStore } from '../store/appStore';
import '../styles/import-export.css';

export interface ImportWorkflowButtonProps {
  className?: string;
  label?: string;
  variant?: 'outline' | 'ghost' | 'primary';
  onImported?: () => void;
}

/**
 * Imports a Terressamation or n8n workflow JSON file as a new draft and opens it.
 * Unsupported nodes are skipped and reported through a toast.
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

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Reset first so picking the same file again still fires a change event.
    event.target.value = '';
    if (!file || busy) return;

    setBusy(true);
    try {
      const text = await file.text();
      const imported = importWorkflowJson(text);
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
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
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
    </>
  );
}
