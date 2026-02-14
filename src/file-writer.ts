import * as fs from 'fs/promises';
import * as path from 'path';
import { CodeFile } from './types';

export interface FileWriteResult {
  path: string;
  success: boolean;
  error?: string;
}

// ── Parsing ──────────────────────────────────────────────

/**
 * Parse Claude's response into structured files.
 * Looks for markers like: // FILE: path/to/file.ts
 * If no markers found, returns entire response as a single file.
 */
export function parseCodeResponse(response: string): CodeFile[] {
  const lines = response.split('\n');
  const files: CodeFile[] = [];
  let currentPath: string | null = null;
  let currentLines: string[] = [];

  for (const line of lines) {
    const match = line.match(/^\/\/\s*FILE:\s*(.+?)\s*$/);
    if (match) {
      // Save previous file if any
      if (currentPath) {
        files.push({
          path: currentPath,
          content: currentLines.join('\n').trim(),
        });
      }
      currentPath = match[1];
      currentLines = [];
    } else if (currentPath !== null) {
      currentLines.push(line);
    }
  }

  // Save last file
  if (currentPath) {
    files.push({
      path: currentPath,
      content: currentLines.join('\n').trim(),
    });
  }

  // No markers found: treat entire response as single file
  if (files.length === 0) {
    return [{
      path: 'generated-code.txt',
      content: response.trim(),
    }];
  }

  return files;
}

// ── Validation ───────────────────────────────────────────

/**
 * Validate that a file path doesn't escape the project directory.
 */
export function validateFilePath(filePath: string): boolean {
  const normalized = path.normalize(filePath);
  if (path.isAbsolute(normalized)) return false;
  if (normalized.startsWith('..')) return false;
  if (normalized.includes('\0')) return false;
  return true;
}

// ── Writing ──────────────────────────────────────────────

/**
 * Write files to disk relative to projectRoot.
 * Creates directories as needed.
 */
export async function writeFiles(
  projectRoot: string,
  files: CodeFile[],
): Promise<FileWriteResult[]> {
  const results: FileWriteResult[] = [];

  for (const file of files) {
    try {
      const fullPath = path.resolve(projectRoot, file.path);
      const resolvedRoot = path.resolve(projectRoot);

      // Extra safety: ensure resolved path is under project root
      if (!fullPath.startsWith(resolvedRoot)) {
        results.push({
          path: file.path,
          success: false,
          error: 'Path escapes project directory',
        });
        continue;
      }

      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, file.content, 'utf-8');

      results.push({ path: file.path, success: true });
    } catch (err: unknown) {
      const error = err instanceof Error ? err : new Error(String(err));
      results.push({
        path: file.path,
        success: false,
        error: error.message,
      });
    }
  }

  return results;
}
