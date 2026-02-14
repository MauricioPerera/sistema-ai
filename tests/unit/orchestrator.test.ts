import * as fs from 'fs/promises';
import * as path from 'path';
import { Orchestrator, UserInterface } from '../../src/orchestrator';
import { ClaudeSDKClient } from '../../src/claude-sdk-client';
import { StateManager } from '../../src/state-manager';
import {
  Phase,
  DocumentType,
  RequirementsDocument,
  DesignDocument,
  TaskDocument,
  TaskState,
  EARSPattern,
} from '../../src/types';

const TEST_DIR = path.join(__dirname, '..', '.tmp-orchestrator-test');

// Mock responses
const REQ_RESPONSE = JSON.stringify({
  requirements: [
    {
      id: 'REQ-1',
      title: 'Test Feature',
      userStory: 'As a user I want to test',
      acceptanceCriteria: [
        { id: 'REQ-1.1', description: 'WHEN test runs, system SHALL pass', earsPattern: 'event_driven' },
      ],
    },
  ],
});

const DESIGN_RESPONSE = JSON.stringify({
  overview: 'Test design',
  architecture: 'Simple arch',
  components: [
    {
      id: 'COMP-1',
      name: 'TestComp',
      description: 'Test component',
      interfaces: [],
      implementsRequirements: ['REQ-1'],
    },
  ],
  dataModels: [],
  requirementLinks: [
    { requirementId: 'REQ-1', designElementId: 'COMP-1', elementType: 'component' },
  ],
});

const TASKS_RESPONSE = JSON.stringify({
  tasks: [
    {
      id: 'TASK-1',
      title: 'Implement test',
      description: 'Implement the test feature',
      priority: 1,
      dependencies: [],
      implementsRequirements: ['REQ-1'],
      implementsDesignElements: ['COMP-1'],
      acceptanceCriteria: ['Feature works'],
    },
  ],
});

function mockClient(): ClaudeSDKClient {
  let callCount = 0;
  return {
    sendPrompt: jest.fn().mockImplementation(async () => {
      callCount++;
      // First call = requirements, second = design, third = tasks
      if (callCount === 1) return REQ_RESPONSE;
      if (callCount === 2) return DESIGN_RESPONSE;
      return TASKS_RESPONSE;
    }),
    generateCode: jest.fn().mockResolvedValue('console.log("generated")'),
  } as unknown as ClaudeSDKClient;
}

function mockUI(approvalSequence: boolean[] = [true, true, true]): UserInterface {
  let approvalIdx = 0;
  return {
    showMessage: jest.fn(),
    showDocument: jest.fn(),
    askApproval: jest.fn().mockImplementation(async () => {
      return approvalSequence[approvalIdx++] ?? true;
    }),
    askFeedback: jest.fn().mockResolvedValue('no changes'),
    askInput: jest.fn().mockResolvedValue('test input'),
  };
}

describe('Orchestrator', () => {
  afterEach(async () => {
    await fs.rm(TEST_DIR, { recursive: true, force: true });
  });

  test('requirementsPhase generates and approves document', async () => {
    const sm = new StateManager(TEST_DIR);
    const ui = mockUI([true]);
    const orch = new Orchestrator(mockClient(), sm, ui);

    const doc = await orch.requirementsPhase('Build a test system');

    expect(doc.approved).toBe(true);
    expect(doc.requirements).toHaveLength(1);
    expect(ui.showDocument).toHaveBeenCalled();
    expect(ui.askApproval).toHaveBeenCalled();
  });

  test('requirementsPhase refines on rejection', async () => {
    const sm = new StateManager(TEST_DIR);
    const ui = mockUI([false, true]); // reject first, approve second
    const client = mockClient();
    // sendPrompt returns requirements on both calls
    (client.sendPrompt as jest.Mock).mockResolvedValue(REQ_RESPONSE);

    const orch = new Orchestrator(client, sm, ui);
    const doc = await orch.requirementsPhase('Build a test system');

    expect(doc.approved).toBe(true);
    expect(ui.askFeedback).toHaveBeenCalled();
    expect(client.sendPrompt).toHaveBeenCalledTimes(2); // generate + refine
  });

  test('designPhase rejects unapproved requirements', async () => {
    const sm = new StateManager(TEST_DIR);
    const ui = mockUI([true]);
    const client = mockClient();
    (client.sendPrompt as jest.Mock).mockResolvedValue(DESIGN_RESPONSE);
    const orch = new Orchestrator(client, sm, ui);

    const unapprovedReq: RequirementsDocument = {
      id: 'r1',
      type: DocumentType.REQUIREMENTS,
      version: 1,
      createdAt: '',
      updatedAt: '',
      approved: false,
      content: '',
      requirements: [],
    };

    await expect(orch.designPhase(unapprovedReq)).rejects.toThrow('not approved');
  });

  test('designPhase generates and approves document', async () => {
    const sm = new StateManager(TEST_DIR);
    const ui = mockUI([true]);
    const client = mockClient();
    (client.sendPrompt as jest.Mock).mockResolvedValue(DESIGN_RESPONSE);
    const orch = new Orchestrator(client, sm, ui);

    const approvedReq: RequirementsDocument = {
      id: 'r1',
      type: DocumentType.REQUIREMENTS,
      version: 1,
      createdAt: '',
      updatedAt: '',
      approved: true,
      content: '',
      requirements: [
        {
          id: 'REQ-1',
          title: 'Test',
          userStory: 'As a user...',
          acceptanceCriteria: [
            { id: 'REQ-1.1', description: 'test', earsPattern: EARSPattern.EVENT_DRIVEN },
          ],
        },
      ],
    };

    const doc = await orch.designPhase(approvedReq);
    expect(doc.approved).toBe(true);
    expect(doc.components).toHaveLength(1);
  });

  test('state is preserved on error', async () => {
    const sm = new StateManager(TEST_DIR);
    const ui = mockUI([true, true, true]);
    const client = mockClient();
    // Make sendPrompt fail on the first call
    (client.sendPrompt as jest.Mock).mockRejectedValue(new Error('API failure'));
    const orch = new Orchestrator(client, sm, ui);

    await expect(orch.start('test')).rejects.toThrow();

    // State should have been saved
    const state = await sm.loadState();
    expect(state.currentPhase).toBe(Phase.REQUIREMENTS);
  });

  test('status shows current phase', async () => {
    const sm = new StateManager(TEST_DIR);
    const state = {
      currentPhase: Phase.DESIGN,
      documents: {},
      traceability: {
        requirementToDesign: {},
        designToTask: {},
        requirementToTask: {},
      },
    };
    await sm.saveState(state);

    const loaded = await sm.loadState();
    expect(loaded.currentPhase).toBe(Phase.DESIGN);
  });
});
