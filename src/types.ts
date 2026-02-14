// ============================================================
// Enums
// ============================================================

export enum DocumentType {
  REQUIREMENTS = 'requirements',
  DESIGN = 'design',
  TASKS = 'tasks',
}

export enum EARSPattern {
  UBIQUITOUS = 'ubiquitous',
  EVENT_DRIVEN = 'event_driven',
  STATE_DRIVEN = 'state_driven',
  UNWANTED_EVENT = 'unwanted_event',
  OPTIONAL = 'optional',
  COMPLEX = 'complex',
}

export enum TaskState {
  PENDING = 'pending',
  IN_PROGRESS = 'in_progress',
  COMPLETED = 'completed',
  FAILED = 'failed',
  BLOCKED = 'blocked',
}

export enum Phase {
  REQUIREMENTS = 'requirements',
  DESIGN = 'design',
  TASK_GENERATION = 'task_generation',
  EXECUTION = 'execution',
  COMPLETED = 'completed',
}

export enum DependencyType {
  HARD = 'hard',
  SOFT = 'soft',
  CONFLICT = 'conflict',
}

// ============================================================
// Document Models
// ============================================================

export interface Document {
  id: string;
  type: DocumentType;
  version: number;
  createdAt: string;
  updatedAt: string;
  approved: boolean;
  content: string;
}

export interface AcceptanceCriterion {
  id: string;
  description: string;
  earsPattern: EARSPattern;
}

export interface Requirement {
  id: string;
  title: string;
  userStory: string;
  acceptanceCriteria: AcceptanceCriterion[];
}

export interface RequirementsDocument extends Document {
  type: DocumentType.REQUIREMENTS;
  requirements: Requirement[];
}

export interface InterfaceDefinition {
  name: string;
  methods: string[];
}

export interface Component {
  id: string;
  name: string;
  description: string;
  interfaces: InterfaceDefinition[];
  implementsRequirements: string[];
}

export interface DataModel {
  name: string;
  fields: string[];
}

export interface RequirementLink {
  requirementId: string;
  designElementId: string;
  elementType: 'component' | 'interface' | 'dataModel';
}

export interface DesignDocument extends Document {
  type: DocumentType.DESIGN;
  overview: string;
  architecture: string;
  components: Component[];
  dataModels: DataModel[];
  requirementLinks: RequirementLink[];
}

export interface DependencyEdge {
  from: string;
  to: string;
  type: DependencyType;
}

export interface DependencyGraph {
  nodes: string[];
  edges: DependencyEdge[];
}

export interface CodeFile {
  path: string;
  content: string;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  state: TaskState;
  priority: number;
  dependencies: string[];
  implementsRequirements: string[];
  implementsDesignElements: string[];
  acceptanceCriteria: string[];
  code?: string;
  files?: CodeFile[];
  validationResult?: ValidationResult;
}

export interface TaskDocument extends Document {
  type: DocumentType.TASKS;
  tasks: Task[];
  dependencyGraph: DependencyGraph;
}

// ============================================================
// Validation & Execution Models
// ============================================================

export interface ValidationError {
  code: string;
  message: string;
  location?: string;
}

export interface ValidationWarning {
  code: string;
  message: string;
  suggestion?: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
  warnings: ValidationWarning[];
}

export interface TaskResult {
  taskId: string;
  success: boolean;
  code?: string;
  output?: string;
  error?: Error;
  executionTime: number;
}

export interface ExecutionResult {
  totalTasks: number;
  completedTasks: number;
  failedTasks: number;
  results: TaskResult[];
  overallSuccess: boolean;
}

export interface TestFailure {
  testName: string;
  error: string;
  stackTrace?: string;
}

export interface TestResult {
  passed: boolean;
  totalTests: number;
  passedTests: number;
  failedTests: number;
  failures: TestFailure[];
}

// ============================================================
// System State
// ============================================================

export interface ExecutionState {
  currentTaskId?: string;
  completedTaskIds: string[];
  failedTaskIds: string[];
  blockedTaskIds: string[];
}

export interface TraceabilityMap {
  requirementToDesign: Record<string, string[]>;
  designToTask: Record<string, string[]>;
  requirementToTask: Record<string, string[]>;
}

export interface SystemState {
  currentPhase: Phase;
  documents: {
    requirements?: RequirementsDocument;
    design?: DesignDocument;
    tasks?: TaskDocument;
  };
  executionState?: ExecutionState;
  traceability: TraceabilityMap;
}

// ============================================================
// Code Spec (for ClaudeSDKClient)
// ============================================================

export interface CodeSpec {
  taskId: string;
  description: string;
  designContext: string;
  acceptanceCriteria: string[];
  dependencies?: string[];
}

export interface Context {
  systemState?: SystemState;
  previousMessages?: string[];
  metadata?: Record<string, unknown>;
}

// ============================================================
// Coverage Report
// ============================================================

export interface CoverageReport {
  totalRequirements: number;
  coveredByDesign: number;
  coveredByTasks: number;
  uncoveredRequirements: string[];
  details: CoverageDetail[];
}

export interface CoverageDetail {
  requirementId: string;
  designElements: string[];
  tasks: string[];
  fullyCovered: boolean;
}
