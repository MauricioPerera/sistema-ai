import {
  TraceabilityMap,
  CoverageReport,
  CoverageDetail,
  RequirementsDocument,
  DesignDocument,
  TaskDocument,
} from './types';

export class TraceabilityManager {
  private map: TraceabilityMap;

  constructor(initial?: TraceabilityMap) {
    this.map = initial ?? {
      requirementToDesign: {},
      designToTask: {},
      requirementToTask: {},
    };
  }

  // ── Link operations ───────────────────────────────────────

  linkRequirementToDesign(reqId: string, designId: string): void {
    if (!this.map.requirementToDesign[reqId]) {
      this.map.requirementToDesign[reqId] = [];
    }
    if (!this.map.requirementToDesign[reqId].includes(designId)) {
      this.map.requirementToDesign[reqId].push(designId);
    }
  }

  linkDesignToTask(designId: string, taskId: string): void {
    if (!this.map.designToTask[designId]) {
      this.map.designToTask[designId] = [];
    }
    if (!this.map.designToTask[designId].includes(taskId)) {
      this.map.designToTask[designId].push(taskId);
    }
  }

  linkRequirementToTask(reqId: string, taskId: string): void {
    if (!this.map.requirementToTask[reqId]) {
      this.map.requirementToTask[reqId] = [];
    }
    if (!this.map.requirementToTask[reqId].includes(taskId)) {
      this.map.requirementToTask[reqId].push(taskId);
    }
  }

  // ── Query operations ──────────────────────────────────────

  getDesignForRequirement(reqId: string): string[] {
    return this.map.requirementToDesign[reqId] ?? [];
  }

  getTasksForDesign(designId: string): string[] {
    return this.map.designToTask[designId] ?? [];
  }

  getTasksForRequirement(reqId: string): string[] {
    // Direct mapping
    const direct = this.map.requirementToTask[reqId] ?? [];
    // Transitive: requirement → design → tasks
    const designIds = this.getDesignForRequirement(reqId);
    const transitive: string[] = [];
    for (const dId of designIds) {
      for (const tId of this.getTasksForDesign(dId)) {
        if (!transitive.includes(tId) && !direct.includes(tId)) {
          transitive.push(tId);
        }
      }
    }
    return [...direct, ...transitive];
  }

  // ── Reverse queries (for bidirectional traceability) ──────

  getRequirementsForDesign(designId: string): string[] {
    const result: string[] = [];
    for (const [reqId, designs] of Object.entries(this.map.requirementToDesign)) {
      if (designs.includes(designId)) {
        result.push(reqId);
      }
    }
    return result;
  }

  getDesignForTask(taskId: string): string[] {
    const result: string[] = [];
    for (const [designId, tasks] of Object.entries(this.map.designToTask)) {
      if (tasks.includes(taskId)) {
        result.push(designId);
      }
    }
    return result;
  }

  // ── Build from documents ──────────────────────────────────

  buildFromDocuments(
    reqDoc?: RequirementsDocument,
    designDoc?: DesignDocument,
    taskDoc?: TaskDocument,
  ): void {
    if (designDoc) {
      for (const link of designDoc.requirementLinks) {
        this.linkRequirementToDesign(link.requirementId, link.designElementId);
      }
      for (const comp of designDoc.components) {
        for (const reqId of comp.implementsRequirements) {
          this.linkRequirementToDesign(reqId, comp.id);
        }
      }
    }

    if (taskDoc) {
      for (const task of taskDoc.tasks) {
        for (const designId of task.implementsDesignElements) {
          this.linkDesignToTask(designId, task.id);
        }
        for (const reqId of task.implementsRequirements) {
          this.linkRequirementToTask(reqId, task.id);
        }
      }
    }
  }

  // ── Coverage report ───────────────────────────────────────

  generateCoverageReport(requirementIds: string[]): CoverageReport {
    const details: CoverageDetail[] = [];
    const uncovered: string[] = [];

    for (const reqId of requirementIds) {
      const designElements = this.getDesignForRequirement(reqId);
      const tasks = this.getTasksForRequirement(reqId);
      const fullyCovered = designElements.length > 0 && tasks.length > 0;
      if (!fullyCovered) {
        uncovered.push(reqId);
      }
      details.push({ requirementId: reqId, designElements, tasks, fullyCovered });
    }

    return {
      totalRequirements: requirementIds.length,
      coveredByDesign: details.filter((d) => d.designElements.length > 0).length,
      coveredByTasks: details.filter((d) => d.tasks.length > 0).length,
      uncoveredRequirements: uncovered,
      details,
    };
  }

  // ── Serialization ─────────────────────────────────────────

  getMap(): TraceabilityMap {
    return structuredClone(this.map);
  }
}
