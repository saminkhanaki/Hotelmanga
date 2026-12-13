# Staging on the temporary Cloudflare address: settings and secrets

Where: Cloudflare, Workers & Pages, project `hotelmanga-preview`, Settings, Variables and Secrets. Add each as a Secret (the marker and site key may be plain text). Set them for Production and Preview, then redeploy. Check `/api/status` afterwards: each connected feature shows `enabled: true`. No key value is ever shown.

| Name | Switches on | Needed first |
| --- | --- | --- |
| `TRAVELPAYOUTS_TOKEN` | cached flight fares in the planner (`/api/flights/offers`) | yes |
| `TRAVELPAYOUTS_MARKER` | affiliate marker inside the Aviasales links | yes |
| `ANTHROPIC_API_KEY` | free-text understanding and AI day intros | yes |
| `AGODA_API_KEY` | live hotel prices | no |
| `TRIPADVISOR_API_KEY` | place ratings | no |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | bot check before paid model calls | before public launch |
| `LLM_PROVIDER=deepseek`, `DEEPSEEK_API_KEY` | use DeepSeek instead of Anthropic | optional test |
| `LLM_MODEL`, `WRITER_MODEL` | change the reading or writing model | optional |
| `HM_INDEXABLE=1` (build variable) | lets Google index the site | only when moving to the main domain |

Not needed on Cloudflare: `RAPID_API_KEY`, `SERPAPI_KEY` (live flights run only on the local test server). Features with no key still work with fallbacks: no flights step, template day text, no free-text box.
