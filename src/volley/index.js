'use strict';

const balance = require('./balance');
const players = require('./players');
const { simulateMatch, setWinner } = require('./match');

module.exports = {
  balance,
  supportsExtraTrait: true, // v23 한계 돌파: traits[team][pos] = { main, extra }
  simulateMatch,
  setWinner,
  defaultRoster: players.defaultRoster,
  normalizeRoster: players.normalizeRoster,
  normalizeStats: players.normalizeStats,
  hasAgility: players.hasAgility,
  hasToss: players.hasToss, // (12/14) 세터 전용 능력치 토스
  legacyToss: players.legacyToss,
  hpMax: players.hpMax,
  speedMps: players.speedMps,
  ampStat: players.ampStat,
  POSITIONS: players.POSITIONS,
  TACTICS: Object.keys(balance.teamTactics || {}),
};
