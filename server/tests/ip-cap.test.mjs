import test from 'node:test';
import assert from 'node:assert/strict';
import { createIpPlayerCap } from '../game/ip-cap.js';

const IP = '9.9.9.9', SCOPE = 'run';

test('a failed save for a key does not evict that key when a parallel save for it succeeded', () => {
  const cap = createIpPlayerCap({ max: 2 });
  assert.equal(cap.reserve(IP, SCOPE, 'k1'), true);
  assert.equal(cap.reserve(IP, SCOPE, 'k1'), true);
  cap.commit(IP, SCOPE, 'k1');
  cap.release(IP, SCOPE, 'k1');
  assert.equal(cap.reserve(IP, SCOPE, 'k2'), true);
  cap.commit(IP, SCOPE, 'k2');
  assert.equal(cap.reserve(IP, SCOPE, 'k3'), false);
});

test('a key gives its slot back only once every in-flight save for it has failed', () => {
  const cap = createIpPlayerCap({ max: 1 });
  assert.equal(cap.reserve(IP, SCOPE, 'k1'), true);
  assert.equal(cap.reserve(IP, SCOPE, 'k1'), true);
  cap.release(IP, SCOPE, 'k1');
  assert.equal(cap.reserve(IP, SCOPE, 'k2'), false);
  cap.release(IP, SCOPE, 'k1');
  assert.equal(cap.reserve(IP, SCOPE, 'k2'), true);
});

test('caps are kept apart per address and per scope', () => {
  const cap = createIpPlayerCap({ max: 1 });
  assert.equal(cap.reserve(IP, SCOPE, 'k1'), true);
  assert.equal(cap.reserve(IP, 'night-2', 'k2'), true);
  assert.equal(cap.reserve('8.8.8.8', SCOPE, 'k3'), true);
  assert.equal(cap.reserve(IP, SCOPE, 'k4'), false);
});
