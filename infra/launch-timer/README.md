# Launch timer (Cloudflare Worker)

Dispatches `.github/workflows/launches.yml` every 15 minutes with `source=timer`.
GitHub's own `schedule:` cron is kept as a backup; the workflow's concurrency group stops overlaps.

Not deployed from CI. Deploy by hand, after the secret exists:

    cd infra/launch-timer
    npx wrangler@4 secret put GH_TOKEN     # paste a fine-grained token: this repo only, Actions read/write
    npx wrangler@4 deploy

Rollback: `npx wrangler@4 delete fd-launch-timer` (or remove the cron trigger in the dashboard).
Revoke the GitHub token at github.com/settings/personal-access-tokens.
Token expiry: set it to the longest allowed and diary the renewal; failures show as failed cron invocations in the Worker's logs.
