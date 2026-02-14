import * as fs from 'fs/promises';
import * as path from 'path';
import { StateManager } from '../../src/state-manager';
import {
  DocumentType,
  Phase,
  TaskState,
  RequirementsDocument,
  TaskDocument,
  EARSPattern,
  DependencyType,
} from '../../src/types';

const TEST_DIR = path.join(__dirname, '..', '.tmp-state-test');

function makeReqDoc(overrides: Partial<RequirementsDocument> = {}): RequirementsDocument {
  return {
    id: 'req-1',
    type: DocumentType.REQUIREMENTS,
    version: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    approved: false,
    content: 'Test requirements',
    requirements: [
      {
        id: 'REQ-1',
        title: 'Test requirement',
        userStory: 'As a user I want to test',
        acceptanceCriteria: [
          { id: 'REQ-1.1', description: 'Criterion 1', earsPattern: EARSPattern.EVENT_DRIVEN },
        ],
      },
    ],
    ...overrides,
  };
}

function makeTaskDoc(overrides: Partial<TaskDocument> = {}): TaskDocument {
  return {
    id: 'task-doc-1',
    type: DocumentType.TASKS,
    version: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    approved: false,
    content: 'Test tasks',
    tasks: [
      {
        id: 'TASK-1',
        title: 'Task 1',
        description: 'First task',
        state: TaskState.PENDING,
        priority: 1,
        dependencies: [],
        implementsRequirements: ['REQ-1'],
        implementsDesignElements: ['COMP-1'],
        acceptanceCriteria: ['Criterion 1'],
      },
    ],
    dependencyGraph: { nodes: ['TASK-1'], edges: [] },
    ...overrides,
  };
}

describe('StateManager', () => {
  let sm: StateManager;

  beforeEach(async () => {
    sm = new StateManager(TEST_DIR);
  });

  afterEach(async () => {
    await fs.rm(TEST_DIR, { recursive: true, force: true });
  });

  // ── saveDocument / loadDocument ───────────────────────────

  test('saves and loads a requirements document', async () => {
    const doc = makeReqDoc();
    await sm.saveDocument(doc);
    const loaded = await sm.loadDocument<RequirementsDocument>(DocumentType.REQUIREMENTS);
    expect(loaded).not.toBeNull();
    expect(loaded!.id).toBe(doc.id);
    expect(loaded!.requirements).toHaveLength(1);
  });

  test('returns null when loading a non-existent document', async () => {
    const loaded = await sm.loadDocument(DocumentType.DESIGN);
    expect(loaded).toBeNull();
  });

  // ── updateTaskState ───────────────────────────────────────

  test('updates task state in persisted document', async () => {
    const doc = makeTaskDoc();
    await sm.saveDocument(doc);
    await sm.updateTaskState('TASK-1', TaskState.IN_PROGRESS);

    const loaded = await sm.loadDocument<TaskDocument>(DocumentType.TASKS);
    expect(loaded!.tasks[0].state).toBe(TaskState.IN_PROGRESS);
  });

  test('throws when updating task in non-existent document', async () => {
    await expect(sm.updateTaskState('TASK-99', TaskState.COMPLETED)).rejects.toThrow(
      'No task document found',
    );
  });

  test('throws when updating non-existent task id', async () => {
    await sm.saveDocument(makeTaskDoc());
    await expect(sm.updateTaskState('TASK-99', TaskState.COMPLETED)).rejects.toThrow(
      'Task TASK-99 not found',
    );
  });

  // ── loadState / saveState ─────────────────────────────────

  test('returns initial state when no state file exists', async () => {
    const state = await sm.loadState();
    expect(state.currentPhase).toBe(Phase.REQUIREMENTS);
    expect(state.documents).toEqual({});
  });

  test('saves and loads system state', async () => {
    const state = {
      currentPhase: Phase.DESIGN,
      documents: {},
      traceability: {
        requirementToDesign: { 'REQ-1': ['COMP-1'] },
        designToTask: {},
        requirementToTask: {},
      },
    };
    await sm.saveState(state);
    const loaded = await sm.loadState();
    expect(loaded.currentPhase).toBe(Phase.DESIGN);
    expect(loaded.traceability.requirementToDesign['REQ-1']).toEqual(['COMP-1']);
  });

  // ── Version history ───────────────────────────────────────

  test('saves and restores document versions', async () => {
    const v1 = makeReqDoc({ version: 1, content: 'Version 1' });
    await sm.saveVersion(v1);

    const v2 = makeReqDoc({ version: 2, content: 'Version 2' });
    await sm.saveVersion(v2);

    const restored = await sm.restoreVersion(DocumentType.REQUIREMENTS, 1);
    expect(restored).not.toBeNull();
    expect(restored!.content).toBe('Version 1');
  });

  test('returns null when restoring non-existent version', async () => {
    const restored = await sm.restoreVersion(DocumentType.REQUIREMENTS, 99);
    expect(restored).toBeNull();
  });

  test('lists available versions', async () => {
    const v1 = makeReqDoc({ version: 1 });
    const v2 = makeReqDoc({ version: 2 });
    const v3 = makeReqDoc({ version: 3 });
    await sm.saveVersion(v1);
    await sm.saveVersion(v2);
    await sm.saveVersion(v3);

    const versions = await sm.listVersions(DocumentType.REQUIREMENTS);
    expect(versions).toEqual([1, 2, 3]);
  });

  test('returns empty list when no versions exist', async () => {
    const versions = await sm.listVersions(DocumentType.DESIGN);
    expect(versions).toEqual([]);
  });
});
