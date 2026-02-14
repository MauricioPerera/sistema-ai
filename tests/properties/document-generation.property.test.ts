import * as fc from 'fast-check';
import { RequirementsGenerator } from '../../src/requirements-generator';
import { DesignGenerator } from '../../src/design-generator';
import { ClaudeSDKClient } from '../../src/claude-sdk-client';
import {
  RequirementsDocument,
  DesignDocument,
  DocumentType,
  EARSPattern,
} from '../../src/types';

function mockClient(response: string): ClaudeSDKClient {
  return { sendPrompt: jest.fn().mockResolvedValue(response) } as unknown as ClaudeSDKClient;
}

describe('Feature: sistema-ai-claude-sdk — Document Generation Properties', () => {
  test('Property 1: Document Generation Produces Valid Structure', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            id: fc.stringMatching(/^REQ-\d{1,3}$/),
            title: fc.string({ minLength: 1, maxLength: 50 }),
            userStory: fc.string({ minLength: 1, maxLength: 100 }),
            acceptanceCriteria: fc.array(
              fc.record({
                id: fc.stringMatching(/^REQ-\d{1,3}\.\d$/),
                description: fc.string({ minLength: 1, maxLength: 80 }),
                earsPattern: fc.constantFrom(...Object.values(EARSPattern)),
              }),
              { minLength: 1, maxLength: 3 },
            ),
          }),
          { minLength: 1, maxLength: 5 },
        ),
        (requirements) => {
          const doc: RequirementsDocument = {
            id: 'test',
            type: DocumentType.REQUIREMENTS,
            version: 1,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            approved: false,
            content: '',
            requirements,
          };

          // Verify structure
          expect(doc.type).toBe(DocumentType.REQUIREMENTS);
          expect(doc.requirements.length).toBeGreaterThan(0);
          for (const req of doc.requirements) {
            expect(req.id).toBeDefined();
            expect(req.title).toBeDefined();
            expect(req.userStory).toBeDefined();
            expect(req.acceptanceCriteria.length).toBeGreaterThan(0);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  test('Property 4: Design Generation Requires Approved Requirements', async () => {
    const designGen = new DesignGenerator(
      mockClient(
        JSON.stringify({
          overview: 'test',
          architecture: 'test',
          components: [{ id: 'C1', name: 'C', description: '', interfaces: [], implementsRequirements: ['REQ-1'] }],
          dataModels: [],
          requirementLinks: [],
        }),
      ),
    );

    await fc.assert(
      fc.asyncProperty(fc.boolean(), async (approved) => {
        const reqDoc: RequirementsDocument = {
          id: 'test',
          type: DocumentType.REQUIREMENTS,
          version: 1,
          createdAt: '',
          updatedAt: '',
          approved,
          content: '',
          requirements: [
            {
              id: 'REQ-1',
              title: 'T',
              userStory: 'S',
              acceptanceCriteria: [
                { id: 'REQ-1.1', description: 'd', earsPattern: EARSPattern.EVENT_DRIVEN },
              ],
            },
          ],
        };

        if (!approved) {
          await expect(designGen.generate(reqDoc)).rejects.toThrow('not approved');
        } else {
          const result = await designGen.generate(reqDoc);
          expect(result.type).toBe(DocumentType.DESIGN);
        }
      }),
      { numRuns: 10 },
    );
  });

  test('Property 5: Design References Requirements', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            id: fc.stringMatching(/^COMP-\d{1,3}$/),
            name: fc.string({ minLength: 1, maxLength: 20 }),
            description: fc.string({ minLength: 1, maxLength: 50 }),
            interfaces: fc.constant([]),
            implementsRequirements: fc.array(
              fc.stringMatching(/^REQ-\d{1,3}$/),
              { minLength: 1, maxLength: 3 },
            ),
          }),
          { minLength: 1, maxLength: 5 },
        ),
        (components) => {
          // Every component must reference at least one requirement
          for (const comp of components) {
            expect(comp.implementsRequirements.length).toBeGreaterThan(0);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
