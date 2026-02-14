import Anthropic from '@anthropic-ai/sdk';
import { spawn } from 'child_process';
import { CodeSpec, Context } from './types';

const DEFAULT_MODEL = 'claude-sonnet-4-5-20250929';
const MAX_RETRIES = 3;
const INITIAL_BACKOFF_MS = 1000;

export type ClientMode = 'api' | 'cli';

export interface ClaudeSDKClientOptions {
  mode?: ClientMode;
  apiKey?: string;
  model?: string;
  maxRetries?: number;
  cliPath?: string;
}

export class ClaudeSDKClient {
  private mode: ClientMode;
  private client?: Anthropic;
  private model: string;
  private maxRetries: number;
  private cliPath: string;

  constructor(options: ClaudeSDKClientOptions = {}) {
    this.model = options.model ?? DEFAULT_MODEL;
    this.maxRetries = options.maxRetries ?? MAX_RETRIES;
    this.cliPath = options.cliPath ?? 'claude';

    // Auto-detect mode: if API key available use 'api', otherwise try 'cli'
    if (options.mode) {
      this.mode = options.mode;
    } else if (options.apiKey || process.env.ANTHROPIC_API_KEY) {
      this.mode = 'api';
    } else {
      this.mode = 'cli';
    }

    if (this.mode === 'api') {
      const apiKey = options.apiKey ?? process.env.ANTHROPIC_API_KEY;
      if (!apiKey) {
        throw new Error(
          'ANTHROPIC_API_KEY is required for API mode. Set it via environment variable, pass apiKey option, or use mode: "cli" to use your Claude Code subscription.',
        );
      }
      this.client = new Anthropic({ apiKey });
    }
  }

  // ── Core prompt ───────────────────────────────────────────

  async sendPrompt(prompt: string, context?: Context): Promise<string> {
    if (this.mode === 'cli') {
      return this.sendPromptViaCLI(prompt, context);
    }
    return this.sendPromptViaAPI(prompt, context);
  }

  private async sendPromptViaAPI(prompt: string, context?: Context): Promise<string> {
    const systemMessage = context?.metadata?.systemPrompt as string | undefined;
    const messages: Anthropic.MessageParam[] = [];

    if (context?.previousMessages) {
      for (const msg of context.previousMessages) {
        messages.push({ role: 'user', content: msg });
      }
    }
    messages.push({ role: 'user', content: prompt });

    return this.withRetry(async () => {
      const response = await this.client!.messages.create({
        model: this.model,
        max_tokens: 4096,
        system: systemMessage,
        messages,
      });

      const textBlock = response.content.find((b) => b.type === 'text');
      if (!textBlock || textBlock.type !== 'text') {
        throw new Error('No text content in Claude response');
      }
      return textBlock.text;
    });
  }

  private async sendPromptViaCLI(prompt: string, context?: Context): Promise<string> {
    const systemPrompt = context?.metadata?.systemPrompt as string | undefined;

    // Build the full prompt with system context
    let fullPrompt = '';
    if (systemPrompt) {
      fullPrompt += `${systemPrompt}\n\n`;
    }
    if (context?.previousMessages) {
      for (const msg of context.previousMessages) {
        fullPrompt += `${msg}\n\n`;
      }
    }
    fullPrompt += prompt;

    return this.withRetry(async () => {
      const args = [
        '--print',
        '--output-format', 'text',
        '--model', this.model,
        '--dangerously-skip-permissions',
      ];

      try {
        const result = await this.spawnClaude(args, fullPrompt);
        if (!result) {
          throw new Error('Claude CLI returned empty response');
        }
        return result;
      } catch (err: unknown) {
        const error = err instanceof Error ? err : new Error(String(err));
        if (error.message.includes('ENOENT')) {
          throw new Error(
            'Claude CLI not found. Install it with: npm install -g @anthropic-ai/claude-code',
          );
        }
        throw error;
      }
    });
  }

  private spawnClaude(args: string[], stdin: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.cliPath, args, {
        env: { ...process.env, CLAUDECODE: '' },
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';

      child.stdout.on('data', (data: Buffer) => { stdout += data.toString(); });
      child.stderr.on('data', (data: Buffer) => { stderr += data.toString(); });

      child.on('error', (err) => reject(err));

      child.on('close', (code) => {
        if (code !== 0) {
          reject(new Error(`Claude CLI exited with code ${code}${stderr ? ': ' + stderr.substring(0, 200) : ''}`));
        } else {
          resolve(stdout.trim());
        }
      });

      // Send prompt via stdin and close it
      child.stdin.write(stdin);
      child.stdin.end();

      // Timeout after 5 minutes (complex prompts can take a while)
      setTimeout(() => {
        child.kill();
        reject(new Error('Claude CLI timeout after 300s'));
      }, 300000);
    });
  }

  // ── Code generation ───────────────────────────────────────

  async generateCode(spec: CodeSpec): Promise<string> {
    const prompt = [
      `Generate code for the following task:`,
      `Task: ${spec.description}`,
      `Design context: ${spec.designContext}`,
      `Acceptance criteria:`,
      ...spec.acceptanceCriteria.map((c, i) => `  ${i + 1}. ${c}`),
      spec.dependencies?.length
        ? `Dependencies: ${spec.dependencies.join(', ')}`
        : '',
      '',
      'Return the code using this format for each file:',
      '// FILE: path/to/file.ts',
      '<code for this file>',
      '',
      'Use relative paths from the project root. Include all necessary files.',
      'Do not include any explanations outside the code files.',
    ]
      .filter(Boolean)
      .join('\n');

    return this.sendPrompt(prompt);
  }

  // ── Refinement ────────────────────────────────────────────

  async refineContent(current: string, feedback: string): Promise<string> {
    const prompt = [
      'Here is the current content:',
      '---',
      current,
      '---',
      '',
      `Please refine the content based on this feedback: ${feedback}`,
      '',
      'Return the full updated content.',
    ].join('\n');

    return this.sendPrompt(prompt);
  }

  // ── Retry with exponential backoff ────────────────────────

  private async withRetry<T>(fn: () => Promise<T>): Promise<T> {
    let lastError: Error | undefined;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        return await fn();
      } catch (err: unknown) {
        lastError = err instanceof Error ? err : new Error(String(err));

        if (!this.isTransientError(lastError) || attempt === this.maxRetries) {
          throw this.wrapError(lastError);
        }

        const backoffMs = INITIAL_BACKOFF_MS * Math.pow(2, attempt);
        await this.sleep(backoffMs);
      }
    }
    throw this.wrapError(lastError!);
  }

  private isTransientError(err: Error): boolean {
    const message = err.message.toLowerCase();
    return (
      message.includes('rate limit') ||
      message.includes('timeout') ||
      message.includes('overloaded') ||
      message.includes('529') ||
      message.includes('429') ||
      message.includes('econnreset') ||
      message.includes('socket hang up')
    );
  }

  private wrapError(err: Error): Error {
    const wrapped = new Error(`Claude SDK Error: ${err.message}`);
    wrapped.cause = err;
    return wrapped;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // ── Utility ───────────────────────────────────────────────

  getMode(): ClientMode {
    return this.mode;
  }
}
