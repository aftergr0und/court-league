'use strict';
// (12/13) 자동 S급 캐릭터 풀: 3·4스텝 특성 하나당 캐릭터 한 명(도깨비 리그 전용 특성은 제외)
//  - 상점의 S급 슬롯은 이 풀 + 관리자가 직접 만든 캐릭터(db.legends)에서 나와요. 같은 특성은 한 명만(관리자 캐릭터가 우선).
//  - 능력치는 기존 S급 예시 캐릭터와 비슷한 포지션 점수(약 164~173)로 맞추고, 캐릭터마다 능력치 쏠림·성격·이야기로 개성을 줘요.
//  - id는 'lg_auto_<특성 키>'로 고정이에요(가진 선수 판정·상점 중복 제외에 쓰여요). 바꾸지 마세요.

const L = (traitKey, name, position, potentialStats, story, wsStyle) => Object.assign(
  { id: 'lg_auto_' + traitKey, auto: true, name, position, potentialStats, traitKey, story, active: true, createdAt: 0, updatedAt: 0 },
  wsStyle ? { wsStyle } : {});

const AUTO_LEGENDS = [
  // ── 세터(S) ──
  L('playmaker', '한결', 'S', { defense: 132, speed: 186, attack: 142, penetration: 0 }, '언제나 한결같은 박자로 공을 올리는 세터. 그의 속공 패스는 눈을 감고도 받을 수 있다는 말이 있어요.'),
  L('trickster', '여우비', 'S', { defense: 126, speed: 182, attack: 152, penetration: 0 }, '맑은 날 갑자기 내리는 비처럼, 토스하는 척 넘겨 버리는 장난꾸러기 세터예요.'),
  L('precision', '정음', 'S', { defense: 148, speed: 180, attack: 130, penetration: 0 }, '말수가 적고 꼼꼼해요. 흔들린 공도 자로 잰 듯 같은 자리에 올려놓아요.'),
  L('quick_combo', '질풍', 'S', { defense: 122, speed: 194, attack: 140, penetration: 0 }, '한시도 가만있지 못하는 성격. 공격수보다 먼저 뛰어나가 속공을 몰아쳐요.'),
  L('calm_hand', '고요', 'S', { defense: 152, speed: 178, attack: 132, penetration: 0 }, '경기장이 아무리 시끄러워도 숨소리 하나 흐트러지지 않는 강철 멘탈의 세터예요.'),
  L('mind_game', '묘수', 'S', { defense: 134, speed: 184, attack: 142, penetration: 0 }, '바둑 기사 출신. 상대 리베로의 발끝만 보고 세 수 앞을 읽어요.'),
  L('zero_tempo', '찰나', 'S', { defense: 124, speed: 196, attack: 134, penetration: 0 }, '눈 깜짝할 새보다 빠른 토스. 상대가 고개를 돌렸을 땐 이미 공이 꽂혀 있어요.'),
  L('wall', '철옹성', 'S', { defense: 156, speed: 174, attack: 150, penetration: 0 }, '세터치고 유난히 큰 키. 네트 앞에 서면 상대 스파이커들이 한숨부터 쉬어요.'),
  L('hunt_set', '송곳', 'S', { defense: 128, speed: 186, attack: 148, penetration: 0 }, '지친 상대를 귀신같이 찾아내 그쪽으로만 공을 모는 냉정한 사냥꾼 세터예요.'),
  L('aurora_set', '새벽빛', 'S', { defense: 136, speed: 188, attack: 138, penetration: 0 }, '새벽 훈련을 한 번도 거른 적 없는 노력파. 그의 토스엔 오로라 같은 궤적이 남아요.'),
  // ── 리베로(L) ──
  L('iron', '무쇠', 'L', { defense: 196, speed: 130, attack: 64, penetration: 0, agility: 178 }, '대장간 집 아들. 맞으면 맞을수록 더 단단해지는 몸을 가졌어요.'),
  L('quickstep', '날쌘', 'L', { defense: 176, speed: 150, attack: 56, penetration: 0, agility: 196 }, '코트 위를 다람쥐처럼 뛰어다녀요. 공보다 먼저 떨어질 자리에 가 있어요.'),
  L('digger', '두더지', 'L', { defense: 184, speed: 134, attack: 58, penetration: 0, agility: 190 }, '바닥에 몸을 던지는 게 취미예요. 유니폼이 늘 먼지투성이인 디그 장인.'),
  L('stamina', '황소', 'L', { defense: 192, speed: 136, attack: 72, penetration: 0, agility: 178 }, '5세트 마지막 점수에도 첫 점수처럼 뛰는 지칠 줄 모르는 체력의 소유자예요.'),
  L('anchor', '약손', 'L', { defense: 184, speed: 140, attack: 60, penetration: 0, agility: 184 }, '한의사 할머니께 배운 호흡법으로 숨 한 번에 기운을 되찾아요.'),
  L('safehands', '든든', 'L', { defense: 188, speed: 138, attack: 66, penetration: 0, agility: 182 }, '화려하진 않지만 실수가 없어요. 팀원들이 가장 믿고 등을 맡기는 리베로예요.'),
  L('last_stand', '버팀목', 'L', { defense: 194, speed: 136, attack: 68, penetration: 0, agility: 174 }, '벼랑 끝에 몰릴수록 눈빛이 달라져요. 지고 있을 때 가장 무서운 수비수.'),
  L('poacher', '사냥개', 'L', { defense: 180, speed: 146, attack: 58, penetration: 0, agility: 190 }, '상처 입을수록 집요해지는 수비. 한 번 문 공은 절대 놓치지 않아요.'),
  L('shadow_step', '그림자', 'L', { defense: 176, speed: 148, attack: 52, penetration: 0, agility: 196 }, '발소리가 들리지 않아요. 상대는 그가 언제 그 자리에 갔는지 알 수 없어요.'),
  L('tide_guard', '물결', 'L', { defense: 186, speed: 138, attack: 60, penetration: 0, agility: 186 }, '파도처럼 부드럽게 받아 넘겨요. 강타의 힘을 물 흐르듯 흘려 보내는 리베로.'),
  L('absolute_guard', '금강', 'L', { defense: 198, speed: 128, attack: 60, penetration: 0, agility: 184 }, '무엇으로도 깨지지 않는 금강석 같은 수비. 아무리 센 강타도 몸으로 받아 내요.'),
  L('iron_wall_dig', '성벽', 'L', { defense: 196, speed: 132, attack: 66, penetration: 0, agility: 180 }, '한 번 자리를 잡으면 성벽처럼 꿈쩍하지 않아요. 연속 강타에도 물러서지 않는 리베로.'),
  L('tidal_dig', '파도', 'L', { defense: 182, speed: 142, attack: 58, penetration: 0, agility: 194 }, '바닷가 모래사장에서 자란 리베로. 밀려오는 공을 파도처럼 덮쳐 받아요.'),
  // ── 윙스파이커(WS) ──
  L('clutch', '승부사', 'WS', { defense: 140, speed: 146, attack: 188, penetration: 3 }, '평소엔 느긋하지만 듀스만 되면 눈빛이 바뀌어요. 마지막 한 점은 늘 그의 몫.', 'allround'),
  L('server', '천둥', 'WS', { defense: 134, speed: 140, attack: 190, penetration: 2 }, '서브를 넣기 전 공을 세 번 튕기는 버릇이 있어요. 그 다음엔 천둥 같은 서브가 날아가요.', 'power'),
  L('blaster', '망치', 'WS', { defense: 128, speed: 126, attack: 200, penetration: 3 }, '섬세함과는 거리가 먼 힘의 화신. 블로킹 손이든 바닥이든 전부 부숴 버려요.', 'power'),
  L('sniper', '저격수', 'WS', { defense: 136, speed: 152, attack: 184, penetration: 3 }, '스파이크 한 방에 한 명씩. 가장 약한 곳만 정확히 노리는 냉혈한이에요.', 'tempo'),
  L('hunter', '늑대', 'WS', { defense: 136, speed: 148, attack: 188, penetration: 3 }, '무리 지어 사냥하듯 상대의 빈틈을 몰아붙이는 야생의 공격수예요.', 'allround'),
  L('jump_serve_ace', '폭풍서브', 'WS', { defense: 130, speed: 154, attack: 186, penetration: 2 }, '하루에 서브만 천 개씩 넣는 서브 광. 그의 점프 서브는 폭풍처럼 휘어져 들어와요.', 'tempo'),
  L('flame_core', '불꽃', 'WS', { defense: 130, speed: 138, attack: 196, penetration: 3 }, '성격도 스파이크도 뜨거워요. 한 번 불붙으면 아무도 못 말리는 화끈한 에이스.', 'power'),
  L('storm_runner', '회오리', 'WS', { defense: 134, speed: 164, attack: 180, penetration: 2 }, '바람처럼 달려와 속공을 꽂고 사라져요. 코트에서 가장 발이 빠른 공격수.', 'tempo'),
  L('sky_spike', '비상', 'WS', { defense: 132, speed: 150, attack: 192, penetration: 3 }, '어릴 적 꿈은 새가 되는 것. 누구보다 높이 날아올라 하늘에서 공을 내리꽂아요.', 'power'),
  L('cannon', '대포', 'WS', { defense: 130, speed: 134, attack: 198, penetration: 3 }, '어깨 하나로 프로가 된 사나이. 연달아 쏘아 대는 캐논 샷에 상대 코트가 흔들려요.', 'power'),
  L('hunt_exec', '처형자', 'WS', { defense: 138, speed: 146, attack: 190, penetration: 3 }, '지친 상대에게 자비가 없어요. 비틀거리는 순간 두 번 연속 마무리를 꽂아요.', 'allround'),
  L('comet_spike', '혜성', 'WS', { defense: 128, speed: 158, attack: 190, penetration: 3 }, '어디선가 불쑥 나타나 경기를 뒤집는 신예. 그가 지나간 자리엔 빛의 꼬리가 남아요.', 'tempo'),
];

module.exports = { AUTO_LEGENDS };
