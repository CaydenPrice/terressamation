import type { Workflow, WorkflowEdge, WorkflowNode, WorkflowTemplate } from './types';
import { defaultConfigFor, newId } from './catalog';

function node(
  id: string,
  type: string,
  name: string,
  position: { x: number; y: number },
  config: Record<string, unknown> = {},
): WorkflowNode {
  return { id, type, name, position, config: { ...defaultConfigFor(type), ...config } };
}

function edge(
  id: string,
  source: string,
  target: string,
  sourceHandle: string | null = 'main',
  targetHandle = 'main',
): WorkflowEdge {
  return { id, source, target, sourceHandle, targetHandle };
}

const metrics = {
  provider: 'demo' as const,
  credentialId: '',
  model: '',
  temperature: 0.4,
};

const leadQualifierNodes: WorkflowNode[] = [
  node('lead-trigger', 'trigger.manual', 'New lead', { x: 0, y: 190 }, {
    samplePayload: JSON.stringify(
      {
        message:
          'Name: Maya Chen\nEmail: maya@northwind.co\nCompany: Northwind Labs\nBudget: 24000\nTimeline: 3 weeks\nNeed: automate customer onboarding',
      },
      null,
      2,
    ),
  }),
  node('lead-extract', 'ai.extract', 'Read the lead', { x: 320, y: 190 }, {
    text: '{{ $json.message }}',
    schema: 'name, email, company, budget, timeline, need',
    outputField: 'data',
    ...metrics,
  }),
  node('lead-if', 'logic.if', 'Big enough?', { x: 640, y: 190 }, {
    combinator: 'AND',
    conditions: [{ left: '{{ $json.data.budget }}', operator: 'gte', right: '10000' }],
  }),
  node('lead-agent', 'ai.agent', 'Draft outreach', { x: 960, y: 40 }, {
    systemPrompt:
      'You are a warm, concise sales assistant. Write a reply a human can send as-is. No placeholders.',
    prompt:
      'Write a personalized reply to {{ $json.data.name }} at {{ $json.data.company }}. They want: {{ $json.data.need }}. Budget: {{ $json.data.budget }}. Mention that we can help them launch within {{ $json.data.timeline }} and propose a 20-minute call.',
    outputField: 'reply',
    ...metrics,
  }),
  node('lead-qualified', 'core.set', 'Mark qualified', { x: 1280, y: 40 }, {
    fields: [
      { name: 'status', value: 'qualified' },
      { name: 'owner', value: 'Growth team' },
    ],
    includeOtherFields: true,
  }),
  node('lead-nurture', 'core.set', 'Nurture', { x: 960, y: 350 }, {
    fields: [
      { name: 'status', value: 'nurture' },
      {
        name: 'reply',
        value:
          'Thanks {{ $json.data.name }}. Your timing is a little early for a full rollout, so here is a practical guide to get started: terressamation.studio/guide',
      },
    ],
    includeOtherFields: true,
  }),
];

const leadQualifierEdges: WorkflowEdge[] = [
  edge('lead-e1', 'lead-trigger', 'lead-extract'),
  edge('lead-e2', 'lead-extract', 'lead-if'),
  edge('lead-e3', 'lead-if', 'lead-agent', 'true'),
  edge('lead-e4', 'lead-if', 'lead-nurture', 'false'),
  edge('lead-e5', 'lead-agent', 'lead-qualified'),
];

const supportTriageNodes: WorkflowNode[] = [
  node('support-trigger', 'trigger.webhook', 'New ticket', { x: 0, y: 220 }, {
    path: 'support-triage',
    method: 'POST',
    sampleBody: JSON.stringify(
      {
        customer: 'Jordan Lee',
        subject: 'Charged twice this month',
        message:
          'I was charged twice and now my whole team is locked out. This is urgent — please help today.',
      },
      null,
      2,
    ),
  }),
  node('support-classify', 'ai.classify', 'Classify ticket', { x: 320, y: 220 }, {
    text: '{{ $json.body.message }}',
    categories: 'urgent, billing, general',
    outputField: 'category',
    ...metrics,
  }),
  node('support-switch', 'logic.switch', 'Route the ticket', { x: 640, y: 220 }, {
    value: '{{ $json.category }}',
    case1: 'urgent',
    case2: 'billing',
    case3: 'general',
  }),
  node('support-agent', 'ai.agent', 'Draft apology', { x: 960, y: 20 }, {
    systemPrompt:
      'You are a calm, helpful support lead. Acknowledge the problem and give one clear next step.',
    prompt: 'Write a short support reply for {{ $json.body.customer }}. Their issue: {{ $json.body.message }}',
    outputField: 'reply',
    ...metrics,
  }),
  node('support-escalate', 'core.set', 'Escalate · P1', { x: 1280, y: 20 }, {
    fields: [
      { name: 'priority', value: 'P1' },
      { name: 'status', value: 'escalated' },
      { name: 'owner', value: 'On-call support' },
    ],
    includeOtherFields: true,
  }),
  node('support-billing', 'core.set', 'Billing queue', { x: 960, y: 220 }, {
    fields: [
      { name: 'priority', value: 'P2' },
      { name: 'status', value: 'routed' },
      { name: 'owner', value: 'Billing' },
    ],
    includeOtherFields: true,
  }),
  node('support-general', 'core.set', 'General queue', { x: 960, y: 410 }, {
    fields: [
      { name: 'priority', value: 'P3' },
      { name: 'status', value: 'routed' },
      { name: 'owner', value: 'Support' },
    ],
    includeOtherFields: true,
  }),
  node('support-review', 'core.set', 'Needs review', { x: 960, y: 600 }, {
    fields: [
      { name: 'priority', value: 'P3' },
      { name: 'status', value: 'needs review' },
      { name: 'owner', value: 'Triage' },
    ],
    includeOtherFields: true,
  }),
];

const supportTriageEdges: WorkflowEdge[] = [
  edge('support-e1', 'support-trigger', 'support-classify'),
  edge('support-e2', 'support-classify', 'support-switch'),
  edge('support-e3', 'support-switch', 'support-agent', 'case1'),
  edge('support-e4', 'support-switch', 'support-billing', 'case2'),
  edge('support-e5', 'support-switch', 'support-general', 'case3'),
  edge('support-e6', 'support-switch', 'support-review', 'fallback'),
  edge('support-e7', 'support-agent', 'support-escalate'),
];

const dailySignalNodes: WorkflowNode[] = [
  node('signal-trigger', 'trigger.schedule', 'Every morning', { x: 0, y: 200 }, {
    frequency: 'daily',
    interval: 15,
    atTime: '08:00',
  }),
  node('signal-http', 'core.http', 'Top stories', { x: 310, y: 200 }, {
    method: 'GET',
    url: 'https://hacker-news.firebaseio.com/v0/topstories.json',
    headers: [],
    query: [],
    timeout: 20,
  }),
  node('signal-code', 'core.code', 'Fetch top three', { x: 620, y: 200 }, {
    mode: 'all',
    code: `const res = await $input.first().json;
const ids = Array.isArray(res.data) ? res.data.slice(0, 3) : [];
const stories = await Promise.all(
  ids.map(async (id) => {
    const r = await fetch(\`https://hacker-news.firebaseio.com/v0/item/\${id}.json\`);
    const s = await r.json();
    return { title: s.title || 'Untitled', url: s.url || '', score: s.score || 0 };
  }),
);
const brief_input = stories
  .map((s, i) => \`\${i + 1}. \${s.title} (\${s.score} points)\`)
  .join('\\n');
return { stories, brief_input };`,
  }),
  node('signal-agent', 'ai.agent', 'Write the brief', { x: 940, y: 200 }, {
    systemPrompt: 'You are a sharp tech newsletter editor. Calm, punchy, zero fluff.',
    prompt:
      'Write a crisp morning brief for a busy builder from these trending tech stories:\n{{ $json.brief_input }}\nGive each story a one-line takeaway. Keep it under 80 words.',
    outputField: 'brief',
    ...metrics,
  }),
  node('signal-save', 'core.set', 'Save brief', { x: 1260, y: 200 }, {
    fields: [
      { name: 'digest', value: '{{ $json.brief }}' },
      { name: 'edition', value: 'Daily Signal' },
    ],
    includeOtherFields: true,
  }),
];

const dailySignalEdges: WorkflowEdge[] = [
  edge('signal-e1', 'signal-trigger', 'signal-http'),
  edge('signal-e2', 'signal-http', 'signal-code'),
  edge('signal-e3', 'signal-code', 'signal-agent'),
  edge('signal-e4', 'signal-agent', 'signal-save'),
];

const contentNodes: WorkflowNode[] = [
  node('content-trigger', 'trigger.manual', 'Paste article', { x: 0, y: 180 }, {
    samplePayload: JSON.stringify(
      {
        article:
          'Remote teams do their best work when meetings have a clear owner and a written outcome. Async updates give quiet teammates a way to contribute before the call. The best teams treat documents as the source of truth, then use meetings only for decisions that need a live conversation.',
      },
      null,
      2,
    ),
  }),
  node('content-summarize', 'ai.summarize', 'Find the core', { x: 310, y: 180 }, {
    text: '{{ $json.article }}',
    maxWords: 45,
    outputField: 'summary',
    ...metrics,
  }),
  node('content-agent', 'ai.agent', 'Write social post', { x: 640, y: 180 }, {
    systemPrompt: 'You are a sharp social copywriter. Short lines. No hashtags in the body.',
    prompt:
      'Turn this summary into a sharp LinkedIn post with a hook, three short takeaways, and one question at the end: {{ $json.summary }}',
    outputField: 'post',
    ...metrics,
  }),
  node('content-set', 'core.set', 'Add publishing notes', { x: 970, y: 180 }, {
    fields: [
      { name: 'format', value: 'LinkedIn post' },
      { name: 'status', value: 'ready' },
    ],
    includeOtherFields: true,
  }),
];

const contentEdges: WorkflowEdge[] = [
  edge('content-e1', 'content-trigger', 'content-summarize'),
  edge('content-e2', 'content-summarize', 'content-agent'),
  edge('content-e3', 'content-agent', 'content-set'),
];

const invoiceNodes: WorkflowNode[] = [
  node('invoice-trigger', 'trigger.manual', 'New invoice', { x: 0, y: 180 }, {
    samplePayload: JSON.stringify(
      {
        message:
          'Vendor: Northwind Studio\nInvoice: INV-2048\nAmount: 4800\nDue: 2027-01-14\nCategory: Design',
      },
      null,
      2,
    ),
  }),
  node('invoice-extract', 'ai.extract', 'Read invoice', { x: 310, y: 180 }, {
    text: '{{ $json.message }}',
    schema: 'vendor, invoice, amount, due, category',
    outputField: 'data',
    ...metrics,
  }),
  node('invoice-if', 'logic.if', 'Over 2,500?', { x: 620, y: 180 }, {
    combinator: 'AND',
    conditions: [{ left: '{{ $json.data.amount }}', operator: 'gt', right: '2500' }],
  }),
  node('invoice-approval', 'core.set', 'Needs approval', { x: 940, y: 50 }, {
    fields: [
      { name: 'decision', value: 'manual approval' },
      { name: 'approver', value: 'Finance lead' },
      { name: 'status', value: 'awaiting approval' },
    ],
    includeOtherFields: true,
  }),
  node('invoice-auto', 'core.set', 'Auto-approve', { x: 940, y: 310 }, {
    fields: [
      { name: 'decision', value: 'auto-approved' },
      { name: 'status', value: 'scheduled for payment' },
    ],
    includeOtherFields: true,
  }),
];

const invoiceEdges: WorkflowEdge[] = [
  edge('invoice-e1', 'invoice-trigger', 'invoice-extract'),
  edge('invoice-e2', 'invoice-extract', 'invoice-if'),
  edge('invoice-e3', 'invoice-if', 'invoice-approval', 'true'),
  edge('invoice-e4', 'invoice-if', 'invoice-auto', 'false'),
];

const meetingNodes: WorkflowNode[] = [
  node('meeting-trigger', 'trigger.manual', 'Meeting notes', { x: 0, y: 180 }, {
    samplePayload: JSON.stringify(
      {
        attendees: 'Maya, Jordan, Sam',
        notes:
          'We agreed to launch the onboarding flow on Thursday. Jordan will finish the email sequence by Tuesday. Sam will review the pricing copy.',
      },
      null,
      2,
    ),
  }),
  node('meeting-agent', 'ai.agent', 'Draft follow-up', { x: 320, y: 180 }, {
    systemPrompt: 'You are an organized project lead. Write short, friendly follow-up emails.',
    prompt:
      'Write a follow-up email for this meeting.\nAttendees: {{ $json.attendees }}\nNotes: {{ $json.notes }}\nInclude a short recap and clear owners.',
    outputField: 'email',
    ...metrics,
  }),
  node('meeting-set', 'core.set', 'Ready to send', { x: 650, y: 180 }, {
    fields: [
      { name: 'status', value: 'draft ready' },
      { name: 'subject', value: 'Recap and next steps' },
    ],
    includeOtherFields: true,
  }),
];

const meetingEdges: WorkflowEdge[] = [
  edge('meeting-e1', 'meeting-trigger', 'meeting-agent'),
  edge('meeting-e2', 'meeting-agent', 'meeting-set'),
];

const feedbackFormFields = JSON.stringify(
  [
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'email', label: 'Email', type: 'email', required: true },
    { name: 'message', label: 'What should we know?', type: 'textarea', required: true },
    { name: 'topic', label: 'Topic', type: 'select', required: false, options: ['Bug', 'Billing', 'Feature idea', 'Something else'] },
  ],
  null,
  2,
);

const feedbackNodes: WorkflowNode[] = [
  node('feedback-trigger', 'trigger.form', 'Feedback form', { x: 0, y: 180 }, {
    path: 'feedback',
    title: 'Share product feedback',
    description: 'Tell us what is working, what is broken, or what you want next.',
    fields: feedbackFormFields,
    submitLabel: 'Send feedback',
    successMessage: 'Thanks — your feedback is in.',
    sampleBody: JSON.stringify(
      {
        name: 'Maya Chen',
        email: 'maya@northwind.co',
        message: 'The export button throws a 500 error and crashes every time I click it.',
        topic: 'Bug',
      },
      null,
      2,
    ),
  }),
  node('feedback-sentiment', 'ai.sentiment', 'Read the mood', { x: 330, y: 180 }, {
    text: '{{ $json.body.message }}',
    outputField: 'sentiment',
    ...metrics,
  }),
  node('feedback-classify', 'ai.classify', 'Route the topic', { x: 660, y: 180 }, {
    text: '{{ $json.body.message }}',
    categories: 'bug, billing, feature, praise',
    outputField: 'category',
    ...metrics,
  }),
  node('feedback-set', 'core.set', 'Tag for the team', { x: 990, y: 180 }, {
    fields: [
      { name: 'status', value: 'triaged' },
      { name: 'owner', value: '{{ $json.category === "billing" ? "Billing team" : $json.category === "bug" ? "Engineering" : "Product team" }}' },
      { name: 'replyTo', value: '{{ $json.body.email }}' },
    ],
    includeOtherFields: true,
  }),
];

const feedbackEdges: WorkflowEdge[] = [
  edge('feedback-e1', 'feedback-trigger', 'feedback-sentiment'),
  edge('feedback-e2', 'feedback-sentiment', 'feedback-classify'),
  edge('feedback-e3', 'feedback-classify', 'feedback-set'),
];

const chatNodes: WorkflowNode[] = [
  node('chat-trigger', 'trigger.chat', 'Chat page', { x: 0, y: 180 }, {
    path: 'ask-terressamation',
    title: 'Ask Terressamation',
    greeting: 'Hi! Ask me anything about Terressamation, automations, or this workflow.',
    placeholder: 'What can Terressamation do?',
    sampleMessage: 'What can Terressamation do?',
  }),
  node('chat-agent', 'ai.agent', 'Answer the visitor', { x: 330, y: 180 }, {
    systemPrompt:
      'You are the friendly Terressamation concierge. Give clear, short answers about free self-hosted AI automations. Never invent features.',
    prompt: '{{ $json.message }}',
    outputField: 'reply',
    ...metrics,
  }),
  node('chat-set', 'core.set', 'Wrap up', { x: 660, y: 180 }, {
    fields: [
      { name: 'status', value: 'answered' },
      { name: 'channel', value: 'chat' },
    ],
    includeOtherFields: true,
  }),
];

const chatEdges: WorkflowEdge[] = [
  edge('chat-e1', 'chat-trigger', 'chat-agent'),
  edge('chat-e2', 'chat-agent', 'chat-set'),
];

const reviewResponderNodes: WorkflowNode[] = [
  node('review-trigger', 'trigger.webhook', 'New review', { x: 0, y: 190 }, {
    path: 'new-review',
    method: 'POST',
    sampleBody: JSON.stringify(
      {
        author: 'Elena Park',
        rating: 2,
        product: 'Pour-over kettle',
        message:
          'The kettle arrived with a dent and support has not replied for four days. I am frustrated and disappointed with this order.',
      },
      null,
      2,
    ),
  }),
  node('review-sentiment', 'ai.sentiment', 'Read the mood', { x: 320, y: 190 }, {
    text: '{{ $json.body.message }}',
    outputField: 'sentiment',
    ...metrics,
  }),
  node('review-if', 'logic.if', 'Unhappy reviewer?', { x: 640, y: 190 }, {
    combinator: 'AND',
    conditions: [{ left: '{{ $json.sentiment }}', operator: 'equals', right: 'negative' }],
  }),
  node('review-agent', 'ai.agent', 'Draft recovery reply', { x: 960, y: 30 }, {
    systemPrompt:
      'You are a warm, accountable customer care lead. Own the problem, avoid excuses, and give one clear next step.',
    prompt:
      'Write a short support reply for {{ $json.body.author }}. Their issue: {{ $json.body.message }}',
    outputField: 'reply',
    ...metrics,
  }),
  node('review-escalate', 'core.set', 'Send to customer care', { x: 1280, y: 30 }, {
    fields: [
      { name: 'priority', value: 'P1' },
      { name: 'status', value: 'recovery reply drafted' },
      { name: 'owner', value: 'Customer care' },
    ],
    includeOtherFields: true,
  }),
  node('review-thanks', 'core.set', 'Thank the reviewer', { x: 960, y: 360 }, {
    fields: [
      { name: 'priority', value: 'P3' },
      { name: 'status', value: 'ready to publish' },
      { name: 'owner', value: 'Community team' },
      {
        name: 'reply',
        value:
          'Thanks so much for the kind words, {{ $json.body.author }}! We are glad the {{ $json.body.product }} is a hit. — The Terressamation team',
      },
    ],
    includeOtherFields: true,
  }),
];

const reviewResponderEdges: WorkflowEdge[] = [
  edge('review-e1', 'review-trigger', 'review-sentiment'),
  edge('review-e2', 'review-sentiment', 'review-if'),
  edge('review-e3', 'review-if', 'review-agent', 'true'),
  edge('review-e4', 'review-if', 'review-thanks', 'false'),
  edge('review-e5', 'review-agent', 'review-escalate'),
];

const applicantFormFields = JSON.stringify(
  [
    { name: 'name', label: 'Full name', type: 'text', required: true },
    { name: 'email', label: 'Email', type: 'email', required: true },
    { name: 'role', label: 'Role you are applying for', type: 'text', required: true },
    { name: 'experience', label: 'Relevant experience', type: 'textarea', required: true },
  ],
  null,
  2,
);

const applicantScreenerNodes: WorkflowNode[] = [
  node('applicant-trigger', 'trigger.form', 'Application form', { x: 0, y: 200 }, {
    path: 'job-application',
    title: 'Apply for this role',
    description: 'Tell us who you are and why this role fits.',
    fields: applicantFormFields,
    submitLabel: 'Send application',
    successMessage: 'Thanks — your application is in. We will reply soon.',
    sampleBody: JSON.stringify(
      {
        name: 'Priya Shah',
        email: 'priya@shah.dev',
        role: 'Senior React Engineer',
        experience:
          'Six years building React dashboards and design systems. I led a team of four and cut page load time by half.',
      },
      null,
      2,
    ),
  }),
  node('applicant-extract', 'ai.extract', 'Read the application', { x: 320, y: 200 }, {
    text: 'Name: {{ $json.body.name }}\nEmail: {{ $json.body.email }}',
    schema: 'name, email',
    outputField: 'candidate',
    ...metrics,
  }),
  node('applicant-classify', 'ai.classify', 'Score the fit', { x: 640, y: 200 }, {
    text: '{{ $json.body.role }}. {{ $json.body.experience }}',
    categories: 'strong match, maybe, not a fit',
    outputField: 'category',
    ...metrics,
  }),
  node('applicant-if', 'logic.if', 'Move forward?', { x: 960, y: 200 }, {
    combinator: 'AND',
    conditions: [{ left: '{{ $json.category }}', operator: 'equals', right: 'strong match' }],
  }),
  node('applicant-agent', 'ai.agent', 'Draft interview invite', { x: 1280, y: 40 }, {
    systemPrompt:
      'You are a friendly hiring coordinator. Write a short, warm email that proposes a 30-minute intro call.',
    prompt:
      'Write a short interview invite for {{ $json.candidate.name }} for the {{ $json.body.role }} role.',
    outputField: 'reply',
    ...metrics,
  }),
  node('applicant-invite', 'core.set', 'Invite to interview', { x: 1600, y: 40 }, {
    fields: [
      { name: 'stage', value: 'interview' },
      { name: 'status', value: 'invite ready' },
      { name: 'owner', value: 'Hiring manager' },
    ],
    includeOtherFields: true,
  }),
  node('applicant-hold', 'core.set', 'Keep on file', { x: 1280, y: 360 }, {
    fields: [
      { name: 'stage', value: 'talent pool' },
      { name: 'status', value: 'holding reply ready' },
      { name: 'owner', value: 'Recruiting' },
      {
        name: 'reply',
        value:
          'Thanks for applying, {{ $json.candidate.name }}. We are not moving forward with the {{ $json.body.role }} role right now, but we will keep your details for future openings.',
      },
    ],
    includeOtherFields: true,
  }),
];

const applicantScreenerEdges: WorkflowEdge[] = [
  edge('applicant-e1', 'applicant-trigger', 'applicant-extract'),
  edge('applicant-e2', 'applicant-extract', 'applicant-classify'),
  edge('applicant-e3', 'applicant-classify', 'applicant-if'),
  edge('applicant-e4', 'applicant-if', 'applicant-agent', 'true'),
  edge('applicant-e5', 'applicant-if', 'applicant-hold', 'false'),
  edge('applicant-e6', 'applicant-agent', 'applicant-invite'),
];

const bugFormFields = JSON.stringify(
  [
    { name: 'name', label: 'Your name', type: 'text', required: true },
    { name: 'email', label: 'Email', type: 'email', required: true },
    { name: 'summary', label: 'What went wrong?', type: 'text', required: true },
    { name: 'steps', label: 'Steps to reproduce', type: 'textarea', required: true },
  ],
  null,
  2,
);

const bugTriageNodes: WorkflowNode[] = [
  node('bug-trigger', 'trigger.form', 'Bug report form', { x: 0, y: 220 }, {
    path: 'bug-report',
    title: 'Report a bug',
    description: 'Tell us what broke and how to reproduce it.',
    fields: bugFormFields,
    submitLabel: 'Send bug report',
    successMessage: 'Thanks — our team has your report.',
    sampleBody: JSON.stringify(
      {
        name: 'Jordan Lee',
        email: 'jordan@northwind.co',
        summary: 'Export button crashes with a 500 error',
        steps:
          'Open any workflow, click Export, and pick n8n JSON. The page crashes and the file never downloads. This is urgent for our team.',
      },
      null,
      2,
    ),
  }),
  node('bug-classify', 'ai.classify', 'Sort the report', { x: 320, y: 220 }, {
    text: '{{ $json.body.summary }}. {{ $json.body.steps }}',
    categories: 'critical bug, bug, feature request, question',
    outputField: 'category',
    ...metrics,
  }),
  node('bug-switch', 'logic.switch', 'Route the report', { x: 640, y: 220 }, {
    value: '{{ $json.category }}',
    case1: 'critical bug',
    case2: 'bug',
    case3: 'feature request',
  }),
  node('bug-agent', 'ai.agent', 'Draft urgent reply', { x: 960, y: 20 }, {
    systemPrompt:
      'You are a calm, helpful support lead. Acknowledge the problem and give one clear next step.',
    prompt:
      'Write a short support reply for {{ $json.body.name }}. Their issue: {{ $json.body.summary }}',
    outputField: 'reply',
    ...metrics,
  }),
  node('bug-escalate', 'core.set', 'Page on-call', { x: 1280, y: 20 }, {
    fields: [
      { name: 'priority', value: 'P1' },
      { name: 'status', value: 'escalated' },
      { name: 'owner', value: 'On-call engineering' },
    ],
    includeOtherFields: true,
  }),
  node('bug-backlog', 'core.set', 'Add to bug backlog', { x: 960, y: 220 }, {
    fields: [
      { name: 'priority', value: 'P2' },
      { name: 'status', value: 'in backlog' },
      { name: 'owner', value: 'Engineering' },
    ],
    includeOtherFields: true,
  }),
  node('bug-product', 'core.set', 'Share with product', { x: 960, y: 410 }, {
    fields: [
      { name: 'priority', value: 'P3' },
      { name: 'status', value: 'in roadmap review' },
      { name: 'owner', value: 'Product team' },
    ],
    includeOtherFields: true,
  }),
  node('bug-review', 'core.set', 'Needs review', { x: 960, y: 600 }, {
    fields: [
      { name: 'priority', value: 'P3' },
      { name: 'status', value: 'needs review' },
      { name: 'owner', value: 'Triage' },
    ],
    includeOtherFields: true,
  }),
];

const bugTriageEdges: WorkflowEdge[] = [
  edge('bug-e1', 'bug-trigger', 'bug-classify'),
  edge('bug-e2', 'bug-classify', 'bug-switch'),
  edge('bug-e3', 'bug-switch', 'bug-agent', 'case1'),
  edge('bug-e4', 'bug-switch', 'bug-backlog', 'case2'),
  edge('bug-e5', 'bug-switch', 'bug-product', 'case3'),
  edge('bug-e6', 'bug-switch', 'bug-review', 'fallback'),
  edge('bug-e7', 'bug-agent', 'bug-escalate'),
];

const contractNodes: WorkflowNode[] = [
  node('contract-trigger', 'trigger.manual', 'Paste contract', { x: 0, y: 200 }, {
    samplePayload: JSON.stringify(
      {
        document:
          'Northwind Studio will design and build the new marketing site. The work starts on 5 January and ends on 20 February. The team will share weekly design reviews and a final handoff session.\n\nVendor: Northwind Studio\nContract: MSA-118\nRenewal: 2027-03-01\nValue: 18000\nNotice: 60 days',
      },
      null,
      2,
    ),
  }),
  node('contract-extract', 'ai.extract', 'Pull the key terms', { x: 320, y: 200 }, {
    text: '{{ $json.document }}',
    schema: 'vendor, contract, renewal, value, notice',
    outputField: 'terms',
    ...metrics,
  }),
  node('contract-summarize', 'ai.summarize', 'Summarize the scope', { x: 640, y: 200 }, {
    text: '{{ $json.document }}',
    maxWords: 35,
    outputField: 'summary',
    ...metrics,
  }),
  node('contract-if', 'logic.if', 'Big contract?', { x: 960, y: 200 }, {
    combinator: 'AND',
    conditions: [{ left: '{{ $json.terms.value }}', operator: 'gte', right: '10000' }],
  }),
  node('contract-legal', 'core.set', 'Send to legal', { x: 1280, y: 40 }, {
    fields: [
      { name: 'status', value: 'needs legal review' },
      { name: 'owner', value: 'Legal lead' },
      { name: 'priority', value: 'high' },
    ],
    includeOtherFields: true,
  }),
  node('contract-file', 'core.set', 'File the contract', { x: 1280, y: 350 }, {
    fields: [
      { name: 'status', value: 'filed' },
      { name: 'owner', value: 'Operations' },
      { name: 'priority', value: 'standard' },
    ],
    includeOtherFields: true,
  }),
];

const contractEdges: WorkflowEdge[] = [
  edge('contract-e1', 'contract-trigger', 'contract-extract'),
  edge('contract-e2', 'contract-extract', 'contract-summarize'),
  edge('contract-e3', 'contract-summarize', 'contract-if'),
  edge('contract-e4', 'contract-if', 'contract-legal', 'true'),
  edge('contract-e5', 'contract-if', 'contract-file', 'false'),
];

export const TEMPLATES: WorkflowTemplate[] = [
  {
    id: 'lead-qualifier',
    name: 'AI Lead Qualifier',
    description: 'Extract lead details, score the fit, and draft a personal reply in seconds.',
    category: 'Sales',
    icon: 'Target',
    accent: 'iris',
    featured: true,
    prompts: ['Qualify inbound leads', 'Score and reply to leads'],
    nodes: leadQualifierNodes,
    edges: leadQualifierEdges,
  },
  {
    id: 'support-triage',
    name: 'Support Ticket Triage',
    description: 'Classify incoming tickets and route urgent issues to the right queue.',
    category: 'Support',
    icon: 'LifeBuoy',
    accent: 'coral',
    featured: true,
    prompts: ['Triage support tickets', 'Route urgent customer emails'],
    nodes: supportTriageNodes,
    edges: supportTriageEdges,
  },
  {
    id: 'daily-signal',
    name: 'Daily Signal',
    description: 'Pull trending tech stories, fetch the top three, and write a morning brief.',
    category: 'Research',
    icon: 'Newspaper',
    accent: 'teal',
    featured: true,
    prompts: ['Summarize Hacker News every morning', 'Build a daily research digest'],
    nodes: dailySignalNodes,
    edges: dailySignalEdges,
  },
  {
    id: 'content-repurposer',
    name: 'Content Repurposer',
    description: 'Turn one article into a tight summary and a ready-to-post social draft.',
    category: 'Marketing',
    icon: 'PenLine',
    accent: 'amber',
    featured: true,
    prompts: ['Turn articles into LinkedIn posts', 'Repurpose long content'],
    nodes: contentNodes,
    edges: contentEdges,
  },
  {
    id: 'invoice-approver',
    name: 'Invoice Approver',
    description: 'Read invoice details and send anything above 2,500 to a human for approval.',
    category: 'Finance',
    icon: 'Receipt',
    accent: 'cyan',
    prompts: ['Approve invoices automatically', 'Extract invoice fields'],
    nodes: invoiceNodes,
    edges: invoiceEdges,
  },
  {
    id: 'meeting-followup',
    name: 'Meeting Follow-up',
    description: 'Turn rough meeting notes into a clear recap email with owners.',
    category: 'Productivity',
    icon: 'NotebookPen',
    accent: 'rose',
    prompts: ['Write meeting follow-up emails', 'Turn notes into next steps'],
    nodes: meetingNodes,
    edges: meetingEdges,
  },
  {
    id: 'feedback-intake',
    name: 'Feedback Intake',
    description: 'Host a public feedback form, read the mood, and route each reply to the right team.',
    category: 'Support',
    icon: 'ClipboardList',
    accent: 'teal',
    prompts: ['Collect customer feedback on a form', 'Triage feedback with AI'],
    nodes: feedbackNodes,
    edges: feedbackEdges,
  },
  {
    id: 'chat-concierge',
    name: 'Chat Concierge',
    description: 'Give a workflow its own public chat page and answer visitors with AI.',
    category: 'Support',
    icon: 'MessagesSquare',
    accent: 'iris',
    prompts: ['Add a chat page to my workflow', 'Answer visitor questions with AI'],
    nodes: chatNodes,
    edges: chatEdges,
  },
  {
    id: 'review-responder',
    name: 'Review Responder',
    description: 'Read incoming reviews, draft a recovery reply for unhappy customers, and thank happy ones.',
    category: 'Support',
    icon: 'MessageCircle',
    accent: 'rose',
    prompts: ['Reply to customer reviews', 'Recover unhappy reviewers'],
    nodes: reviewResponderNodes,
    edges: reviewResponderEdges,
  },
  {
    id: 'applicant-screener',
    name: 'Applicant Screener',
    description: 'Read job applications, score the fit, and draft an interview invite for strong candidates.',
    category: 'Hiring',
    icon: 'ScanText',
    accent: 'iris',
    prompts: ['Screen job applications', 'Draft interview invites'],
    nodes: applicantScreenerNodes,
    edges: applicantScreenerEdges,
  },
  {
    id: 'bug-report-triage',
    name: 'Bug Report Triage',
    description: 'Sort bug reports by severity, escalate critical ones, and route the rest to the right queue.',
    category: 'Engineering',
    icon: 'Bug',
    accent: 'coral',
    prompts: ['Triage bug reports', 'Sort incoming bug reports'],
    nodes: bugTriageNodes,
    edges: bugTriageEdges,
  },
  {
    id: 'contract-reviewer',
    name: 'Contract Reviewer',
    description: 'Pull contract terms, summarize the scope, and flag big deals for legal review.',
    category: 'Operations',
    icon: 'ScrollText',
    accent: 'teal',
    prompts: ['Review a contract', 'Extract contract terms and summarize'],
    nodes: contractNodes,
    edges: contractEdges,
  },
];

export function getTemplate(id: string): WorkflowTemplate | undefined {
  return TEMPLATES.find((template) => template.id === id);
}

/** Build a fresh, independent workflow from a template. */
export function instantiateTemplate(
  template: WorkflowTemplate,
  id: string = newId('wf'),
  now: string = new Date().toISOString(),
): Workflow {
  return {
    id,
    name: template.name,
    description: template.description,
    nodes: structuredClone(template.nodes),
    edges: structuredClone(template.edges),
    active: false,
    tags: [template.category],
    settings: { errorMode: 'stop' },
    createdAt: now,
    updatedAt: now,
  };
}

/** A blank workflow with one Manual Trigger, ready to build on. */
export function blankWorkflow(id: string = newId('wf'), now: string = new Date().toISOString()): Workflow {
  return {
    id,
    name: 'Untitled workflow',
    description: '',
    nodes: [
      node('start', 'trigger.manual', 'When clicking Run', { x: 140, y: 180 }, {
        samplePayload: '{\n  "message": "Hello Terressamation"\n}',
      }),
    ],
    edges: [],
    active: false,
    tags: [],
    settings: { errorMode: 'stop' },
    createdAt: now,
    updatedAt: now,
  };
}
