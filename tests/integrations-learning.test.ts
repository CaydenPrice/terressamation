import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode, WorkflowSettings } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { runWorkflow } from '../server/engine';

let sequence = 0;

function makeNode(type: string, name: string, config: Record<string, unknown> = {}): WorkflowNode {
  const def = getNodeType(type);
  if (!def) throw new Error(`Test helper: unknown node type ${type}`);
  sequence += 1;
  return {
    id: `n${sequence}`,
    type,
    name,
    position: { x: sequence * 260, y: 80 },
    config: { ...structuredClone(def.defaults), ...config },
  };
}

function link(source: WorkflowNode, target: WorkflowNode): WorkflowEdge {
  sequence += 1;
  return { id: `e${sequence}`, source: source.id, target: target.id, sourceHandle: 'main', targetHandle: 'main' };
}

function makeWorkflow(name: string, nodes: WorkflowNode[], edges: WorkflowEdge[], settings: WorkflowSettings = {}): Workflow {
  return {
    id: 'wf_learning',
    name,
    description: '',
    nodes,
    edges,
    active: false,
    tags: [],
    settings: { errorMode: 'stop', ...settings },
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  };
}

interface CapturedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

function captureFetch(handler: (call: CapturedCall) => Response | Promise<Response>) {
  const calls: CapturedCall[] = [];
  const fetchImpl = (async (input: unknown, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    if (init?.headers) {
      const raw = init.headers as Record<string, string>;
      for (const [key, value] of Object.entries(raw)) headers[key.toLowerCase()] = value;
    }
    const call: CapturedCall = {
      url: String(input),
      method: (init?.method ?? 'GET').toUpperCase(),
      headers,
      body: typeof init?.body === 'string' ? init.body : undefined,
    };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

function jsonResponse(body: unknown, status = 200, statusText = 'OK'): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText,
    headers: { 'content-type': 'application/json' },
  });
}

function stepOutput(execution: Awaited<ReturnType<typeof runWorkflow>>, nodeType: string) {
  const step = execution.steps.find((entry) => entry.nodeType === nodeType);
  if (!step) throw new Error(`Missing step for ${nodeType}`);
  return step;
}

function runIntegrationNode(type: string, config: Record<string, unknown>, fetchImpl: typeof fetch) {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ name: 'Ada' }) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow('Integration test', [trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData: { name: 'Ada' } });
}

describe('learning integrations', () => {
  it('Canvas LMS lists courses, assignments, and modules with a bearer token', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/assignments')) return jsonResponse([{ id: 11, name: 'Essay 1' }]);
      if (call.url.includes('/modules')) return jsonResponse([{ id: 21, name: 'Week 1' }]);
      return jsonResponse([{ id: 1, name: 'Automation 101' }, { id: 2, name: 'Data 201' }]);
    });
    const base = { canvasUrl: 'https://canvas.school.edu', token: 'canvas-token', perPage: 5 };

    const courses = await runIntegrationNode('app.canvas-lms', { ...base, operation: 'listCourses' }, fetchImpl);
    expect(courses.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://canvas.school.edu/api/v1/courses');
    expect(url.searchParams.get('per_page')).toBe('5');
    expect(calls[0].headers.authorization).toBe('Bearer canvas-token');
    expect(stepOutput(courses, 'app.canvas-lms').output.main?.map((item) => item.json.name)).toEqual([
      'Automation 101',
      'Data 201',
    ]);

    const assignments = await runIntegrationNode(
      'app.canvas-lms',
      { ...base, operation: 'listAssignments', courseId: '1' },
      fetchImpl,
    );
    expect(assignments.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/api/v1/courses/1/assignments');
    expect(stepOutput(assignments, 'app.canvas-lms').output.main?.[0].json.name).toBe('Essay 1');

    const modules = await runIntegrationNode(
      'app.canvas-lms',
      { ...base, operation: 'listModules', courseId: '1' },
      fetchImpl,
    );
    expect(modules.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/api/v1/courses/1/modules');
    expect(stepOutput(modules, 'app.canvas-lms').output.main?.[0].json.name).toBe('Week 1');
  });

  it('Google Classroom lists courses, students, and coursework', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/students')) return jsonResponse({ students: [{ userId: 'u1', profile: { name: { fullName: 'Ada' } } }] });
      if (call.url.includes('/courseWork')) return jsonResponse({ courseWork: [{ id: 'cw1', title: 'Lab 1' }] });
      return jsonResponse({ courses: [{ id: 'c1', name: 'Biology' }, { id: 'c2', name: 'History' }] });
    });
    const base = { token: 'google-token', operation: 'listCourses', pageSize: 10 };

    const courses = await runIntegrationNode('app.google-classroom', base, fetchImpl);
    expect(courses.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://classroom.googleapis.com/v1/courses');
    expect(url.searchParams.get('pageSize')).toBe('10');
    expect(url.searchParams.get('courseStates')).toBe('ACTIVE');
    expect(calls[0].headers.authorization).toBe('Bearer google-token');
    expect(stepOutput(courses, 'app.google-classroom').output.main?.map((item) => item.json.name)).toEqual([
      'Biology',
      'History',
    ]);

    const students = await runIntegrationNode(
      'app.google-classroom',
      { ...base, operation: 'listStudents', courseId: 'c1' },
      fetchImpl,
    );
    expect(students.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/v1/courses/c1/students');
    expect(stepOutput(students, 'app.google-classroom').output.main?.[0].json.userId).toBe('u1');

    const work = await runIntegrationNode(
      'app.google-classroom',
      { ...base, operation: 'listCoursework', courseId: 'c1' },
      fetchImpl,
    );
    expect(work.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/v1/courses/c1/courseWork');
    expect(stepOutput(work, 'app.google-classroom').output.main?.[0].json.title).toBe('Lab 1');
  });

  it('Moodle calls REST web service functions with the token query parameter', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('core_course_get_courses')) return jsonResponse([{ id: 1, fullname: 'Intro' }]);
      if (call.url.includes('core_enrol_get_enrolled_users')) return jsonResponse([{ id: 7, fullname: 'Ada Lovelace' }]);
      return jsonResponse({ sitename: 'School Moodle', release: '4.3' });
    });
    const base = { moodleUrl: 'https://moodle.school.edu', token: 'moodle-token' };

    const courses = await runIntegrationNode('app.moodle', { ...base, operation: 'listCourses' }, fetchImpl);
    expect(courses.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://moodle.school.edu/webservice/rest/server.php');
    expect(url.searchParams.get('wstoken')).toBe('moodle-token');
    expect(url.searchParams.get('wsfunction')).toBe('core_course_get_courses');
    expect(url.searchParams.get('moodlewsrestformat')).toBe('json');
    expect(stepOutput(courses, 'app.moodle').output.main?.[0].json.fullname).toBe('Intro');

    const site = await runIntegrationNode('app.moodle', { ...base, operation: 'siteInfo' }, fetchImpl);
    expect(site.status).toBe('success');
    expect(new URL(calls[1].url).searchParams.get('wsfunction')).toBe('core_webservice_get_site_info');
    expect(stepOutput(site, 'app.moodle').output.main?.[0].json.sitename).toBe('School Moodle');

    const users = await runIntegrationNode('app.moodle', { ...base, operation: 'enrolledUsers', courseId: '5' }, fetchImpl);
    expect(users.status).toBe('success');
    const usersUrl = new URL(calls[2].url);
    expect(usersUrl.searchParams.get('wsfunction')).toBe('core_enrol_get_enrolled_users');
    expect(usersUrl.searchParams.get('courseid')).toBe('5');
    expect(stepOutput(users, 'app.moodle').output.main?.[0].json.fullname).toBe('Ada Lovelace');
  });

  it('Open Trivia DB fetches questions, categories, and a session token', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('api_category.php')) return jsonResponse({ trivia_categories: [{ id: 9, name: 'General Knowledge' }] });
      if (call.url.includes('api_token.php')) return jsonResponse({ response_code: 0, token: 'tok-1' });
      return jsonResponse({ response_code: 0, results: [{ question: 'Q1?', correct_answer: 'A' }, { question: 'Q2?', correct_answer: 'B' }] });
    });

    const questions = await runIntegrationNode(
      'app.open-trivia-db',
      { operation: 'getQuestions', amount: 2, difficulty: 'medium', type: 'boolean' },
      fetchImpl,
    );
    expect(questions.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://opentdb.com/api.php');
    expect(url.searchParams.get('amount')).toBe('2');
    expect(url.searchParams.get('difficulty')).toBe('medium');
    expect(url.searchParams.get('type')).toBe('boolean');
    expect(stepOutput(questions, 'app.open-trivia-db').output.main?.map((item) => item.json.question)).toEqual([
      'Q1?',
      'Q2?',
    ]);

    const cats = await runIntegrationNode('app.open-trivia-db', { operation: 'listCategories' }, fetchImpl);
    expect(cats.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/api_category.php');
    expect(stepOutput(cats, 'app.open-trivia-db').output.main?.[0].json.name).toBe('General Knowledge');

    const token = await runIntegrationNode('app.open-trivia-db', { operation: 'requestToken' }, fetchImpl);
    expect(token.status).toBe('success');
    expect(new URL(calls[2].url).searchParams.get('command')).toBe('request');
    expect(stepOutput(token, 'app.open-trivia-db').output.main?.[0].json.token).toBe('tok-1');
  });

  it('Dictionary API looks up a word by language and path encoding', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse([{ word: 'hello', phonetic: '/həˈləʊ/', meanings: [{ partOfSpeech: 'noun' }] }]),
    );
    const result = await runIntegrationNode(
      'app.dictionary-api',
      { operation: 'getWord', language: 'en', word: 'hello world' },
      fetchImpl,
    );
    expect(result.status).toBe('success');
    expect(calls[0].url).toBe('https://api.dictionaryapi.dev/api/v2/entries/en/hello%20world');
    expect(calls[0].method).toBe('GET');
    expect(stepOutput(result, 'app.dictionary-api').output.main?.[0].json.word).toBe('hello');
  });

  it('Quotable returns a random quote, a list, and quotes by tag', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/random')) return jsonResponse({ content: 'Simplicity is key.', author: 'Ada' });
      return jsonResponse({ results: [{ content: 'Quote one' }, { content: 'Quote two' }] });
    });

    const random = await runIntegrationNode(
      'app.quotable',
      { operation: 'random', tags: 'technology', author: 'Ada' },
      fetchImpl,
    );
    expect(random.status).toBe('success');
    const randomUrl = new URL(calls[0].url);
    expect(randomUrl.origin + randomUrl.pathname).toBe('https://api.quotable.io/random');
    expect(randomUrl.searchParams.get('tags')).toBe('technology');
    expect(randomUrl.searchParams.get('author')).toBe('Ada');
    expect(stepOutput(random, 'app.quotable').output.main?.[0].json.content).toBe('Simplicity is key.');

    const list = await runIntegrationNode('app.quotable', { operation: 'listQuotes', limit: 2 }, fetchImpl);
    expect(list.status).toBe('success');
    expect(new URL(calls[1].url).searchParams.get('limit')).toBe('2');
    expect(stepOutput(list, 'app.quotable').output.main?.map((item) => item.json.content)).toEqual([
      'Quote one',
      'Quote two',
    ]);

    const tagged = await runIntegrationNode('app.quotable', { operation: 'quotesByTag', tags: 'life', limit: 5 }, fetchImpl);
    expect(tagged.status).toBe('success');
    const tagUrl = new URL(calls[2].url);
    expect(tagUrl.searchParams.get('tags')).toBe('life');
    expect(tagUrl.searchParams.get('limit')).toBe('5');
    expect(stepOutput(tagged, 'app.quotable').output.main).toHaveLength(2);
  });

  it('ZenQuotes and PoetryDB return quotes and poems without a key', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('zenquotes')) return jsonResponse([{ q: 'Keep going.', a: 'Someone' }]);
      if (call.url.includes('/author/')) return jsonResponse([{ title: 'Hope is the thing with feathers', author: 'Emily Dickinson', lines: ['Hope is the thing with feathers'] }]);
      if (call.url.includes('/title/')) return jsonResponse([{ title: 'Hope is the thing with feathers', author: 'Emily Dickinson' }]);
      return jsonResponse([{ title: 'Random Poem', author: 'Anon' }]);
    });

    const today = await runIntegrationNode('app.zenquotes', { operation: 'today' }, fetchImpl);
    expect(today.status).toBe('success');
    expect(calls[0].url).toBe('https://zenquotes.io/api/today');
    expect(stepOutput(today, 'app.zenquotes').output.main?.[0].json.q).toBe('Keep going.');

    const random = await runIntegrationNode('app.zenquotes', { operation: 'random' }, fetchImpl);
    expect(random.status).toBe('success');
    expect(new URL(calls[1].url).pathname).toBe('/api/random');

    const list = await runIntegrationNode('app.zenquotes', { operation: 'quotes' }, fetchImpl);
    expect(list.status).toBe('success');
    expect(new URL(calls[2].url).pathname).toBe('/api/quotes');

    const randomPoem = await runIntegrationNode('app.poetrydb', { operation: 'random' }, fetchImpl);
    expect(randomPoem.status).toBe('success');
    expect(calls[3].url).toBe('https://poetrydb.org/random');
    expect(stepOutput(randomPoem, 'app.poetrydb').output.main?.[0].json.title).toBe('Random Poem');

    const byAuthor = await runIntegrationNode(
      'app.poetrydb',
      { operation: 'byAuthor', author: 'Emily Dickinson' },
      fetchImpl,
    );
    expect(byAuthor.status).toBe('success');
    expect(calls[4].url).toBe('https://poetrydb.org/author/Emily%20Dickinson');
    expect(stepOutput(byAuthor, 'app.poetrydb').output.main?.[0].json.title).toBe(
      'Hope is the thing with feathers',
    );

    const byTitle = await runIntegrationNode(
      'app.poetrydb',
      { operation: 'byTitle', title: 'Hope is the thing with feathers' },
      fetchImpl,
    );
    expect(byTitle.status).toBe('success');
    expect(new URL(calls[5].url).pathname).toContain('/title/Hope%20is%20the%20thing%20with%20feathers');
    expect(stepOutput(byTitle, 'app.poetrydb').output.main?.[0].json.author).toBe('Emily Dickinson');
  });
});
