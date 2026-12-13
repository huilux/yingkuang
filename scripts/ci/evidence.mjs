// Read only GitHub's run/job records. Never download PR outputs into release jobs.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const gate = 'desktop (ubuntu-22.04, linux-x64, deb)';
const hash = /^[0-9a-f]{40}$/;

export function verifiedRun(run, jobs, expected) {
  const { repo, sha, tree, event } = expected;
  if (
    !hash.test(tree) ||
    !hash.test(sha) ||
    run?.repository?.full_name !== repo ||
    run.head_repository?.full_name !== repo ||
    run.path !== '.github/workflows/desktop.yml' ||
    run.event !== event ||
    run.head_sha !== sha ||
    run.status !== 'completed' ||
    run.conclusion !== 'success' ||
    (event === 'push' && run.head_branch !== 'main')
  )
    return false;
  const matches = jobs.filter((job) => job.name === gate && job.run_id === run.id);
  if (matches.length !== 1 || matches[0].conclusion !== 'success') return false;
  // A PR must actually have run all tests. A main push may have checked that
  // exact PR tree. Reuse never chains from another tag or a manual build.
  return matches[0].steps.some(
    (step) =>
      step.conclusion === 'success' &&
      (step.name === `Validated tree ${tree}` || (event === 'push' && step.name === `Reused tree ${tree}`)),
  );
}

export function findEvidence({ repo, sha, tree, parents, event, ref, purpose }, api) {
  if (!hash.test(sha) || !hash.test(tree)) throw Error('Invalid source identity');
  const candidates = [];
  if (purpose === 'release' || (event === 'push' && ref.startsWith('refs/tags/'))) {
    candidates.push({ event: 'push', sha });
  } else if (event !== 'push' || ref !== 'refs/heads/main') {
    // Every PR and every explicit Desktop dispatch runs the full matrix.
    return null;
  }
  // A regular merge's second parent identifies the PR. GitHub tests a
  // synthetic merge, so compare the tested Git tree, not just the PR head.
  if (parents.length === 2 && hash.test(parents[1])) {
    candidates.push({ event: 'pull_request', sha: parents[1] });
  }
  for (const candidate of candidates) {
    const branch = candidate.event === 'push' ? '&branch=main' : '';
    const query = `event=${candidate.event}&head_sha=${candidate.sha}${branch}&per_page=1`;
    const [run] = api(`actions/workflows/desktop.yml/runs?${query}`).workflow_runs;
    if (!run) continue;
    // A newly created tag often races its main push. Never ignore a failed
    // main validation in favour of an older success.
    if (run.status !== 'completed') continue;
    if (run.conclusion !== 'success' || !Number.isSafeInteger(run.id)) return null;
    const { jobs } = api(`actions/runs/${run.id}/jobs?filter=latest&per_page=100`);
    if (verifiedRun(run, jobs, { repo, tree, ...candidate })) return run.id;
    return null;
  }
  return null;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const {
    GITHUB_REPOSITORY: repo,
    GITHUB_EVENT_NAME: event,
    GITHUB_REF: ref,
    GITHUB_SHA: sha,
    GITHUB_OUTPUT: output,
    GITHUB_STEP_SUMMARY: summary,
  } = process.env;
  const purpose = process.argv[2];
  if (!['desktop', 'release'].includes(purpose)) throw Error('Expected desktop or release');
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  if (git('rev-parse', 'HEAD') !== sha) throw Error('The checkout differs from the workflow commit');
  const tree = git('rev-parse', 'HEAD^{tree}');
  const parents = git('show', '-s', '--format=%P', 'HEAD').split(' ').filter(Boolean);
  let evidence;
  try {
    evidence = findEvidence({ repo, sha, tree, parents, event, ref, purpose }, (path) =>
      JSON.parse(
        execFileSync('gh', ['api', `repos/${repo}/${path}`], {
          encoding: 'utf8',
          timeout: 15000,
          stdio: ['ignore', 'pipe', 'ignore'],
        }),
      ),
    );
  } catch {
    console.log('::warning::Could not verify prior CI records. Running checks locally in this workflow.');
  }
  const mode = evidence ? 'reuse' : 'full';
  const result = evidence
    ? `Reusing checks on the identical tree from [run ${evidence}](https://github.com/${repo}/actions/runs/${evidence}).`
    : 'Running all checks for this workflow.';
  console.log(result);
  appendFileSync(output, `mode=${mode}\ntree=${tree}\nrun=${evidence || ''}\n`);
  appendFileSync(summary, `${result}\n\nSource tree: ${tree}\n`);
}
