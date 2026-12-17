// One small adapter for every language-model call (chat reading, step reading, plan writing).
// Choose the provider and model with settings, no code change elsewhere:
//   LLM_PROVIDER = anthropic (default) | deepseek      key: ANTHROPIC_API_KEY or DEEPSEEK_API_KEY
//   LLM_MODEL    = reading model (default: Haiku for anthropic, deepseek-chat for deepseek)
//   WRITER_MODEL = plan-writing model (default: same as LLM_MODEL)
// Both providers are used the same way here: one forced tool call, answer = the tool's JSON arguments. No other text is trusted.
import { fetchJson } from './util.js';

const DEFAULTS = { anthropic: { model: 'claude-haiku-5-5', key: 'ANTHROPIC_API_KEY' }, deepseek: { model: 'deepseek-chat', key: 'DEEPSEEK_API_KEY' } };
export const providerName = (env) => (env.LLM_PROVIDER === 'deepseek' ? 'deepseek' : 'anthropic');
export const llmEnabled = (env) => !!env[DEFAULTS[providerName(env)].key];
export const llmNeeds = (env) => [DEFAULTS[providerName(env)].key];
export const modelFor = (env, role = 'read') => (role === 'write' && env.WRITER_MODEL) || env.LLM_MODEL || DEFAULTS[providerName(env)].model;

/**
 * callTool(env, {role, system, tool:{name,description,schema}, user, maxTokens, timeoutMs, optionalText})
 * -> {input, text, usage}. `tool.schema` is a JSON Schema object. `optionalText`: let the model also reply with text (chat mode);
 * otherwise the tool call is forced.
 */
export async function callTool(env, { role = 'read', system, tool, user, maxTokens = 400, timeoutMs = 12000, optionalText = false, webSearch = null }) {
  const prov = providerName(env);
  // Web search is OFF unless the caller passes {consent: true, maxUses}. The consent flag comes from the recorded yes of the traveller (4-m20).
  if (webSearch && webSearch.consent !== true) throw new Error('web search needs the traveller consent');
  if (webSearch && prov !== 'anthropic') throw new Error('web search is only available with the anthropic provider');
  const model = modelFor(env, role);
  if (prov === 'deepseek') {
    const j = await fetchJson('deepseek', 'https://api.deepseek.com/chat/completions', {
      method: 'POST', headers: { authorization: `Bearer ${env.DEEPSEEK_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model, max_tokens: maxTokens, messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        tools: [{ type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.schema } }],
        tool_choice: optionalText ? 'auto' : { type: 'function', function: { name: tool.name } } }),
    }, timeoutMs);
    const msg = j?.choices?.[0]?.message ?? {};
    let input = null; try { input = JSON.parse(msg.tool_calls?.[0]?.function?.arguments ?? 'null'); } catch {}
    return { input, text: String(msg.content ?? '').trim(), usage: j?.usage ? { in: j.usage.prompt_tokens, out: j.usage.completion_tokens } : null, stop: j?.choices?.[0]?.finish_reason ?? null, model };
  }
  const send = (forced) => fetchJson('anthropic', 'https://api.anthropic.com/v1/messages', {
    method: 'POST', headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model, max_tokens: maxTokens, system: [{ type: 'text', text: forced ? system : `${system}\n\nAnswer ONLY by calling the tool ${tool.name}.`, cache_control: { type: 'ephemeral' } }],
      tools: [{ name: tool.name, description: tool.description, input_schema: tool.schema }, ...(webSearch ? [{ type: 'web_search_20250305', name: 'web_search', max_uses: Math.max(1, Math.min(5, webSearch.maxUses ?? 3)) }] : [])],
      ...(optionalText || webSearch || !forced ? {} : { tool_choice: { type: 'tool', name: tool.name } }), messages: [{ role: 'user', content: user }] }),
  }, timeoutMs);
  // Some newer models refuse a forced tool_choice (400). Then ask in the prompt instead; the answer is still only the tool's JSON.
  let j; try { j = await send(true); } catch (e) { if (/tool_choice/.test(String(e.message))) j = await send(false); else throw e; }
  const blocks = j?.content ?? [];
  return { input: blocks.find((b) => b.type === 'tool_use')?.input ?? null, text: blocks.filter((b) => b.type === 'text').map((b) => b.text).join(' ').trim(), usage: j?.usage ? { in: j.usage.input_tokens, out: j.usage.output_tokens } : null, searches: j?.usage?.server_tool_use?.web_search_requests ?? 0, stop: j?.stop_reason ?? null, blocks: blocks.map((b) => b.type), model: j?.model ?? model };
}

/** Small models sometimes send numbers, lists or objects as strings, or wrap the whole answer in one key. Repair that using the tool's own schema. */
export function coerceBySchema(out, schema) {
  if (!out || typeof out !== 'object') return out;
  const keys = Object.keys(schema);
  let o = out;
  if (!keys.some((k) => k in o)) { // wrapped: {"input": {...}} or {"parameters": "{...}"}
    const vals = Object.values(o);
    if (vals.length === 1) { let v = vals[0]; if (typeof v === 'string') { try { v = JSON.parse(v); } catch {} } if (v && typeof v === 'object' && !Array.isArray(v)) o = v; }
  }
  const res = {};
  for (const [k, def] of Object.entries(schema)) {
    let v = o[k]; if (v === undefined) continue;
    const types = [].concat(def.type || []);
    if (typeof v === 'string') {
      const t = v.trim();
      if (t === '' || /^(null|none|n\/a|undefined)$/i.test(t)) v = types.includes('string') && t === '' ? '' : null;
      else if (types.includes('array') && !types.includes('string')) { try { v = JSON.parse(t); } catch { v = t.split(/\s*[,;|]\s*/).filter(Boolean); } }
      else if (types.includes('object') && !types.includes('string')) { try { v = JSON.parse(t); } catch { v = null; } }
      else if ((types.includes('integer') || types.includes('number')) && !types.includes('string') && /^-?\d+(\.\d+)?$/.test(t)) v = Math.round(Number(t));
      else if (types.includes('boolean') && !types.includes('string')) v = /^(true|yes|1)$/i.test(t) ? true : /^(false|no|0)$/i.test(t) ? false : null;
    } else if (typeof v === 'number' && types.includes('integer') && !Number.isInteger(v)) v = Math.round(v);
    else if (typeof v === 'string' && types.includes('array')) v = [v];
    if (types.includes('array') && v !== null && !Array.isArray(v) && typeof v !== 'string') v = [v];
    res[k] = v;
  }
  return res;
}
