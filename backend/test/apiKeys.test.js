const { test } = require('node:test');
const assert = require('node:assert/strict');
const { generateKey, hashKey, checkPolicy } = require('../src/lib/apiKeys');

test('generated keys hash deterministically and embed their prefix', () => {
  const { key, prefix, keyHash } = generateKey();
  assert.match(key, /^hs_live_[0-9a-f]{8}_/);
  assert.ok(key.includes(prefix));
  assert.equal(hashKey(key), keyHash);
});

test('policy is default-deny and scope-gated', () => {
  const key = { scopes: ['shipments:read', 'telematics:write'] };
  assert.equal(checkPolicy(key, 'GET', '/api/shipments?page=1').allowed, true);
  assert.equal(checkPolicy(key, 'GET', '/api/v1/shipments/abc').allowed, true);
  assert.equal(checkPolicy(key, 'POST', '/api/integrations/telematics/ping').allowed, true);
  assert.equal(checkPolicy(key, 'POST', '/api/shipments').allowed, false);
  assert.equal(checkPolicy(key, 'GET', '/api/users').allowed, false);
  assert.equal(checkPolicy(key, 'GET', '/api/integrations/api-keys').allowed, false);
  assert.equal(checkPolicy(key, 'GET', '/api/goods').allowed, true);
});
