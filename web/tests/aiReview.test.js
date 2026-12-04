import test from 'node:test';
import assert from 'node:assert/strict';
import { latexChanges, sourceDiff } from '../src/lib/aiReview.js';

test('unified diff reconstructs both fragments and keeps their line numbers', () => {
  const original = 'a\r\nsame\r\nold\r\nkeep\r\nretired';
  const replacement = 'new\na\nsame\nupdated\nkeep';
  const rows = sourceDiff(original, replacement, 10);
  assert.equal(rows.filter(row => row.kind !== 'add').map(row => row.text).join('\n'), original.replace(/\r\n/g, '\n'));
  assert.equal(rows.filter(row => row.kind !== 'remove').map(row => row.text).join('\n'), replacement);
  assert.equal(rows.find(row => row.text === 'keep').line, 13);
  assert.equal(rows.find(row => row.text === 'keep').newLine, 14);
});

test('the diff keeps blank lines and safely highlights modified Unicode text', () => {
  const rows = sourceDiff('结果🙂很好。\n', '结果🙂更好。\n');
  assert.deepEqual(rows[0].parts, ['结果🙂', '很', '好。']);
  assert.deepEqual(rows[1].parts, ['结果🙂', '更', '好。']);
  assert.deepEqual(rows.at(-1), { kind: 'same', line: 2, newLine: 2, text: '' });
});

test('large replacements remain reconstructable without a quadratic table', () => {
  const original = Array.from({ length: 600 }, (_, i) => 'Old ' + i);
  const replacement = Array.from({ length: 600 }, (_, i) => 'New ' + i);
  const rows = sourceDiff(original.join('\n'), replacement.join('\n'));
  assert.deepEqual(rows.filter(row => row.kind === 'remove').map(row => row.text), original);
  assert.deepEqual(rows.filter(row => row.kind === 'add').map(row => row.text), replacement);
});

test('LaTeX review allows prose edits and identifies changed structures', () => {
  const original = [
    String.raw`We find \emph{small} changes in $x^2$ and \cite[p.~2]{key}.`,
    String.raw`\begin{align}x &= 2\end{align}`,
    String.raw`Rate \% % source note`,
  ].join('\n');
  const prose = original.replace('We find', 'We report').replace('small', 'modest');
  assert.deepEqual(latexChanges(original, prose), []);
  assert.deepEqual(latexChanges(original, prose.replace('x^2', 'x^3')), ['math']);
  assert.deepEqual(latexChanges(original, prose.replace('key', 'other')), ['reference']);
  assert.deepEqual(latexChanges(original, prose.replace('x &= 2', 'x &= 3')), ['math']);
  assert.deepEqual(latexChanges(original, prose.replace('emph', 'textbf')), ['command']);
  assert.deepEqual(latexChanges(original, prose.replace('source note', 'new note')), ['comment']);
});
