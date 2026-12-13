// Minimal JSON Schema subset used by the data validator and the bank importer (no dependencies).
// Supports: type, const, enum, required, properties, additionalProperties:false, items, minItems, uniqueItems,
// minLength, maxLength, pattern, minimum, maximum.
export function check(schema, value, path, out) {
  if (schema.const !== undefined && value !== schema.const) out.push(`${path}: must be ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) out.push(`${path}: must be one of ${schema.enum.join('|')} (got ${JSON.stringify(value)})`);
  if (schema.type) {
    const types = [].concat(schema.type);
    const t = value === null ? 'null' : Array.isArray(value) ? 'array' : Number.isInteger(value) ? 'integer' : typeof value;
    const ok = types.some((x) => x === t || (x === 'number' && t === 'integer'));
    if (!ok) { out.push(`${path}: expected ${types.join('|')}, got ${t}`); return; }
  }
  if (typeof value === 'string') {
    if (schema.minLength && value.length < schema.minLength) out.push(`${path}: too short`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength) out.push(`${path}: too long (${value.length} > ${schema.maxLength})`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) out.push(`${path}: "${value}" does not match ${schema.pattern}`);
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) out.push(`${path}: below ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) out.push(`${path}: above ${schema.maximum}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems && value.length < schema.minItems) out.push(`${path}: needs at least ${schema.minItems} item(s)`);
    if (schema.uniqueItems && new Set(value.map((v) => JSON.stringify(v))).size !== value.length) out.push(`${path}: duplicate items`);
    if (schema.items) value.forEach((v, i) => check(schema.items, v, `${path}[${i}]`, out));
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const k of schema.required || []) if (!(k in value)) out.push(`${path}.${k}: required field missing`);
    const props = schema.properties || {};
    for (const [k, v] of Object.entries(value)) {
      if (props[k]) check(props[k], v, `${path}.${k}`, out);
      else if (schema.additionalProperties === false) out.push(`${path}.${k}: unknown field`);
    }
  }
}

