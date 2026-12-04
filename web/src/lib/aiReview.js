// A bounded unified line diff. Trim common ends before comparing the changed block.
export function sourceDiff(original, replacement, firstLine = 1) {
  const lines = (text) => text ? text.replace(/\r\n/g, '\n').split('\n') : [];
  const before = lines(original);
  const after = lines(replacement);
  const { head, tail } = commonEnds(before, after);
  const oldEnd = before.length - tail;
  const newEnd = after.length - tail;
  const rows = [];
  let oldLine = firstLine;
  let newLine = firstLine;
  const same = (text) => rows.push({ kind: 'same', line: oldLine++, newLine: newLine++, text });
  const remove = (text) => rows.push({ kind: 'remove', line: oldLine++, text });
  const add = (text) => rows.push({ kind: 'add', line: newLine++, text });

  before.slice(0, head).forEach(same);
  let i = head;
  let j = head;
  if ((oldEnd - head + 1) * (newEnd - head + 1) <= 180000) {
    const scores = Array.from({ length: oldEnd - head + 1 }, () => new Uint16Array(newEnd - head + 1));
    for (let row = oldEnd - 1; row >= head; row--) {
      for (let col = newEnd - 1; col >= head; col--) {
        const r = row - head;
        const c = col - head;
        scores[r][c] = before[row] === after[col]
          ? scores[r + 1][c + 1] + 1
          : Math.max(scores[r + 1][c], scores[r][c + 1]);
      }
    }
    while (i < oldEnd && j < newEnd) {
      if (before[i] === after[j]) { same(before[i]); i++; j++; }
      else if (scores[i - head + 1][j - head] >= scores[i - head][j - head + 1]) remove(before[i++]);
      else add(after[j++]);
    }
  }
  before.slice(i, oldEnd).forEach(remove);
  after.slice(j, newEnd).forEach(add);
  before.slice(oldEnd).forEach(same);
  markChangedSpans(rows);
  return rows;
}

function commonEnds(before, after) {
  const size = Math.min(before.length, after.length);
  let head = 0;
  let tail = 0;
  while (head < size && before[head] === after[head]) head++;
  while (tail + head < size && before[before.length - tail - 1] === after[after.length - tail - 1]) tail++;
  return { head, tail };
}

function markChangedSpans(rows) {
  let start = 0;
  while (start < rows.length) {
    if (rows[start].kind === 'same') { start++; continue; }
    let end = start + 1;
    while (end < rows.length && rows[end].kind !== 'same') end++;
    const group = rows.slice(start, end);
    const removed = group.filter(row => row.kind === 'remove');
    const added = group.filter(row => row.kind === 'add');
    if (removed.length === added.length) {
      removed.forEach((row, index) => {
        const pair = [row, added[index]];
        const [before, after] = pair.map(entry => Array.from(entry.text));
        const { head, tail } = commonEnds(before, after);
        if (head || tail) {
          [before, after].forEach((parts, k) => {
            pair[k].parts = [
              parts.slice(0, head).join(''),
              parts.slice(head, parts.length - tail).join(''),
              parts.slice(parts.length - tail).join(''),
            ];
          });
        }
      });
    }
    start = end;
  }
}

// Compare common TeX constructs without trying to expand arbitrary project macros.
const TOKEN = /\\(?:[A-Za-z@]+\*?|[^\r\n])|%[^\r\n]*|\$\$?|[{}&#_^~]/g;
const MATH_END = new Map([['$', '$'], ['$$', '$$'], ['\\(', '\\)'], ['\\[', '\\]']]);
const MATH_ENV = /^(?:align(?:at|ed)?|array|cases|dcases|displaymath|equation|flalign|gather(?:ed)?|math|[bBpPvV]?matrix|multline|smallmatrix|split|subequations)\*?$/;
const ENV = /^\\(?:begin|end)\s*\{([^{}\r\n]*)\}/;
const REFERENCE = /^\\(?:[A-Za-z]*cite[A-Za-z]*|[A-Za-z]*ref[A-Za-z]*|label|bibitem)\*?(?:\s*\[[^\]\r\n]*\]){0,2}\s*\{[^{}\r\n]*\}/i;
const RESOURCE = /^\\(?:input|include|includegraphics|bibliography|bibliographystyle|addbibresource|documentclass|usepackage)\*?(?:\s*\[[^\]\r\n]*\])?\s*\{[^{}\r\n]*\}/;

function latexParts(text) {
  const source = text.replace(/\r\n/g, '\n');
  const parts = { math: [], reference: [], environment: [], command: [], comment: [] };
  const tokens = [...source.matchAll(TOKEN)];
  let protectedEnd = 0;
  let math = null;
  for (const { 0: value, index } of tokens) {
    if (index < protectedEnd) continue;
    if (math) {
      const isEnd = math.env
        ? value === '\\end' && ENV.exec(source.slice(index))?.[1] === math.env
        : value === math.close;
      if (isEnd) {
        const marker = math.env ? ENV.exec(source.slice(index))[0] : value;
        protectedEnd = index + marker.length;
        parts.math.push(source.slice(math.start, protectedEnd));
        math = null;
      }
      continue;
    }
    if (MATH_END.has(value)) {
      math = { start: index, close: MATH_END.get(value) };
    } else if (value[0] === '%') {
      parts.comment.push(value);
    } else if (value[0] === '\\') {
      const suffix = source.slice(index);
      const env = ENV.exec(suffix);
      const reference = REFERENCE.exec(suffix);
      const resource = RESOURCE.exec(suffix);
      if (env) {
        parts.environment.push(env[0]);
        protectedEnd = index + env[0].length;
        if (value === '\\begin' && MATH_ENV.test(env[1])) math = { start: index, env: env[1] };
      } else if (reference || resource) {
        const match = (reference || resource)[0];
        parts[reference ? 'reference' : 'command'].push(match);
        protectedEnd = index + match.length;
      } else {
        parts.command.push(value);
      }
    } else {
      parts.command.push(value);
    }
  }
  if (math) parts.math.push(source.slice(math.start));
  return parts;
}

export function latexChanges(original, replacement) {
  const before = latexParts(original);
  const after = latexParts(replacement);
  return Object.keys(before).filter((key) => {
    const a = before[key];
    const b = after[key];
    return a.length !== b.length || a.some((part, index) => part !== b[index]);
  });
}
