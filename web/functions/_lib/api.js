// One entry for every /api/* call. Used by the Cloudflare Pages Function and by the local test server.
import { status, providerFor } from './registry.js';
import { ProviderError, turnstileOk } from './util.js';
import { llmEnabled, providerName } from './llm.js';
import { PLAN_ROUTES, handlePlan } from './plan-api.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
const MAX_BODY = 20000;

export async function handleApi(request, env) {
  const url = new URL(request.url);
  const route = url.pathname.replace(/^\/api\/?/, '').replace(/\/$/, '');
  if (route === 'status') return json({ ok: true, providers: status(env), config: { turnstile_site_key: env.TURNSTILE_SITE_KEY || null, turnstile_required: !!env.TURNSTILE_SECRET, writer: llmEnabled(env), llm_provider: providerName(env) } }); // only yes/no flags and the public site key, never secrets
  if (PLAN_ROUTES.includes(route)) return handlePlan(route, request, env);
  const kinds = { 'hotel-prices': 'hotel_price', flights: 'flights', 'flights-live': 'flights_live', 'place-info': 'place_info', chat: 'llm_chat' };
  const kind = kinds[route];
  if (!kind) return json({ error: 'not_found' }, 404);
  if (request.method !== 'POST') return json({ error: 'use_post' }, 405);
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ error: 'too_large' }, 413);
  let params; try { params = JSON.parse(raw || '{}'); } catch { return json({ error: 'bad_json' }, 400); }
  const provider = providerFor(env, kind, url.searchParams.get('provider'));
  if (!provider) return json({ error: 'not_configured', kind, hint: 'This connector has no key yet. The planner keeps working without it.' }, 503);
  if (kind === 'llm_chat' && !(await turnstileOk(env, params.turnstile, request.headers.get('cf-connecting-ip')))) return json({ error: 'turnstile_failed' }, 403);
  try {
    params.ip = request.headers.get('cf-connecting-ip') || 'local';
    return json(await provider.run(env, params));
  } catch (e) {
    if (e instanceof ProviderError) return json({ error: 'provider_error', provider: e.provider, message: e.message }, e.status);
    console.log('[api] ' + route + ' crashed:', e && e.stack ? e.stack.split('\n').slice(0, 4).join(' | ') : e);
    return json({ error: 'server_error', message: 'Internal error: ' + String(e && e.message || e).slice(0, 160) }, 500);
  }
}
