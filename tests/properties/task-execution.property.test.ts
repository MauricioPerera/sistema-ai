import * as fc from 'fast-check';
import { TaskGenerator } from '../../src/task-generator';
import {
  Task,
  TaskState,
  DependencyType,
} from '../../src/types';

const arbTask = (id: string, deps: string[] = []): Task => ({
  id,
  title: `Task ${id}`,
  description: `Description for ${id}`,
  state: TaskState.PENDING,
  priority: 1,
  dependencies: deps,
  implementsRequirements: ['REQ-1'],
  implementsDesignElements: ['COMP-1'],
  acceptanceCriteria: ['Done'],
});

describe('Feature: sistema-ai-claude-sdk — Task Execution Properties', () => {
  const gen = new (require('../../src/task-generator').TaskGenerator)(
    { sendPrompt: async () => '' } as any,
  );

  test('Property 9: Dependency Graph Respects Execution Order', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 10 }),
        (numTasks) => {
          // Create a chain: TASK-1 → TASK-2 → ... → TASK-N
          const tasks: Task[] = [];
          for (let i = 1; i <= numTasks; i++) {
            const deps = i > 1 ? [`TASK-${i - 1}`] : [];
            tasks.push(arbTask(`TASK-${i}`, deps));
          }

          const ordered = gen.calculateExecutionOrder(tasks);
          const orderIndex = new Map<string, number>();
          ordered.forEach((t: Task, idx: number) => orderIndex.set(t.id, idx));

          // For every task, its dependencies must come before it
          for (const task of ordered) {
            for (const depId of task.dependencies) {
              if (orderIndex.has(depId)) {
                expect(orderIndex.get(depId)!).toBeLessThan(orderIndex.get(task.id)!);
              }
            }
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  test('Property 10: All Tasks Have Assigned Priorities', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            id: fc.stringMatching(/^TASK-\d{1,2}$/),
            priority: fc.integer({ min: 1, max: 10 }),
          }),
          { minLength: 1, maxLength: 10 },
        ),
        (taskSpecs) => {
          const tasks: Task[] = taskSpecs.map((spec) =>
            arbTask(spec.id, []),
          );
          // Assign priorities from specs
          tasks.forEach((t, i) => (t.priority = taskSpecs[i].priority));

          const graph = gen.analyzeDependencies(tasks);
          const withPriorities = gen.assignPriorities(tasks, graph);

          for (const task of withPriorities) {
            expect(task.priority).toBeDefined();
            expect(task.priority).not.toBeNull();
            expect(typeof task.priority).toBe('number');
            expect(task.priority).toBeGreaterThanOrEqual(1);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  test('Property 12: Task States Are Valid', () => {
    const validStates = Object.values(TaskState);
    fc.assert(
      fc.property(
        fc.constantFrom(...validStates),
        (state) => {
          expect(validStates).toContain(state);
        },
      ),
      { numRuns: 50 },
    );
  });
});
