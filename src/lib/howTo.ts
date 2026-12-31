export interface HowToStep {
  number: string;
  title: string;
  copy: string;
  to: string;
  action: string;
}

/** Shared four-step walkthrough shown on the Studio home page and in the Guide. */
export const HOW_TO_STEPS: HowToStep[] = [
  {
    number: '01',
    title: 'Open a template or start blank',
    copy: 'Every blueprint is editable and runs offline with Demo AI. Pick one in Templates, or press New workflow in Studio.',
    to: '/templates',
    action: 'Browse templates',
  },
  {
    number: '02',
    title: 'Shape the flow on the canvas',
    copy: 'Add nodes with N, connect ports by dragging, and edit fields in the Inspector. Press ? for the full shortcut list.',
    to: '/',
    action: 'Go to Studio',
  },
  {
    number: '03',
    title: 'Test it with real input',
    copy: 'Select the trigger, edit its sample data, and press Run. Every step shows its input, output, logs, and timing.',
    to: '/executions',
    action: 'See runs',
  },
  {
    number: '04',
    title: 'Publish and share',
    copy: 'Flip Live, then copy the webhook, form, or chat link. For apps and scripts, create a key on the Developers page.',
    to: '/developers',
    action: 'Open Developers',
  },
];
