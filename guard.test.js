'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseCSV, analyze, decimal, exceptions } = require('./guard.js');

const example = name => fs.readFileSync(path.join(__dirname, 'examples', name + '.csv'), 'utf8').trimEnd();
const shipments = parseCSV(example('shipments'));
const updates = example('updates');
const demo = csv => analyze(shipments, parseCSV(csv), {
  pairs: [[1, 1], [2, 2], [3, 3]], amount: 4, blanks: 'skip'
});
const options = { pairs: [[0, 0]], amount: 1, blanks: 'skip' };

test('sample matches the expected file row by row', () => {
  const report = demo(updates);
  assert.deepEqual([report.before, report.after, report.size], [300n, 420n, 4]);
  assert.deepEqual(report.counts, { multiple: 1, single: 1, unmatched: 1 });
  const result = report.rows.map(({ row, matches, before, after, change }) => [
    row.fields[0], matches.length, Math.max(1, matches.length), before, after, change,
    matches.map(m => m.fields[0]).join('|')
  ].map(String));
  assert.deepEqual(result, parseCSV(example('expected')).rows.map(r => r.fields));
});

test('removing U2 restores 300 and duplicating U3 increases 420 to 520', () => {
  assert.equal(demo(updates.split(/\r?\n/).filter(s => !s.startsWith('U2,')).join('\n')).after, 300n);
  assert.equal(demo(updates + '\n' + updates.split(/\r?\n/).at(-1)).after, 520n);
});

test('opposite changes still count as two exceptions', () => {
  const left = parseCSV('code,value\nx,0.10\nx,-.10');
  const result = analyze(left, parseCSV('ref\nx\nx'), options);
  assert.equal(result.change, 0n);
  assert.equal(result.counts.multiple, 2);
  assert.equal(parseCSV(exceptions(result, left)).rows.length, 2);
  assert.equal(result.rows[0].matches, result.rows[1].matches);
});

test('large and fractional numbers remain exact', () => {
  const result = analyze(parseCSV('id,value\n01,+9007199254740993.1\n2,0.02\n3,.005'),
    parseCSV('id\n01\n01\n1'), options);
  assert.equal(decimal(result.after, result.places), '18014398509481986.225');
  assert.equal(decimal(result.change, result.places, true), '9,007,199,254,740,993.100');
});

test('composite keys support different column names and never use a delimiter', () => {
  const report = analyze(parseCSV('k,v,sub\na|b,4,c\n01,3,A'),
    parseCSV('dept,key\nb|c,a\nc,a|b\nA,1\na,01\nA,01 '),
    { ...options, pairs: [[0, 1], [2, 0]] });
  assert.deepEqual(report.rows.map(item => item.matches.length), [1, 0]);
});

test('blank matching requires an explicit policy and handles partial empty tuples', () => {
  const left = parseCSV('id,amount\n,5');
  const right = parseCSV('key,x\n,1\n,2');
  const run = blanks => analyze(left, right, { ...options, blanks });
  assert.throws(() => run(''), /blank keys/);
  assert.equal(run('skip').after, 5n);
  assert.equal(run('match').after, 10n);
  assert.equal(analyze(left, parseCSV('key\n'), options).size, 1);
  const partial = blanks => analyze(parseCSV('code,amount,dept\n,5,A'),
    parseCSV('key,unit\n,A\n,A\n,B'), { ...options, pairs: [[0, 0], [2, 1]], blanks });
  assert.equal(partial('skip').rows[0].matches.length, 0);
  assert.equal(partial('match').rows[0].matches.length, 2);
});

test('handles BOM, escaped quotes, CRLF and physical source lines', () => {
  const csv = '\uFEFFid,val\r\n"hello, ""there""\r\nfriend",1\r\n\r\nx,2\r\n';
  const data = parseCSV(csv);
  assert.deepEqual(data.headers, ['id', 'val']);
  assert.deepEqual(data.rows[0], { line: 2, fields: ['hello, "there"\r\nfriend', '1'] });
  assert.equal(data.rows[1].line, 5);
});

test('similar composite keys explain unmatched rows without changing the report or CSV', () => {
  const left = parseCSV('code,units,dept\nNorth ,20,007\nsouth,8,7\nwest,9,7');
  const right = parseCSV('group,region\n007,north\n007,North\n7,north\n7,south\n007,west');
  const result = analyze(left, right, { ...options, pairs: [[0, 1], [2, 0]] });
  const csv = exceptions(result, left);
  const hint = result.explain(result.rows[0]);
  assert.equal(hint.total, 2);
  assert.deepEqual(hint.examples.map(e => e.row.line), [2, 3]);
  assert.deepEqual(hint.examples[0].differences, [[0, 1]]);
  assert.equal(result.explain(result.rows[1]), null);
  assert.equal(result.explain(result.rows[2]), null); // 7 and 007 stay distinct.
  assert.equal(exceptions(result, left), csv);
  assert.deepEqual(result.counts, { multiple: 0, single: 1, unmatched: 2 });
  assert.equal(result.after, 37n);
});

test('blank diagnostics respect the selected policy and bound the displayed examples', () => {
  const left = parseCSV('code,units\n,1\n ,2\nX,3');
  const right = parseCSV('id,notes\n,blank\nx,1\nx,2\nx,3\nx,4');
  const skip = analyze(left, right, options);
  assert.deepEqual(skip.explain(skip.rows[0]), { empty: [0] });
  assert.equal(skip.explain(skip.rows[1]), null);
  assert.equal(skip.explain(skip.rows[2]).total, 4);
  assert.equal(skip.explain(skip.rows[2]).examples.length, 3);
  const match = analyze(left, right, { ...options, blanks: 'match' });
  assert.equal(match.explain(match.rows[0]), null);
  assert.equal(match.explain(match.rows[1]).total, 1);
});

test('malformed files and amounts block calculation', () => {
  for (const bad of ['', 'a,a', 'a,', 'a,b\n1', 'a\n"abc', 'a\n"x"y', 'a\nx"']) {
    assert.throws(() => parseCSV(bad));
  }
  for (const bad of ['', '1e10', '1 234', '$1', 'NaN', '1'.repeat(101)]) {
    assert.throws(() => analyze(parseCSV('id,v\na,' + bad), shipments, options), /line 2/);
  }
  assert.throws(() => analyze(shipments, shipments, { ...options, pairs: [[0, 2], [0, 3]] }), /only once/);
});

test('exception export contains matching source lines and excludes singles', () => {
  const csv = parseCSV(exceptions(demo(updates), shipments));
  assert.equal(csv.rows.length, 2);
  assert.deepEqual(csv.rows[0].fields, ['2', 'S101', '["North","12","A"]', 'multiple', '2', '2|3', '120', '240', '120']);
  assert.equal(csv.rows[1].fields[3], 'unmatched');
});

test('spreadsheet formulas are escaped and quoted text stays in one field', () => {
  const left = parseCSV('id,v\n" =SUM(1,2)",-2\n+123,4\n@cmd,5\n"abc,""quote""",6');
  const csv = parseCSV(exceptions(analyze(left, parseCSV('id'), options), left));
  assert.deepEqual(csv.rows.map(r => r.fields[1]), ["' =SUM(1,2)", "'+123", "'@cmd", 'abc,"quote"']);
  assert.equal(csv.rows[0].fields[6], '-2');
});
