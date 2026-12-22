import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { checkBibtex, LineIndex } from '@galley/latex-index';
import type { FastifyBaseLogger } from 'fastify';
import * as z from 'zod/mini';

const bibEntry = z.object({
  key: z.string(),
  type: z.string(),
  title: z.nullable(z.string()),
  /** Family names of the authors, or of the editors when there is no author. */
  authors: z.array(z.string()),
  year: z.nullable(z.string()),
  line: z.number(),
});
/** One entry of a `.bib` file, reduced to what completion and the linter show. */
export type BibEntry = z.infer<typeof bibEntry>;

/** Entry types of a `.bib` file that are not references. */
export const NOT_REFERENCES: ReadonlySet<string> = new Set(['comment', 'string', 'preamble']);

/** A 4 MB file, the largest accepted, takes about 3 s. */
const TIMEOUT_MS = 10_000;
/** Files read at the same time, across all requests; the others wait. */
const MAX_PROCESSES = 2;
/** Total size of the files whose entries are kept in memory. */
const MAX_CACHED_CHARACTERS = 16 * 1024 * 1024;

/** The program runs from its source in development and in tests, compiled otherwise. */
const fromSource = import.meta.url.endsWith('.ts');
const PROGRAM = fileURLToPath(
  new URL(fromSource ? './parse-process.ts' : './parse-process.js', import.meta.url),
);
const NODE_OPTIONS = [
  '--max-old-space-size=256',
  // As much again, in pages of 64 KiB: V8 does not count WebAssembly memory in the limit above.
  '--wasm-max-mem-pages=4096',
  ...(fromSource ? ['--experimental-strip-types'] : []),
];

let running = 0;
const waiting: (() => void)[] = [];

/** Runs the parser on one file; rejects when it fails, runs out of memory or takes too long. */
async function parseInProcess(source: string): Promise<BibEntry[]> {
  while (running >= MAX_PROCESSES) await new Promise<void>((resolve) => waiting.push(resolve));
  running += 1;
  try {
    const output = await new Promise<string>((resolve, reject) => {
      const child = spawn(process.execPath, [...NODE_OPTIONS, PROGRAM], {
        // Nothing of the API's environment, secrets included; Windows needs this one to start.
        env: process.env.SYSTEMROOT === undefined ? {} : { SYSTEMROOT: process.env.SYSTEMROOT },
        stdio: ['pipe', 'pipe', 'ignore'],
        timeout: TIMEOUT_MS,
        killSignal: 'SIGKILL',
      });
      const chunks: Buffer[] = [];
      child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
      child.on('error', reject);
      child.on('close', (code, signal) => {
        if (code === 0) resolve(Buffer.concat(chunks).toString('utf8'));
        else reject(new Error(`the parser stopped (${signal ?? `status ${String(code)}`})`));
      });
      // A parser that stops early closes the pipe; its exit status says why.
      child.stdin.on('error', () => undefined);
      child.stdin.end(source);
    });
    return z.array(bibEntry).parse(JSON.parse(output));
  } finally {
    running -= 1;
    waiting.shift()?.();
  }
}

/** What our own linear reader finds: the keys, which completion and the linter need most. */
function keysOnly(source: string): BibEntry[] {
  const lines = new LineIndex(source);
  return checkBibtex(source)
    .entries.filter(({ type }) => !NOT_REFERENCES.has(type))
    .map(({ key, type, start }) => ({
      key,
      type,
      title: null,
      authors: [],
      year: null,
      line: lines.lineOf(start),
    }));
}

/** Entries by content hash, least recently used first: typing elsewhere does not read a file again. */
const cache = new Map<string, { size: number; entries: Promise<BibEntry[]> }>();
let cached = 0;

/**
 * Reads the entries of a BibTeX or BibLaTeX file.
 *
 * The parser runs in a process of its own, bounded in time and memory: a few
 * hundred bytes of `@string` definitions that double each other, or thousands
 * of nested braces, would otherwise stall or break the API for everyone. When
 * it fails, only the keys are returned.
 */
export async function readBibliography(
  source: string,
  log: FastifyBaseLogger,
): Promise<BibEntry[]> {
  if (!source.includes('@')) return [];
  const hash = createHash('sha256').update(source).digest('base64');
  const known = cache.get(hash);
  if (known !== undefined) {
    cache.delete(hash);
    cache.set(hash, known);
    return known.entries;
  }
  const entries = parseInProcess(source).catch((error: unknown) => {
    log.warn(
      { err: error, size: source.length },
      'bibliography not parsed: only its keys are listed',
    );
    return keysOnly(source);
  });
  cache.set(hash, { size: source.length, entries });
  cached += source.length;
  for (const [oldest, { size }] of cache) {
    if (cached <= MAX_CACHED_CHARACTERS || oldest === hash) break;
    cache.delete(oldest);
    cached -= size;
  }
  return entries;
}
