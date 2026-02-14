import { TraceabilityManager } from '../../src/traceability-manager';
import {
  DesignDocument,
  TaskDocument,
  DocumentType,
  TaskState,
  DependencyType,
} from '../../src/types';

describe('TraceabilityManager', () => {
  let tm: TraceabilityManager;

  beforeEach(() => {
    tm = new TraceabilityManager();
  });

  // ── Link and query ────────────────────────────────────────

  test('links requirement to design and queries forward', () => {
    tm.linkRequirementToDesign('REQ-1', 'COMP-1');
    tm.linkRequirementToDesign('REQ-1', 'COMP-2');
    expect(tm.getDesignForRequirement('REQ-1')).toEqual(['COMP-1', 'COMP-2']);
  });

  test('links design to task and queries forward', () => {
    tm.linkDesignToTask('COMP-1', 'TASK-1');
    expect(tm.getTasksForDesign('COMP-1')).toEqual(['TASK-1']);
  });

  test('returns empty array for non-existent requirement', () => {
    expect(tm.getDesignForRequirement('REQ-999')).toEqual([]);
  });

  test('returns empty array for non-existent design element', () => {
    expect(tm.getTasksForDesign('COMP-999')).toEqual([]);
  });

  // ── Transitive queries ────────────────────────────────────

  test('gets tasks for requirement transitively', () => {
    tm.linkRequirementToDesign('REQ-1', 'COMP-1');
    tm.linkDesignToTask('COMP-1', 'TASK-1');
    tm.linkDesignToTask('COMP-1', 'TASK-2');
    const tasks = tm.getTasksForRequirement('REQ-1');
    expect(tasks).toContain('TASK-1');
    expect(tasks).toContain('TASK-2');
  });

  test('combines direct and transitive task mappings', () => {
    tm.linkRequirementToTask('REQ-1', 'TASK-3');
    tm.linkRequirementToDesign('REQ-1', 'COMP-1');
    tm.linkDesignToTask('COMP-1', 'TASK-1');
    const tasks = tm.getTasksForRequirement('REQ-1');
    expect(tasks).toContain('TASK-3');
    expect(tasks).toContain('TASK-1');
  });

  // ── Reverse queries ───────────────────────────────────────

  test('reverse: gets requirements for design', () => {
    tm.linkRequirementToDesign('REQ-1', 'COMP-1');
    tm.linkRequirementToDesign('REQ-2', 'COMP-1');
    expect(tm.getRequirementsForDesign('COMP-1')).toEqual(['REQ-1', 'REQ-2']);
  });

  test('reverse: gets design elements for task', () => {
    tm.linkDesignToTask('COMP-1', 'TASK-1');
    tm.linkDesignToTask('COMP-2', 'TASK-1');
    expect(tm.getDesignForTask('TASK-1')).toEqual(['COMP-1', 'COMP-2']);
  });

  // ── Deduplication ─────────────────────────────────────────

  test('does not duplicate links', () => {
    tm.linkRequirementToDesign('REQ-1', 'COMP-1');
    tm.linkRequirementToDesign('REQ-1', 'COMP-1');
    expect(tm.getDesignForRequirement('REQ-1')).toEqual(['COMP-1']);
  });

  // ── Coverage report ───────────────────────────────────────

  test('generates coverage report', () => {
    tm.linkRequirementToDesign('REQ-1', 'COMP-1');
    tm.linkDesignToTask('COMP-1', 'TASK-1');
    // REQ-2 has no coverage
    const report = tm.generateCoverageReport(['REQ-1', 'REQ-2']);
    expect(report.totalRequirements).toBe(2);
    expect(report.coveredByDesign).toBe(1);
    expect(report.coveredByTasks).toBe(1);
    expect(report.uncoveredRequirements).toEqual(['REQ-2']);
    expect(report.details[0].fullyCovered).toBe(true);
    expect(report.details[1].fullyCovered).toBe(false);
  });

  // ── Build from documents ──────────────────────────────────

  test('builds mappings from design and task documents', () => {
    const designDoc: DesignDocument = {
      id: 'd1',
      type: DocumentType.DESIGN,
      version: 1,
      createdAt: '',
      updatedAt: '',
      approved: true,
      content: '',
      overview: '',
      architecture: '',
      components: [
        {
          id: 'COMP-1',
          name: 'C1',
          description: '',
          interfaces: [],
          implementsRequirements: ['REQ-1'],
        },
      ],
      dataModels: [],
      requirementLinks: [
        { requirementId: 'REQ-1', designElementId: 'COMP-1', elementType: 'component' },
      ],
    };

    const taskDoc: TaskDocument = {
      id: 't1',
      type: DocumentType.TASKS,
      version: 1,
      createdAt: '',
      updatedAt: '',
      approved: true,
      content: '',
      tasks: [
        {
          id: 'TASK-1',
          title: 'T1',
          description: '',
          state: TaskState.PENDING,
          priority: 1,
          dependencies: [],
          implementsRequirements: ['REQ-1'],
          implementsDesignElements: ['COMP-1'],
          acceptanceCriteria: [],
        },
      ],
      dependencyGraph: { nodes: ['TASK-1'], edges: [] },
    };

    tm.buildFromDocuments(undefined, designDoc, taskDoc);
    expect(tm.getDesignForRequirement('REQ-1')).toContain('COMP-1');
    expect(tm.getTasksForDesign('COMP-1')).toContain('TASK-1');
    expect(tm.getTasksForRequirement('REQ-1')).toContain('TASK-1');
  });
});
