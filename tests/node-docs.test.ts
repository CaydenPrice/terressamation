import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NODE_TYPES } from '../shared/catalog';
import {
  getNodeDoc,
  NODE_DOCS,
  NODE_DOC_CATEGORIES,
  type NodeDocCategory,
} from '../shared/node-docs';

const EXPECTED_CATEGORY_LABELS: Record<NodeDocCategory, string> = {
  trigger: 'Triggers',
  ai: 'AI',
  core: 'Core',
  logic: 'Logic',
  data: 'Data',
  action: 'Actions',
  integration: 'Integrations',
  custom: 'Custom API',
};

describe('node documentation data', () => {
  const markdown = readFileSync(new URL('../docs/NODES.md', import.meta.url), 'utf8');

  it('has one entry for every catalog node plus the custom API entry', () => {
    expect(NODE_DOCS.length).toBe(NODE_TYPES.length + 1);
    const seen = new Set<string>();
    for (const entry of NODE_DOCS) {
      expect(seen.has(entry.type), `duplicate docs entry for ${entry.type}`).toBe(false);
      seen.add(entry.type);
    }
    for (const def of NODE_TYPES) {
      const entry = getNodeDoc(def.type);
      expect(entry, `missing docs for ${def.type}`).toBeTruthy();
      expect(entry?.name).toBe(def.label);
      const expectedCategory: NodeDocCategory = def.type.startsWith('app.')
        ? 'integration'
        : (def.category as NodeDocCategory);
      expect(entry?.category).toBe(expectedCategory);
      expect(entry?.categoryLabel).toBe(EXPECTED_CATEGORY_LABELS[expectedCategory]);
    }
    const custom = getNodeDoc('custom');
    expect(custom).toMatchObject({ name: 'Custom API node', category: 'custom', categoryLabel: 'Custom API' });
  });

  it('follows the catalog order and puts the custom API entry last', () => {
    expect(NODE_DOCS.slice(0, -1).map((entry) => entry.type)).toEqual(NODE_TYPES.map((def) => def.type));
    expect(NODE_DOCS[NODE_DOCS.length - 1].type).toBe('custom');
  });

  it('fills every entry with useful documentation and code notes', () => {
    for (const entry of NODE_DOCS) {
      expect(entry.summary.length, `${entry.type} summary`).toBeGreaterThan(20);
      expect(entry.howItWorks.length, `${entry.type} howItWorks`).toBeGreaterThan(40);
      expect(entry.code.length, `${entry.type} code`).toBeGreaterThan(40);
      expect(entry.code, `${entry.type} code file path`).toMatch(/\.(ts|tsx)\b/);
      expect(entry.outputs?.length ?? 0, `${entry.type} outputs`).toBeGreaterThan(5);
      expect(Array.isArray(entry.tips) && entry.tips.length > 0, `${entry.type} tips`).toBe(true);
      expect(Array.isArray(entry.fields) && entry.fields.length > 0, `${entry.type} fields`).toBe(true);
      for (const field of entry.fields ?? []) {
        expect(field.key.length).toBeGreaterThan(0);
        expect(field.label.length).toBeGreaterThan(0);
      }
      expect(entry.keywords?.length ?? 0, `${entry.type} keywords`).toBeGreaterThan(0);
    }
  });

  it('covers every category label in the docs category list', () => {
    const ids = NODE_DOC_CATEGORIES.map((cat) => cat.id);
    expect(ids).toEqual(Object.keys(EXPECTED_CATEGORY_LABELS));
    for (const category of NODE_DOC_CATEGORIES) {
      expect(category.label).toBe(EXPECTED_CATEGORY_LABELS[category.id]);
      expect(
        NODE_DOCS.some((entry) => entry.category === category.id),
        `no docs entries for category ${category.id}`,
      ).toBe(true);
    }
  });

  it('lists every node type and name in docs/NODES.md', () => {
    for (const entry of NODE_DOCS) {
      expect(markdown.includes(`\`${entry.type}\``), `NODES.md missing type ${entry.type}`).toBe(true);
      expect(markdown.includes(entry.name), `NODES.md missing name ${entry.name}`).toBe(true);
    }
    expect(markdown).toContain('## How a run works');
    expect(markdown).toContain('## How node code is organized');
    expect(markdown).toContain('## Triggers in the browser edition and the server edition');
    expect(markdown).toContain('## Custom API');
  });

  it('getNodeDoc returns undefined for unknown node types', () => {
    expect(getNodeDoc('nope.unknown')).toBeUndefined();
  });
});
