# Build CONTEXT is the repo ROOT (monorepo): the Dockerfile needs the
# workspace manifest + shared pnpm lockfile. In Dokploy set the api app's
# build context to the repo root and the Dockerfile path to server/Dockerfile.
FROM node:22-alpine
WORKDIR /app
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY server/package.json server/package.json
COPY packages/profanity/package.json packages/profanity/package.json
RUN pnpm --filter nightslide-api install --frozen-lockfile --prod
COPY server/index.js server/db.js server/middleware.js server/admin.html ./server/
COPY server/routes ./server/routes
COPY packages/profanity packages/profanity
EXPOSE 3000
USER node
CMD ["node", "server/index.js"]
