const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.DATABASE_URL ||= 'postgresql://x:y@localhost:5432/z';
const webhooks = require('../src/lib/webhooks');

test('sign/verify round-trip', () => {
  const secret = webhooks.generateSecret();
  const body = JSON.stringify({ hello: 'world' });
  const { header } = webhooks.sign(secret, body);
  assert.ok(webhooks.verify(secret, body, header));
});

test('verify rejects tampered body, wrong secret and stale timestamp', () => {
  const secret = 'whsec_test';
  const body = '{"a":1}';
  const { header, timestamp } = webhooks.sign(secret, body);
  assert.equal(webhooks.verify(secret, '{"a":2}', header), false);
  assert.equal(webhooks.verify('whsec_other', body, header), false);
  assert.equal(webhooks.verify(secret, body, header, 300, timestamp + 301), false);
  assert.equal(webhooks.verify(secret, body, undefined), false);
});

test('event matching supports exact, wildcard and namespace wildcards', () => {
  assert.ok(webhooks.matches({ events: ['*'] }, 'rfq.awarded'));
  assert.ok(webhooks.matches({ events: ['rfq.awarded'] }, 'rfq.awarded'));
  assert.ok(webhooks.matches({ events: ['shipment.*'] }, 'shipment.delayed'));
  assert.equal(webhooks.matches({ events: ['shipment.*'] }, 'rfq.created'), false);
});

test('retry backoff grows and is capped', () => {
  assert.equal(webhooks.nextRetryDelaySec(1), 60);
  assert.ok(webhooks.nextRetryDelaySec(3) > webhooks.nextRetryDelaySec(2));
  assert.equal(webhooks.nextRetryDelaySec(99), webhooks.nextRetryDelaySec(6));
});

test('Slack and Teams formats produce chat payloads', () => {
  const event = { type: 'rfq.awarded', data: { rfqNumber: 'RFQ-1', transporterName: 'FastMove', amount: 42000, currency: 'INR' } };
  const slack = webhooks.buildBody({ format: 'SLACK' }, event);
  assert.match(slack.text, /RFQ-1.*FastMove/);
  const teams = webhooks.buildBody({ format: 'TEAMS' }, event);
  assert.equal(teams['@type'], 'MessageCard');
  assert.deepEqual(webhooks.buildBody({ format: 'JSON' }, event), event);
});
