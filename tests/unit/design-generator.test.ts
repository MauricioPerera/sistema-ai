import { DesignGenerator } from '../../src/design-generator';
import { ClaudeSDKClient } from '../../src/claude-sdk-client';
import {
  RequirementsDocument,
  DesignDocument,
  DocumentType,
  EARSPattern,
} from '../../src/types';

function mockClient(response: string): ClaudeSDKClient {
  const client = { sendPrompt: jest.fn().mockResolvedValue(response) };
  return client as unknown as ClaudeSDKClient;
}

const VALID_DESIGN_RESPONSE = JSON.stringify({
  overview: 'Login system with authentication',
  architecture: 'Client-server with JWT tokens',
  components: [
    {
      id: 'COMP-1',
      name: 'AuthService',
      description: 'Handles authentication',
      interfaces: [{ name: 'IAuthService', methods: ['login(credentials): Token'] }],
      implementsRequirements: ['REQ-1'],
    },
  ],
  dataModels: [{ name: 'User', fields: ['id: string', 'email: string'] }],
  requirementLinks: [
    { requirementId: 'REQ-1', designElementId: 'COMP-1', elementType: 'component' },
  ],
});

const APPROVED_REQ_DOC: RequirementsDocument = {
  id: 'req-1',
  type: DocumentType.REQUIREMENTS,
  version: 1,
  createdAt: '',
  updatedAt: '',
  approved: true,
  content: '',
  requirements: [
    {
      id: 'REQ-1',
      title: 'Login',
      userStory: 'As a user...',
      acceptanceCriteria: [
        { id: 'REQ-1.1', description: 'WHEN...', earsPattern: EARSPattern.EVENT_DRIVEN },
      ],
    },
  ],
};

describe('DesignGenerator', () => {
  test('generates a design document from approved requirements', async () => {
    const gen = new DesignGenerator(mockClient(VALID_DESIGN_RESPONSE));
    const doc = await gen.generate(APPROVED_REQ_DOC);

    expect(doc.type).toBe(DocumentType.DESIGN);
    expect(doc.approved).toBe(false);
    expect(doc.version).toBe(1);
    expect(doc.components).toHaveLength(1);
    expect(doc.components[0].implementsRequirements).toContain('REQ-1');
  });

  test('throws if requirements are not approved', async () => {
    const gen = new DesignGenerator(mockClient(VALID_DESIGN_RESPONSE));
    const unapproved = { ...APPROVED_REQ_DOC, approved: false };
    await expect(gen.generate(unapproved)).rejects.toThrow('not approved');
  });

  test('refines design based on feedback', async () => {
    const gen = new DesignGenerator(mockClient(VALID_DESIGN_RESPONSE));
    const original = await gen.generate(APPROVED_REQ_DOC);

    const refined = await gen.refine(original, 'Add caching layer');
    expect(refined.version).toBe(2);
  });

  // ── Validation ────────────────────────────────────────────

  test('validates a valid design document', async () => {
    const gen = new DesignGenerator(mockClient(VALID_DESIGN_RESPONSE));
    const doc = await gen.generate(APPROVED_REQ_DOC);
    const result = gen.validate(doc, APPROVED_REQ_DOC);
    expect(result.valid).toBe(true);
  });

  test('rejects design with no components', () => {
    const gen = new DesignGenerator(mockClient(''));
    const doc: DesignDocument = {
      id: 'test',
      type: DocumentType.DESIGN,
      version: 1,
      createdAt: '',
      updatedAt: '',
      approved: false,
      content: '',
      overview: '',
      architecture: '',
      components: [],
      dataModels: [],
      requirementLinks: [],
    };
    const result = gen.validate(doc, APPROVED_REQ_DOC);
    expect(result.valid).toBe(false);
    expect(result.errors[0].code).toBe('DESIGN_NO_COMPONENTS');
  });

  test('warns about uncovered requirements', () => {
    const gen = new DesignGenerator(mockClient(''));
    const doc: DesignDocument = {
      id: 'test',
      type: DocumentType.DESIGN,
      version: 1,
      createdAt: '',
      updatedAt: '',
      approved: false,
      content: '',
      overview: '',
      architecture: '',
      components: [
        {
          id: 'COMP-1',
          name: 'C1',
          description: '',
          interfaces: [],
          implementsRequirements: ['REQ-99'],
        },
      ],
      dataModels: [],
      requirementLinks: [],
    };
    const result = gen.validate(doc, APPROVED_REQ_DOC);
    expect(result.warnings.some((w) => w.code === 'DESIGN_UNCOVERED_REQ')).toBe(true);
  });

  test('throws on invalid Claude response', async () => {
    const gen = new DesignGenerator(mockClient('not json'));
    await expect(gen.generate(APPROVED_REQ_DOC)).rejects.toThrow('Could not parse design');
  });
});
