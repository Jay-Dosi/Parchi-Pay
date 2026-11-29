# Build stage
FROM node:22-bookworm-slim AS build
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/core/package.json ./packages/core/package.json
COPY apps/server/package.json ./apps/server/package.json
COPY apps/web/package.json ./apps/web/package.json

RUN npm ci

COPY packages/core ./packages/core
COPY apps/server ./apps/server
COPY apps/web ./apps/web

RUN npm run build

# Normalize native runtime deps in case any stayed in workspace node_modules
RUN mkdir -p /tmp/native-deps && \
  for pkg in better-sqlite3 bindings file-uri-to-path; do \
    if [ -d "node_modules/$pkg" ]; then cp -r "node_modules/$pkg" "/tmp/native-deps/$pkg"; \
    elif [ -d "apps/server/node_modules/$pkg" ]; then cp -r "apps/server/node_modules/$pkg" "/tmp/native-deps/$pkg"; fi; \
  done

# Development target: bind-mounted sources with Vite HMR and Fastify watch mode.
FROM build AS dev
ENV TZ=Asia/Kolkata \
    PORT=8080 \
    DATA_DIR=/data
EXPOSE 5173 8080
CMD ["sh", "-c", "npm run build -w packages/core && ./node_modules/.bin/concurrently --kill-others -n server,web \"npm run dev -w apps/server\" \"npm run dev -w apps/web -- --host 0.0.0.0\""]

# Runtime stage
FROM node:22-bookworm-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    TZ=Asia/Kolkata \
    PORT=8080 \
    DATA_DIR=/data

COPY --from=build /app/apps/server/dist ./server
COPY --from=build /app/apps/web/dist ./web/dist
COPY --from=build /tmp/native-deps ./node_modules

RUN mkdir -p /data && chown -R node:node /data /app

USER node
EXPOSE 8080

CMD ["node", "server/index.js"]
