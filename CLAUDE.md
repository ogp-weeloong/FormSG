## Agent skills

### Issue tracker

Issues live in GitHub Issues (`opengovsg/FormSG`). See `docs/agents/issue-tracker.md`.

### Triage labels

Default canonical labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context — one `CONTEXT.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.

### Review prep

Commit style and breadcrumb convention for review-ready PRs. See `docs/agents/commit-style.md` and `docs/agents/decisions-breadcrumb.md`.

### Webhook payload test

Never update a webhook payload reference file in a code PR. Open a webhook payload test PR. See `apps/backend/src/app/modules/webhook/__tests__/webhook-payload/README.md`.
