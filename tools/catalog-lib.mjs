// Turns the API description (OpenAPI) into the short catalogue the connector's field mapper offers: every place a record can be created,
// with the fields it takes. Used by build-catalog.mjs, and by a test that fails when the committed catalogue has fallen behind the API.

/** Parts of the API a connector should not offer: sign-in, platform owner screens, keys and security administration. */
const LEFT_OUT = ['/api/auth', '/api/public', '/api/platform', '/api/api-keys', '/api/webhooks', '/api/connections', '/api/connectors', '/api/inbound', '/api/users', '/api/roles', '/api/access',
  '/api/uat', '/api/wallet', '/api/sms', '/api/bulk-email', '/api/email', '/api/report-jobs', '/api/files', '/api/backups', '/api/sign-in', '/api/settings', '/api/menu', '/api/search', '/api/notifications', '/api/crm/ai', '/api/crm/leads/import', '/api/crm/teams', '/api/crm/digest', '/api/crm/settings', '/api/crm/targets', '/api/crm/captures', '/api/crm/inbound'];
/** Places where one address creates several kinds of record, told apart by a word in the address. */
const SLUGS = {
  '/api/trade/{slug}': [['invoices', 'Sales invoices'], ['bills', 'Supplier bills'], ['credit-notes', 'Customer credit notes'], ['debit-notes', 'Supplier debit notes'], ['customer-debit-notes', 'Customer debit notes']],
  '/api/payments/{slug}': [['receipts', 'Customer receipts'], ['payments', 'Supplier payments']],
  '/api/cash/{slug}': [['spend', 'Spend money'], ['receive', 'Receive money'], ['transfer', 'Transfer between bank accounts']],
  '/api/sales/{doc}': [['quotations', 'Quotations'], ['orders', 'Sales orders'], ['proformas', 'Proforma invoices']],
  '/api/transfers/{type}': [['stock', 'Stock transfers'], ['money', 'Money transfers']],
};

const human = s => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[._-]+/g, ' ').replace(/^./, c => c.toUpperCase());

export function buildCatalog(api) {
  const schemas = api.components?.schemas ?? {};
  const resolve = s => {
    if (!s) return s;
    if (s.$ref) return resolve(schemas[s.$ref.split('/').pop()]);
    if (s.allOf) return s.allOf.map(resolve).reduce((a, b) => ({ ...a, ...b, properties: { ...a.properties, ...b.properties }, required: [...(a.required ?? []), ...(b.required ?? [])] }), {});
    return s;
  };
  const kindOf = s => {
    if (s.type === 'integer') return 'int';
    if (s.type === 'number') return 'number';
    if (s.type === 'boolean') return 'bool';
    if (s.type === 'string' && s.format === 'date') return 'date';
    return 'text';
  };
  const optionsOf = s => s.enum ?? (typeof s.pattern === 'string' && /^[A-Za-z0-9_]+(\|[A-Za-z0-9_]+)+$/.test(s.pattern) ? s.pattern.split('|') : undefined);
  /** The single values of an object, with objects inside it written as parent.child (two levels), and lists of objects kept apart. */
  const walk = (schema, prefix = '', parentRequired = true, depth = 0) => {
    const s = resolve(schema);
    const fields = [], lists = [];
    if (!s || s.type !== 'object' && !s.properties) return { fields, lists };
    for (const [name, raw] of Object.entries(s.properties ?? {})) {
      const p = resolve(raw);
      if (!p) continue;
      const key = prefix ? `${prefix}.${name}` : name;
      const required = parentRequired && (s.required ?? []).includes(name);
      if (p.type === 'array') {
        const item = resolve(p.items);
        if (item && (item.type === 'object' || item.properties) && depth === 0) {
          const inner = walk(item, '', true, 1);
          lists.push({ key, label: human(name), required, fields: inner.fields });
        }
      } else if (p.type === 'object' || p.properties) {
        if (depth < 1 && !p.additionalProperties) {
          const inner = walk(p, key, required, depth + 1);
          fields.push(...inner.fields);
        }
      } else {
        const f = { key, label: human(name), kind: kindOf(p), required };
        const o = optionsOf(p);
        if (o) f.options = o;
        fields.push(f);
      }
    }
    return { fields, lists };
  };
  const out = [];
  for (const [path, item] of Object.entries(api.paths ?? {})) {
    const op = item.post;
    const schema = op?.requestBody?.content?.['application/json']?.schema;
    if (!schema) continue;
    if (LEFT_OUT.some(p => path === p || path.startsWith(p + '/'))) continue;
    const targets = SLUGS[path] ? SLUGS[path].map(([slug, label]) => [path.replace(/\{[^}]+\}/, slug), label]) : path.includes('{') ? [] : [[path, null]];
    for (const [p, label] of targets) {
      const { fields, lists } = walk(schema);
      if (!fields.length && !lists.length) continue;
      const parts = p.replace(/^\/api\//, '').split('/');
      out.push({ path: p, group: human(parts[0]), label: label ?? human(parts.slice(1).join(' ') || parts[0]), fields, lists });
    }
  }
  out.sort((a, b) => a.group.localeCompare(b.group) || a.label.localeCompare(b.label));
  return out;
}
