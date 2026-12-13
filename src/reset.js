'use strict';
// 리그 초기화(계정만 남기기). scripts/reset-records.js 와 관리자 화면(POST /api/admin/reset-league)이 함께 씁니다.
//
// 남기는 것: 플레이어 계정(이름·PIN·자동 수락·활성 여부), 로그인 세션, 예전 시장 매물 목록, S급 캐릭터 풀(db.legends)
// 지우는 것: 경기 기록, 재화 거래 내역, 경기 영상, 시장·상점에서 산 선수 / 관리자가 지급한 선수 / 방출·기타 선수
// 되돌리는 것: 재화 → 처음 지급액, 선수단 → 기본 선수 3명(C급 + 1스텝 특성, 시작 레벨, 경험치 0), 전술, 상점 상태,
//             팔린 예전 시장 매물 → '판매 중'
const fs = require('fs');
const path = require('path');
const cfg = require('./config');
const progression = require('./progression');
const athletesLib = require('./athletes');

const POS = ['S', 'L', 'WS'];

// db를 제자리에서 바꾸고 db와 요약을 돌려줘요. 기본 선수를 못 찾는 플레이어가 있으면 아무것도 바꾸기 전에 예외를 던져요.
function resetLeague(db, opts = {}) {
  const now = opts.now || Date.now;
  const players = db.players || [];
  const athletes = db.athletes || [];
  const market = Array.isArray(db.market) ? db.market : [];

  // 산 선수(시장 매물에 연결됐거나 상점/특성 시드가 있는 선수)와 관리자 지급 선수는 기본 선수가 아니에요.
  const excluded = new Set(market.map((l) => l.athleteId).filter(Boolean));
  for (const a of athletes) if (a.traitSeed || a.origin === 'shop' || a.origin === 'admin') excluded.add(a.id);

  // 1) 검증(아직 아무것도 바꾸지 않음): 플레이어마다 포지션별로 가장 먼저 만들어진 기본 선수
  const picks = [];
  for (const p of players) {
    const mine = athletes
      .filter((a) => (a.ownerId === p.id || a.releasedFrom === p.id) && !excluded.has(a.id)) // 덱에서 빠져 방출된 기본 선수도 되살려요
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    const lineup = {};
    for (const pos of POS) {
      const a = mine.find((x) => x.position === pos);
      if (!a) throw new Error(`${p.name}: 기본 ${pos} 선수를 찾지 못했어요. 초기화를 멈춥니다(데이터는 바뀌지 않았어요).`);
      lineup[pos] = a;
    }
    picks.push({ p, lineup });
  }

  // 2) 적용
  for (const l of market) {
    if (l.status === 'sold') {
      l.status = 'on_sale';
      delete l.soldTo; delete l.soldAt; delete l.athleteId;
      l.updatedAt = now();
    }
  }
  const keep = new Set();
  const summaryPlayers = [];
  for (const { p, lineup } of picks) {
    const ids = {};
    for (const pos of POS) {
      const a = lineup[pos];
      a.level = progression.START_LEVEL; a.exp = 0;
      a.grade = 'C'; a.traitKey = athletesLib.starterTraitKey(a.id, pos);
      delete a.usage; delete a.limitBreak; delete a.extraTraitKey; delete a.extraPending; delete a.extraDraws; delete a.enhance; // 한계 돌파·강화 기록도 처음으로
      a.ownerId = p.id; delete a.releasedAt; delete a.releasedFrom;
      keep.add(a.id);
      ids[pos] = a.id;
    }
    p.lineup = ids;
    p.ownedAthleteIds = [ids.S, ids.L, ids.WS];
    p.currency = cfg.ECONOMY.startCurrency;
    p.effort = 0;
    delete p.tactic;
    delete p.shop;
    summaryPlayers.push({ name: p.name, currency: p.currency, lineup: POS.map((k) => lineup[k].name) });
  }
  const removedAthletes = athletes.filter((a) => !keep.has(a.id)).map((a) => a.name);
  db.athletes = athletes.filter((a) => keep.has(a.id));
  const removedMatches = (db.matches || []).length;
  const removedTx = (db.transactions || []).length;
  db.matches = [];
  db.transactions = [];
  return { db, summary: { removedMatches, removedTx, removedAthletes, players: summaryPlayers } };
}

// 경기 영상 파일(*.json) 삭제. 폴더가 없으면 아무것도 안 해요. 지운 개수를 돌려줘요.
function clearReplays(replayDir) {
  let n = 0;
  if (replayDir && fs.existsSync(replayDir)) {
    for (const f of fs.readdirSync(replayDir)) if (f.endsWith('.json')) { fs.unlinkSync(path.join(replayDir, f)); n += 1; }
  }
  return n;
}

module.exports = { resetLeague, clearReplays };
