import { createLogger } from '@galley/shared/node';
import { describe, expect, it } from 'vitest';
import { readBibliography } from './parse.js';

const lines: string[] = [];
const log = createLogger({
  service: 'api-test',
  level: 'warn',
  destination: { write: (line) => lines.push(line) },
});

describe('readBibliography', () => {
  it('reads keys, titles, family names, years and lines', async () => {
    const entries = await readBibliography(
      [
        '% A comment line',
        '@string{jan = "January"}',
        '@article{knuth84,',
        "  author = {Donald E. Knuth and {\\'E}mile Zola},",
        '  title = {Literate {P}rogramming},',
        '  year = 1984, month = jan,',
        '}',
        '@book{edited, editor = {Ada Lovelace}, title = {Notes}, date = {1843-09}}',
      ].join('\n'),
      log,
    );
    expect(entries).toEqual([
      {
        key: 'knuth84',
        type: 'article',
        title: 'Literate Programming',
        authors: ['Knuth', 'Zola'],
        year: '1984',
        line: 3,
      },
      { key: 'edited', type: 'book', title: 'Notes', authors: ['Lovelace'], year: '1843', line: 8 },
    ]);
  });

  it('keeps the casing of titles and joins their accents', async () => {
    const entries = await readBibliography(
      '@book{a, title = {The Art of Computer Programming}, langid = {english}}\n' +
        "@book{b, title = {L'{\\'E}tranger et la Peste}, langid = {french}, author = {Ren{\\'e} F{\\\"u}r}}",
      log,
    );
    expect(entries.map((entry) => entry.title)).toEqual([
      'The Art of Computer Programming',
      "L'Étranger et la Peste",
    ]);
    expect(entries[1]?.authors).toEqual(['Für']);
  });

  it('keeps the valid entries of a malformed file', async () => {
    const entries = await readBibliography(
      '@book{broken, title = {No closing}\n@misc{fine, title = "Fine"}\n',
      log,
    );
    expect(entries.map((entry) => entry.key)).toContain('fine');
  });

  it('returns nothing for an empty or non-BibTeX file', async () => {
    expect(await readBibliography('', log)).toEqual([]);
    expect(await readBibliography('just some text', log)).toEqual([]);
    expect(await readBibliography('someone@example.org', log)).toEqual([]);
  });

  it('reads a file again from memory', async () => {
    const source = '@misc{again, title = {Again}}';
    const first = await readBibliography(source, log);
    expect(await readBibliography(source, log)).toBe(first);
  });

  // 1 kB of definitions that double each other would need 10 TB.
  const bomb = [
    '@string{s0 = "xxxxxxxxxx"}',
    ...Array.from({ length: 40 }, (_, index) => `@string{s${index + 1} = s${index} # s${index}}`),
    '@misc{bomb, title = s40}',
  ].join('\n');
  const nested = `@misc{first, title = {${'{'.repeat(10_000)}x${'}'.repeat(10_000)}}}\n@misc{second}`;

  it.each([
    ['definitions that double each other', bomb, ['bomb']],
    ['ten thousand nested braces', nested, ['first', 'second']],
  ])('lists only the keys of a file the parser cannot read: %s', async (_case, source, keys) => {
    lines.length = 0;
    // Both at once: the failure of one file must not reach another.
    const [entries, others] = await Promise.all([
      readBibliography(source, log),
      readBibliography(`@misc{sound, title = {Sound}}\n% ${keys.join()}`, log),
    ]);
    expect(entries.map((entry) => entry.key)).toEqual(keys);
    expect(entries.map((entry) => entry.title)).toEqual(keys.map(() => null));
    expect(others).toMatchObject([{ key: 'sound', title: 'Sound' }]);
    // The reason is logged, never the content.
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('the parser stopped');
    expect(lines[0]).not.toMatch(/xxxx|\{\{\{/);
  });
});
