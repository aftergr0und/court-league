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

test('사다리: 23팀 이상, 이름·ID·점수가 겹치지 않고 점수 오름차순', () => {
  assert.ok(bots.TEAMS.length >= 23, `팀 수 ${bots.TEAMS.length}`);
  assert.equal(new Set(bots.TEAMS.map((t) => t.id)).size, bots.TEAMS.length);
  assert.equal(new Set(bots.TEAMS.map((t) => t.name)).size, bots.TEAMS.length);
  assert.equal(new Set(bots.TEAMS.map((t) => t.rating)).size, bots.TEAMS.length);
  for (let i = 1; i < bots.TEAMS.length; i++) assert.ok(bots.TEAMS[i].rating > bots.TEAMS[i - 1].rating);
  assert.ok(bots.TEAMS[0].rating >= 400 && bots.TEAMS[bots.TEAMS.length - 1].rating <= 1300);
  assert.equal(bots.ratingOf('rbot:sprout'), 450);
  assert.equal(bots.ratingOf('rbot:olympus'), 1250);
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

test('사다리: 모든 티어에 서로 다른 테마의 상대가 3팀 이상', () => {
  for (const tier of cfg.TIERS) {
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
