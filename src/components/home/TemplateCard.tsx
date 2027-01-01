import type { WorkflowTemplate } from '../../../shared/types';
import { ArrowRight, Eye, LoaderCircle, Sparkles } from 'lucide-react';
import { MiniFlow } from './MiniFlow';
import { IconForName } from './icons';

interface TemplateCardProps {
  template: WorkflowTemplate;
  onUse: (template: WorkflowTemplate) => void;
  onPreview?: (template: WorkflowTemplate) => void;
  using?: boolean;
  className?: string;
}

export function TemplateCard({ template, onUse, onPreview, using = false, className = '' }: TemplateCardProps) {
  const stepCount = template.nodes.filter((node) => node.type !== 'core.note').length;
  const noteCount = template.nodes.length - stepCount;
  const visual = (
    <>
      <span className="tpl-visual-accent" aria-hidden="true" />
      <span className="tpl-cat-chip">
        <IconForName name={template.icon} size={13} strokeWidth={2.3} />
        {template.category}
      </span>
      {template.featured ? (
        <span className="tpl-pick-chip">
          <Sparkles size={12} strokeWidth={2.3} aria-hidden="true" />
          Editor&apos;s pick
        </span>
      ) : null}
      <div className="tpl-visual-flow">
        <MiniFlow nodes={template.nodes} edges={template.edges} />
      </div>
      <span className="tpl-visual-steps">
        {stepCount} step{stepCount === 1 ? '' : 's'}
        {noteCount > 0 ? ` · ${noteCount} note${noteCount === 1 ? '' : 's'}` : ''}
      </span>
    </>
  );

  return (
    <article className={`tpl-card accent-${template.accent} ${className}`.trim()}>
      {onPreview ? (
        <button
          type="button"
          className="tpl-visual tpl-visual--clickable"
          onClick={() => onPreview(template)}
          aria-label={`Preview ${template.name}`}
        >
          {visual}
        </button>
      ) : (
        <div className="tpl-visual">{visual}</div>
      )}

      <div className="tpl-body">
        <div className="tpl-title-row">
          <h3 className="tpl-name">{template.name}</h3>
        </div>
        <p className="tpl-desc">{template.description}</p>

        {template.prompts?.[0] ? (
          <p className="tpl-prompt-hint">
            <span className="tpl-prompt-mark" aria-hidden="true">
              “
            </span>
            {template.prompts[0]}
          </p>
        ) : null}

        <div className="tpl-actions">
          {onPreview ? (
            <button
              type="button"
              className="tpl-btn tpl-btn--ghost"
              onClick={() => onPreview(template)}
              aria-label={`Preview ${template.name}`}
            >
              <Eye size={15} strokeWidth={2.2} aria-hidden="true" />
              Preview
            </button>
          ) : null}
          <button
            type="button"
            className="tpl-btn tpl-btn--use"
            onClick={() => onUse(template)}
            disabled={using}
          >
            {using ? (
              <>
                <LoaderCircle className="tpl-spin" size={15} strokeWidth={2.4} aria-hidden="true" />
                Building…
              </>
            ) : (
              <>
                Use template
                <ArrowRight size={15} strokeWidth={2.4} aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      </div>
    </article>
  );
}
