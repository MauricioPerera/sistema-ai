import { TaskValidator } from '../../src/task-validator';
import {
  Task,
  TaskResult,
  TaskState,
  DesignDocument,
  DocumentType,
} from '../../src/types';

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

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'TASK-1',
    title: 'Test',
    description: 'Test task',
    state: TaskState.COMPLETED,
    priority: 1,
    dependencies: [],
    implementsRequirements: ['REQ-1'],
    implementsDesignElements: ['COMP-1'],
    acceptanceCriteria: ['Code is generated'],
    ...overrides,
  };
}

describe('TaskValidator', () => {
  let validator: TaskValidator;

  beforeEach(() => {
    validator = new TaskValidator();
  });

  test('validates a successful task with code', async () => {
    const task = makeTask();
    const result: TaskResult = {
      taskId: 'TASK-1',
      success: true,
      code: 'console.log("hello")',
      executionTime: 100,
    };
    const validation = await validator.validate(task, result, DESIGN);
    expect(validation.valid).toBe(true);
  });

  test('rejects a failed task execution', async () => {
    const task = makeTask();
    const result: TaskResult = {
      taskId: 'TASK-1',
      success: false,
      error: new Error('Execution failed'),
      executionTime: 100,
    };
    const validation = await validator.validate(task, result, DESIGN);
    expect(validation.valid).toBe(false);
    expect(validation.errors[0].code).toBe('TASK_EXEC_FAILED');
  });

  test('rejects task with no output', async () => {
    const task = makeTask();
    const result: TaskResult = {
      taskId: 'TASK-1',
      success: true,
      executionTime: 100,
    };
    const validation = await validator.validate(task, result, DESIGN);
    expect(validation.valid).toBe(false);
    expect(validation.errors[0].code).toBe('TASK_NO_OUTPUT');
  });

  test('warns about invalid design references', async () => {
    const task = makeTask({ implementsDesignElements: ['COMP-999'] });
    const result: TaskResult = {
      taskId: 'TASK-1',
      success: true,
      code: 'code',
      executionTime: 100,
    };
    const validation = await validator.validate(task, result, DESIGN);
    expect(validation.warnings.some((w) => w.code === 'TASK_INVALID_DESIGN_REF')).toBe(true);
  });

  test('checkAcceptanceCriteria returns true when code exists', () => {
    const task = makeTask();
    const result: TaskResult = { taskId: 'TASK-1', success: true, code: 'code', executionTime: 0 };
    expect(validator.checkAcceptanceCriteria(task, result)).toBe(true);
  });

  test('checkAcceptanceCriteria returns false with no output', () => {
    const task = makeTask();
    const result: TaskResult = { taskId: 'TASK-1', success: true, executionTime: 0 };
    expect(validator.checkAcceptanceCriteria(task, result)).toBe(false);
  });

  test('runTests returns empty result when no command', async () => {
    const result = await validator.runTests();
    expect(result.passed).toBe(true);
    expect(result.totalTests).toBe(0);
  });
});
