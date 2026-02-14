import { TaskGenerator } from '../../src/task-generator';
import { ClaudeSDKClient } from '../../src/claude-sdk-client';
import {
  DesignDocument,
  DocumentType,
  Task,
  TaskState,
  DependencyType,
} from '../../src/types';

function mockClient(response: string): ClaudeSDKClient {
  return { sendPrompt: jest.fn().mockResolvedValue(response) } as unknown as ClaudeSDKClient;
}

const VALID_TASKS_RESPONSE = JSON.stringify({
  tasks: [
    {
      id: 'TASK-1',
      title: 'Setup database',
      description: 'Create database schema',
      priority: 1,
      dependencies: [],
      implementsRequirements: ['REQ-1'],
      implementsDesignElements: ['COMP-1'],
      acceptanceCriteria: ['Schema created'],
    },
    {
      id: 'TASK-2',
      title: 'Implement API',
      description: 'Create REST endpoints',
      priority: 2,
      dependencies: ['TASK-1'],
      implementsRequirements: ['REQ-1'],
      implementsDesignElements: ['COMP-2'],
      acceptanceCriteria: ['Endpoints respond correctly'],
    },
  ],
});

const APPROVED_DESIGN: DesignDocument = {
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
    { id: 'COMP-1', name: 'DB', description: '', interfaces: [], implementsRequirements: ['REQ-1'] },
    { id: 'COMP-2', name: 'API', description: '', interfaces: [], implementsRequirements: ['REQ-1'] },
  ],
  dataModels: [],
  requirementLinks: [],
};

describe('TaskGenerator', () => {
  test('generates tasks from approved design', async () => {
    const gen = new TaskGenerator(mockClient(VALID_TASKS_RESPONSE));
    const doc = await gen.generate(APPROVED_DESIGN);

    expect(doc.type).toBe(DocumentType.TASKS);
    expect(doc.tasks.length).toBeGreaterThanOrEqual(2);
    expect(doc.tasks.every((t) => t.state === TaskState.PENDING || t.state === TaskState.BLOCKED)).toBe(true);
  });

  test('throws if design is not approved', async () => {
    const gen = new TaskGenerator(mockClient(VALID_TASKS_RESPONSE));
    const unapproved = { ...APPROVED_DESIGN, approved: false };
    await expect(gen.generate(unapproved)).rejects.toThrow('not approved');
  });

  test('builds dependency graph', () => {
    const gen = new TaskGenerator(mockClient(''));
    const tasks: Task[] = [
      {
        id: 'TASK-1', title: '', description: '', state: TaskState.PENDING,
        priority: 1, dependencies: [], implementsRequirements: [], implementsDesignElements: [], acceptanceCriteria: [],
      },
      {
        id: 'TASK-2', title: '', description: '', state: TaskState.PENDING,
        priority: 2, dependencies: ['TASK-1'], implementsRequirements: [], implementsDesignElements: [], acceptanceCriteria: [],
      },
    ];
    const graph = gen.analyzeDependencies(tasks);
    expect(graph.nodes).toEqual(['TASK-1', 'TASK-2']);
    expect(graph.edges).toHaveLength(1);
    expect(graph.edges[0]).toEqual({ from: 'TASK-2', to: 'TASK-1', type: DependencyType.HARD });
  });

  test('calculates execution order respecting dependencies', () => {
    const gen = new TaskGenerator(mockClient(''));
    const tasks: Task[] = [
      {
        id: 'TASK-3', title: '', description: '', state: TaskState.PENDING,
        priority: 3, dependencies: ['TASK-2'], implementsRequirements: [], implementsDesignElements: [], acceptanceCriteria: [],
      },
      {
        id: 'TASK-1', title: '', description: '', state: TaskState.PENDING,
        priority: 1, dependencies: [], implementsRequirements: [], implementsDesignElements: [], acceptanceCriteria: [],
      },
      {
        id: 'TASK-2', title: '', description: '', state: TaskState.PENDING,
        priority: 2, dependencies: ['TASK-1'], implementsRequirements: [], implementsDesignElements: [], acceptanceCriteria: [],
      },
    ];

    const ordered = gen.calculateExecutionOrder(tasks);
    const ids = ordered.map((t) => t.id);
    expect(ids.indexOf('TASK-1')).toBeLessThan(ids.indexOf('TASK-2'));
    expect(ids.indexOf('TASK-2')).toBeLessThan(ids.indexOf('TASK-3'));
  });

  test('handles cyclic dependencies by marking as blocked', () => {
    const gen = new TaskGenerator(mockClient(''));
    const tasks: Task[] = [
      {
        id: 'TASK-1', title: '', description: '', state: TaskState.PENDING,
        priority: 1, dependencies: ['TASK-2'], implementsRequirements: [], implementsDesignElements: [], acceptanceCriteria: [],
      },
      {
        id: 'TASK-2', title: '', description: '', state: TaskState.PENDING,
        priority: 2, dependencies: ['TASK-1'], implementsRequirements: [], implementsDesignElements: [], acceptanceCriteria: [],
      },
    ];

    const ordered = gen.calculateExecutionOrder(tasks);
    // Cyclic tasks should be appended as BLOCKED
    expect(ordered.some((t) => t.state === TaskState.BLOCKED)).toBe(true);
  });
});
