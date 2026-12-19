'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const stages = require('../src/stages');
const volley = require('../src/volley');
const cfg = require('../src/config');
const { createApp } = require('../src/server');

const team = () => ({ S:{defense:130,speed:180,attack:130,penetration:0}, L:{defense:180,speed:130,attack:60,penetration:0,agility:180}, WS:{defense:130,speed:130,attack:180,penetration:3} });
const stamp = (day, hour, minute=0) => Date.UTC(2026,11,day,hour-9,minute);
async function fixture(now) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'court-ds-'));
  const clock={t:now}; const app=createApp({dataFile:path.join(dir,'league.json'),adminPassword:'pw',now:()=>clock.t});
  await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
  const base=`http://127.0.0.1:${app.server.address().port}`;
  const call=async(method,url,{body,token,admin}={})=>{const headers={'Content-Type':'application/json'};if(token)headers['x-token']=token;if(admin)headers['x-admin-token']=admin;const res=await fetch(base+url,{method,headers,body:body?JSON.stringify(body):undefined});return {status:res.status,json:await res.json().catch(()=>({}))};};
  try {
    const ad=(await call('POST','/api/admin/login',{body:{password:'pw'}})).json.adminToken;
    const made=(await call('POST','/api/admin/players',{admin:ad,body:{name:'심해 테스트'}})).json;
    const token=(await call('POST','/api/login',{body:{playerId:made.player.id,pin:made.tempPin}})).json.token;
    return {app,clock,call,token,player:app.store.data.players.find(p=>p.id===made.player.id)};
  } catch(e) { await new Promise(r=>app.server.close(r)); throw e; }
}
async function close(f){await new Promise(r=>f.app.server.close(r));}

test('심해 일정·기본 재료·챕터별 재료 설정', async()=>{
  assert.equal(stages.COSMIC_UNTIL,stamp(19,0)); assert.equal(stages.DEEPSEA_FROM,stamp(19,0)); assert.equal(stages.DEEPSEA_UNTIL,stamp(22,12));
  assert.deepEqual(cfg.SNACK_BAR.recipe,{coral:13,pearl:10,scale:8,tooth:8});
  const f=await fixture(stamp(19,4)); try { const r=await f.call('GET','/api/snack-bar',{token:f.token});assert.deepEqual(r.json.mats,{coral:0,pearl:0,scale:0,tooth:0});assert.equal(r.json.period,'on');assert.equal(r.json.items.length,3);assert.equal(r.json.shark.athlete.name,'샤크');
    const stagesApi=(await f.call('GET','/api/stages',{token:f.token})).json;assert.deepEqual(stagesApi.deepsea.mats,{coral:0,pearl:0,scale:0,tooth:0});const ch=stagesApi.chapters.find(x=>x.id==='deepsea');assert.deepEqual(ch.stages.find(x=>x.id==='ds_angler').material,{key:'coral',name:'산호 조각',win:1,loss:0});assert.equal(ch.stages.find(x=>x.id==='ds_boss').rewardAthlete,null);
    const codex=(await f.call('GET','/api/codex')).json;assert.equal(codex.deepsea.length,3);assert.equal(codex.shark.traitKey,'shark');
    const cosmic=(await f.call('GET','/api/cosmic-market',{token:f.token})).json;assert.equal(cosmic.period,'closed');
  } finally {await close(f);}
  const boundary=await fixture(stamp(19,0));try{assert.equal((await boundary.call('GET','/api/snack-bar',{token:boundary.token})).json.period,'on');const r=await boundary.call('GET','/api/cosmic-market',{token:boundary.token});assert.equal(r.json.period,'closed');}finally{await close(boundary);}
});

test('매점 조합: 재료 부족, 성공 차감, 중복 방지, 기간 제한',async()=>{
  const f=await fixture(stamp(19,4));try{
    f.player.deepsea={mats:{coral:13,pearl:10,scale:8,tooth:7},crafted:false};
    let r=await f.call('POST','/api/snack-bar/craft',{token:f.token,body:{}});assert.equal(r.json.code,'not_enough_materials');
    f.player.deepsea.mats.tooth=8;r=await f.call('POST','/api/snack-bar/craft',{token:f.token,body:{}});assert.equal(r.status,200);assert.equal(r.json.athlete.level,30);assert.equal(f.app.store.data.athletes.find(a=>a.id===r.json.athlete.id).origin,'snack_craft');assert.equal(f.player.deepsea.mats.coral,0);
    r=await f.call('POST','/api/snack-bar/craft',{token:f.token,body:{}});assert.equal(r.json.code,'already_owned');
  }finally{await close(f);}
  const early=await fixture(stamp(18,23));try{const r=await early.call('POST','/api/snack-bar/craft',{token:early.token,body:{}});assert.equal(r.json.code,'snack_market_soon');}finally{await close(early);}
  const late=await fixture(stamp(22,16));try{const r=await late.call('POST','/api/snack-bar/craft',{token:late.token,body:{}});assert.equal(r.json.code,'snack_market_closed');}finally{await close(late);}
});

test('매점 S급 구매 계정당 1회',async()=>{const f=await fixture(stamp(19,4));try{f.player.currency=600000;const items=(await f.call('GET','/api/snack-bar',{token:f.token})).json.items;const id=items[0].legendId;let r=await f.call('POST','/api/snack-bar/buy',{token:f.token,body:{legendId:id}});assert.equal(r.status,200,JSON.stringify(r.json));assert.equal(f.app.store.data.athletes.find(a=>a.id===r.json.athlete.id).origin,'snack');r=await f.call('POST','/api/snack-bar/buy',{token:f.token,body:{legendId:id}});assert.equal(r.json.code,'already_owned');}finally{await close(f);}});

test('재료는 첫 클리어·재경기 승리마다 지급, 10단계 패배는 5점 이상일 때 1개',async()=>{
  const f=await fixture(stamp(19,4));try{
    const db=f.app.store.data, id=f.player.id;
    db.matches.push({id:'pre_maestro',kind:'volley',stage:'maestro',a:id,b:'stg:maestro',status:'done',winnerId:id,econApplied:true,createdAt:0});
    for(const s of stages.STAGES.filter(x=>x.chapter==='deepsea').slice(0,6)) db.matches.push({id:'pre_'+s.id,kind:'volley',stage:s.id,a:id,b:'stg:'+s.id,status:'done',winnerId:id,econApplied:true,createdAt:0});
    const settle=async(stage,win,score)=>{
      const st=await f.call('POST',`/api/stages/${stage}/start`,{token:f.token});assert.equal(st.status,200,JSON.stringify(st.json));
      const m=db.matches.find(x=>x.id===st.json.match.id);m.winnerId=win?m.a:m.b;m.sim.sets=score.map(x=>[x,10-x]);m.sim.endsAt=f.clock.t-1;
      await f.call('GET','/api/state',{token:f.token});return (await f.call('GET',`/api/matches/${m.id}/summary`,{token:f.token})).json;
    };
    for(const [step,key] of [[7,'coral'],[8,'pearl'],[9,'scale']]){const s=stages.STAGES.find(x=>x.chapter==='deepsea'&&x.step===step);const sum=await settle(s.id,true,[3]);assert.deepEqual(sum.stage.materials,[{key,name:({coral:'산호 조각',pearl:'흑진주',scale:'심해 비늘'})[key],n:1}]);assert.equal(f.player.deepsea.mats[key],1);}
    const tooth=stages.STAGES.find(x=>x.chapter==='deepsea'&&x.step===10);
    let sum=await settle(tooth.id,true,[8]);assert.equal(sum.stage.materials[0].n,3);
    sum=await settle(tooth.id,false,[5,3]);assert.equal(sum.stage.materials[0].n,1);
    sum=await settle(tooth.id,false,[4,3]);assert.deepEqual(sum.stage.materials,[]);
  }finally{await close(f);}
});

test('v28 trait definitions and deterministic shark events',()=>{for(const k of ['sand_set','tsunami','tidal_ex','shark'])assert.equal(volley.balance.traits[k].addedIn,28);const r=team();const a=volley.simulateMatch({seed:4881,rosters:[r,r],traits:[{L:'shark'},{}]});const b=volley.simulateMatch({seed:4881,rosters:[r,r],traits:[{L:'shark'},{}]});assert.deepEqual(a.events,b.events);});

// ── v28 엔진 효과(12/17): 모래사장·쓰나미·타이달 디그EX·샤크 ──
const T28 = volley.balance.traits;
const R28 = () => ({ S: { defense: 130, speed: 180, attack: 130, penetration: 0 }, L: { defense: 180, speed: 130, attack: 60, penetration: 0, agility: 180 }, WS: { defense: 130, speed: 130, attack: 180, penetration: 3 } });
const sim28 = (seed, traits, cfg) => volley.simulateMatch({ seed, rosters: [R28(), R28()], traits, cfg });
const ds = (r, phase) => r.events.filter((e) => e.type === 'deepsea' && e.phase === phase);

test('심해 특성 연출은 모든 경기에서, 바닷속 배경은 심해 경기에서만 적용된다', () => {
  const ctx = vm.createContext({ Math, console, location: { search: '' } });
  ctx.window = ctx;
  for (const filename of ['court.js', 'cosmic-fx.js', 'cannon-fx.js', 'ocean-fx.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', filename), 'utf8'), ctx, { filename });
  }
  const replay = (match) => new ctx.CourtReplay.Replay(match.events);
  const shark = replay(sim28(3, [{ L: 'shark' }, {}]));
  assert.ok(shark.ocean?.procs.length);
  assert.equal(shark.ocean.arena, false);
  assert.ok(shark.cutscenes.some(c => c.key === 'shark_fish'));
  assert.ok(shark.ocean.whales.length);
  assert.ok(shark.cinePauses.some(p => p.oceanWhale));
  assert.ok(shark.cosmicCues.some(c => c.fn === 'dsWhaleRise'));

  for (const [pos, trait, list] of [['S', 'sand_set', 'sand'], ['WS', 'tsunami', 'waves'], ['L', 'tidal_ex', 'tidal']]) {
    const rp = replay(sim28(1, [{ [pos]: trait }, {}]));
    assert.ok(rp.ocean?.[list].length, trait);
  }
  assert.equal(replay(sim28(1, [{}, {}])).ocean, undefined);
  assert.equal(replay(sim28(1, [{}, {}], { rules: { theme: 'deepsea' } })).ocean.arena, true);
});

test('샤크: 리시브 성공에서만 발동하고 발동 뒤 30초 쿨타임, 물고기는 우리 스파이크를 받은 상대에게 붙어 출혈을 준다', () => {
  let hits = 0, bleeds = 0, whales = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const r = sim28(seed, [{ L: 'shark' }, {}]);
    const uses = r.events.filter((e) => e.type === 'skill' && e.key === 'shark' && e.phase === 'use');
    for (let i = 1; i < uses.length; i++) assert.ok(uses[i].t - uses[i - 1].t >= T28.shark.fishCdMs, '쿨타임 30초');
    for (const f of ds(r, 'fish')) assert.ok(['piranha', 'whiteshark', 'squid'].includes(f.fish) && f.team === 0);
    for (const h of ds(r, 'fish_hit')) { hits++; const p = r.events.find((e) => e.type === 'match_start').teams[1]; assert.ok(h.until > h.t); assert.ok(String(h.target)); }
    bleeds += r.events.filter((e) => e.type === 'hp_all' && e.cause === 'bleed').length;
    for (const w of ds(r, 'whale')) {
      whales++;
      const pt = r.events.find((e) => e.type === 'point' && e.t >= w.t);
      assert.equal(pt.reason, 'whale'); assert.equal(pt.team, 0); assert.equal(pt.t, w.t + w.landMs);
    }
  }
  assert.ok(hits >= 20, `물고기 ${hits}`); assert.ok(bleeds >= hits, `출혈 ${bleeds}`); assert.ok(whales >= 1, `고래 ${whales}`);
});

test('모래사장·쓰나미·타이달 디그EX: 이벤트가 나오고 효과가 붙는다', () => {
  let sand = 0, waves = 0, heal = 0, dmg = 0, tex = 0;
  for (let seed = 1; seed <= 15; seed++) {
    const r = sim28(seed, [{ S: 'sand_set', WS: 'tsunami' }, { L: 'tidal_ex' }]);
    for (const s of ds(r, 'sand')) { sand++; assert.equal(s.side, 1); assert.equal(s.until - s.t, T28.sand_set.sandMs); }
    waves += ds(r, 'tsunami').length;
    for (const h of ds(r, 'tsunami_hit')) { if (h.heal != null) heal++; if (h.dmg != null) dmg++; }
    tex += r.events.filter((e) => e.type === 'touch' && e.skill === 'tidal_ex').length;
  }
  assert.ok(sand > 10 && waves > 10 && heal > 10 && dmg > 10 && tex > 10, JSON.stringify({ sand, waves, heal, dmg, tex }));
});

test('심해 특성이 없는 경기는 난수를 더 쓰지 않아 예전 버전과 같은 결과(버전 표기만 다름)', () => {
  const a = sim28(77, [{ S: 'zero_tempo' }, { L: 'tidal_dig' }]);
  const b = volley.simulateMatch({ seed: 77, rosters: [R28(), R28()], traits: [{ S: 'zero_tempo' }, { L: 'tidal_dig' }], cfg: { version: 27 } });
  const body = (r) => JSON.stringify(r.events.filter((e) => e.type !== 'match_start'));
  assert.equal(body(a), body(b));
});
