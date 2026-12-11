'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const auth = require('../src/auth');

test('PIN 해시: 올바른 PIN만 검증을 통과하고, 평문은 해시 안에 남지 않는다', () => {
  const h = auth.hashPin('4321');
  assert.ok(auth.verifyPin('4321', h));
  assert.ok(!auth.verifyPin('1234', h));
  assert.ok(!JSON.stringify(h).includes('4321'), '해시 결과에 평문 PIN이 그대로 들어있지 않음');
});

test('PIN 해시: 같은 PIN이라도 매번 다른 솔트로 해시가 달라진다', () => {
  const a = auth.hashPin('0000');
  const b = auth.hashPin('0000');
  assert.notEqual(a.hash, b.hash);
  assert.notEqual(a.salt, b.salt);
  assert.ok(auth.verifyPin('0000', a) && auth.verifyPin('0000', b));
});

test('PIN 해시: 깨지거나 없는 해시는 항상 실패로 처리한다(예외를 던지지 않음)', () => {
  assert.equal(auth.verifyPin('1234', null), false);
  assert.equal(auth.verifyPin('1234', {}), false);
  assert.equal(auth.verifyPin('1234', { salt: 'zz', hash: 'zz' }), false);
});

test('PIN 형식 검사: 지정한 자릿수의 숫자만 통과한다', () => {
  assert.ok(auth.isValidPinFormat('1234', 4));
  assert.ok(!auth.isValidPinFormat('123', 4));
  assert.ok(!auth.isValidPinFormat('12345', 4));
  assert.ok(!auth.isValidPinFormat('12a4', 4));
  assert.ok(!auth.isValidPinFormat('', 4));
  assert.ok(!auth.isValidPinFormat(null, 4));
});
