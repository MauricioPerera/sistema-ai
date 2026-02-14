import { ClaudeSDKClient } from './claude-sdk-client';
import {
  DesignDocument,
  TaskDocument,
  Task,
  TaskState,
  DocumentType,
  DependencyGraph,
  DependencyEdge,
  DependencyType,
} from './types';

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

const SYSTEM_PROMPT = `You are a project planner. Generate implementation tasks from a design document.
Output MUST be valid JSON matching this schema:
{
  "tasks": [
    {
      "id": "TASK-1",
      "title": "string",
      "description": "string",
      "priority": 1,
      "dependencies": ["TASK-X"],
      "implementsRequirements": ["REQ-1"],
      "implementsDesignElements": ["COMP-1"],
      "acceptanceCriteria": ["Criterion description"]
    }
  ]
}
Rules:
- Each task MUST reference at least one requirement and one design element
- Dependencies must only reference other task IDs in the list
- Priority is 1 (highest) to 10 (lowest)
- Tasks should be ordered so dependencies come first`;

export class TaskGenerator {
  private client: ClaudeSDKClient;

  constructor(client: ClaudeSDKClient) {
    this.client = client;
  }

  async generate(design: DesignDocument): Promise<TaskDocument> {
    if (!design.approved) {
      throw new Error('Cannot generate tasks: design document is not approved');
    }

    const designJson = JSON.stringify(
      {
        components: design.components,
        dataModels: design.dataModels,
        requirementLinks: design.requirementLinks,
      },
      null,
      2,
    );

    const prompt = `Based on the following approved design, generate implementation tasks.\n\nDesign:\n${designJson}\n\nReturn ONLY the JSON object with the "tasks" array.`;

    const response = await this.client.sendPrompt(prompt, {
      metadata: { systemPrompt: SYSTEM_PROMPT },
    });

    const parsed = this.parseResponse(response);
    const tasks: Task[] = parsed.tasks.map((t: any) => ({
      ...t,
      state: TaskState.PENDING,
    }));

    const depGraph = this.analyzeDependencies(tasks);
    const orderedTasks = this.calculateExecutionOrder(tasks);
    const now = new Date().toISOString();

    return {
      id: generateId(),
      type: DocumentType.TASKS,
      version: 1,
      createdAt: now,
      updatedAt: now,
      approved: false,
      content: response,
      tasks: orderedTasks,
      dependencyGraph: depGraph,
    };
  }

  analyzeDependencies(tasks: Task[]): DependencyGraph {
    const nodes = tasks.map((t) => t.id);
    const edges: DependencyEdge[] = [];

    for (const task of tasks) {
      for (const depId of task.dependencies) {
        if (nodes.includes(depId)) {
          edges.push({
            from: task.id,
            to: depId,
            type: DependencyType.HARD,
          });
        }
      }
    }

    return { nodes, edges };
  }

  assignPriorities(tasks: Task[], depGraph: DependencyGraph): Task[] {
    // Tasks with more dependents get higher priority (lower number)
    const dependentCount = new Map<string, number>();
    for (const id of depGraph.nodes) {
      dependentCount.set(id, 0);
    }
    for (const edge of depGraph.edges) {
      dependentCount.set(edge.to, (dependentCount.get(edge.to) ?? 0) + 1);
    }

    return tasks.map((t) => ({
      ...t,
      priority: t.priority ?? Math.max(1, 10 - (dependentCount.get(t.id) ?? 0) * 2),
    }));
  }

  calculateExecutionOrder(tasks: Task[]): Task[] {
    // Topological sort using Kahn's algorithm
    const taskMap = new Map<string, Task>();
    const inDegree = new Map<string, number>();
    const adjacency = new Map<string, string[]>();

    for (const task of tasks) {
      taskMap.set(task.id, task);
      inDegree.set(task.id, 0);
      adjacency.set(task.id, []);
    }

    for (const task of tasks) {
      for (const depId of task.dependencies) {
        if (taskMap.has(depId)) {
          adjacency.get(depId)!.push(task.id);
          inDegree.set(task.id, (inDegree.get(task.id) ?? 0) + 1);
        }
      }
    }

    const queue: string[] = [];
    for (const [id, degree] of inDegree) {
      if (degree === 0) queue.push(id);
    }

    // Sort queue by priority (lower = higher priority)
    queue.sort((a, b) => (taskMap.get(a)!.priority) - (taskMap.get(b)!.priority));

    const ordered: Task[] = [];
    while (queue.length > 0) {
      const current = queue.shift()!;
      ordered.push(taskMap.get(current)!);

      for (const neighbor of adjacency.get(current) ?? []) {
        const newDegree = (inDegree.get(neighbor) ?? 1) - 1;
        inDegree.set(neighbor, newDegree);
        if (newDegree === 0) {
          queue.push(neighbor);
          queue.sort((a, b) => (taskMap.get(a)!.priority) - (taskMap.get(b)!.priority));
        }
      }
    }

    // If there's a cycle, append remaining tasks
    if (ordered.length < tasks.length) {
      for (const task of tasks) {
        if (!ordered.find((t) => t.id === task.id)) {
          ordered.push({ ...task, state: TaskState.BLOCKED });
        }
      }
    }

    return ordered;
  }

  private parseResponse(response: string): { tasks: any[] } {
    const jsonMatch = response.match(/\{[\s\S]*"tasks"[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('Could not parse tasks from Claude response');
    }
    try {
      return JSON.parse(jsonMatch[0]);
    } catch {
      throw new Error('Invalid JSON in Claude response for tasks');
    }
  }
}
