import * as fc from 'fast-check';
import { TraceabilityManager } from '../../src/traceability-manager';

describe('Feature: sistema-ai-claude-sdk — Traceability Properties', () => {
  const arbId = () => fc.stringMatching(/^[A-Z]+-\d{1,3}$/);

  test('Property 8: Bidirectional Traceability Consistency', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(arbId(), arbId()), { minLength: 1, maxLength: 20 }),
        fc.array(fc.tuple(arbId(), arbId()), { minLength: 1, maxLength: 20 }),
        (reqDesignPairs, designTaskPairs) => {
          const tm = new TraceabilityManager();

          // Build forward mappings
          for (const [reqId, designId] of reqDesignPairs) {
            tm.linkRequirementToDesign(reqId, designId);
          }
          for (const [designId, taskId] of designTaskPairs) {
            tm.linkDesignToTask(designId, taskId);
          }

          // Verify: if req→design exists, then design→req reverse should also work
          for (const [reqId, designId] of reqDesignPairs) {
            const forwardDesigns = tm.getDesignForRequirement(reqId);
            expect(forwardDesigns).toContain(designId);

            const reverseReqs = tm.getRequirementsForDesign(designId);
            expect(reverseReqs).toContain(reqId);
          }

          // Verify: if design→task exists, then task→design reverse should also work
          for (const [designId, taskId] of designTaskPairs) {
            const forwardTasks = tm.getTasksForDesign(designId);
            expect(forwardTasks).toContain(taskId);

            const reverseDesigns = tm.getDesignForTask(taskId);
            expect(reverseDesigns).toContain(designId);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
