'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const athletes = require('../src/athletes');
const progression = require('../src/progression');

const POT = { defense: 150, speed: 180, attack: 120, penetration: 2 };

function makeS(level) {
  const r = athletes.makeAthlete({ id: 'a1', ownerId: 'u1', name: '이도현', position: 'S', potentialStats: POT, level, createdAt: 0 });
  assert.ok(!r.error, r.error);
  return r.athlete;
}

test('레벨 1 현재 능력치는 잠재능력치의 50%다', () => {
  const a = makeS(1);
  const cur = athletes.currentStats(a);
  assert.deepEqual(cur, { defense: 75, speed: 90, attack: 60, penetration: 2 });
});

test('레벨 50 현재 능력치는 잠재능력치와 정확히 일치한다', () => {
  const a = makeS(50);
  assert.deepEqual(athletes.currentStats(a), POT);
});

test('레벨이 올라갈수록 현재 능력치도 올라가고, 관통력은 레벨과 무관하다', () => {
  const lo = athletes.currentStats(makeS(10));
  const hi = athletes.currentStats(makeS(40));
  assert.ok(hi.defense > lo.defense);
  assert.ok(hi.speed > lo.speed);
  assert.ok(hi.attack > lo.attack);
  assert.equal(lo.penetration, 2);
  assert.equal(hi.penetration, 2);
});

test('레벨은 1~30 범위로 정리된다(최고 레벨 30)', () => {
  assert.equal(progression.clampLevel(0), 1);
  assert.equal(progression.clampLevel(-5), 1);
  assert.equal(progression.clampLevel(999), 30);
  assert.equal(progression.clampLevel(25.6), 26);
});

test('선수 생성: 잘못된 포지션·빈 이름·숫자가 아닌 능력치를 거부한다', () => {
  assert.ok(athletes.makeAthlete({ id: 'x', ownerId: 'u', name: '가', position: 'GK', potentialStats: POT, createdAt: 0 }).error, '잘못된 포지션 거부');
  assert.ok(athletes.makeAthlete({ id: 'x', ownerId: 'u', name: '', position: 'S', potentialStats: POT, createdAt: 0 }).error, '빈 이름 거부');
  assert.ok(athletes.makeAthlete({ id: 'x', ownerId: 'u', name: '가', position: 'S', potentialStats: { defense: 'x', speed: 1, attack: 1 }, createdAt: 0 }).error, '숫자가 아닌 능력치 거부');
});

test('잠재능력치가 범위를 벗어나면 0~200으로 정리된다(거부하지 않음)', () => {
  const r = athletes.makeAthlete({ id: 'x', ownerId: 'u', name: '가', position: 'S', potentialStats: { defense: 500, speed: -3, attack: 1, penetration: 9 }, level: 50, createdAt: 0 });
  assert.ok(!r.error);
  assert.deepEqual(athletes.currentStats(r.athlete), { defense: 200, speed: 0, attack: 1, penetration: 4 });
});

test('잠재능력치 0, 200 모두 선수 생성에 쓸 수 있다', () => {
  const r = athletes.makeAthlete({ id: 'x', ownerId: 'u', name: '가', position: 'L', potentialStats: { defense: 0, speed: 200, attack: 0, penetration: 0 }, level: 50, createdAt: 0 });
  assert.ok(!r.error);
  // 리베로는 민첩성(리베로 전용)이 붙고, 입력하지 않으면 기본값 100
  assert.deepEqual(athletes.currentStats(r.athlete), { defense: 0, speed: 200, attack: 0, penetration: 0, agility: 100 });
  const r2 = athletes.makeAthlete({ id: 'y', ownerId: 'u', name: '나', position: 'L', potentialStats: { defense: 0, speed: 200, attack: 0, penetration: 0, agility: 200 }, level: 50, createdAt: 0 });
  assert.equal(athletes.currentStats(r2.athlete).agility, 200);
  const r3 = athletes.makeAthlete({ id: 'z', ownerId: 'u', name: '다', position: 'WS', potentialStats: { defense: 0, speed: 200, attack: 0, penetration: 0, agility: 200 }, level: 50, createdAt: 0 });
  assert.equal(athletes.currentStats(r3.athlete).agility, undefined, '리베로가 아니면 민첩성은 저장·사용하지 않음');
});

test('선수단 구성: 포지션 불일치를 거부한다', () => {
  const wsAthlete = athletes.makeAthlete({ id: 'ws1', ownerId: 'u1', name: '윙', position: 'WS', potentialStats: POT, level: 10, createdAt: 0 }).athlete;
  const athletesById = new Map([['ws1', wsAthlete]]);
  const r = athletes.validateLineup({
    lineup: { S: 'ws1', L: 'ws1', WS: 'ws1' },
    ownedAthleteIds: ['ws1'],
    athletesById,
  });
  assert.ok(r.error);
});

test('선수단 구성: 타인 소유 선수를 배치할 수 없다', () => {
  const other = athletes.makeAthlete({ id: 'o1', ownerId: 'u2', name: '남의것', position: 'S', potentialStats: POT, level: 10, createdAt: 0 }).athlete;
  const athletesById = new Map([['o1', other]]);
  const r = athletes.validateLineup({ lineup: { S: 'o1', L: 'x', WS: 'y' }, ownedAthleteIds: ['x', 'y'], athletesById });
  assert.ok(r.error, '소유하지 않은 선수는 거부');
});

test('선수단 구성: 같은 선수를 여러 포지션에 중복 배치할 수 없다', () => {
  const s = athletes.makeAthlete({ id: 's1', ownerId: 'u1', name: '세터', position: 'S', potentialStats: POT, level: 10, createdAt: 0 }).athlete;
  const athletesById = new Map([['s1', s]]);
  const r = athletes.validateLineup({ lineup: { S: 's1', L: 's1', WS: 's1' }, ownedAthleteIds: ['s1'], athletesById });
  assert.ok(r.error);
});

test('선수단 구성: 세 포지션이 모두 본인 소유·올바른 포지션이면 통과한다', () => {
  const s = athletes.makeAthlete({ id: 's1', ownerId: 'u1', name: '세터', position: 'S', potentialStats: POT, level: 10, createdAt: 0 }).athlete;
  const l = athletes.makeAthlete({ id: 'l1', ownerId: 'u1', name: '리베로', position: 'L', potentialStats: POT, level: 10, createdAt: 0 }).athlete;
  const ws = athletes.makeAthlete({ id: 'w1', ownerId: 'u1', name: '윙', position: 'WS', potentialStats: POT, level: 10, createdAt: 0 }).athlete;
  const athletesById = new Map([['s1', s], ['l1', l], ['w1', ws]]);
  const r = athletes.validateLineup({ lineup: { S: 's1', L: 'l1', WS: 'w1' }, ownedAthleteIds: ['s1', 'l1', 'w1'], athletesById });
  assert.ok(r.ok);
});

test('rosterFromLineup: 빈 포지션은 기본 로스터로 대신한다', () => {
  const s = athletes.makeAthlete({ id: 's1', ownerId: 'u1', name: '세터', position: 'S', potentialStats: POT, level: 50, createdAt: 0 }).athlete;
  const roster = athletes.rosterFromLineup({ S: s, L: null, WS: undefined });
  assert.deepEqual(roster.S, POT);
  assert.ok(roster.L && roster.WS, '빈 자리도 기본 로스터로 채워짐');
});
