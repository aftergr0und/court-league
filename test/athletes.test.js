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
  assert.deepEqual(cur, { defense: 75, speed: 90, attack: 60, penetration: 2, toss: 68 }); // (12/14) 세터 토스: 토스가 없던 세터는 예전 방어·공격 평균(135)이 잠재 토스
});

test('레벨 50 현재 능력치는 잠재능력치와 정확히 일치한다', () => {
  const a = makeS(50);
  assert.deepEqual(athletes.currentStats(a), Object.assign({}, POT, { toss: 135 }));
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
  assert.deepEqual(athletes.currentStats(r.athlete), { defense: 200, speed: 0, attack: 1, penetration: 4, toss: 200 });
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
  assert.deepEqual(roster.S, Object.assign({}, POT, { toss: 135 }));
  assert.ok(roster.L && roster.WS, '빈 자리도 기본 로스터로 채워짐');
});

// ── v15: 등급 · 특성 스텝 · 실효 능력치 ──
const mkA = (over) => {
  const r = athletes.makeAthlete(Object.assign({ id: 'a1', ownerId: 'u1', name: '선수', position: 'WS', potentialStats: { defense: 100, speed: 100, attack: 150, penetration: 2 }, level: 30, createdAt: 0 }, over));
  assert.ok(!r.error, r.error);
  return r.athlete;
};

test('선수 생성: grade는 D/C/B/A/S만 허용하고, 비우면 능력치로 판정한다', () => {
  assert.equal(mkA({ grade: 'S' }).grade, 'S');
  assert.equal(mkA({}).grade, 'B', '비우면 gradeOfStats(WS 점수 130)');
  assert.ok(athletes.makeAthlete({ id: 'x', ownerId: 'u', name: '가', position: 'S', potentialStats: POT, grade: 'Z', createdAt: 0 }).error);
  assert.deepEqual(athletes.GRADES, ['D', 'C', 'B', 'A', 'S', 'S+']); // S+(v25): 도깨비 리그 보상 전용
});

test('선수 생성: traitKey는 명시값(문자열/null)이면 그대로 저장하고, 필드가 없으면(undefined) 만들지 않는다', () => {
  assert.equal('traitKey' in mkA({}), false);
  assert.equal(mkA({ traitKey: null }).traitKey, null);
  assert.equal(mkA({ traitKey: 's1_power' }).traitKey, 's1_power');
  assert.equal('traitKey' in mkA({ traitKey: 'auto' }), false, "'auto'는 예전처럼 필드 없음(해시)");
  assert.ok(athletes.makeAthlete({ id: 'x', ownerId: 'u', name: '가', position: 'S', potentialStats: POT, traitKey: 'cannon', createdAt: 0 }).error, '그 포지션이 못 가지는 특성');
  assert.ok(athletes.makeAthlete({ id: 'x', ownerId: 'u', name: '가', position: 'S', potentialStats: POT, traitKey: 'nope', createdAt: 0 }).error);
});

test('traitOf: step·kind를 함께 주고, 특성 없음(null)이면 null이며, 필드가 없는 객체만 ID 해시로 정해진다', () => {
  const t = athletes.traitOf(mkA({ traitKey: 's2_slugger' }));
  assert.equal(t.key, 's2_slugger'); assert.equal(t.step, 2); assert.equal(t.kind, 'stat');
  assert.ok(t.label && t.desc);
  assert.equal(athletes.traitOf(mkA({ traitKey: 'sky_spike' })).kind, 'active');
  assert.equal(athletes.traitOf(mkA({ traitKey: null })), null);
  assert.equal(athletes.traitKeyOf(mkA({ traitKey: null })), null, '명시한 "없음"은 해시로 채우지 않음');
  const legacy = { id: 'ath_old', position: 'WS' }; // traitKey 필드 자체가 없음
  assert.ok(athletes.traitKeyOf(legacy), '필드가 없으면 예전처럼 ID 해시');
  assert.equal(athletes.traitKeyOf(legacy), athletes.traitKeyOf({ id: 'ath_old', position: 'WS' }));
  assert.equal(athletes.traitKeyOf({ id: 'z', position: 'S', traitKey: 'cannon' }), null, '포지션에 안 맞는 저장값은 무시');
});

test('effectiveStats: 능력치 특성 보너스를 더하고 200을 넘지 않으며, 민첩성 보너스는 리베로만 받는다', () => {
  const B = require('../src/volley').balance.traits; // (보너스 수치는 balance에서 읽어요: 밸런스 조정에 따라 바뀔 수 있음)
  const cur = athletes.currentStats(mkA({ traitKey: null }));
  assert.deepEqual(athletes.effectiveStats(mkA({ traitKey: null })), cur, '특성 없음 → 그대로');
  assert.deepEqual(athletes.effectiveStats(mkA({ traitKey: 'cannon' })), cur, '패시브는 능력치에 영향 없음');
  for (const key of ['s1_power', 's1_guard', 's1_dash', 's2_slugger', 's2_allround', 's2_runner']) {
    const eff = athletes.effectiveStats(mkA({ traitKey: key })); // WS
    for (const k of ['defense', 'speed', 'attack']) assert.equal(eff[k], Math.min(200, cur[k] + (B[key].statBonus[k] || 0)), `${key} ${k}`);
    assert.equal(eff.penetration, cur.penetration, '관통력은 그대로');
  }
  // 상한 200
  const capped = athletes.effectiveStats(mkA({ traitKey: 's2_slugger', potentialStats: { defense: 100, speed: 100, attack: 195, penetration: 2 } }));
  assert.equal(capped.attack, 200);
  // 리베로 민첩성
  const L = (traitKey) => mkA({ position: 'L', traitKey, potentialStats: { defense: 120, speed: 110, attack: 60, penetration: 0, agility: 130 } });
  assert.equal(athletes.effectiveStats(L('s1_agile')).agility, 130 + B.s1_agile.statBonus.agility);
  assert.equal(athletes.effectiveStats(L('s2_acrobat')).agility, 130 + B.s2_acrobat.statBonus.agility);
  assert.equal(athletes.effectiveStats(L('s2_acrobat')).defense, 120 + B.s2_acrobat.statBonus.defense);
  assert.equal(athletes.effectiveStats(L(null)).agility, 130);
  // 리베로가 아니면 민첩성 보너스는 무시: 보너스에 agility가 있는 특성을 억지로 달아도 민첩성 필드가 생기지 않음
  const fake = Object.assign(mkA({ traitKey: null }), { traitKey: 's1_agile' }); // WS는 못 갖는 특성이라 traitKeyOf가 걸러내요
  assert.equal(athletes.effectiveStats(fake).agility, undefined);
  assert.deepEqual(athletes.statBonusOf(fake), {});
  // 현재 능력치 계산 자체는 바뀌지 않음
  assert.deepEqual(athletes.currentStats(mkA({ traitKey: 's1_power' })), cur);
});

test('rosterFromLineup·종합 능력치: 엔진·OVR에는 실효 능력치가 들어가고, 특성은 엔진용 키로 그대로 넘어간다', () => {
  const B = require('../src/volley').balance.traits;
  const s = mkA({ id: 's', position: 'S', traitKey: 's2_tempo', potentialStats: { defense: 100, speed: 100, attack: 100, penetration: 0 } });
  const l = mkA({ id: 'l', position: 'L', traitKey: 'iron', potentialStats: { defense: 100, speed: 100, attack: 60, penetration: 0, agility: 100 } });
  const ws = mkA({ id: 'w', position: 'WS', traitKey: null });
  const roster = athletes.rosterFromLineup({ S: s, L: l, WS: ws });
  assert.equal(roster.S.speed, 100 + (B.s2_tempo.statBonus.speed || 0));
  assert.equal(roster.S.toss, 100 + (B.s2_tempo.statBonus.toss || 0)); // (12/14) 세터는 토스
  assert.deepEqual(roster.L, athletes.currentStats(l));
  assert.deepEqual(athletes.traitsFromLineup({ S: s, L: l, WS: ws }), { S: 's2_tempo', L: 'iron', WS: null });
  assert.equal(athletes.teamOvr(roster).S, athletes.ovrOfStats(roster.S, 'S'));
});

test('기본 선수 특성: starterTraitKey는 그 포지션의 1스텝 능력치 특성 중에서만 ID 해시로 고른다', () => {
  const seen = { S: new Set(), L: new Set(), WS: new Set() };
  for (let i = 0; i < 300; i++) for (const pos of ['S', 'L', 'WS']) {
    const k = athletes.starterTraitKey('ath_' + i, pos);
    const t = require('../src/volley').balance.traits[k];
    assert.equal(t.step, 1); assert.ok(t.pos.includes(pos));
    seen[pos].add(k);
  }
  assert.equal(seen.L.has('s1_agile'), true);
  assert.equal(seen.S.has('s1_agile'), false);
  assert.equal(athletes.starterTraitKey('ath_1', 'S'), athletes.starterTraitKey('ath_1', 'S'));
});