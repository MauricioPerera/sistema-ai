import * as fc from 'fast-check';
import * as fs from 'fs/promises';
import * as path from 'path';
import { StateManager } from '../../src/state-manager';
import {
  DocumentType,
  DependencyType,
  EARSPattern,
  RequirementsDocument,
  TaskDocument,
  TaskState,
  Phase,
  SystemState,
} from '../../src/types';

const TEST_DIR = path.join(__dirname, '..', '.tmp-prop-persist');

// ── Arbitraries ─────────────────────────────────────────────

const arbRequirementsDoc = (): fc.Arbitrary<RequirementsDocument> =>
  fc.record({
    id: fc.uuid(),
    type: fc.constant(DocumentType.REQUIREMENTS as const),
    version: fc.nat({ max: 1000 }),
    createdAt: fc.date().map((d) => d.toISOString()),
    updatedAt: fc.date().map((d) => d.toISOString()),
    approved: fc.boolean(),
    content: fc.string({ minLength: 1, maxLength: 200 }),
    requirements: fc.array(
      fc.record({
        id: fc.stringMatching(/^REQ-\d{1,3}$/),
        title: fc.string({ minLength: 1, maxLength: 50 }),
        userStory: fc.string({ minLength: 1, maxLength: 100 }),
        acceptanceCriteria: fc.array(
          fc.record({
            id: fc.stringMatching(/^REQ-\d{1,3}\.\d{1,2}$/),
            description: fc.string({ minLength: 1, maxLength: 80 }),
            earsPattern: fc.constantFrom(...Object.values(EARSPattern)),
          }),
          { minLength: 1, maxLength: 3 },
        ),
      }),
      { minLength: 1, maxLength: 5 },
    ),
  });

const arbTaskState = (): fc.Arbitrary<TaskState> =>
  fc.constantFrom(...Object.values(TaskState));

const arbTaskDoc = (): fc.Arbitrary<TaskDocument> =>
  fc.record({
    id: fc.uuid(),
    type: fc.constant(DocumentType.TASKS as const),
    version: fc.nat({ max: 1000 }),
    createdAt: fc.date().map((d) => d.toISOString()),
    updatedAt: fc.date().map((d) => d.toISOString()),
    approved: fc.boolean(),
    content: fc.string({ minLength: 1, maxLength: 200 }),
    tasks: fc.array(
      fc.record({
        id: fc.stringMatching(/^TASK-\d{1,3}$/),
        title: fc.string({ minLength: 1, maxLength: 50 }),
        description: fc.string({ minLength: 1, maxLength: 100 }),
        state: arbTaskState(),
        priority: fc.integer({ min: 1, max: 100 }),
        dependencies: fc.array(fc.stringMatching(/^TASK-\d{1,3}$/), { maxLength: 3 }),
        implementsRequirements: fc.array(fc.stringMatching(/^REQ-\d{1,3}$/), { minLength: 1, maxLength: 3 }),
        implementsDesignElements: fc.array(fc.stringMatching(/^COMP-\d{1,3}$/), { minLength: 1, maxLength: 3 }),
        acceptanceCriteria: fc.array(fc.string({ minLength: 1, maxLength: 50 }), { minLength: 1, maxLength: 3 }),
      }),
      { minLength: 1, maxLength: 5 },
    ),
    dependencyGraph: fc.record({
      nodes: fc.array(fc.stringMatching(/^TASK-\d{1,3}$/), { minLength: 1, maxLength: 5 }),
      edges: fc.array(
        fc.record({
          from: fc.stringMatching(/^TASK-\d{1,3}$/),
          to: fc.stringMatching(/^TASK-\d{1,3}$/),
          type: fc.constantFrom(...Object.values(DependencyType)),
        }),
        { maxLength: 5 },
      ),
    }),
  });

// ── Property Tests ──────────────────────────────────────────

describe('Feature: sistema-ai-claude-sdk — Persistence Properties', () => {
  let counter = 0;

  function freshDir(): string {
    return path.join(TEST_DIR, `run-${counter++}-${Date.now()}`);
  }

  afterAll(async () => {
    await fs.rm(TEST_DIR, { recursive: true, force: true });
  });

  test('Property 17: Document Persistence Round-Trip', async () => {
    await fc.assert(
      fc.asyncProperty(arbRequirementsDoc(), async (doc) => {
        const dir = freshDir();
        const sm = new StateManager(dir);
        await sm.saveDocument(doc);
        const loaded = await sm.loadDocument<RequirementsDocument>(DocumentType.REQUIREMENTS);
        expect(loaded).not.toBeNull();
        expect(loaded!.id).toBe(doc.id);
        expect(loaded!.type).toBe(doc.type);
        expect(loaded!.content).toBe(doc.content);
        expect(loaded!.version).toBe(doc.version);
        expect(loaded!.approved).toBe(doc.approved);
        expect(loaded!.requirements.length).toBe(doc.requirements.length);
        await fs.rm(dir, { recursive: true, force: true });
      }),
      { numRuns: 50 },
    );
  }, 30000);

  test('Property 18: Task State Persistence', async () => {
    await fc.assert(
      fc.asyncProperty(arbTaskDoc(), arbTaskState(), async (doc, newState) => {
        const dir = freshDir();
        const sm = new StateManager(dir);
        // Ensure at least one task
        if (doc.tasks.length === 0) return;
        const targetId = doc.tasks[0].id;
        await sm.saveDocument(doc);
        await sm.updateTaskState(targetId, newState);
        const loaded = await sm.loadDocument<TaskDocument>(DocumentType.TASKS);
        expect(loaded).not.toBeNull();
        const task = loaded!.tasks.find((t) => t.id === targetId);
        expect(task).toBeDefined();
        expect(task!.state).toBe(newState);
        await fs.rm(dir, { recursive: true, force: true });
      }),
      { numRuns: 30 },
    );
  }, 30000);

  test('Property 20: Version Restoration Round-Trip', async () => {
    await fc.assert(
      fc.asyncProperty(arbRequirementsDoc(), async (doc) => {
        const dir = freshDir();
        const sm = new StateManager(dir);
        const v1 = { ...doc, version: 1, content: 'version-one-content' };
        await sm.saveVersion(v1);
        const v2 = { ...doc, version: 2, content: 'version-two-content' };
        await sm.saveVersion(v2);

        const restored = await sm.restoreVersion(DocumentType.REQUIREMENTS, 1);
        expect(restored).not.toBeNull();
        expect(restored!.content).toBe('version-one-content');
        expect(restored!.version).toBe(1);
        await fs.rm(dir, { recursive: true, force: true });
      }),
      { numRuns: 50 },
    );
  }, 30000);
});
