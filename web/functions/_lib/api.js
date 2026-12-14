// One entry for every /api/* call. Used by the Cloudflare Pages Function and by the local test server.
import { status, providerFor } from './registry.js';
import { ProviderError, turnstileOk } from './util.js';
import { llmEnabled, providerName, callTool, modelFor } from './llm.js';
import { PLAN_ROUTES, handlePlan } from './plan-api.js';
import { readRevision, scanAnime } from '../../src/planner/revise.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
const MAX_BODY = 20000;

export async function handleApi(request, env) {
  const url = new URL(request.url);
  const route = url.pathname.replace(/^\/api\/?/, '').replace(/\/$/, '');
  if (route === 'status') return json({ ok: true, providers: status(env), config: { turnstile_site_key: env.TURNSTILE_SITE_KEY || null, turnstile_required: !!env.TURNSTILE_SECRET, writer: llmEnabled(env), llm_provider: providerName(env) } }); // only yes/no flags and the public site key, never secrets
  if (route === 'llm-check') { // open in a browser: shows whether the language model really answers (never prints keys)
    if (!llmEnabled(env)) return json({ ok: false, enabled: false, provider: providerName(env), hint: 'No key set for the language model.' });
    const sample = 'I wanna trip to Japan in February for about 2 weeks and visit 3-5 different cities. I love jujutsu kaisen and love live sunshine';
    const q = (url.searchParams.get('q') || '').slice(0, 300) || sample;
    const extract = async () => { // the real extraction call on a sample (or on ?q=<message>), no keys in the output
      try {
        const prov = providerFor(env, 'llm_chat'); const titles = ['Demon Slayer', 'Jujutsu Kaisen', 'Love Live! Sunshine!!'];
        const r = await prov.run(env, { step: 'revise', text: q, where: 'Anime', question: '', brief: {}, animeList: titles, ip: 'check' });
        const read = r.result ? readRevision(r.result, { today: new Date(), iataOf: () => null, text: q }) : null;
        return { text: q, error: r.error || null, message: r.message || null, meta: r.meta || null, raw: r.result || null, understood: read ? { fields: Object.keys(read.changes), dropped: read.dropped, answer: read.answer, clarify: read.clarify } : null, local_anime_scan: scanAnime(q, titles) };
      } catch (e) { return { text: q, error: 'exception', message: String(e && e.message || e).slice(0, 200), status: e.status || null }; }
    };
    try {
      const r = await callTool(env, { role: 'read', system: 'Call the tool with ok=true.', tool: { name: 'ping', description: 'ping', schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] } }, user: 'ping', maxTokens: 50, timeoutMs: 15000 });
      return json({ ok: !!(r.input && r.input.ok), extraction: await extract(), enabled: true, provider: providerName(env), model: modelFor(env), answered_model: r.model || null, stop_reason: r.stop || null, blocks: r.blocks || null, tokens: r.usage || null, turnstile_required: !!env.TURNSTILE_SECRET });
    } catch (e) { const m = String(e && e.message || e); return json({ ok: false, extraction: await extract(), enabled: true, provider: providerName(env), model: modelFor(env), turnstile_required: !!env.TURNSTILE_SECRET, status: e.status || null, category: /answered 401|answered 403/.test(m) ? 'key_rejected' : /answered 404/.test(m) ? 'model_or_url_not_found' : /answered 400/.test(m) ? 'request_rejected' : /answered 429/.test(m) ? 'rate_limited' : /timed out/.test(m) ? 'timeout' : /not reachable/.test(m) ? 'network' : /answered 5/.test(m) ? 'provider_down' : 'other', error: m.slice(0, 200) }); }
  }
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
