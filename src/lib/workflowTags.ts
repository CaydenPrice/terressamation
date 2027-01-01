export const MAX_WORKFLOW_TAGS = 12;
export const MAX_WORKFLOW_TAG_LENGTH = 40;

export interface WorkflowTagCount {
  tag: string;
  count: number;
}

/** Trim a tag, collapse repeated spaces, and keep the user's letter case. */
export function normalizeTagInput(value: string): string {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

/** Clean stored tags: text only, trimmed, case-insensitive unique, capped in length and count. */
export function sanitizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const tag = normalizeTagInput(entry).slice(0, MAX_WORKFLOW_TAG_LENGTH);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
    if (tags.length >= MAX_WORKFLOW_TAGS) break;
  }
  return tags;
}

/** Add one tag to a workflow and return a friendly error when it cannot be added. */
export function addWorkflowTag(tags: unknown, input: string): { tags: string[]; error?: string } {
  const existing = sanitizeTags(tags);
  const tag = normalizeTagInput(input);
  if (!tag) return { tags: existing, error: 'Add a tag name.' };
  if (tag.length > MAX_WORKFLOW_TAG_LENGTH) {
    return { tags: existing, error: 'Tags must be 40 characters or fewer.' };
  }
  const key = tag.toLowerCase();
  if (existing.some((entry) => entry.toLowerCase() === key)) {
    return { tags: existing, error: 'That tag is already on this workflow.' };
  }
  if (existing.length >= MAX_WORKFLOW_TAGS) {
    return { tags: existing, error: 'You can add up to 12 tags.' };
  }
  return { tags: [...existing, tag] };
}

/** Remove a tag by name, ignoring letter case. */
export function removeWorkflowTag(tags: unknown, tag: string): string[] {
  const key = normalizeTagInput(tag).toLowerCase();
  return sanitizeTags(tags).filter((entry) => entry.toLowerCase() !== key);
}

/** Collect unique tags across workflows with counts, sorted A to Z. */
export function collectWorkflowTags(workflows: Array<{ tags?: unknown }>): WorkflowTagCount[] {
  const counts = new Map<string, WorkflowTagCount>();
  for (const workflow of workflows) {
    for (const tag of sanitizeTags(workflow?.tags)) {
      const key = tag.toLowerCase();
      const existing = counts.get(key);
      if (existing) existing.count += 1;
      else counts.set(key, { tag, count: 1 });
    }
  }
  return [...counts.values()].sort((a, b) => a.tag.localeCompare(b.tag));
}

/** True when a workflow has the requested tag. 'all' or a blank value matches every workflow. */
export function workflowMatchesTag(workflow: { tags?: unknown }, tag: string): boolean {
  const key = normalizeTagInput(tag).toLowerCase();
  if (!key || key === 'all') return true;
  return sanitizeTags(workflow?.tags).some((entry) => entry.toLowerCase() === key);
}

/** Filter workflows by one tag, ignoring letter case. */
export function filterWorkflowsByTag<T extends { tags?: unknown }>(workflows: T[], tag: string): T[] {
  const key = normalizeTagInput(tag).toLowerCase();
  if (!key || key === 'all') return workflows;
  return workflows.filter((workflow) => workflowMatchesTag(workflow, key));
}
