# Render 무료 플랜 + Supabase로 서비스하기

Render 무료 서버는 재시작하거나 다시 배포할 때마다 파일이 사라집니다. 그래서 리그 데이터(`league.json` 전체)를 Supabase 테이블에 보관합니다.

- 서버가 켜질 때 Supabase에서 데이터를 내려받습니다. Supabase에 연결하지 못하면 서버를 켜지 않습니다. 빈 리그로 켜져서 저장된 데이터를 덮어쓰는 일을 막기 위해서예요.
- 데이터가 바뀌면 15초 동안 모았다가 gzip으로 압축해서(약 1/8 크기) Supabase에 올립니다. 내용이 그대로면 올리지 않아요. 서버가 꺼질 때는 남은 변경을 먼저 올리고 꺼집니다.
- 켤 때 Supabase가 잠깐 응답하지 않으면(5xx, Cloudflare 525 등) 약 2분 동안 6번까지 다시 시도합니다.
- 경기 영상(replays)은 올리지 않습니다. 파일이 없으면 서버가 시드로 같은 경기를 다시 만들어요.
- `SUPABASE_URL`이 없으면 예전과 똑같이 `data/league.json` 파일만 씁니다. 내 PC에서 실행할 때가 이 경우예요.

## 1. Supabase 프로젝트와 테이블 만들기

1. https://supabase.com 에서 새 프로젝트를 만듭니다. 리전은 Render 서버와 가까운 곳을 고르세요.
2. 왼쪽 메뉴 **SQL Editor**에서 아래 SQL을 붙여 넣고 **Run**을 누릅니다.

```sql
create table public.court_league (
  id text primary key,
  data text not null,
  updated_at timestamptz not null default now()
);
alter table public.court_league enable row level security;
grant select, insert, update on public.court_league to service_role;
```

마지막 줄(grant)은 최근 Supabase 프로젝트에서 꼭 필요해요. 빠지면 서버가 `permission denied for table court_league`(403)로 켜지지 않아요.

RLS를 켜고 정책을 따로 만들지 않으면, 비밀 키를 가진 서버만 이 테이블을 읽고 쓸 수 있어요.

3. **Project Settings → API**(또는 **API Keys**)에서 두 가지를 찾아 둡니다.
   - Project URL (`https://xxxx.supabase.co`)
   - 비밀 키: `service_role` 키 또는 `sb_secret_...`로 시작하는 Secret key. `anon`/`publishable` 키는 안 돼요.
   - 비밀 키는 데이터 전체 권한이 있어요. 채팅, 코드, GitHub에는 절대 올리지 마세요.

## 2. (선택) 내 PC의 기존 기록 옮기기

`badminton-league` 폴더에 `.env` 파일을 만들고 아래처럼 적습니다. `.env`는 GitHub에 올라가지 않아요.

```
SUPABASE_URL=https://xxxx.supabase.co
SUPABASE_SERVICE_KEY=여기에_비밀_키
```

그다음 이 폴더에서 실행합니다.

```
npm run cloud-upload
```

Supabase가 비어 있을 때만 올라갑니다. 이미 데이터가 있으면 멈추고, 덮어쓰려면 `npm run cloud-upload -- --force`를 씁니다.

이 단계를 건너뛰면 Render 서버는 빈 리그로 시작합니다.

## 3. Render 설정

- Build Command: `npm install`
- Start Command: `npm start`
- Environment
  - `SUPABASE_URL` = Project URL
  - `SUPABASE_SERVICE_KEY` = 비밀 키
  - `ADMIN_PASSWORD` = 관리자 비밀번호
  - `TRUST_PROXY` = `1`
  - `DATA_FILE`은 넣지 않습니다.

배포 로그에 `[Supabase] 저장된 리그 데이터를 불러왔어요.` 또는 `... 빈 리그로 시작해요.`가 보이면 연결된 거예요.

## 알아 둘 점

- Supabase 무료 프로젝트는 일주일 동안 활동이 거의 없으면 일시 정지됩니다. 데이터는 남지만 대시보드에서 직접 다시 켜야 해요. 정지된 동안에는 Render 서버가 켜지지 않습니다.
- Render 무료 서버는 15분 동안 접속이 없으면 잠들고, 다음 접속 때 깨어나느라 30초쯤 걸립니다. 잠들 때 남은 변경은 올리고 꺼집니다.
- 배포 로그에 `statement timeout`(57014)이나 525/504가 계속 보이면 Supabase 대시보드에서 **Reports → Database**의 Disk IO, **Database size**를 확인하세요. 무료 프로젝트는 디스크 IO 한도를 다 쓰면 한동안 아주 느려지고, 그러면 프로젝트를 다시 시작(Settings → General → Restart project)하거나 잠시 기다려야 해요.
- 서버는 하나만 띄우세요. 두 대가 같은 데이터를 쓰면 서로 덮어씁니다.
