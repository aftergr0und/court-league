'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { migrateToCurrent, CURRENT_VERSION } = require('./migrate');

// 파일 하나(JSON)에 모든 데이터를 저장합니다. 20~30명 규모에는 충분하고, 따로 설치할 것이 없습니다.
// 쓸 때는 임시 파일에 먼저 쓴 뒤 이름을 바꿔서, 도중에 꺼져도 파일이 깨지지 않게 합니다.
class Store {
  constructor(file) {
    this.file = file;
    this.rev = 0;
    this.lastBackupDay = '';
    this.migrated = false;
    this.data = this.load();
    // 마이그레이션이 있었다면 즉시 저장해서, 다음에 켤 때 같은 변환을 다시 하지 않게 합니다.
    if (this.migrated) this.save();
  }

  load() {
    const fresh = { version: CURRENT_VERSION, players: [], matches: [], sessions: {}, athletes: [], transactions: [], market: [], legends: [] };
    // market(선수 시장 매물)은 예전 파일에 없으면 빈 배열로 시작합니다. 기존 데이터를 바꾸는 변환이 아니라
    // 빈 목록을 하나 더하는 것뿐이라 데이터 버전은 올리지 않아요.
    let raw;
    try {
      raw = fs.readFileSync(this.file, 'utf8');
    } catch (e) {
      if (e.code === 'ENOENT') return fresh;
      throw e;
    }
    let data;
    try {
      data = Object.assign({}, fresh, JSON.parse(raw));
    } catch (e) {
      // 깨진 파일을 빈 데이터로 덮어쓰지 않도록, 알리고 멈춥니다.
      throw new Error(`데이터 파일을 읽을 수 없어요: ${this.file} (${e.message}). 백업(.bak) 파일로 되돌려 주세요.`);
    }
    if ((data.version || 1) < CURRENT_VERSION) {
      // 구조가 바뀌는 변환이라 실패하면 원본을 건드리지 않습니다. 먼저 변환 전 복사본을 남겨요.
      const fromV = data.version || 1;
      const pre = `${this.file}.premigrate-v${fromV}-${Date.now()}.bak`;
      if (!fs.existsSync(pre)) fs.writeFileSync(pre, raw);
      data = migrateToCurrent(data);
      this.migrated = true;
      console.log(`데이터를 버전 ${fromV}에서 ${data.version}로 옮겼어요. (변환 전 파일: ${pre})`);
    }
    return data;
  }

  save() {
    const dir = path.dirname(this.file);
    fs.mkdirSync(dir, { recursive: true });
    this.backupOncePerDay();
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.file);
    this.rev += 1;
  }

  // 하루에 한 번, 저장 직전 상태를 league.json.YYYY-MM-DD.bak 으로 남깁니다.
  backupOncePerDay() {
    const day = new Date().toISOString().slice(0, 10);
    if (day === this.lastBackupDay) return;
    this.lastBackupDay = day;
    if (!fs.existsSync(this.file)) return;
    const bak = `${this.file}.${day}.bak`;
    if (!fs.existsSync(bak)) fs.copyFileSync(this.file, bak);
  }
}

module.exports = { Store };
