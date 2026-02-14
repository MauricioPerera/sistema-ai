import { RequirementsGenerator } from '../../src/requirements-generator';
import { ClaudeSDKClient } from '../../src/claude-sdk-client';
import {
  RequirementsDocument,
  DocumentType,
  EARSPattern,
} from '../../src/types';

// Mock ClaudeSDKClient
function mockClient(response: string): ClaudeSDKClient {
  const client = { sendPrompt: jest.fn().mockResolvedValue(response) };
  return client as unknown as ClaudeSDKClient;
}

const VALID_RESPONSE = JSON.stringify({
  requirements: [
    {
      id: 'REQ-1',
      title: 'User Login',
      userStory: 'As a user I want to login so that I can access the system',
      acceptanceCriteria: [
        {
          id: 'REQ-1.1',
          description: 'WHEN the user provides valid credentials, THE system SHALL authenticate the user',
          earsPattern: 'event_driven',
        },
      ],
    },
  ],
});

describe('RequirementsGenerator', () => {
  test('generates a requirements document from instructions', async () => {
    const gen = new RequirementsGenerator(mockClient(VALID_RESPONSE));
    const doc = await gen.generate('Build a login system');

    expect(doc.type).toBe(DocumentType.REQUIREMENTS);
    expect(doc.approved).toBe(false);
    expect(doc.version).toBe(1);
    expect(doc.requirements).toHaveLength(1);
    expect(doc.requirements[0].id).toBe('REQ-1');
    expect(doc.requirements[0].acceptanceCriteria[0].earsPattern).toBe('event_driven');
  });

  test('refines an existing requirements document', async () => {
    const gen = new RequirementsGenerator(mockClient(VALID_RESPONSE));
    const original = await gen.generate('Build a login system');

    const refinedResponse = JSON.stringify({
      requirements: [
        ...JSON.parse(VALID_RESPONSE).requirements,
        {
          id: 'REQ-2',
          title: 'Password Reset',
          userStory: 'As a user I want to reset my password',
          acceptanceCriteria: [
            {
              id: 'REQ-2.1',
              description: 'WHEN user requests password reset, THE system SHALL send email',
              earsPattern: 'event_driven',
            },
          ],
        },
      ],
    });

    const gen2 = new RequirementsGenerator(mockClient(refinedResponse));
    const refined = await gen2.refine(original, 'Add password reset');

    expect(refined.version).toBe(2);
    expect(refined.requirements).toHaveLength(2);
    expect(refined.requirements[1].id).toBe('REQ-2');
  });

  // ── Validation ────────────────────────────────────────────

  test('validates a valid requirements document', async () => {
    const gen = new RequirementsGenerator(mockClient(VALID_RESPONSE));
    const doc = await gen.generate('test');
    const result = gen.validate(doc);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  test('rejects empty requirements', () => {
    const gen = new RequirementsGenerator(mockClient(''));
    const doc: RequirementsDocument = {
      id: 'test',
      type: DocumentType.REQUIREMENTS,
      version: 1,
      createdAt: '',
      updatedAt: '',
      approved: false,
      content: '',
      requirements: [],
    };
    const result = gen.validate(doc);
    expect(result.valid).toBe(false);
    expect(result.errors[0].code).toBe('REQ_EMPTY');
  });

  test('rejects requirements without acceptance criteria', () => {
    const gen = new RequirementsGenerator(mockClient(''));
    const doc: RequirementsDocument = {
      id: 'test',
      type: DocumentType.REQUIREMENTS,
      version: 1,
      createdAt: '',
      updatedAt: '',
      approved: false,
      content: '',
      requirements: [
        {
          id: 'REQ-1',
          title: 'Test',
          userStory: 'As a user...',
          acceptanceCriteria: [],
        },
      ],
    };
    const result = gen.validate(doc);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === 'REQ_NO_CRITERIA')).toBe(true);
  });

  test('throws on invalid Claude response', async () => {
    const gen = new RequirementsGenerator(mockClient('this is not json'));
    await expect(gen.generate('test')).rejects.toThrow('Could not parse requirements');
  });
});
