import { ClaudeSDKClient } from '../../src/claude-sdk-client';

describe('ClaudeSDKClient', () => {
  // ── API mode ──────────────────────────────────────────────

  describe('API mode', () => {
    test('throws if no API key in API mode', () => {
      const original = process.env.ANTHROPIC_API_KEY;
      delete process.env.ANTHROPIC_API_KEY;
      try {
        expect(() => new ClaudeSDKClient({ mode: 'api' })).toThrow('ANTHROPIC_API_KEY is required');
      } finally {
        if (original) process.env.ANTHROPIC_API_KEY = original;
      }
    });

    test('accepts API key via constructor option', () => {
      expect(() => new ClaudeSDKClient({ apiKey: 'test-key' })).not.toThrow();
    });

    test('wraps errors from Claude SDK', async () => {
      const client = new ClaudeSDKClient({ apiKey: 'test-key', maxRetries: 0 });
      await expect(client.sendPrompt('test')).rejects.toThrow('Claude SDK Error');
    });

    test('retries transient errors', async () => {
      let attempts = 0;
      const client = new ClaudeSDKClient({ apiKey: 'test-key', maxRetries: 2 });

      (client as any).client.messages.create = async () => {
        attempts++;
        if (attempts < 3) {
          throw new Error('rate limit exceeded');
        }
        return {
          content: [{ type: 'text', text: 'success' }],
        };
      };

      const result = await client.sendPrompt('test');
      expect(result).toBe('success');
      expect(attempts).toBe(3);
    }, 15000);

    test('does not retry non-transient errors', async () => {
      let attempts = 0;
      const client = new ClaudeSDKClient({ apiKey: 'test-key', maxRetries: 3 });

      (client as any).client.messages.create = async () => {
        attempts++;
        throw new Error('invalid_api_key');
      };

      await expect(client.sendPrompt('test')).rejects.toThrow('Claude SDK Error');
      expect(attempts).toBe(1);
    });

    test('getMode returns api', () => {
      const client = new ClaudeSDKClient({ apiKey: 'test-key' });
      expect(client.getMode()).toBe('api');
    });
  });

  // ── CLI mode ──────────────────────────────────────────────

  describe('CLI mode', () => {
    test('auto-detects CLI mode when no API key', () => {
      const original = process.env.ANTHROPIC_API_KEY;
      delete process.env.ANTHROPIC_API_KEY;
      try {
        const client = new ClaudeSDKClient();
        expect(client.getMode()).toBe('cli');
      } finally {
        if (original) process.env.ANTHROPIC_API_KEY = original;
      }
    });

    test('can be forced to CLI mode', () => {
      const client = new ClaudeSDKClient({ mode: 'cli' });
      expect(client.getMode()).toBe('cli');
    });

    test('auto-detects API mode when API key present', () => {
      const client = new ClaudeSDKClient({ apiKey: 'test-key' });
      expect(client.getMode()).toBe('api');
    });
  });

  // ── Auto-detection ────────────────────────────────────────

  describe('auto-detection', () => {
    test('uses API mode when ANTHROPIC_API_KEY env is set', () => {
      const original = process.env.ANTHROPIC_API_KEY;
      process.env.ANTHROPIC_API_KEY = 'env-key';
      try {
        const client = new ClaudeSDKClient();
        expect(client.getMode()).toBe('api');
      } finally {
        if (original) {
          process.env.ANTHROPIC_API_KEY = original;
        } else {
          delete process.env.ANTHROPIC_API_KEY;
        }
      }
    });

    test('falls back to CLI mode when no key available', () => {
      const original = process.env.ANTHROPIC_API_KEY;
      delete process.env.ANTHROPIC_API_KEY;
      try {
        const client = new ClaudeSDKClient();
        expect(client.getMode()).toBe('cli');
      } finally {
        if (original) process.env.ANTHROPIC_API_KEY = original;
      }
    });
  });
});
