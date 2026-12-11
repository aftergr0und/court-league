'use strict';

const balance = require('./balance');
const players = require('./players');
const { simulateMatch, setWinner } = require('./match');

module.exports = {
  balance,
  simulateMatch,
  setWinner,
  defaultRoster: players.defaultRoster,
  normalizeRoster: players.normalizeRoster,
  normalizeStats: players.normalizeStats,
  hasAgility: players.hasAgility,
  hpMax: players.hpMax,
  speedMps: players.speedMps,
  POSITIONS: players.POSITIONS,
  TACTICS: Object.keys(balance.teamTactics || {}),
};
