// Fires the "Refresh launches" workflow every 15 minutes, because GitHub's own
// cron skips most runs. The workflow gates itself (source=timer behaves like a
// schedule tick), so most ticks do nothing and cost nothing.
const URL =
  'https://api.github.com/repos/signalcraft-studio/full-duplex/actions/workflows/launches.yml/dispatches';

async function dispatch(env) {
  if (!env.GH_TOKEN) {
    console.error(JSON.stringify({ event: 'dispatch_failed', reason: 'GH_TOKEN secret missing' }));
    return;
  }
  const started = Date.now();
  try {
    const res = await fetch(URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.GH_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'fd-launch-timer',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ref: 'main', inputs: { source: 'timer' } }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 204) {
      console.log(JSON.stringify({ event: 'dispatched', ms: Date.now() - started }));
      return;
    }
    const body = (await res.text()).slice(0, 300);
    console.error(JSON.stringify({ event: 'dispatch_failed', status: res.status, body }));
    // 401/403/404 mean the token is expired or lacks scope: surface it in the cron log.
    if (res.status >= 400) throw new Error(`GitHub dispatch returned ${res.status}`);
  } catch (err) {
    console.error(JSON.stringify({ event: 'dispatch_error', message: String(err) }));
    throw err; // marks the cron invocation as failed in Cloudflare's dashboard
  }
}

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(dispatch(env));
  },
  async fetch() {
    return new Response('Not found', { status: 404 });
  },
};
