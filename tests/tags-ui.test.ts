import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addWorkflowTag,
  collectWorkflowTags,
  filterWorkflowsByTag,
  normalizeTagInput,
  removeWorkflowTag,
  sanitizeTags,
  workflowMatchesTag,
} from '../src/lib/workflowTags';

function read(file: string): string {
  return fs.readFileSync(path.resolve(file), 'utf8');
}

describe('workflow tag helpers', () => {
  it('normalizes tag text and cleans stored tag lists', () => {
    expect(normalizeTagInput('  customer   success ')).toBe('customer success');
    expect(normalizeTagInput('   ')).toBe('');
    expect(sanitizeTags([' sales ', 'Sales', 'support', '', 42, 'daily'])).toEqual(['sales', 'support', 'daily']);
    expect(sanitizeTags('not-an-array')).toEqual([]);
    expect(sanitizeTags(['x'.repeat(60)])[0]).toHaveLength(40);
    const many = Array.from({ length: 15 }, (_, index) => `tag-${index}`);
    expect(sanitizeTags(many)).toHaveLength(12);
  });

  it('adds tags with friendly errors for empty, duplicate, long, and full lists', () => {
    expect(addWorkflowTag([], '')).toEqual({ tags: [], error: 'Add a tag name.' });
    expect(addWorkflowTag([], '   ')).toEqual({ tags: [], error: 'Add a tag name.' });
    expect(addWorkflowTag([], 'x'.repeat(41)).error).toBe('Tags must be 40 characters or fewer.');
    expect(addWorkflowTag(['Support'], 'support').error).toBe('That tag is already on this workflow.');
    const twelve = Array.from({ length: 12 }, (_, index) => `tag-${index}`);
    expect(addWorkflowTag(twelve, 'one-more').error).toBe('You can add up to 12 tags.');
    expect(addWorkflowTag(['Sales'], '  Customer   Success  ')).toEqual({
      tags: ['Sales', 'Customer Success'],
    });
  });

  it('removes tags without caring about letter case', () => {
    expect(removeWorkflowTag(['Sales', 'Support', 'daily'], 'SUPPORT')).toEqual(['Sales', 'daily']);
    expect(removeWorkflowTag(['Sales'], 'missing')).toEqual(['Sales']);
  });

  it('collects unique tags with workflow counts, sorted A to Z', () => {
    const workflows = [
      { tags: ['Support', 'sales'] },
      { tags: ['support', 'daily'] },
      { tags: [] },
      { tags: ['Sales', 'support'] },
    ];
    expect(collectWorkflowTags(workflows)).toEqual([
      { tag: 'daily', count: 1 },
      { tag: 'sales', count: 2 },
      { tag: 'Support', count: 3 },
    ]);
    expect(collectWorkflowTags([])).toEqual([]);
  });

  it('filters workflows by tag, ignoring letter case and matching all for blank/all', () => {
    const workflows = [
      { id: 'a', tags: ['Support'] },
      { id: 'b', tags: ['sales', 'daily'] },
      { id: 'c' },
    ];
    expect(workflowMatchesTag(workflows[0], 'support')).toBe(true);
    expect(workflowMatchesTag(workflows[0], 'sales')).toBe(false);
    expect(workflowMatchesTag(workflows[2], 'all')).toBe(true);
    expect(workflowMatchesTag(workflows[2], '')).toBe(true);
    expect(filterWorkflowsByTag(workflows, 'all').map((entry) => entry.id)).toEqual(['a', 'b', 'c']);
    expect(filterWorkflowsByTag(workflows, 'DAILY').map((entry) => entry.id)).toEqual(['b']);
    expect(filterWorkflowsByTag(workflows, 'missing')).toEqual([]);
  });
});

describe('workflow tags UI wiring', () => {
  it('uses a chip editor with add and remove actions in workflow settings', () => {
    const inspector = read('src/builder/Inspector.tsx');
    expect(inspector).toContain("from '../lib/workflowTags'");
    expect(inspector).toContain('addWorkflowTag(workflow.tags, tagInput)');
    expect(inspector).toContain('removeWorkflowTag(workflow.tags, tag)');
    expect(inspector).toContain('onChangeWorkflow({ tags: result.tags })');
    expect(inspector).toContain('aria-label={`Remove tag ${tag}`}');
    expect(inspector).toContain("event.key === 'Enter'");
    expect(inspector).toContain('role="alert"');
    expect(inspector).toContain('Up to 12 tags, 40 characters each.');
    expect(inspector).toContain('className="tag-editor-add"');
    expect(inspector).not.toContain("Separate tags with commas.");
    expect(inspector).not.toContain("event.target.value\n                  .split(',')");
  });

  it('shows tag chips on workflow cards and a combined tag filter on Studio', () => {
    const dashboard = read('src/pages/Dashboard.tsx');
    expect(dashboard).toContain('collectWorkflowTags(sortedWorkflows)');
    expect(dashboard).toContain('filterWorkflowsByTag(list, effectiveTagFilter)');
    expect(dashboard).toContain('aria-labelledby="wf-tag-filter-label"');
    expect(dashboard).toContain('Filter by tag');
    expect(dashboard).toContain('aria-pressed={effectiveTagFilter === \'all\'}');
    expect(dashboard).toContain('No workflows with this tag.');
    expect(dashboard).toContain('Clear tag filter');
    expect(dashboard).toContain('setTagFilter(\'all\')');
    expect(dashboard).toContain('className="wf-tags"');
    expect(dashboard).toContain('className="wf-tag"');
    expect(dashboard).toContain('cardTags.slice(0, 3)');
    expect(dashboard).toContain("+{cardTags.length - 3} more");
    expect(dashboard).toContain('showingAllWorkflows');
    expect(dashboard).not.toMatch(/<Link[^>]*className="wf-open"[\s\S]*?<button[^>]*className="wf-tag"/);
  });

  it('styles the tag editor and tag filter with focus states', () => {
    const inspectorCss = read('src/builder/inspector.css');
    expect(inspectorCss).toContain('.tag-editor-list');
    expect(inspectorCss).toContain('.tag-chip-remove:focus-visible');
    expect(inspectorCss).toContain('.tag-editor-add-btn');
    const homeCss = read('src/styles/home.css');
    expect(homeCss).toContain('.wf-tags');
    expect(homeCss).toContain('.wf-tag-filter');
    expect(homeCss).toContain('.wf-tag-filter-chip.is-active');
    expect(homeCss).toContain('.wf-tag-filter-chip:focus-visible');
  });
});
