#!/usr/bin/env node

import * as readline from 'readline';
import { ClaudeSDKClient, ClientMode } from './claude-sdk-client';
import { StateManager } from './state-manager';
import { Orchestrator, UserInterface } from './orchestrator';
import { Phase } from './types';

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

function ask(question: string): Promise<string> {
  return new Promise((resolve) => {
    rl.question(question, (answer) => resolve(answer.trim()));
  });
}

class CLIInterface implements UserInterface {
  private spinnerInterval?: ReturnType<typeof setInterval>;

  showMessage(message: string): void {
    this.stopSpinner();
    console.log(message);

    // If the message indicates a long-running operation, start a spinner
    if (message.includes('this may take a minute') || message.includes('Refining') || message.includes('Regenerating')) {
      this.startSpinner();
    }
  }

  showDocument(title: string, content: string): void {
    console.log(`\n--- ${title} ---`);
    console.log(content);
    console.log('---\n');
  }

  async askApproval(prompt: string): Promise<boolean> {
    const answer = await ask(`${prompt} (y/n): `);
    return answer.toLowerCase().startsWith('y');
  }

  async askFeedback(prompt: string): Promise<string> {
    return ask(`${prompt}\n> `);
  }

  async askInput(prompt: string): Promise<string> {
    return ask(`${prompt}\n> `);
  }

  private startSpinner(): void {
    const frames = ['|', '/', '-', '\\'];
    let i = 0;
    this.spinnerInterval = setInterval(() => {
      process.stdout.write(`\r  ${frames[i++ % frames.length]} Working...`);
    }, 200);
  }

  private stopSpinner(): void {
    if (this.spinnerInterval) {
      clearInterval(this.spinnerInterval);
      this.spinnerInterval = undefined;
      process.stdout.write('\r                    \r');
    }
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const command = args[0] ?? 'start';
  const modeFlag = args.find((a) => a.startsWith('--mode='))?.split('=')[1] as ClientMode | undefined;

  const stateManager = new StateManager();

  function createClient(): ClaudeSDKClient {
    // Auto-detect: if ANTHROPIC_API_KEY is set use API mode, otherwise use CLI mode (subscription)
    const client = new ClaudeSDKClient({ mode: modeFlag });
    console.log(`Using mode: ${client.getMode()} ${client.getMode() === 'cli' ? '(Claude Code subscription)' : '(API key)'}`);
    return client;
  }

  switch (command) {
    case 'start': {
      const client = createClient();

      const ui = new CLIInterface();
      const orchestrator = new Orchestrator(client, stateManager, ui);

      ui.showMessage('Sistema AI con Claude SDK');
      ui.showMessage('========================\n');

      const instructions = await ask(
        'Describe what you want to build:\n> ',
      );

      if (!instructions) {
        console.error('No instructions provided.');
        process.exit(1);
      }

      try {
        await orchestrator.start(instructions, true);
      } catch (err: unknown) {
        const error = err instanceof Error ? err : new Error(String(err));
        console.error(`\nFatal error: ${error.message}`);
        console.error('State has been preserved. Use "resume" to continue.');
        process.exit(1);
      }
      break;
    }

    case 'resume': {
      const client = createClient();
      const ui = new CLIInterface();
      const orchestrator = new Orchestrator(client, stateManager, ui);
      const state = await stateManager.loadState();

      ui.showMessage(`Resuming from phase: ${state.currentPhase}`);

      try {
        await orchestrator.start('');
      } catch (err: unknown) {
        const error = err instanceof Error ? err : new Error(String(err));
        console.error(`\nFatal error: ${error.message}`);
        process.exit(1);
      }
      break;
    }

    case 'status': {
      const state = await stateManager.loadState();
      console.log(`Current phase: ${state.currentPhase}`);
      console.log(
        `Requirements: ${state.documents.requirements ? (state.documents.requirements.approved ? 'Approved' : 'Draft') : 'Not started'}`,
      );
      console.log(
        `Design: ${state.documents.design ? (state.documents.design.approved ? 'Approved' : 'Draft') : 'Not started'}`,
      );
      console.log(
        `Tasks: ${state.documents.tasks ? (state.documents.tasks.approved ? 'Approved' : 'Draft') : 'Not started'}`,
      );

      if (state.documents.tasks) {
        const tasks = state.documents.tasks.tasks;
        const completed = tasks.filter((t) => t.state === 'completed').length;
        const failed = tasks.filter((t) => t.state === 'failed').length;
        const pending = tasks.filter((t) => t.state === 'pending').length;
        console.log(
          `\nTasks: ${completed} completed, ${failed} failed, ${pending} pending (${tasks.length} total)`,
        );
      }
      break;
    }

    default:
      console.log('Usage: sistema-ai <command>');
      console.log('Commands:');
      console.log('  start   - Begin a new workflow');
      console.log('  resume  - Resume from saved state');
      console.log('  status  - Show current progress');
      break;
  }

  rl.close();
}

main().catch((err) => {
  console.error(err);
  rl.close();
  process.exit(1);
});
