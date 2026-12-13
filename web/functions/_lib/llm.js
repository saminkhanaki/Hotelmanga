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
export async function callTool(env, { role = 'read', system, tool, user, maxTokens = 400, timeoutMs = 12000, optionalText = false }) {
  const prov = providerName(env);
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
    return { input, text: String(msg.content ?? '').trim(), usage: j?.usage ? { in: j.usage.prompt_tokens, out: j.usage.completion_tokens } : null };
  }
  const j = await fetchJson('anthropic', 'https://api.anthropic.com/v1/messages', {
    method: 'POST', headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model, max_tokens: maxTokens, system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      tools: [{ name: tool.name, description: tool.description, input_schema: tool.schema }],
      ...(optionalText ? {} : { tool_choice: { type: 'tool', name: tool.name } }), messages: [{ role: 'user', content: user }] }),
  }, timeoutMs);
  const blocks = j?.content ?? [];
  return { input: blocks.find((b) => b.type === 'tool_use')?.input ?? null, text: blocks.filter((b) => b.type === 'text').map((b) => b.text).join(' ').trim(), usage: j?.usage ? { in: j.usage.input_tokens, out: j.usage.output_tokens } : null };
}
