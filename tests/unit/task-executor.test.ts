import { TaskExecutor } from '../../src/task-executor';
import { TaskValidator } from '../../src/task-validator';
import { StateManager } from '../../src/state-manager';
import { ClaudeSDKClient } from '../../src/claude-sdk-client';
import {
  Task,
  TaskState,
  DesignDocument,
  TaskDocument,
  DocumentType,
} from '../../src/types';
import * as fs from 'fs/promises';
import * as path from 'path';

const TEST_DIR = path.join(__dirname, '..', '.tmp-executor-test');

const DESIGN: DesignDocument = {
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
    { id: 'COMP-1', name: 'C1', description: '', interfaces: [], implementsRequirements: ['REQ-1'] },
  ],
  dataModels: [],
  requirementLinks: [],
};

function makeTasks(): Task[] {
  return [
    {
      id: 'TASK-1',
      title: 'First',
      description: 'First task',
      state: TaskState.PENDING,
      priority: 1,
      dependencies: [],
      implementsRequirements: ['REQ-1'],
      implementsDesignElements: ['COMP-1'],
      acceptanceCriteria: ['Done'],
    },
    {
      id: 'TASK-2',
      title: 'Second',
      description: 'Second task',
      state: TaskState.PENDING,
      priority: 2,
      dependencies: ['TASK-1'],
      implementsRequirements: ['REQ-1'],
      implementsDesignElements: ['COMP-1'],
      acceptanceCriteria: ['Done'],
    },
  ];
}

function mockClient(response = 'generated code'): ClaudeSDKClient {
  return {
    sendPrompt: jest.fn().mockResolvedValue(response),
    generateCode: jest.fn().mockResolvedValue(response),
  } as unknown as ClaudeSDKClient;
}

describe('TaskExecutor', () => {
  let stateManager: StateManager;

  beforeEach(async () => {
    stateManager = new StateManager(TEST_DIR);
  });

  afterEach(async () => {
    await fs.rm(TEST_DIR, { recursive: true, force: true });
  });

  test('canExecute returns true when dependencies are met', () => {
    const executor = new TaskExecutor(mockClient(), new TaskValidator(), stateManager);
    const task = makeTasks()[0]; // no dependencies
    expect(executor.canExecute(task, new Set())).toBe(true);
  });

  test('canExecute returns false when dependencies are not met', () => {
    const executor = new TaskExecutor(mockClient(), new TaskValidator(), stateManager);
    const task = makeTasks()[1]; // depends on TASK-1
    expect(executor.canExecute(task, new Set())).toBe(false);
    expect(executor.canExecute(task, new Set(['TASK-1']))).toBe(true);
  });

  test('canExecute returns false for completed tasks', () => {
    const executor = new TaskExecutor(mockClient(), new TaskValidator(), stateManager);
    const task = { ...makeTasks()[0], state: TaskState.COMPLETED };
    expect(executor.canExecute(task, new Set())).toBe(false);
  });

  test('executes a single task successfully', async () => {
    const executor = new TaskExecutor(mockClient(), new TaskValidator(), stateManager);
    const task = makeTasks()[0];
    const result = await executor.executeTask(task, DESIGN);

    expect(result.success).toBe(true);
    expect(result.code).toBe('generated code');
    expect(task.state).toBe(TaskState.COMPLETED);
  });

  test('marks task as failed on error', async () => {
    const failClient = {
      generateCode: jest.fn().mockRejectedValue(new Error('API failure')),
    } as unknown as ClaudeSDKClient;

    const executor = new TaskExecutor(failClient, new TaskValidator(), stateManager);
    const task = makeTasks()[0];
    const result = await executor.executeTask(task, DESIGN);

    expect(result.success).toBe(false);
    expect(task.state).toBe(TaskState.FAILED);
  });

  test('executeAll runs tasks sequentially respecting dependencies', async () => {
    const executionOrder: string[] = [];
    const client = {
      generateCode: jest.fn().mockImplementation(async () => {
        return 'code';
      }),
    } as unknown as ClaudeSDKClient;

    const executor = new TaskExecutor(client, new TaskValidator(), stateManager, {
      onTaskStart: (t) => executionOrder.push(t.id),
    });

    // Need to save a task doc for state updates
    const tasks = makeTasks();
    await stateManager.saveDocument({
      id: 'td',
      type: DocumentType.TASKS,
      version: 1,
      createdAt: '',
      updatedAt: '',
      approved: true,
      content: '',
      tasks,
      dependencyGraph: { nodes: ['TASK-1', 'TASK-2'], edges: [] },
    } as TaskDocument);

    const result = await executor.executeAll(tasks, DESIGN);

    expect(executionOrder[0]).toBe('TASK-1');
    expect(executionOrder[1]).toBe('TASK-2');
    expect(result.completedTasks).toBe(2);
    expect(result.overallSuccess).toBe(true);
  });

  test('blocks tasks when dependencies fail', async () => {
    const failOnFirst = {
      generateCode: jest.fn()
        .mockRejectedValueOnce(new Error('fail'))
        .mockResolvedValue('code'),
    } as unknown as ClaudeSDKClient;

    const executor = new TaskExecutor(failOnFirst, new TaskValidator(), stateManager);
    const tasks = makeTasks();

    await stateManager.saveDocument({
      id: 'td',
      type: DocumentType.TASKS,
      version: 1,
      createdAt: '',
      updatedAt: '',
      approved: true,
      content: '',
      tasks,
      dependencyGraph: { nodes: ['TASK-1', 'TASK-2'], edges: [] },
    } as TaskDocument);

    const result = await executor.executeAll(tasks, DESIGN);

    expect(result.failedTasks).toBe(1);
    expect(tasks[1].state).toBe(TaskState.BLOCKED);
  });

  // Property 11: only one task IN_PROGRESS at a time
  test('ensures sequential execution (only one IN_PROGRESS at a time)', async () => {
    let inProgressCount = 0;
    let maxInProgress = 0;

    const client = {
      generateCode: jest.fn().mockImplementation(async () => {
        // Simulated delay
        await new Promise((r) => setTimeout(r, 10));
        return 'code';
      }),
    } as unknown as ClaudeSDKClient;

    const executor = new TaskExecutor(client, new TaskValidator(), stateManager, {
      onTaskStart: () => {
        inProgressCount++;
        maxInProgress = Math.max(maxInProgress, inProgressCount);
      },
      onTaskComplete: () => {
        inProgressCount--;
      },
      onTaskFailed: () => {
        inProgressCount--;
      },
    });

    const tasks: Task[] = [
      { ...makeTasks()[0], id: 'T-1', dependencies: [] },
      { ...makeTasks()[0], id: 'T-2', dependencies: [] },
      { ...makeTasks()[0], id: 'T-3', dependencies: [] },
    ];

    await stateManager.saveDocument({
      id: 'td',
      type: DocumentType.TASKS,
      version: 1,
      createdAt: '',
      updatedAt: '',
      approved: true,
      content: '',
      tasks,
      dependencyGraph: { nodes: ['T-1', 'T-2', 'T-3'], edges: [] },
    } as TaskDocument);

    await executor.executeAll(tasks, DESIGN);
    expect(maxInProgress).toBe(1);
  });
});
