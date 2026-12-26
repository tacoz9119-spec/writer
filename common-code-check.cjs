'use strict';
// Used verbatim by consumers. Read-only, no network or third-party dependencies.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const root = path.resolve(process.argv[2] || process.cwd());
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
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
  assert.equal(m.component, 'ImageTransferV1', 'unsupported component; add an explicit checker first');
  assert(!names.has(m.component), 'duplicate component');
  names.add(m.component);
  assert.equal(m.repository, 'tacoz9119-spec/writing-app-common');
  assert.match(m.commit, /^[0-9a-f]{40}$/);
  assert.match(m.version, /^\d+\.\d+\.\d+$/);
  assert.match(m.sourcePath, /^modules\/image-transfer-v1\/\d+\.\d+\.\d+\/image-transfer-v1\.js$/);
  assert.equal(m.sourcePath, 'modules/image-transfer-v1/' + m.version + '/image-transfer-v1.js');
  const source = read(m.localPath);
  assert.equal(sha(source), m.sha256, m.localPath + ': common source differs from pinned revision');
  const standalone = source.toString('utf8');
  const html = read(m.embeddedPath).toString('utf8');
  const extract = (text, label) => {
    const markers = [...text.matchAll(/\bg\.ImageTransferV1\s*=/g)];
    assert.equal(markers.length, 1, label + ': expected exactly one ImageTransferV1 definition');
    const begin = text.lastIndexOf('(function(g)', markers[0].index);
    const ending = '})(globalThis);';
    const end = text.indexOf(ending, markers[0].index);
    assert(begin >= 0 && end > begin, label + ': cannot locate module IIFE');
    return text.slice(begin, end + ending.length);
  };
  const embedded = extract(html, m.embeddedPath);
  const original = extract(standalone, m.localPath);
  assert.equal(embedded, original, m.embeddedPath + ': inline module differs from standalone source');
  assert.equal(sha(Buffer.from(embedded, 'utf8')), m.embeddedSha256, 'inline module checksum mismatch');
  assert.equal(sha(read(m.testPath)), m.testSha256, m.testPath + ': shared test differs from pinned revision');
  console.log(m.component + ' ' + m.version + ': source, inline module, and tests match the pin');
}
