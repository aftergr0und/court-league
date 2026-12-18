'use strict';
// 랭크 가상 상대 사다리: 테마 팀 구성이 올바른지(특성 키·포지션·빌드·결정성).
const test = require('node:test');
const assert = require('node:assert/strict');
const bots = require('../src/bots');
const practice = require('../src/practice');
const athletes = require('../src/athletes');
const volley = require('../src/volley');
const league = require('../src/league');
const cfg = require('../src/config');

const THEMES = ['hunt', 'storm', 'fortress', 'trick', 'precision', 'flame', 'tide', 'shadow'];

test('사다리: 40팀 이상, 이름·ID·점수가 겹치지 않고 점수 오름차순', () => {
  assert.ok(bots.TEAMS.length >= 40, `팀 수 ${bots.TEAMS.length}`);
  assert.equal(new Set(bots.TEAMS.map((t) => t.id)).size, bots.TEAMS.length);
  assert.equal(new Set(bots.TEAMS.map((t) => t.name)).size, bots.TEAMS.length);
  assert.equal(new Set(bots.TEAMS.map((t) => t.rating)).size, bots.TEAMS.length);
  for (let i = 1; i < bots.TEAMS.length; i++) assert.ok(bots.TEAMS[i].rating > bots.TEAMS[i - 1].rating);
  assert.ok(bots.TEAMS[0].rating >= 300 && bots.TEAMS[bots.TEAMS.length - 1].rating <= 1300);
  assert.equal(bots.ratingOf('rbot:sprout'), 450);
  assert.equal(bots.ratingOf('rbot:ironclad'), 1300);
  assert.equal(bots.ratingOf('rbot:olympus'), 1225);
});

test('사다리: 세부 티어 15칸마다 가상 팀이 하나 이상 있고, 이웃 팀과의 점수 차는 10~50', () => {
  const idx = new Set(bots.TEAMS.map((t) => league.tierIndex(t.rating)));
  for (let i = 0; i < 15; i++) assert.ok(idx.has(i), `세부 티어 ${i}에 가상 팀 없음`);
  for (let i = 1; i < bots.TEAMS.length; i++) {
    const d = bots.TEAMS[i].rating - bots.TEAMS[i - 1].rating;
    assert.ok(d >= 10 && d <= 50, `${bots.TEAMS[i - 1].id}→${bots.TEAMS[i].id}: ${d}`);
  }
});

test('사다리: 필수 테마가 모두 있고, 모든 팀에 테마·한 줄 소개가 있다', () => {
  for (const t of bots.TEAMS) {
    assert.ok(t.theme && t.themeName && t.tagline, `${t.id}: 테마/소개 누락`);
    assert.ok(t.name && t.rating > 0 && t.tactic && t.grade && t.level >= 1);
  }
  const have = new Set(bots.TEAMS.map((t) => t.theme));
  for (const th of THEMES) assert.ok(have.has(th), `테마 없음: ${th}`);
  assert.ok(bots.TEAMS.filter((t) => t.theme === 'hunt').some((t) => t.traits.S === 'hunt_set' && t.traits.L === 'poacher' && t.traits.WS === 'hunt_exec'));
});

test('사다리: 브론즈~다이아 티어마다 서로 다른 테마의 상대가 3팀 이상, 사다리 꼭대기는 마스터', () => {
  // (12/12 마스터·정복자 추가: 그 위 강한 팀들은 스테이지 전용이에요)
  assert.equal(league.tierOf(bots.TEAMS[bots.TEAMS.length - 1].rating, cfg.TIERS, cfg.TIER_DIVISIONS).id, 'master');
  for (const tier of cfg.TIERS.filter((t) => t.id !== 'master' && t.id !== 'conqueror')) {
    const mine = bots.TEAMS.filter((t) => league.tierOf(t.rating, cfg.TIERS, cfg.TIER_DIVISIONS).id === tier.id);
    assert.ok(new Set(mine.map((t) => t.theme)).size >= 3, `${tier.id}: ${mine.map((t) => t.id).join(',')}`);
  }
});

test('사다리: 특성 키가 밸런스에 있고 포지션에 맞으며 팀이 만들어진다', () => {
  const T = volley.balance.traits;
  for (const d of bots.DEFS) {
    for (const pos of athletes.POSITIONS) {
      const [name, key] = d.members[pos];
      assert.ok(name, `${d.id}/${pos} 이름`);
      if (key) {
        assert.ok(T[key], `${d.id}/${pos}: 특성 ${key} 없음`);
        assert.ok(T[key].pos.includes(pos), `${d.id}/${pos}: ${key}는 이 포지션 특성이 아니에요`);
      }
    }
    const team = bots.getBot(d.id);
    assert.ok(team && team.roster && team.roster.S && team.roster.L && team.roster.WS, d.id);
    assert.ok(volley.TACTICS.includes(team.tactic), `${d.id} 전술`);
    for (const pos of athletes.POSITIONS) assert.equal(team.traits[pos], d.members[pos][1] || null);
  }
});

test('사다리: 같은 정의로 다시 만들면 똑같다(결정적)', () => {
  for (const d of bots.DEFS) {
    const again = practice.build(Object.assign({ desc: d.tagline }, d), bots.RBOT_PREFIX);
    const t = bots.getBot(d.id);
    assert.deepEqual(again.roster, t.roster);
    assert.deepEqual(again.traits, t.traits);
    assert.equal(again.style, t.style);
    assert.equal(again.botId, 'rbot:' + d.id);
  }
});

test('사다리: 목록 요약에 테마·소개·포지션별 특성이 들어 있다', () => {
  const list = bots.list();
  assert.equal(list.length, bots.TEAMS.length);
  for (const b of list) {
    assert.ok(b.theme && b.themeName && b.tagline);
    for (const pos of athletes.POSITIONS) assert.ok(b.members[pos].name);
  }
  const crimson = list.find((b) => b.id === 'crimson');
  assert.equal(crimson.themeName, '사냥꾼');
  assert.equal(crimson.members.S.trait.key, 'hunt_set');
});

test('사다리: 소개·선수 이름이 예전 특성 이름(철벽 돼요·불꽃 심장·밀렵꾼·3스텝)을 쓰지 않는다 (v22 개명)', () => {
  const OLD = ['받는 순간 철벽', '불꽃 심장', '밀렵꾼', '3스텝', '4스텝', '2~3스텝'];
  for (const d of bots.DEFS) {
    const text = [d.tagline, ...Object.values(d.members).map((m) => m[0])].join(' ');
    for (const w of OLD) assert.ok(!text.includes(w), `${d.id}: 옛 표현 "${w}"`);
  }
  for (const t of practice.TEAMS) for (const w of OLD) assert.ok(!t.desc.includes(w), `${t.id}: 옛 표현 "${w}"`);
});

test('사다리: v22 승급 특성(철벽 블록·캐논 EX·헌터 토스·철벽 디그·헌터 EX) 팀은 점수에 맞게 낮은 레벨로 보정돼 있다', () => {
  const byId = (id) => bots.DEFS.find((d) => d.id === id);
  // 시뮬레이션 보정값: 4단계 특성 팀은 같은 점수대의 3단계 팀보다 레벨이 낮다
  assert.ok(byId('rampart').level <= 18 && byId('aurora').level <= 28 && /* 12/18 캐논 샷 2번 너프 보정 */ byId('crimson').level <= 26);
  assert.equal(byId('rampart').members.S[1], 'wall');
  assert.equal(byId('rampart').members.L[1], 'iron_wall_dig');
  assert.equal(byId('aurora').members.WS[1], 'cannon');
  assert.ok(volley.balance.traits.cannon.step === 4 && volley.balance.traits.hunt_exec.step === 4);
});

test('사다리: 한 칸 건너 두 팀(점수 차 40 이상)의 맞대결에서 높은 점수 팀이 더 자주 이긴다(240판, 좌우 교대)', () => {
  const T = bots.TEAMS; const N = 240;
  for (let i = 2; i < T.length; i++) {
    const A = T[i], B = T[i - 2]; let w = 0;
    for (let g = 0; g < N; g++) {
      const s = g % 2;
      const r = volley.simulateMatch({
        seed: 4000 + g * 7919 + i,
        rosters: s === 0 ? [A.roster, B.roster] : [B.roster, A.roster],
        tactics: s === 0 ? [A.tactic, B.tactic] : [B.tactic, A.tactic],
        traits: s === 0 ? [A.traits, B.traits] : [B.traits, A.traits],
        styles: s === 0 ? [A.style, B.style] : [B.style, A.style],
      });
      if (r.winner === s) w++;
    }
    assert.ok(w / N > 0.5, `${A.id} vs ${B.id}: ${(100 * w / N).toFixed(0)}%`);
  }
});
