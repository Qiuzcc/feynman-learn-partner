FROM node:24-bookworm-slim AS deps
WORKDIR /repo
RUN npm install -g pnpm@11.28.5
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/web/package.json apps/web/
RUN --mount=type=cache,id=feynman-pnpm,target=/store pnpm --filter web... install --store-dir /store --frozen-lockfile
COPY packages/contracts packages/contracts
COPY apps/web apps/web
COPY scripts/private-maps.mjs scripts/
RUN pnpm --filter web build

FROM scratch AS private-maps
COPY --from=deps /repo/.private-maps /

FROM caddy:2-alpine
RUN apk add --no-cache jq
COPY --from=deps /repo/apps/web/out/build-id /web-release
COPY --from=deps /repo/apps/web/out /srv
COPY docker/selfhost/Caddyfile /etc/caddy/Caddyfile
COPY docker/selfhost/start-web.sh /start-web.sh
CMD ["sh","/start-web.sh"]
