import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  LoaderCircle,
  Pencil,
  RotateCcw,
  TriangleAlert,
} from 'lucide-react';
import type { Workflow, WorkflowVersion, WorkflowVersionSummary } from '../../shared/types';
import { diffWorkflows, formatDiffValue, type FieldChange } from '../lib/workflowDiff';
import { formatRelativeTime } from '../lib/workflow';
import { Modal } from '../components/Modal';
import '../styles/version-diff.css';

export interface VersionDiffModalProps {
  open: boolean;
  workflow: Workflow;
  version: WorkflowVersionSummary | null;
  versionData: WorkflowVersion | null;
  loading: boolean;
  error: string | null;
  restoreError: string | null;
  restoring: boolean;
  onClose: () => void;
  onRetry: () => void;
  onRestore: (versionId: string) => Promise<boolean>;
}

const VISIBLE_NODES = 40;
const VISIBLE_FIELDS = 12;

function ChangeRow({ change }: { change: FieldChange }) {
  return (
    <div className="vd-change">
      <dt className="vd-change-label">
        {change.label}
        {change.label !== change.key && <code className="vd-key">{change.key}</code>}
      </dt>
      <dd className="vd-change-values">
        <code className="vd-value is-old">{formatDiffValue(change.before, change.hidden)}</code>
        <ArrowRight size={13} aria-hidden="true" className="vd-arrow" />
        <code className="vd-value is-new">{formatDiffValue(change.after, change.hidden)}</code>
      </dd>
    </div>
  );
}

export function VersionDiffModal({
  open,
  workflow,
  version,
  versionData,
  loading,
  error,
  restoreError,
  restoring,
  onClose,
  onRetry,
  onRestore,
}: VersionDiffModalProps) {
  const [confirmRestore, setConfirmRestore] = useState(false);

  useEffect(() => {
    setConfirmRestore(false);
  }, [version?.id, open]);

  const diff = useMemo(
    () => (versionData ? diffWorkflows(versionData.workflow, workflow) : null),
    [versionData, workflow],
  );

  const close = () => {
    if (restoring) return;
    onClose();
  };

  const title = versionData ? `Changes in “${versionData.name}”` : 'Version changes';

  return (
    <Modal
      open={open}
      onClose={close}
      eyebrow="Compare with current"
      title={title}
      width={780}
      className="version-diff-modal"
    >
      {loading && !versionData ? (
        <div className="vd-state" role="status" aria-live="polite">
          <LoaderCircle size={20} className="vd-spin" aria-hidden="true" />
          <p>Loading version…</p>
        </div>
      ) : error && !versionData ? (
        <div className="vd-state is-error" role="alert">
          <TriangleAlert size={20} aria-hidden="true" />
          <p>{error}</p>
          <button type="button" className="btn btn-outline btn-sm" onClick={onRetry}>
            Try again
          </button>
        </div>
      ) : diff && versionData ? (
        <div className="vd">
          <div className="vd-head">
            <div className="vd-head-copy">
              <p className="vd-version-name">{versionData.name}</p>
              <p className="vd-version-meta">
                {versionData.label} · saved{' '}
                <time dateTime={versionData.savedAt} title={versionData.savedAt}>
                  {formatRelativeTime(versionData.savedAt)}
                </time>{' '}
                · {versionData.nodeCount} step{versionData.nodeCount === 1 ? '' : 's'}
              </p>
            </div>
            {diff.hasChanges && (
              <div className="vd-chips" aria-label="Change summary">
                {diff.counts.addedNodes > 0 && (
                  <span className="vd-chip is-added">
                    +{diff.counts.addedNodes} step{diff.counts.addedNodes === 1 ? '' : 's'}
                  </span>
                )}
                {diff.counts.removedNodes > 0 && (
                  <span className="vd-chip is-removed">
                    −{diff.counts.removedNodes} step{diff.counts.removedNodes === 1 ? '' : 's'}
                  </span>
                )}
                {diff.counts.changedNodes > 0 && (
                  <span className="vd-chip is-changed">
                    {diff.counts.changedNodes} changed
                  </span>
                )}
                {diff.counts.addedEdges > 0 && (
                  <span className="vd-chip is-added">
                    +{diff.counts.addedEdges} link{diff.counts.addedEdges === 1 ? '' : 's'}
                  </span>
                )}
                {diff.counts.removedEdges > 0 && (
                  <span className="vd-chip is-removed">
                    −{diff.counts.removedEdges} link{diff.counts.removedEdges === 1 ? '' : 's'}
                  </span>
                )}
                {diff.counts.changedFields > 0 && (
                  <span className="vd-chip is-neutral">
                    {diff.counts.changedFields} field{diff.counts.changedFields === 1 ? '' : 's'}
                  </span>
                )}
              </div>
            )}
          </div>

          {!diff.hasChanges ? (
            <div className="vd-empty">
              <span className="vd-empty-icon" aria-hidden="true">
                <CheckCircle2 size={22} />
              </span>
              <h3>No differences</h3>
              <p>This version matches the current workflow. Nothing would change if you restored it.</p>
            </div>
          ) : (
            <div className="vd-sections">
              {diff.metadata.length > 0 && (
                <section className="vd-section" aria-labelledby="vd-details-heading">
                  <h3 id="vd-details-heading" className="vd-section-title">
                    Workflow details
                  </h3>
                  <dl className="vd-changes">
                    {diff.metadata.map((change) => (
                      <ChangeRow key={change.key} change={change} />
                    ))}
                  </dl>
                </section>
              )}

              {(diff.addedNodes.length > 0 || diff.removedNodes.length > 0 || diff.changedNodes.length > 0) && (
                <section className="vd-section" aria-labelledby="vd-steps-heading">
                  <h3 id="vd-steps-heading" className="vd-section-title">
                    Steps
                  </h3>

                  {diff.addedNodes.length > 0 && (
                    <div className="vd-group">
                      <h4 className="vd-group-title">Added in current</h4>
                      <ul className="vd-list">
                        {diff.addedNodes.slice(0, VISIBLE_NODES).map((node) => (
                          <li key={node.id} className="vd-item">
                            <span className="vd-badge is-added">Added</span>
                            <span className="vd-item-copy">
                              <strong>{node.name}</strong>
                              <small>
                                {node.typeLabel}
                                {node.disabled ? ' · disabled' : ''}
                              </small>
                            </span>
                          </li>
                        ))}
                      </ul>
                      {diff.addedNodes.length > VISIBLE_NODES && (
                        <p className="vd-more">and {diff.addedNodes.length - VISIBLE_NODES} more added steps.</p>
                      )}
                    </div>
                  )}

                  {diff.removedNodes.length > 0 && (
                    <div className="vd-group">
                      <h4 className="vd-group-title">Removed since this version</h4>
                      <ul className="vd-list">
                        {diff.removedNodes.slice(0, VISIBLE_NODES).map((node) => (
                          <li key={node.id} className="vd-item">
                            <span className="vd-badge is-removed">Removed</span>
                            <span className="vd-item-copy">
                              <strong>{node.name}</strong>
                              <small>
                                {node.typeLabel}
                                {node.disabled ? ' · disabled' : ''}
                              </small>
                            </span>
                          </li>
                        ))}
                      </ul>
                      {diff.removedNodes.length > VISIBLE_NODES && (
                        <p className="vd-more">
                          and {diff.removedNodes.length - VISIBLE_NODES} more removed steps.
                        </p>
                      )}
                    </div>
                  )}

                  {diff.changedNodes.length > 0 && (
                    <div className="vd-group">
                      <h4 className="vd-group-title">Changed</h4>
                      <ul className="vd-list">
                        {diff.changedNodes.slice(0, VISIBLE_NODES).map((node) => {
                          const changes = [...node.metaChanges, ...node.fieldChanges];
                          return (
                            <li key={node.id} className="vd-item vd-item-changed">
                              <span className="vd-badge is-changed">
                                <Pencil size={11} aria-hidden="true" />
                                Changed
                              </span>
                              <div className="vd-item-copy">
                                <strong>{node.name}</strong>
                                <small>
                                  {node.typeLabel}
                                  {node.renamed && node.previousName
                                    ? ` · renamed from “${node.previousName}”`
                                    : ''}
                                </small>
                                <dl className="vd-changes vd-changes-inline">
                                  {changes.slice(0, VISIBLE_FIELDS).map((change) => (
                                    <ChangeRow key={change.key} change={change} />
                                  ))}
                                </dl>
                                {changes.length > VISIBLE_FIELDS && (
                                  <p className="vd-more">
                                    and {changes.length - VISIBLE_FIELDS} more changed fields in this step.
                                  </p>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                      {diff.changedNodes.length > VISIBLE_NODES && (
                        <p className="vd-more">
                          and {diff.changedNodes.length - VISIBLE_NODES} more changed steps.
                        </p>
                      )}
                    </div>
                  )}
                </section>
              )}

              {(diff.addedEdges.length > 0 || diff.removedEdges.length > 0) && (
                <section className="vd-section" aria-labelledby="vd-links-heading">
                  <h3 id="vd-links-heading" className="vd-section-title">
                    Connections
                  </h3>
                  {diff.addedEdges.length > 0 && (
                    <div className="vd-group">
                      <h4 className="vd-group-title">Added in current</h4>
                      <ul className="vd-list">
                        {diff.addedEdges.slice(0, VISIBLE_NODES).map((edge) => (
                          <li key={edge.id} className="vd-item">
                            <span className="vd-badge is-added">Added</span>
                            <span className="vd-item-copy">
                              <strong>{edge.label}</strong>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {diff.removedEdges.length > 0 && (
                    <div className="vd-group">
                      <h4 className="vd-group-title">Removed since this version</h4>
                      <ul className="vd-list">
                        {diff.removedEdges.slice(0, VISIBLE_NODES).map((edge) => (
                          <li key={edge.id} className="vd-item">
                            <span className="vd-badge is-removed">Removed</span>
                            <span className="vd-item-copy">
                              <strong>{edge.label}</strong>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </section>
              )}
            </div>
          )}

          <div className="vd-footer">
            {diff.hasChanges ? (
              confirmRestore ? (
                <div className="vd-confirm" role="alert">
                  <p>
                    <strong>Restore this version?</strong> Your current workflow will be replaced. Its
                    current state is saved in Versions first.
                  </p>
                  {restoreError && (
                    <p className="vd-restore-error" role="alert">
                      <TriangleAlert size={14} aria-hidden="true" />
                      {restoreError}
                    </p>
                  )}
                  <div className="vd-confirm-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setConfirmRestore(false)}
                      disabled={restoring}
                      data-autofocus="true"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => void onRestore(versionData.id)}
                      disabled={restoring}
                    >
                      {restoring ? (
                        <>
                          <LoaderCircle size={14} className="vd-spin" aria-hidden="true" />
                          Restoring…
                        </>
                      ) : (
                        'Confirm restore'
                      )}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="vd-restore-row">
                  <p className="vd-restore-note">Restoring saves your current workflow to Versions first.</p>
                  <div className="vd-actions">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={close} disabled={restoring}>
                      Close
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => setConfirmRestore(true)}
                      disabled={restoring}
                    >
                      <RotateCcw size={14} aria-hidden="true" />
                      Restore this version
                    </button>
                  </div>
                </div>
              )
            ) : (
              <div className="vd-actions vd-actions-end">
                <button type="button" className="btn btn-ghost btn-sm" onClick={close} data-autofocus="true">
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="vd-state" role="status">
          <p>Nothing to compare yet.</p>
        </div>
      )}
    </Modal>
  );
}
