// API keys for system-to-system integrations (ERP, WMS, telematics/GPS vendors).
// Format: hs_live_<prefix>_<secret>. Only the SHA-256 hash is stored.

const crypto = require('crypto');

const SCOPES = {
  'shipments:read': 'Read shipments and their tracking timeline',
  'shipments:write': 'Create and update shipments',
  'tracking:write': 'Post tracking events to shipments',
  'telematics:write': 'Push GPS pings from vehicles / devices',
  'rfq:read': 'Read RFQs',
  'fleet:read': 'Read vehicles and drivers',
  'invoices:read': 'Read invoices',
};

function hashKey(key) {
  return crypto.createHash('sha256').update(key).digest('hex');
}

function generateKey() {
  const prefix = crypto.randomBytes(4).toString('hex');
  const secret = crypto.randomBytes(24).toString('base64url');
  const key = `hs_live_${prefix}_${secret}`;
  return { key, prefix, keyHash: hashKey(key) };
}

function hasScope(apiKey, scope) {
  return apiKey.scopes.includes('*') || apiKey.scopes.includes(scope);
}

// Default-deny policy: an API key may only call endpoints listed here, and only with
// the matching scope. `null` scope = any valid key (read-only reference data).
const POLICY = [
  { method: 'GET', re: /^\/api\/(goods|routes|companies)(\/|$)/, scope: null },
  { method: 'GET', re: /^\/api\/shipments(\/|$)/, scope: 'shipments:read' },
  { method: 'POST', re: /^\/api\/shipments\/[^/]+\/tracking$/, scope: 'tracking:write' },
  { method: 'POST', re: /^\/api\/shipments\/?$/, scope: 'shipments:write' },
  { method: 'PUT', re: /^\/api\/shipments\/[^/]+$/, scope: 'shipments:write' },
  { method: 'POST', re: /^\/api\/shipments\/[^/]+\/pod$/, scope: 'shipments:write' },
  { method: 'GET', re: /^\/api\/rfq(\/|$)/, scope: 'rfq:read' },
  { method: 'GET', re: /^\/api\/(fleet|drivers)(\/|$)/, scope: 'fleet:read' },
  { method: 'GET', re: /^\/api\/invoices(\/|$)/, scope: 'invoices:read' },
  { method: 'POST', re: /^\/api\/integrations\/telematics\/pings?$/, scope: 'telematics:write' },
];

/** @returns {{allowed: boolean, scope?: string}} */
function checkPolicy(apiKey, method, url) {
  const path = (url.split('?')[0].replace(/\/+$/, '') || '/').replace(/^\/api\/v1(\/|$)/, '/api$1');
  const rule = POLICY.find((r) => r.method === method && r.re.test(path));
  if (!rule) return { allowed: false };
  if (rule.scope === null) return { allowed: true };
  return { allowed: hasScope(apiKey, rule.scope), scope: rule.scope };
}

module.exports = { SCOPES, hashKey, generateKey, hasScope, checkPolicy };
