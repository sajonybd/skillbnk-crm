// Keeps the rules the AI reads in step with rules/*.md. If this fails after a rule change, run: npm run sync-rules
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { buildSetup, MACHINE_BLOCK, WRITING_VERSION } from '../server/lib/ai-prompt.js';

const rulesFile = (f) => readFileSync(new URL('../rules/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n').trim();

test('generated rule files match rules/*.md', () => {
  execFileSync(process.execPath, ['scripts/sync-rules.mjs', '--check'], { cwd: new URL('..', import.meta.url).pathname, stdio: 'pipe' });
});

test('the CRM prompt carries the current writing standard, routes and qualification tests', () => {
  const setup = buildSetup({ playbook: '' }).prompt;
  assert.ok(MACHINE_BLOCK.includes(rulesFile('writing.md')), 'writing standard missing from the research prompt');
  assert.ok(setup.includes(rulesFile('routes.md')), 'contact routes missing from the setup prompt');
  assert.ok(setup.includes(rulesFile('qualification.md')), 'qualification tests missing from the setup prompt');
  assert.equal(WRITING_VERSION, rulesFile('version.txt'));
});

test('the extension copy of the writing standard is the same text', () => {
  const ext = readFileSync(new URL('../extension/rules-text.js', import.meta.url), 'utf8');
  assert.ok(ext.includes(JSON.stringify(rulesFile('writing.md'))));
});

test('key rules hold in every place the AI reads', () => {
  const all = buildSetup({ playbook: '' }).prompt + MACHINE_BLOCK;
  for (const must of ['Shiblu Ahmad', 'no payment and no commitment', 'Zoom or Google Meet', 'InMail']) assert.ok(all.includes(must), 'missing: ' + must);
  for (const old of ['no cold email without the owner', 'Never write skillBNK, platform', 'a short call (Tue', 'Thanks, Shiblu"']) assert.ok(!all.includes(old), 'old rule still present: ' + old);
});
