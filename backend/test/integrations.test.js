const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.DATABASE_URL ||= 'postgresql://x:y@localhost:5432/z';
const { _internals } = require('../src/routes/integrations');

test('SSRF guard recognises private and loopback addresses', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.10', '172.16.5.5', '169.254.169.254', '::1', 'fd00::1', '::ffff:10.0.0.1']) {
    assert.equal(_internals.isPrivateIp(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '172.32.0.1', '2606:4700::1111']) {
    assert.equal(_internals.isPrivateIp(ip), false, ip);
  }
});

test('telematics ping validation', () => {
  assert.equal(_internals.pingError({ registrationNo: 'KA01', latitude: 12.9, longitude: 77.6 }), null);
  assert.match(_internals.pingError({ latitude: 12.9, longitude: 77.6 }), /registrationNo/);
  assert.match(_internals.pingError({ deviceId: 'x', latitude: 120, longitude: 77.6 }), /latitude/);
  assert.match(_internals.pingError({ deviceId: 'x', latitude: 1, longitude: 1, recordedAt: 'nope' }), /recordedAt/);
});
