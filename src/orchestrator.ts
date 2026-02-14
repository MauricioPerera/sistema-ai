import { ClaudeSDKClient } from './claude-sdk-client';
import { RequirementsGenerator } from './requirements-generator';
import { DesignGenerator } from './design-generator';
import { TaskGenerator } from './task-generator';
import { TaskExecutor } from './task-executor';
import { TaskValidator } from './task-validator';
import { StateManager } from './state-manager';
import { TraceabilityManager } from './traceability-manager';
import {
  Phase,
  RequirementsDocument,
  DesignDocument,
  TaskDocument,
  ExecutionResult,
  SystemState,
} from './types';

export interface UserInterface {
  showMessage(message: string): void;
  showDocument(title: string, content: string): void;
  askApproval(prompt: string): Promise<boolean>;
  askFeedback(prompt: string): Promise<string>;
  askInput(prompt: string): Promise<string>;
}

export class Orchestrator {
  private reqGen: RequirementsGenerator;
  private designGen: DesignGenerator;
  private taskGen: TaskGenerator;
  private taskExecutor: TaskExecutor;
  private stateManager: StateManager;
  private traceManager: TraceabilityManager;
  private ui: UserInterface;

  constructor(
    client: ClaudeSDKClient,
    stateManager: StateManager,
    ui: UserInterface,
  ) {
    this.reqGen = new RequirementsGenerator(client);
    this.designGen = new DesignGenerator(client);
    this.taskGen = new TaskGenerator(client);
    const validator = new TaskValidator();
    this.taskExecutor = new TaskExecutor(client, validator, stateManager, {
      onTaskStart: (t) => ui.showMessage(`[Executing] ${t.id}: ${t.title}`),
      onTaskComplete: (t, r) => {
        const status = r.success ? 'Completed' : 'Failed';
        const filesInfo = r.output ? ` -> ${r.output}` : '';
        ui.showMessage(`[${status}] ${t.id}: ${t.title}${filesInfo}`);
      },
      onTaskFailed: (t, e) =>
        ui.showMessage(`[Error] ${t.id}: ${e.message}`),
    });
    this.stateManager = stateManager;
    this.traceManager = new TraceabilityManager();
    this.ui = ui;
  }

  async start(userInstructions: string, fresh = false): Promise<void> {
    const state = fresh
      ? { currentPhase: Phase.REQUIREMENTS, documents: {}, traceability: { requirementToDesign: {}, designToTask: {}, requirementToTask: {} } } as SystemState
      : await this.stateManager.loadState();

    try {
      // Resume from current phase
      switch (state.currentPhase) {
        case Phase.REQUIREMENTS:
          state.documents.requirements = await this.requirementsPhase(
            userInstructions,
            state.documents.requirements,
          );
          state.currentPhase = Phase.DESIGN;
          await this.stateManager.saveState(state);
        // falls through
        case Phase.DESIGN:
          state.documents.design = await this.designPhase(
            state.documents.requirements!,
            state.documents.design,
          );
          state.currentPhase = Phase.TASK_GENERATION;
          await this.stateManager.saveState(state);
        // falls through
        case Phase.TASK_GENERATION:
          state.documents.tasks = await this.taskGenerationPhase(
            state.documents.design!,
            state.documents.tasks,
          );
          state.currentPhase = Phase.EXECUTION;
          await this.stateManager.saveState(state);
        // falls through
        case Phase.EXECUTION:
          await this.executionPhase(
            state.documents.tasks!,
            state.documents.design!,
          );
          state.currentPhase = Phase.COMPLETED;
          await this.stateManager.saveState(state);
          break;
        case Phase.COMPLETED:
          this.ui.showMessage('All phases are already completed.');
          break;
      }
    } catch (err: unknown) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.ui.showMessage(`Error: ${error.message}`);
      // Preserve state on error
      await this.stateManager.saveState(state);
      throw error;
    }
  }

  async requirementsPhase(
    instructions: string,
    existing?: RequirementsDocument,
  ): Promise<RequirementsDocument> {
    this.ui.showMessage('=== Requirements Phase ===');

    this.ui.showMessage('Generating requirements from your instructions... (this may take a minute)');
    let doc = existing ?? await this.reqGen.generate(instructions);
    this.ui.showMessage('Requirements generated.\n');

    while (true) {
      // Validate
      const validation = this.reqGen.validate(doc);
      if (!validation.valid) {
        this.ui.showMessage('Validation issues found:');
        for (const err of validation.errors) {
          this.ui.showMessage(`  Error: ${err.message}`);
        }
      }
      for (const warn of validation.warnings) {
        this.ui.showMessage(`  Warning: ${warn.message}`);
      }

      // Show to user
      this.ui.showDocument(
        'Requirements Document',
        JSON.stringify({ requirements: doc.requirements }, null, 2),
      );

      const approved = await this.ui.askApproval(
        'Do you approve this requirements document?',
      );

      if (approved) {
        doc.approved = true;
        await this.stateManager.saveDocument(doc);
        await this.stateManager.saveVersion(doc);
        this.ui.showMessage('Requirements approved.');
        return doc;
      }

      // Get feedback and refine
      const feedback = await this.ui.askFeedback(
        'What changes would you like?',
      );
      this.ui.showMessage('Refining requirements based on your feedback...');
      doc = await this.reqGen.refine(doc, feedback);
      this.ui.showMessage('Requirements updated.\n');
      await this.stateManager.saveVersion(doc);
    }
  }

  async designPhase(
    requirements: RequirementsDocument,
    existing?: DesignDocument,
  ): Promise<DesignDocument> {
    this.ui.showMessage('=== Design Phase ===');

    this.ui.showMessage('Generating design from approved requirements... (this may take a minute)');
    let doc = existing ?? await this.designGen.generate(requirements);
    this.ui.showMessage('Design generated.\n');

    while (true) {
      const validation = this.designGen.validate(doc, requirements);
      if (!validation.valid) {
        this.ui.showMessage('Validation issues found:');
        for (const err of validation.errors) {
          this.ui.showMessage(`  Error: ${err.message}`);
        }
      }
      for (const warn of validation.warnings) {
        this.ui.showMessage(`  Warning: ${warn.message}`);
      }

      this.ui.showDocument(
        'Design Document',
        JSON.stringify(
          {
            overview: doc.overview,
            components: doc.components,
            dataModels: doc.dataModels,
          },
          null,
          2,
        ),
      );

      const approved = await this.ui.askApproval(
        'Do you approve this design document?',
      );

      if (approved) {
        doc.approved = true;
        // Build traceability
        this.traceManager.buildFromDocuments(requirements, doc);
        await this.stateManager.saveDocument(doc);
        await this.stateManager.saveVersion(doc);
        this.ui.showMessage('Design approved.');
        return doc;
      }

      const feedback = await this.ui.askFeedback(
        'What changes would you like?',
      );
      this.ui.showMessage('Refining design based on your feedback...');
      doc = await this.designGen.refine(doc, feedback);
      this.ui.showMessage('Design updated.\n');
      await this.stateManager.saveVersion(doc);
    }
  }

  async taskGenerationPhase(
    design: DesignDocument,
    existing?: TaskDocument,
  ): Promise<TaskDocument> {
    this.ui.showMessage('=== Task Generation Phase ===');

    this.ui.showMessage('Generating task plan from approved design... (this may take a minute)');
    let doc = existing ?? await this.taskGen.generate(design);
    this.ui.showMessage('Task plan generated.\n');

    while (true) {
      this.ui.showDocument(
        'Task Document',
        JSON.stringify(
          {
            tasks: doc.tasks.map((t) => ({
              id: t.id,
              title: t.title,
              priority: t.priority,
              dependencies: t.dependencies,
              state: t.state,
            })),
          },
          null,
          2,
        ),
      );

      const approved = await this.ui.askApproval(
        'Do you approve this task plan?',
      );

      if (approved) {
        doc.approved = true;
        this.traceManager.buildFromDocuments(undefined, undefined, doc);
        await this.stateManager.saveDocument(doc);
        await this.stateManager.saveVersion(doc);
        this.ui.showMessage('Task plan approved.');
        return doc;
      }

      const feedback = await this.ui.askFeedback(
        'What changes would you like?',
      );
      this.ui.showMessage('Regenerating task plan based on your feedback...');
      // For task refinement, regenerate
      doc = await this.taskGen.generate(design);
      this.ui.showMessage('Task plan updated.\n');
      await this.stateManager.saveVersion(doc);
    }
  }

  async executionPhase(
    taskDoc: TaskDocument,
    design: DesignDocument,
  ): Promise<ExecutionResult> {
    this.ui.showMessage('=== Execution Phase ===');
    this.ui.showMessage(`Executing ${taskDoc.tasks.length} tasks...`);

    const result = await this.taskExecutor.executeAll(taskDoc.tasks, design);

    this.ui.showMessage(
      `\nExecution complete: ${result.completedTasks}/${result.totalTasks} tasks completed, ${result.failedTasks} failed.`,
    );

    if (result.overallSuccess) {
      this.ui.showMessage('All tasks completed successfully!');
    } else {
      this.ui.showMessage('Some tasks failed. Review the output above.');
    }

    // Generate coverage report
    const reqIds = taskDoc.tasks.flatMap((t) => t.implementsRequirements);
    const uniqueReqIds = [...new Set(reqIds)];
    const report = this.traceManager.generateCoverageReport(uniqueReqIds);
    this.ui.showMessage(
      `\nCoverage: ${report.coveredByTasks}/${report.totalRequirements} requirements covered by tasks.`,
    );

    return result;
  }
}
