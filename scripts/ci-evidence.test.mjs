import assert from 'node:assert/strict';
import test from 'node:test';
import { findEvidence, gate, verifiedRun } from './ci/evidence.mjs';

const sha = 'a'.repeat(40);
const tree = 'b'.repeat(40);
const parent = 'c'.repeat(40);
const repo = 'owner/repo';
const full = `Validated tree ${tree}`;
const reuse = `Reused tree ${tree}`;
const context = {
  sha,
  tree,
  repo,
  event: 'push',
  ref: 'refs/heads/main',
  purpose: 'desktop',
  parents: ['d'.repeat(40), parent],
};
const pr = {
  event: 'pull_request',
  status: 'completed',
  conclusion: 'success',
  id: 123,
  repository: { full_name: repo },
  head_repository: { full_name: repo },
  path: '.github/workflows/desktop.yml',
  head_sha: parent,
};
const main = { ...pr, event: 'push', head_branch: 'main', head_sha: sha };
const pass = {
  name: gate,
  run_id: 123,
  conclusion: 'success',
  steps: [{ name: full, conclusion: 'success' }],
};

function api(run = pr, jobs = [pass]) {
  return (path) => {
    if (path === 'actions/runs/123/jobs?filter=latest&per_page=100') return { jobs };
    assert.ok(path.startsWith('actions/workflows/desktop.yml/runs?'));
    const params = new URLSearchParams(path.split('?')[1]);
    assert.equal(params.get('head_sha'), run.head_sha);
    assert.equal(params.get('event'), run.event);
    assert.equal(params.get('branch'), run.event === 'push' ? 'main' : null);
    return { workflow_runs: [run] };
  };
}

test('a normal merge can reuse the PR only for the tested tree', () => {
  assert.equal(findEvidence(context, api()), 123);
  assert.equal(findEvidence({ ...context, tree: 'e'.repeat(40) }, api()), null);
  assert.equal(
    findEvidence(context, api(pr, [{ ...pass, steps: [{ name: reuse, conclusion: 'success' }] }])),
    null,
  );
});

test('new PRs, dispatches, direct pushes and other branches always run the matrix', () => {
  for (const changes of [
    { event: 'pull_request' },
    { event: 'workflow_dispatch' },
    { parents: [parent] },
    { ref: 'refs/heads/feature' },
    { parents: [sha, parent, tree] },
  ]) {
    assert.equal(
      findEvidence({ ...context, ...changes }, () => assert.fail('Unexpected query')),
      null,
    );
  }
});

test('tags and releases accept only the matching main validation or its exact PR tree', () => {
  for (const changes of [{ ref: 'refs/tags/v1.0.0' }, { event: 'workflow_dispatch', purpose: 'release' }]) {
    const inputs = { ...context, ...changes };
    assert.equal(findEvidence(inputs, api(main)), 123);
    assert.equal(
      findEvidence(inputs, api(main, [{ ...pass, steps: [{ name: reuse, conclusion: 'success' }] }])),
      123,
    );
    const pending = (path) =>
      path.includes('event=push')
        ? { workflow_runs: [{ ...main, status: 'in_progress', conclusion: null }] }
        : api()(path);
    assert.equal(findEvidence(inputs, pending), 123);
    assert.equal(findEvidence(inputs, api({ ...main, conclusion: 'failure' })), null);
    assert.equal(
      findEvidence(inputs, () => ({ workflow_runs: [] })),
      null,
    );
  }
});

test('wrong repository, workflow, SHA, missing proof or skipped checks cannot satisfy a gate', () => {
  const source = { repo, sha, tree, event: 'push' };
  for (const patch of [
    { head_sha: parent },
    { head_branch: 'other' },
    { path: '.github/workflows/other.yml' },
    { status: 'in_progress' },
    { conclusion: 'cancelled' },
    { event: 'pull_request' },
    { repository: { full_name: 'fork/repo' } },
    { head_repository: { full_name: 'fork/repo' } },
  ]) {
    assert.equal(verifiedRun({ ...main, ...patch }, [pass], source), false);
  }
  for (const patch of [
    { run_id: 124 },
    { name: 'other' },
    { conclusion: 'failure' },
    { conclusion: 'skipped' },
    { steps: [] },
    { steps: [{ name: full, conclusion: 'skipped' }] },
  ]) {
    assert.equal(verifiedRun(main, [{ ...pass, ...patch }], source), false);
  }
  assert.equal(verifiedRun(main, [pass, pass], source), false);
});
