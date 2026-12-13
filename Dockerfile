# 코트 리그 서버 이미지 (fly.io 배포용)
# 외부 의존성이 없어서 npm install 없이 소스만 복사합니다.
FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=8080 \
    HOST=0.0.0.0

WORKDIR /app

COPY package.json ./
COPY src ./src
COPY public ./public
COPY scripts ./scripts

# 데이터는 Supabase에 보관하고, 컨테이너 안 data/ 는 실행 중 임시 사본입니다.
RUN mkdir -p /app/data && chown -R node:node /app/data

USER node
EXPOSE 8080

# npm 을 거치지 않고 node 로 바로 실행해야 fly.io 가 보내는 SIGTERM 을 서버가 직접 받아
# 남은 변경을 Supabase 에 올리고 꺼집니다.
CMD ["node", "src/start.js"]
