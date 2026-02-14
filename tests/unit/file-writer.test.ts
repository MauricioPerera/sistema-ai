import { parseCodeResponse, validateFilePath, writeFiles } from '../../src/file-writer';
import * as fs from 'fs/promises';
import * as path from 'path';

const TEST_DIR = path.join(__dirname, '..', '.tmp-file-writer-test');

beforeEach(async () => {
  await fs.mkdir(TEST_DIR, { recursive: true });
});

afterEach(async () => {
  await fs.rm(TEST_DIR, { recursive: true, force: true });
});

// ── parseCodeResponse ────────────────────────────────────

describe('parseCodeResponse', () => {
  it('parses single file with FILE marker', () => {
    const response = `// FILE: src/index.ts
export function hello() {
  return 'world';
}`;

    const files = parseCodeResponse(response);
    expect(files).toHaveLength(1);
    expect(files[0].path).toBe('src/index.ts');
    expect(files[0].content).toContain('export function hello');
  });

  it('parses multiple files with FILE markers', () => {
    const response = `// FILE: src/types.ts
export interface User {
  name: string;
}

// FILE: src/service.ts
import { User } from './types';

export function getUser(): User {
  return { name: 'test' };
}

// FILE: tests/service.test.ts
import { getUser } from '../src/service';

test('getUser', () => {
  expect(getUser().name).toBe('test');
});`;

    const files = parseCodeResponse(response);
    expect(files).toHaveLength(3);
    expect(files[0].path).toBe('src/types.ts');
    expect(files[1].path).toBe('src/service.ts');
    expect(files[2].path).toBe('tests/service.test.ts');
    expect(files[1].content).toContain("import { User }");
  });

  it('returns single default file when no markers present', () => {
    const response = `function add(a, b) { return a + b; }`;

    const files = parseCodeResponse(response);
    expect(files).toHaveLength(1);
    expect(files[0].path).toBe('generated-code.txt');
    expect(files[0].content).toBe(response);
  });

  it('handles empty response', () => {
    const files = parseCodeResponse('');
    expect(files).toHaveLength(1);
    expect(files[0].path).toBe('generated-code.txt');
  });

  it('handles FILE marker with extra spaces', () => {
    const response = `//   FILE:   src/app.ts
console.log('hello');`;

    const files = parseCodeResponse(response);
    expect(files).toHaveLength(1);
    expect(files[0].path).toBe('src/app.ts');
  });
});

// ── validateFilePath ─────────────────────────────────────

describe('validateFilePath', () => {
  it('accepts relative paths', () => {
    expect(validateFilePath('src/index.ts')).toBe(true);
    expect(validateFilePath('lib/utils/helper.js')).toBe(true);
    expect(validateFilePath('README.md')).toBe(true);
  });

  it('rejects paths that escape project directory', () => {
    expect(validateFilePath('../secret.txt')).toBe(false);
    expect(validateFilePath('../../etc/passwd')).toBe(false);
  });

  it('rejects absolute paths', () => {
    expect(validateFilePath('/etc/passwd')).toBe(false);
    expect(validateFilePath('C:\\Windows\\system32')).toBe(false);
  });

  it('rejects paths with null bytes', () => {
    expect(validateFilePath('src/index\0.ts')).toBe(false);
  });
});

// ── writeFiles ───────────────────────────────────────────

describe('writeFiles', () => {
  it('writes a single file', async () => {
    const files = [{ path: 'hello.txt', content: 'world' }];
    const results = await writeFiles(TEST_DIR, files);

    expect(results).toHaveLength(1);
    expect(results[0].success).toBe(true);

    const content = await fs.readFile(path.join(TEST_DIR, 'hello.txt'), 'utf-8');
    expect(content).toBe('world');
  });

  it('creates nested directories', async () => {
    const files = [{ path: 'src/deep/nested/file.ts', content: 'code' }];
    const results = await writeFiles(TEST_DIR, files);

    expect(results[0].success).toBe(true);

    const content = await fs.readFile(
      path.join(TEST_DIR, 'src', 'deep', 'nested', 'file.ts'),
      'utf-8',
    );
    expect(content).toBe('code');
  });

  it('writes multiple files', async () => {
    const files = [
      { path: 'a.ts', content: 'aaa' },
      { path: 'b.ts', content: 'bbb' },
      { path: 'src/c.ts', content: 'ccc' },
    ];
    const results = await writeFiles(TEST_DIR, files);

    expect(results.every(r => r.success)).toBe(true);
    expect(results).toHaveLength(3);
  });

  it('rejects paths that escape project root', async () => {
    const files = [{ path: '../../escape.txt', content: 'bad' }];
    const results = await writeFiles(TEST_DIR, files);

    expect(results[0].success).toBe(false);
    expect(results[0].error).toContain('escapes project directory');
  });
});
