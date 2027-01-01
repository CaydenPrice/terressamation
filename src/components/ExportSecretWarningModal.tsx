import type { ExportSecretFinding } from '../lib/n8n';
import { Modal } from './Modal';
import '../styles/export-warning.css';

export interface ExportSecretWarningModalProps {
  open: boolean;
  warnings: ExportSecretFinding[];
  onCancel: () => void;
  onConfirm: () => void;
}

/** Shared confirmation dialog used before every workflow export download. */
export function ExportSecretWarningModal({ open, warnings, onCancel, onConfirm }: ExportSecretWarningModalProps) {
  return (
    <Modal open={open} onClose={onCancel} eyebrow="Review export" title="Possible secrets in this export" width={560}>
      <p className="export-warn-lead">
        The file was not downloaded yet. Exports remove known credential fields, but these free-text fields still look
        like they contain secrets:
      </p>
      <ul className="export-warn-list">
        {warnings.slice(0, 8).map((finding, index) => (
          <li key={`${finding.where}-${index}`}>
            <strong>{finding.where}</strong>
            <span>{finding.kinds.join(', ')}</span>
          </li>
        ))}
      </ul>
      {warnings.length > 8 && <p className="export-warn-more">and {warnings.length - 8} more fields.</p>}
      <p className="export-warn-note">
        Cancel to remove these values and export again, or export anyway if they are harmless test values. Use saved
        Connections for real secrets so they never enter a workflow file.
      </p>
      <div className="modal-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel} data-autofocus="true">
          Cancel
        </button>
        <button type="button" className="btn btn-danger" onClick={onConfirm}>
          Export anyway
        </button>
      </div>
    </Modal>
  );
}
