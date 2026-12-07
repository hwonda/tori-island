# 도토리섬

섬에 모여 같이 집중 시간을 쌓는 작은 3D 마을입니다. 자리에 앉으면 시간이 쌓이고, 시간이 쌓이면 캐릭터가 자랍니다.

- 장소: 섬 광장, 해변 카페, 등대 도서관(대화 금지), 해변 체육관, 조개 극장
- 캐릭터: 다람쥐, 부엉이, 토끼, 거북이 가족 (Lv.5, Lv.15에 성장)
- 조작: 이동 `WASD`/방향키/클릭, 앉기·문 `F`, 감정 표현 `1`~`6`, 카메라 드래그·휠

## 구성

| 영역 | 스택 | 위치 |
|---|---|---|
| 클라이언트 | TypeScript, Vite, three.js, React | `src/` |
| 서버 | Cloudflare Worker + Durable Object (SQLite) | `worker/` |
| 공용 타입 | 메시지, 장소 목록 | `shared/` |

## 실행

```bash
npm install
npx wrangler dev   # 터미널 1: 서버 (8787)
npm run dev        # 터미널 2: 화면 (5173)
```

## 배포

```bash
npx wrangler login
openssl rand -hex 32 | npx wrangler secret put UID_SALT   # 처음 한 번
npm run deploy
```

## 소리

저장소에는 직접 합성한 캐롤 4곡만 들어 있습니다. 방 음악과 효과음은 포함하지 않았고, 없으면 조용히 실행됩니다.
