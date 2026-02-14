import { ClaudeSDKClient } from './claude-sdk-client';
import {
  RequirementsDocument,
  DesignDocument,
  DocumentType,
  ValidationResult,
} from './types';

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

const SYSTEM_PROMPT = `You are a software architect. Generate structured design documents.
Output MUST be valid JSON matching this schema:
{
  "overview": "High-level description",
  "architecture": "Architecture description with component relationships",
  "components": [
    {
      "id": "COMP-1",
      "name": "ComponentName",
      "description": "What it does",
      "interfaces": [
        { "name": "InterfaceName", "methods": ["method1(): ReturnType"] }
      ],
      "implementsRequirements": ["REQ-1"]
    }
  ],
  "dataModels": [
    { "name": "ModelName", "fields": ["field1: type"] }
  ],
  "requirementLinks": [
    { "requirementId": "REQ-1", "designElementId": "COMP-1", "elementType": "component" }
  ]
}
Every component MUST reference at least one requirement ID in implementsRequirements.
Every requirement MUST be covered by at least one component.`;

export class DesignGenerator {
  private client: ClaudeSDKClient;

  constructor(client: ClaudeSDKClient) {
    this.client = client;
  }

  async generate(requirements: RequirementsDocument): Promise<DesignDocument> {
    if (!requirements.approved) {
      throw new Error('Cannot generate design: requirements document is not approved');
    }

    const reqJson = JSON.stringify({ requirements: requirements.requirements }, null, 2);
    const prompt = `Based on the following approved requirements, generate a technical design document.\n\nRequirements:\n${reqJson}\n\nReturn ONLY the JSON object.`;

    const response = await this.client.sendPrompt(prompt, {
      metadata: { systemPrompt: SYSTEM_PROMPT },
    });

    const parsed = this.parseResponse(response);
    const now = new Date().toISOString();

    return {
      id: generateId(),
      type: DocumentType.DESIGN,
      version: 1,
      createdAt: now,
      updatedAt: now,
      approved: false,
      content: response,
      overview: parsed.overview,
      architecture: parsed.architecture,
      components: parsed.components,
      dataModels: parsed.dataModels ?? [],
      requirementLinks: parsed.requirementLinks ?? [],
    };
  }

  async refine(
    current: DesignDocument,
    feedback: string,
  ): Promise<DesignDocument> {
    const currentJson = JSON.stringify(
      {
        overview: current.overview,
        architecture: current.architecture,
        components: current.components,
        dataModels: current.dataModels,
        requirementLinks: current.requirementLinks,
      },
      null,
      2,
    );

    const prompt = `Here is the current design document:\n${currentJson}\n\nUser feedback:\n${feedback}\n\nUpdate the design based on the feedback. Return ONLY the JSON object.`;

    const response = await this.client.sendPrompt(prompt, {
      metadata: { systemPrompt: SYSTEM_PROMPT },
    });

    const parsed = this.parseResponse(response);

    return {
      ...current,
      version: current.version + 1,
      updatedAt: new Date().toISOString(),
      content: response,
      overview: parsed.overview,
      architecture: parsed.architecture,
      components: parsed.components,
      dataModels: parsed.dataModels ?? current.dataModels,
      requirementLinks: parsed.requirementLinks ?? current.requirementLinks,
    };
  }

  validate(
    design: DesignDocument,
    requirements: RequirementsDocument,
  ): ValidationResult {
    const errors: ValidationResult['errors'] = [];
    const warnings: ValidationResult['warnings'] = [];

    if (design.components.length === 0) {
      errors.push({
        code: 'DESIGN_NO_COMPONENTS',
        message: 'Design document has no components',
      });
    }

    // Check every component references at least one requirement
    for (const comp of design.components) {
      if (
        !comp.implementsRequirements ||
        comp.implementsRequirements.length === 0
      ) {
        errors.push({
          code: 'DESIGN_COMP_NO_REQ',
          message: `Component ${comp.id} (${comp.name}) does not reference any requirements`,
        });
      }
    }

    // Check every requirement is covered by at least one component
    const coveredReqs = new Set<string>();
    for (const comp of design.components) {
      for (const reqId of comp.implementsRequirements) {
        coveredReqs.add(reqId);
      }
    }

    for (const req of requirements.requirements) {
      if (!coveredReqs.has(req.id)) {
        warnings.push({
          code: 'DESIGN_UNCOVERED_REQ',
          message: `Requirement ${req.id} is not covered by any design component`,
          suggestion: `Add a component that implements ${req.id}`,
        });
      }
    }

    return { valid: errors.length === 0, errors, warnings };
  }

  private parseResponse(response: string): {
    overview: string;
    architecture: string;
    components: DesignDocument['components'];
    dataModels?: DesignDocument['dataModels'];
    requirementLinks?: DesignDocument['requirementLinks'];
  } {
    const jsonMatch = response.match(/\{[\s\S]*"components"[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('Could not parse design from Claude response');
    }
    try {
      return JSON.parse(jsonMatch[0]);
    } catch {
      throw new Error('Invalid JSON in Claude response for design');
    }
  }
}
