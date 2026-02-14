import { ClaudeSDKClient } from './claude-sdk-client';
import {
  RequirementsDocument,
  DocumentType,
  Requirement,
  AcceptanceCriterion,
  EARSPattern,
  ValidationResult,
} from './types';
function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

const SYSTEM_PROMPT = `You are a requirements engineer. Generate structured software requirements documents.
Output MUST be valid JSON matching this schema:
{
  "requirements": [
    {
      "id": "REQ-1",
      "title": "string",
      "userStory": "As a ... I want ... so that ...",
      "acceptanceCriteria": [
        {
          "id": "REQ-1.1",
          "description": "WHEN ... THE system SHALL ...",
          "earsPattern": "event_driven|ubiquitous|state_driven|unwanted_event|optional|complex"
        }
      ]
    }
  ]
}
Use the EARS pattern for acceptance criteria:
- ubiquitous: "THE system SHALL ..."
- event_driven: "WHEN <event>, THE system SHALL ..."
- state_driven: "WHILE <state>, THE system SHALL ..."
- unwanted_event: "IF <condition>, THEN THE system SHALL ..."
- optional: "WHERE <feature>, THE system SHALL ..."
- complex: combines multiple patterns`;

export class RequirementsGenerator {
  private client: ClaudeSDKClient;

  constructor(client: ClaudeSDKClient) {
    this.client = client;
  }

  async generate(instructions: string): Promise<RequirementsDocument> {
    const prompt = `Based on the following user instructions, generate a structured requirements document.\n\nInstructions:\n${instructions}\n\nReturn ONLY the JSON object with the "requirements" array.`;

    const response = await this.client.sendPrompt(prompt, {
      metadata: { systemPrompt: SYSTEM_PROMPT },
    });

    const parsed = this.parseResponse(response);
    const now = new Date().toISOString();

    return {
      id: generateId(),
      type: DocumentType.REQUIREMENTS,
      version: 1,
      createdAt: now,
      updatedAt: now,
      approved: false,
      content: response,
      requirements: parsed.requirements,
    };
  }

  async refine(
    current: RequirementsDocument,
    feedback: string,
  ): Promise<RequirementsDocument> {
    const currentJson = JSON.stringify(
      { requirements: current.requirements },
      null,
      2,
    );

    const prompt = `Here is the current requirements document:\n${currentJson}\n\nUser feedback:\n${feedback}\n\nUpdate the requirements based on the feedback. Return ONLY the JSON object with the updated "requirements" array.`;

    const response = await this.client.sendPrompt(prompt, {
      metadata: { systemPrompt: SYSTEM_PROMPT },
    });

    const parsed = this.parseResponse(response);

    return {
      ...current,
      version: current.version + 1,
      updatedAt: new Date().toISOString(),
      content: response,
      requirements: parsed.requirements,
    };
  }

  validate(doc: RequirementsDocument): ValidationResult {
    const errors: ValidationResult['errors'] = [];
    const warnings: ValidationResult['warnings'] = [];

    if (doc.requirements.length === 0) {
      errors.push({
        code: 'REQ_EMPTY',
        message: 'Requirements document has no requirements',
      });
    }

    for (const req of doc.requirements) {
      if (!req.id) {
        errors.push({
          code: 'REQ_NO_ID',
          message: `Requirement is missing an ID`,
        });
      }
      if (!req.title) {
        errors.push({
          code: 'REQ_NO_TITLE',
          message: `Requirement ${req.id} is missing a title`,
        });
      }
      if (!req.userStory) {
        errors.push({
          code: 'REQ_NO_STORY',
          message: `Requirement ${req.id} is missing a user story`,
        });
      }
      if (!req.acceptanceCriteria || req.acceptanceCriteria.length === 0) {
        errors.push({
          code: 'REQ_NO_CRITERIA',
          message: `Requirement ${req.id} has no acceptance criteria`,
        });
      } else {
        for (const ac of req.acceptanceCriteria) {
          if (!Object.values(EARSPattern).includes(ac.earsPattern)) {
            warnings.push({
              code: 'REQ_INVALID_EARS',
              message: `Criterion ${ac.id} has invalid EARS pattern: ${ac.earsPattern}`,
              suggestion: `Use one of: ${Object.values(EARSPattern).join(', ')}`,
            });
          }
        }
      }
    }

    return { valid: errors.length === 0, errors, warnings };
  }

  private parseResponse(response: string): { requirements: Requirement[] } {
    // Try to extract JSON from the response
    const jsonMatch = response.match(/\{[\s\S]*"requirements"[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('Could not parse requirements from Claude response');
    }
    try {
      return JSON.parse(jsonMatch[0]);
    } catch {
      throw new Error('Invalid JSON in Claude response for requirements');
    }
  }
}
