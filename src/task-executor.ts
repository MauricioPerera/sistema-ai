import { ClaudeSDKClient } from './claude-sdk-client';
import { TaskValidator } from './task-validator';
import { StateManager } from './state-manager';
import { parseCodeResponse, validateFilePath, writeFiles } from './file-writer';
import {
  Task,
  TaskState,
  TaskResult,
  ExecutionResult,
  DesignDocument,
  CodeSpec,
  ValidationResult,
} from './types';

export interface TaskExecutorCallbacks {
  onTaskStart?: (task: Task) => void;
  onTaskComplete?: (task: Task, result: TaskResult) => void;
  onTaskFailed?: (task: Task, error: Error) => void;
  onValidation?: (task: Task, result: ValidationResult) => void;
}

export class TaskExecutor {
  private client: ClaudeSDKClient;
  private validator: TaskValidator;
  private stateManager: StateManager;
  private callbacks: TaskExecutorCallbacks;
  private projectRoot: string;

  constructor(
    client: ClaudeSDKClient,
    validator: TaskValidator,
    stateManager: StateManager,
    callbacks: TaskExecutorCallbacks = {},
    projectRoot?: string,
  ) {
    this.client = client;
    this.validator = validator;
    this.stateManager = stateManager;
    this.callbacks = callbacks;
    this.projectRoot = projectRoot ?? process.cwd();
  }

  canExecute(task: Task, completedTaskIds: Set<string>): boolean {
    if (task.state === TaskState.COMPLETED) return false;
    if (task.state === TaskState.BLOCKED) return false;
    return task.dependencies.every((depId) => completedTaskIds.has(depId));
  }

  async executeTask(task: Task, design: DesignDocument): Promise<TaskResult> {
    const startTime = Date.now();

    try {
      task.state = TaskState.IN_PROGRESS;
      this.callbacks.onTaskStart?.(task);

      const spec: CodeSpec = {
        taskId: task.id,
        description: task.description,
        designContext: this.buildDesignContext(task, design),
        acceptanceCriteria: task.acceptanceCriteria,
        dependencies: task.dependencies,
      };

      const code = await this.client.generateCode(spec);
      const executionTime = Date.now() - startTime;

      // Parse response into files
      const parsedFiles = parseCodeResponse(code);

      // Validate all paths
      const invalidPaths = parsedFiles.filter(f => !validateFilePath(f.path));
      if (invalidPaths.length > 0) {
        throw new Error(
          `Invalid file paths: ${invalidPaths.map(f => f.path).join(', ')}`,
        );
      }

      // Write files to disk
      const writeResults = await writeFiles(this.projectRoot, parsedFiles);
      const failures = writeResults.filter(r => !r.success);
      if (failures.length > 0) {
        throw new Error(
          `Failed to write files: ${failures.map(f => `${f.path} (${f.error})`).join('; ')}`,
        );
      }

      const writtenPaths = writeResults.map(r => r.path).join(', ');

      const result: TaskResult = {
        taskId: task.id,
        success: true,
        code,
        output: writtenPaths,
        executionTime,
      };

      // Validate
      const validation = await this.validator.validate(task, result, design);
      this.callbacks.onValidation?.(task, validation);

      if (validation.valid) {
        task.state = TaskState.COMPLETED;
        task.code = code;
        task.files = parsedFiles;
        task.validationResult = validation;
      } else {
        task.state = TaskState.FAILED;
        task.validationResult = validation;
        result.success = false;
        result.error = new Error(
          validation.errors.map((e) => e.message).join('; '),
        );
      }

      this.callbacks.onTaskComplete?.(task, result);
      return result;
    } catch (err: unknown) {
      const error = err instanceof Error ? err : new Error(String(err));
      task.state = TaskState.FAILED;

      const result: TaskResult = {
        taskId: task.id,
        success: false,
        error,
        executionTime: Date.now() - startTime,
      };

      this.callbacks.onTaskFailed?.(task, error);
      return result;
    }
  }

  async executeAll(
    tasks: Task[],
    design: DesignDocument,
  ): Promise<ExecutionResult> {
    const results: TaskResult[] = [];
    const completedIds = new Set<string>();
    let failedCount = 0;

    for (const task of tasks) {
      if (!this.canExecute(task, completedIds)) {
        if (task.state !== TaskState.COMPLETED) {
          task.state = TaskState.BLOCKED;
        }
        continue;
      }

      const result = await this.executeTask(task, design);
      results.push(result);

      if (result.success) {
        completedIds.add(task.id);
      } else {
        failedCount++;
      }

      // Persist state after each task
      try {
        await this.stateManager.updateTaskState(task.id, task.state);
      } catch {
        // State persistence failure is non-fatal
      }
    }

    return {
      totalTasks: tasks.length,
      completedTasks: completedIds.size,
      failedTasks: failedCount,
      results,
      overallSuccess: failedCount === 0 && completedIds.size === tasks.length,
    };
  }

  async handleError(task: Task, error: Error): Promise<void> {
    task.state = TaskState.FAILED;
    try {
      await this.stateManager.updateTaskState(task.id, TaskState.FAILED);
    } catch {
      // Best effort
    }
  }

  private buildDesignContext(task: Task, design: DesignDocument): string {
    const relevantComponents = design.components.filter((c) =>
      task.implementsDesignElements.includes(c.id),
    );
    return JSON.stringify(relevantComponents, null, 2);
  }
}
