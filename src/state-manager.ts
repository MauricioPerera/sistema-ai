import * as fs from 'fs/promises';
import * as path from 'path';
import {
  Document,
  DocumentType,
  SystemState,
  Phase,
  TaskState,
  RequirementsDocument,
  DesignDocument,
  TaskDocument,
} from './types';

const DEFAULT_BASE_DIR = '.sistema-ai';
const HISTORY_DIR = '.history';
const STATE_FILE = 'state.json';

export class StateManager {
  private baseDir: string;
  private historyDir: string;

  constructor(baseDir?: string) {
    this.baseDir = baseDir ?? DEFAULT_BASE_DIR;
    this.historyDir = path.join(this.baseDir, HISTORY_DIR);
  }

  private async ensureDir(dir: string): Promise<void> {
    await fs.mkdir(dir, { recursive: true });
  }

  private docFileName(type: DocumentType): string {
    return `${type}.json`;
  }

  private docPath(type: DocumentType): string {
    return path.join(this.baseDir, this.docFileName(type));
  }

  // ── Save / Load documents ─────────────────────────────────

  async saveDocument(doc: Document): Promise<void> {
    await this.ensureDir(this.baseDir);
    const filePath = this.docPath(doc.type);
    await fs.writeFile(filePath, JSON.stringify(doc, null, 2), 'utf-8');
  }

  async loadDocument<T extends Document>(type: DocumentType): Promise<T | null> {
    try {
      const filePath = this.docPath(type);
      const raw = await fs.readFile(filePath, 'utf-8');
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  // ── Task state ────────────────────────────────────────────

  async updateTaskState(taskId: string, state: TaskState): Promise<void> {
    const taskDoc = await this.loadDocument<TaskDocument>(DocumentType.TASKS);
    if (!taskDoc) {
      throw new Error(`No task document found when updating task ${taskId}`);
    }
    const task = taskDoc.tasks.find((t) => t.id === taskId);
    if (!task) {
      throw new Error(`Task ${taskId} not found`);
    }
    task.state = state;
    taskDoc.updatedAt = new Date().toISOString();
    await this.saveDocument(taskDoc);
  }

  // ── System state ──────────────────────────────────────────

  async saveState(state: SystemState): Promise<void> {
    await this.ensureDir(this.baseDir);
    const filePath = path.join(this.baseDir, STATE_FILE);
    await fs.writeFile(filePath, JSON.stringify(state, null, 2), 'utf-8');
  }

  async loadState(): Promise<SystemState> {
    try {
      const filePath = path.join(this.baseDir, STATE_FILE);
      const raw = await fs.readFile(filePath, 'utf-8');
      return JSON.parse(raw) as SystemState;
    } catch {
      // Return fresh state if nothing saved
      return this.createInitialState();
    }
  }

  private createInitialState(): SystemState {
    return {
      currentPhase: Phase.REQUIREMENTS,
      documents: {},
      traceability: {
        requirementToDesign: {},
        designToTask: {},
        requirementToTask: {},
      },
    };
  }

  // ── Version history ───────────────────────────────────────

  async saveVersion(doc: Document): Promise<void> {
    const versionDir = path.join(this.historyDir, doc.type);
    await this.ensureDir(versionDir);
    const fileName = `v${doc.version}_${Date.now()}.json`;
    const filePath = path.join(versionDir, fileName);
    await fs.writeFile(filePath, JSON.stringify(doc, null, 2), 'utf-8');
  }

  async restoreVersion(type: DocumentType, version: number): Promise<Document | null> {
    const versionDir = path.join(this.historyDir, type);
    try {
      const files = await fs.readdir(versionDir);
      const prefix = `v${version}_`;
      const match = files.find((f) => f.startsWith(prefix));
      if (!match) return null;
      const raw = await fs.readFile(path.join(versionDir, match), 'utf-8');
      return JSON.parse(raw) as Document;
    } catch {
      return null;
    }
  }

  async listVersions(type: DocumentType): Promise<number[]> {
    const versionDir = path.join(this.historyDir, type);
    try {
      const files = await fs.readdir(versionDir);
      return files
        .map((f) => {
          const m = f.match(/^v(\d+)_/);
          return m ? parseInt(m[1], 10) : -1;
        })
        .filter((v) => v >= 0)
        .sort((a, b) => a - b);
    } catch {
      return [];
    }
  }
}
