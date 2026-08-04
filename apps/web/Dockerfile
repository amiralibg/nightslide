# ── build the static bundle ──────────────────────────────────────────────
# Build CONTEXT is the repo ROOT (monorepo): the Dockerfile needs the
# workspace manifest + shared pnpm lockfile. In Dokploy set the web app's
# build context to the repo root and the Dockerfile path to apps/web/Dockerfile.
FROM node:22-alpine AS build
WORKDIR /app
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/web/package.json apps/web/package.json
COPY server/package.json server/package.json
COPY packages/profanity/package.json packages/profanity/package.json
RUN pnpm --filter nightslide-web... install --frozen-lockfile
COPY apps/web apps/web
COPY packages/profanity packages/profanity
RUN pnpm --filter nightslide-web run build

# ── serve it with nginx (gzip + long-cache assets) ───────────────────────
FROM nginx:alpine
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
# default nginx CMD serves /usr/share/nginx/html on :80
