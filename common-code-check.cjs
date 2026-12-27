'use strict';
// Used verbatim by consumers. Read-only, no network or third-party dependencies.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const root = path.resolve(process.argv[2] || process.cwd());
const required = process.argv.slice(3);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const supported = new Map([
  ['ImageTransferV1', 'image-transfer-v1'],
  ['BackupV1', 'backup-v1'],
  ['AtomicSyncV1', 'atomic-sync-v1'],
  ['HistoryV2', 'history-v2'],

]);
const embeddedOnly = new Set(['AtomicSyncV1', 'HistoryV2']);
function read(localPath) {
  const file = path.resolve(root, localPath);
  assert(file.startsWith(root + path.sep), 'file outside app repository');
  return fs.readFileSync(file);
}
const lock = JSON.parse(read('common-code.json').toString('utf8'));
assert.equal(lock.schemaVersion, 1);
assert(Array.isArray(lock.modules) && lock.modules.length > 0, 'no managed components');
const names = new Set();
for (const m of lock.modules) {
  const stem = supported.get(m.component);
  assert(stem, 'unsupported component; add an explicit checker first');
  assert(!names.has(m.component), 'duplicate component');
  names.add(m.component);
  assert.equal(m.repository, 'tacoz9119-spec/writing-app-common');
  assert.match(m.commit, /^[0-9a-f]{40}$/);
  assert.match(m.version, /^\d+\.\d+\.\d+$/);
  assert.equal(m.sourcePath, 'modules/' + stem + '/' + m.version + '/' + stem + '.js');
  assert.equal(m.embeddedPath, 'index.html');
  for (const key of ['sha256','embeddedSha256']) assert.match(m[key], /^[0-9a-f]{64}$/);
  const html = read(m.embeddedPath).toString('utf8');
  const extract = (text, label) => {
    const markers = [...text.matchAll(new RegExp('\\bg\\.' + m.component + '\\s*=', 'g'))];
    assert.equal(markers.length, 1, label + ': expected exactly one ' + m.component + ' definition');
    const begin = text.lastIndexOf('(function(g)', markers[0].index);
    const ending = '})(globalThis);';
    const end = text.indexOf(ending, markers[0].index);
    assert(begin >= 0 && end > begin, label + ': cannot locate module IIFE');
    return text.slice(begin, end + ending.length);
  };
  const embedded = extract(html, m.embeddedPath);
  if (embeddedOnly.has(m.component)) {
    assert.equal(m.mode, 'embedded');
    for (const key of ['localPath','testPath','testSha256']) assert(!Object.hasOwn(m,key), 'unexpected standalone pin field: '+key);
    assert.equal(m.sha256, m.embeddedSha256, 'embedded-only source must exactly match the embedded pin');
    assert.equal(sha(Buffer.from(embedded, 'utf8')), m.sha256, m.component + ': inline module checksum mismatch');
    console.log(m.component + ' ' + m.version + ': exact inline module matches the pin');
    continue;
  }
  assert(m.mode === undefined || m.mode === 'standalone', 'standalone component cannot skip source/test checks');
  assert.equal(m.localPath, stem + '.js');
  assert.equal(m.testPath, stem + '.test.cjs');
  assert.match(m.testSha256, /^[0-9a-f]{64}$/);
  const source = read(m.localPath);
  assert.equal(sha(source), m.sha256, m.localPath + ': common source differs from pinned revision');
  const original = extract(source.toString('utf8'), m.localPath);
  assert.equal(embedded, original, m.embeddedPath + ': inline module differs from standalone source');
  assert.equal(sha(Buffer.from(embedded, 'utf8')), m.embeddedSha256, 'inline module checksum mismatch');
  assert.equal(sha(read(m.testPath)), m.testSha256, m.testPath + ': shared test differs from pinned revision');
  console.log(m.component + ' ' + m.version + ': source, inline module, and tests match the pin');
}
if (required.length) assert.deepEqual([...names].sort(), [...required].sort(), 'managed component set differs from CI requirement');

// WritingUIV1: the shared toolbar/modal design is pinned, not individually tweaked.
const ui = JSON.parse(read('writing-ui-lock.json'));
assert.equal(ui.repository, 'tacoz9119-spec/writing-app-common');
assert.match(ui.commit, /^[0-9a-f]{40}$/);
assert.match(ui.version, /^\d+\.\d+\.\d+$/);
const uiHtml = read('index.html').toString('utf8');
function extractUi(start,end) {
  const parts = uiHtml.split(start);
  assert.equal(parts.length, 2, 'WritingUIV1: missing or duplicate start marker');
  assert(parts[1].includes(end), 'WritingUIV1: missing end marker');
  return Buffer.from(parts[1].split(end)[0], 'utf8');
}
assert.equal(sha(extractUi('/* writing-ui-v1:begin */\n','/* writing-ui-v1:end */')),ui.jsSha256,'WritingUIV1 JS drift');
assert.equal(sha(extractUi('<style id="writing-ui-v1-style">\n','</style>')),ui.cssSha256,'WritingUIV1 CSS drift');
console.log('WritingUIV1 '+ui.version+': exact shared UI matches the pin');
