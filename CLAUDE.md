# ios26-5-fabric-oom-repro

## GitHub Actions: self-hosted runners only

Owner's rule for every repository of the Bodholdt-Speed-Testing organization
(30 November 2026). GitHub-hosted runners are banned: they cost $581 in October,
and both Actions budgets are now $0 with "stop usage" on, so a job that lands on
a GitHub-hosted runner fails with a billing or spending-limit error.

1. Every job's `runs-on:` includes the `self-hosted` label, e.g.
   `[self-hosted, Linux, X64]`, `[self-hosted, macOS, ARM64]`,
   `[self-hosted, Windows, X64]`. Never `ubuntu-*`, `macos-*`, `windows-*`,
   `*-latest`, larger-runner labels, or a matrix or expression that can resolve
   to one of them.
2. If a self-hosted runner is missing, offline, busy, or lacks the OS or version
   a job needs, do NOT fall back to a GitHub-hosted runner, and do not propose
   one. Let the job wait or drop it, and tell the owner what is missing.
3. A job that fails with a billing, spending-limit or "budget" error means
   something tried to use a GitHub-hosted runner. Find and fix that job's
   `runs-on`. Never ask to raise the budget.
4. Never change a `runs-on:` back to a hosted label in any commit or PR, and
   flag any PR that does.

This repository is public, and the self-hosted runners do not serve public
repositories, so it has no CI and no guard job: add no workflow that needs a
runner. GitHub's own features that run on hosted runners (Dependabot
updates, CodeQL default setup, the Copilot coding agent, Pages builds) are the
owner's decision; do not turn them on.
