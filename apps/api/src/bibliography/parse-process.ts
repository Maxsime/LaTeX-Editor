import { readFileSync } from 'node:fs';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { initSync, type Name, parse } from '@retorquere/bibtex-parser';
import type { BibEntry } from './parse.js';

/**
 * Program run by `readBibliography`, in a process of its own: reads a `.bib`
 * file on its standard input and writes its entries as JSON. In development it
 * runs from this source file, so it imports nothing else of the API at run time.
 */

/** An accent written as a LaTeX command comes out as a letter and a combining mark: joins them. */
function composed(value: string): string {
  return value.normalize('NFC');
}

function familyName(name: Name): string {
  return composed(name.lastName ?? name.name ?? '').trim();
}

/** Line of each entry's `@type{key`, by key. */
function entryLines(source: string): Map<string, number> {
  const lines = new Map<string, number>();
  let line = 1;
  let scanned = 0;
  for (const match of source.matchAll(/@\s*([a-zA-Z]+)\s*[{(]\s*([^,\s]+)\s*,/g)) {
    for (
      let index = source.indexOf('\n', scanned);
      index !== -1 && index < match.index;
      index = source.indexOf('\n', index + 1)
    ) {
      line += 1;
      scanned = index + 1;
    }
    const key = match[2];
    if (key !== undefined && !lines.has(key)) lines.set(key, line);
  }
  return lines;
}

/**
 * Reads the entries of a BibTeX or BibLaTeX file. The parser is tolerant: a
 * malformed entry is skipped, the others are kept, as BibTeX itself does.
 * Titles keep their casing; LaTeX accents and commands become Unicode.
 */
function parseBibliography(source: string): BibEntry[] {
  const library = parse(source, { english: [], unsupported: 'ignore' });
  const lines = entryLines(source);
  return library.entries.map((entry) => {
    const names = entry.fields.author ?? entry.fields.editor ?? [];
    const { title } = entry.fields;
    const year = entry.fields.year ?? entry.fields.date?.slice(0, 4) ?? null;
    return {
      key: entry.key,
      type: entry.type,
      title: title === undefined ? null : composed(title),
      authors: names.map(familyName).filter((name) => name !== ''),
      year: year === '' ? null : year,
      line: lines.get(entry.key) ?? 1,
    };
  });
}

initSync({
  module: readFileSync(
    fileURLToPath(import.meta.resolve('@retorquere/bibtex-parser/bibtex_parser_bg.wasm')),
  ),
});
process.stdout.write(JSON.stringify(parseBibliography(await text(process.stdin))));
