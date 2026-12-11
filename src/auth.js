'use strict';

// 사용자 로그인 PIN의 해시 저장·검증. 평문 PIN은 저장하지 않습니다.
// scrypt(내장 모듈, 외부 의존성 없음)로 해시하고, 비교는 timingSafeEqual로 합니다.
// PIN은 자릿수가 적어(보통 4자리) 해시 자체가 오프라인 전수조사를 막아 주진 않습니다.
// 그래서 실제 방어는 로그인 시도 횟수 제한(server.js)이 맡습니다.

const crypto = require('node:crypto');

function hashPin(pin) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(pin), salt, 32);
  return { salt: salt.toString('hex'), hash: hash.toString('hex') };
}

function verifyPin(pin, pinHash) {
  if (!pinHash || !pinHash.salt || !pinHash.hash) return false;
  let salt, expected;
  try {
    salt = Buffer.from(pinHash.salt, 'hex');
    expected = Buffer.from(pinHash.hash, 'hex');
  } catch (e) { return false; }
  if (!expected.length) return false;
  const actual = crypto.scryptSync(String(pin), salt, expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

function isValidPinFormat(raw, digits) {
  const s = String(raw == null ? '' : raw).trim();
  return new RegExp(`^\\d{${digits}}$`).test(s);
}

module.exports = { hashPin, verifyPin, isValidPinFormat };
