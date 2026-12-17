'use strict';
// (12/13) 자동 S급 캐릭터 풀: 4스텝 특성 하나당 캐릭터 한 명(도깨비 리그 특성 포함, 12/13 Song). S급은 반드시 4스텝 이상(Song).
//  - 상점의 S급 슬롯은 이 풀 + 관리자가 직접 만든 캐릭터(db.legends)에서 나와요. 같은 특성은 한 명만(관리자 캐릭터가 우선).
//  - 능력치는 기존 S급 예시 캐릭터와 비슷한 포지션 점수(약 164~173)로 맞추고, 캐릭터마다 능력치 쏠림·성격·이야기로 개성을 줘요.
//  - id는 'lg_auto_<특성 키>'로 고정이에요(가진 선수 판정·상점 중복 제외에 쓰여요). 바꾸지 마세요.

const L = (traitKey, name, position, potentialStats, story, wsStyle) => Object.assign(
  { id: 'lg_auto_' + traitKey, auto: true, name, position, potentialStats, traitKey, story, active: true, createdAt: 0, updatedAt: 0 },
  wsStyle ? { wsStyle } : {});

const AUTO_LEGENDS = [
  // ── 세터(S) ──
  L('zero_tempo', '찰나', 'S', { defense: 124, speed: 196, attack: 134, penetration: 0 }, '눈 깜짝할 새보다 빠른 토스. 상대가 고개를 돌렸을 땐 이미 공이 꽂혀 있어요.'),
  L('wall', '철옹성', 'S', { defense: 156, speed: 174, attack: 150, penetration: 0 }, '세터치고 유난히 큰 키. 네트 앞에 서면 상대 스파이커들이 한숨부터 쉬어요.'),
  L('hunt_set', '송곳', 'S', { defense: 128, speed: 186, attack: 148, penetration: 0 }, '지친 상대를 귀신같이 찾아내 그쪽으로만 공을 모는 냉정한 사냥꾼 세터예요.'),
  L('dok_ttukttak', '뚝딱이', 'S', { defense: 132, speed: 190, attack: 142, penetration: 0 }, '방망이를 두드리듯 공을 뚝딱 올려 주는 장난꾸러기 세터. 토스 한 번에 공격수가 몰라보게 세져요.'),
  L('counter_set', '되치기', 'S', { defense: 142, speed: 184, attack: 136, penetration: 0 }, '상대가 세게 칠수록 신이 나는 세터. 받아 낸 강타의 힘을 그대로 실어 번개처럼 되돌려 줘요.'), // v26
  L('gravity_set', '중력렌즈', 'S', { defense: 130, speed: 192, attack: 140, penetration: 0 }, '별빛도 휘게 만드는 중력의 세터. 그가 올린 공은 블로커의 손끝을 비껴 휘어 들어가요.'), // v27 코스믹 리그
  L('aurora_set', '새벽빛', 'S', { defense: 136, speed: 188, attack: 138, penetration: 0 }, '새벽 훈련을 한 번도 거른 적 없는 노력파. 그의 토스엔 오로라 같은 궤적이 남아요.'),
  // ── 리베로(L) ──
  L('absolute_guard', '금강', 'L', { defense: 198, speed: 128, attack: 60, penetration: 0, agility: 184 }, '무엇으로도 깨지지 않는 금강석 같은 수비. 아무리 센 강타도 몸으로 받아 내요.'),
  L('iron_wall_dig', '성벽', 'L', { defense: 196, speed: 132, attack: 66, penetration: 0, agility: 180 }, '한 번 자리를 잡으면 성벽처럼 꿈쩍하지 않아요. 연속 강타에도 물러서지 않는 리베로.'),
  L('dok_gamtu', '감투', 'L', { defense: 190, speed: 136, attack: 62, penetration: 0, agility: 188 }, '낡은 감투를 눌러쓰면 감쪽같이 사라졌다 나타나는 리베로. 어디로 쳐도 그 자리에 먼저 와 있어요.'),
  L('riposte_dig', '맞불', 'L', { defense: 188, speed: 138, attack: 76, penetration: 0, agility: 186 }, '불은 불로 끈다는 리베로. 날아온 스파이크를 받아 내자마자 그 자리에서 그대로 상대 코트에 꽂아 버려요.'), // v26
  L('event_horizon', '지평선', 'L', { defense: 194, speed: 134, attack: 60, penetration: 0, agility: 186 }, '그의 앞에선 어떤 강타도 느려져요. 사건의 지평선 너머로 공을 삼켰다가 조용히 세터에게 돌려주는 리베로.'), // v27 코스믹 리그
  L('tidal_dig', '파도', 'L', { defense: 182, speed: 142, attack: 58, penetration: 0, agility: 194 }, '바닷가 모래사장에서 자란 리베로. 밀려오는 공을 파도처럼 덮쳐 받아요.'),
  // ── 윙스파이커(WS) ──
  L('sky_spike', '비상', 'WS', { defense: 132, speed: 150, attack: 192, penetration: 3 }, '어릴 적 꿈은 새가 되는 것. 누구보다 높이 날아올라 하늘에서 공을 내리꽂아요.', 'power'),
  L('cannon', '대포', 'WS', { defense: 130, speed: 134, attack: 198, penetration: 3 }, '어깨 하나로 프로가 된 사나이. 연달아 쏘아 대는 캐논 샷에 상대 코트가 흔들려요.', 'power'),
  L('hunt_exec', '처형자', 'WS', { defense: 138, speed: 146, attack: 190, penetration: 3 }, '지친 상대에게 자비가 없어요. 비틀거리는 순간 두 번 연속 마무리를 꽂아요.', 'allround'),
  L('dok_onefoot', '외다리', 'WS', { defense: 134, speed: 146, attack: 192, penetration: 3 }, '한 발로 껑충 뛰어올라 내리꽂는 괴짜 공격수. 균형을 잃은 듯 보여도 공은 정확히 빈자리에 떨어져요.', 'power'),
  L('phantom_feint', '신기루', 'WS', { defense: 134, speed: 160, attack: 186, penetration: 3 }, '분명 강타를 칠 것 같았는데 공은 네트 앞에 톡. 상대가 뒤로 물러서는 그 순간을 즐기는 장난꾸러기 공격수예요.', 'tempo'), // v26
  L('life_drain', '야차', 'WS', { defense: 142, speed: 140, attack: 190, penetration: 3 }, '때릴수록 기운이 넘치는 밤의 공격수. 그의 스파이크를 받은 상대는 힘이 쭉 빠지고, 동료들은 오히려 살아나요.', 'power'), // v26
  L('sand_set', '모래톱', 'S', { defense: 134, speed: 190, attack: 142, penetration: 0 }, '해변에서 자란 세터. 그가 올린 공이 떨어진 자리는 순식간에 발이 푹푹 빠지는 모래사장이 돼요.'), // v28 심해 리그(매점)
  L('tsunami', '해일', 'WS', { defense: 132, speed: 150, attack: 194, penetration: 3 }, '서브를 넣는 순간 등 뒤에서 거대한 파도가 일어나요. 파도는 동료를 감싸 주고 상대를 덮쳐요.', 'power'), // v28
  L('tidal_ex', '소용돌이', 'L', { defense: 196, speed: 136, attack: 64, penetration: 0, agility: 188 }, '몸 주위로 물살이 휘몰아치는 리베로. 소용돌이에 휘말린 공은 어떤 강타라도 부드럽게 떠올라요.'), // v28
  L('comet_ex', '혜성EX', 'WS', { defense: 134, speed: 164, attack: 196, penetration: 3 }, '코스믹 리그의 중간 보스. 혜성이 한 바퀴 돌아 은빛으로 다시 태어났어요. 네 번째 스파이크마다 블로킹을 뚫는 은빛 혜성이 떨어져요.', 'power'), // v27 코스믹 리그
  L('comet_spike', '혜성', 'WS', { defense: 128, speed: 158, attack: 190, penetration: 3 }, '어디선가 불쑥 나타나 경기를 뒤집는 신예. 그가 지나간 자리엔 빛의 꼬리가 남아요.', 'tempo'),
];

module.exports = { AUTO_LEGENDS };
