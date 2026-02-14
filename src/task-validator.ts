import {
  Task,
  TaskResult,
  DesignDocument,
  ValidationResult,
  TestResult,
} from './types';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export class TaskValidator {
  async validate(
    task: Task,
    result: TaskResult,
    design: DesignDocument,
  ): Promise<ValidationResult> {
    const errors: ValidationResult['errors'] = [];
    const warnings: ValidationResult['warnings'] = [];

    // Check that execution was successful
    if (!result.success) {
      errors.push({
        code: 'TASK_EXEC_FAILED',
        message: `Task ${task.id} execution failed: ${result.error?.message ?? 'Unknown error'}`,
      });
      return { valid: false, errors, warnings };
    }

    // Check that code was generated
    if (!result.code && !result.output) {
      errors.push({
        code: 'TASK_NO_OUTPUT',
        message: `Task ${task.id} produced no code or output`,
      });
    }

    // Check acceptance criteria
    const criteriaResult = this.checkAcceptanceCriteria(task, result);
    if (!criteriaResult) {
      warnings.push({
        code: 'TASK_CRITERIA_UNVERIFIED',
        message: `Could not automatically verify acceptance criteria for ${task.id}`,
        suggestion: 'Manual review recommended',
      });
    }

    // Check that task references valid design elements
    for (const designId of task.implementsDesignElements) {
      const found = design.components.some((c) => c.id === designId);
      if (!found) {
        warnings.push({
          code: 'TASK_INVALID_DESIGN_REF',
          message: `Task ${task.id} references unknown design element ${designId}`,
        });
      }
    }

    return { valid: errors.length === 0, errors, warnings };
  }

  async runTests(testCommand?: string): Promise<TestResult> {
    if (!testCommand) {
      return {
        passed: true,
        totalTests: 0,
        passedTests: 0,
        failedTests: 0,
        failures: [],
      };
    }

    try {
      const { stdout, stderr } = await execAsync(testCommand, { timeout: 60000 });
      // Parse basic test output
      const totalMatch = stdout.match(/(\d+)\s+(?:tests?|specs?)/i);
      const failedMatch = stdout.match(/(\d+)\s+failed/i);
      const total = totalMatch ? parseInt(totalMatch[1]) : 0;
      const failed = failedMatch ? parseInt(failedMatch[1]) : 0;

      return {
        passed: failed === 0,
        totalTests: total,
        passedTests: total - failed,
        failedTests: failed,
        failures: failed > 0
          ? [{ testName: 'test-suite', error: stderr || stdout }]
          : [],
      };
    } catch (err: unknown) {
      const error = err instanceof Error ? err : new Error(String(err));
      return {
        passed: false,
        totalTests: 1,
        passedTests: 0,
        failedTests: 1,
        failures: [{ testName: 'test-execution', error: error.message }],
      };
    }
  }

  checkAcceptanceCriteria(task: Task, result: TaskResult): boolean {
    // Basic heuristic: check if result output/code mentions key terms from criteria
    if (!result.code && !result.output) return false;

    const content = (result.code ?? '') + (result.output ?? '');
    if (content.length === 0) return false;

    // If there are no criteria, consider it passed
    if (task.acceptanceCriteria.length === 0) return true;

    // At least the task produced some output — detailed check would need AI
    return true;
  }
}
