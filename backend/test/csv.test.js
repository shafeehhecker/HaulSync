const { test } = require('node:test');
const assert = require('node:assert/strict');
const { toCSV, parseCSV, escapeCell } = require('../src/lib/csv');

test('escapes quotes, commas and newlines', () => {
  const csv = toCSV([{ a: 'x,y', b: 'say "hi"', c: 'line1\nline2' }], [
    { header: 'a', key: 'a' }, { header: 'b', key: 'b' }, { header: 'c', key: 'c' },
  ]);
  assert.equal(csv, 'a,b,c\r\n"x,y","say ""hi""","line1\nline2"\r\n');
});

test('neutralises formula injection but keeps negative numbers', () => {
  assert.equal(escapeCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(escapeCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(escapeCell('-42.5'), '-42.5');
});

test('parse round-trips and handles BOM, CRLF and quoted fields', () => {
  const rows = parseCSV('﻿name,city\r\n"Doe, Jane","Pune"\r\nRam,"Say ""hi"""\r\n\r\n');
  assert.deepEqual(rows, [{ name: 'Doe, Jane', city: 'Pune' }, { name: 'Ram', city: 'Say "hi"' }]);
});
