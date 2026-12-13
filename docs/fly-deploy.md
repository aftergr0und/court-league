# fly.io로 서비스하기 (Render에서 옮기기)

데이터는 지금처럼 Supabase(`public.court_league` 테이블)에 그대로 둡니다. 옮길 데이터는 없어요. 서버만 Render에서 fly.io로 바꿉니다.

이 폴더에 있는 설정 파일:

- `Dockerfile`: Node 22 이미지. 외부 패키지가 없어서 소스만 복사합니다. 8080 포트, `0.0.0.0`에서 켜집니다.
- `fly.toml`: 도쿄(`nrt`) 리전, `shared-cpu-1x` 512MB 한 대, 접속이 없어도 끄지 않음(`auto_stop_machines = "off"`), `/api/tactics`로 상태 확인.
- `.dockerignore`: `data/`, `.env`, `node_modules`, `test`, `docs`는 이미지에 넣지 않습니다.

## 비용

- fly.io는 새 계정에 무료 플랜이 없어요. 체험(최대 7일 또는 서버 2시간)이 끝나면 카드를 등록해야 합니다.
- `shared-cpu-1x` 512MB 한 대를 계속 켜 두면 한 달 약 3.7달러(미국 기준 가격, 도쿄는 조금 다를 수 있음)입니다. 공유 IPv4는 무료라서 따로 IP를 살 필요는 없어요.
- 대시보드 **Billing**에서 사용량을 확인할 수 있어요.

## 1. flyctl 설치하고 로그인

Windows PowerShell에서:

```
pwsh -Command "iwr https://fly.io/install.ps1 -useb | iex"
```

(`pwsh`가 없다고 나오면 `powershell -Command "iwr https://fly.io/install.ps1 -useb | iex"`)

설치 후 PowerShell을 새로 열고:

```
fly auth login
```

브라우저가 열리면 로그인합니다. 카드는 https://fly.io/dashboard 의 **Billing**에서 등록해요.

## 2. 앱 만들기 (처음 한 번)

`court-league-phase4` 폴더로 이동해서:

```
cd C:\Users\지후\Downloads\court-league-phase4
fly apps create court-league-kr
```

현재 앱 이름은 `court-league-kr`입니다(`court-league`는 다른 사람이 쓰고 있었어요). 다른 이름으로 만들면 `fly.toml` 맨 위 `app = "..."`도 같은 이름으로 바꿉니다.

`fly launch`는 쓰지 마세요. `fly.toml`을 새로 만들어 덮어쓸 수 있어요.

## 3. 비밀 값 넣기

Render의 **Environment**에 있던 값과 똑같이 넣습니다. 비밀 키는 채팅이나 GitHub에 올리지 마세요.

```
fly secrets set SUPABASE_URL=https://xxxx.supabase.co SUPABASE_SERVICE_KEY=여기에_비밀_키 ADMIN_PASSWORD=관리자_비밀번호 --stage
```

- `SUPABASE_URL`: Supabase Project URL
- `SUPABASE_SERVICE_KEY`: `service_role` 키 또는 `sb_secret_...` 키
- `ADMIN_PASSWORD`: 관리자 비밀번호
- `TRUST_PROXY=1`, `PORT=8080`은 `fly.toml`의 `[env]`에 이미 들어 있어서 따로 넣지 않아도 돼요.
- `DATA_FILE`은 넣지 않습니다.

`--stage`는 값만 저장하고 서버는 아직 켜지 않는다는 뜻이에요. `fly secrets list`로 이름 세 개가 보이면 됩니다.

## 4. Render 서버 먼저 멈추기

**서버는 한 대만 켜져 있어야 해요.** Render와 fly.io가 동시에 켜져 있으면 둘이 Supabase의 같은 데이터를 서로 덮어씁니다.

1. Render 대시보드에서 코트 리그 서비스를 열고 **Settings → Suspend Service**를 누릅니다. (삭제는 fly.io가 잘 돌아가는 걸 확인한 뒤에 해도 돼요.)
2. 멈출 때 Render 서버가 남은 변경을 Supabase에 올리고 꺼집니다. 1분쯤 기다린 뒤 다음 단계로 갑니다.

## 5. 배포

```
fly deploy --ha=false
```

- `--ha=false`가 중요해요. 빼면 fly.io가 서버를 두 대 만들어서 데이터가 서로 덮어써질 수 있어요.
- PC에 Docker가 없어도 됩니다. fly.io 서버에서 이미지를 만듭니다.
- 켤 때 Supabase에서 데이터를 내려받느라 첫 상태 확인까지 최대 2분 정도 걸릴 수 있어요.

배포 뒤 확인:

```
fly status
fly logs
```

로그에 `[Supabase] 저장된 리그 데이터를 불러왔어요.`와 `코트 리그 서버가 켜졌어요`가 보이면 성공입니다. `fly status`에서 Machine이 **1개**, 상태가 `started`인지 보세요. 2개라면:

```
fly scale count 1
```

## 6. 새 주소

새 주소는 `https://<앱 이름>.fly.dev` 입니다(예: `https://court-league-kr.fly.dev`). **Render 주소(`...onrender.com`)는 더 이상 쓰지 않으니** 친구들에게 새 주소를 알려 주세요. 로그인 정보(이름·PIN)는 그대로예요. 브라우저에 저장된 로그인은 주소가 바뀌어서 한 번 다시 로그인해야 합니다.

`fly open`을 치면 브라우저로 바로 열려요.

## 7. 정리

fly.io에서 며칠 문제없이 돌아가면 Render 서비스를 삭제합니다(**Settings → Delete Web Service**). GitHub 자동 배포도 같이 끊겨요.

## 업데이트할 때

코드를 고친 뒤 이 폴더에서 다시:

```
fly deploy --ha=false
```

배포할 때 예전 서버가 꺼지면서(SIGTERM, 최대 30초) 남은 변경을 Supabase에 올리고, 새 서버가 그 데이터를 내려받아 켜집니다. GitHub에 push해도 fly.io에는 자동으로 올라가지 않아요.

## 문제가 생기면

- `서버를 켜지 못했어요: Supabase ...`: 비밀 값이 틀렸거나 Supabase 프로젝트가 일시 정지된 상태예요. `fly secrets list`와 Supabase 대시보드를 확인하세요. Supabase 쪽 문제 해결은 `docs/render-supabase.md`의 "알아 둘 점"과 같아요.
- 리그 기록 초기화 같은 스크립트가 필요하면 `fly ssh console`로 서버 안에 들어갈 수 있어요. 다만 서버가 켜진 채로 `data/league.json`을 바꾸면 메모리의 예전 데이터로 다시 덮어씁니다.
- 접속자 IP는 `TRUST_PROXY=1`로 `X-Forwarded-For`에서 읽습니다(Render 때와 같음).
