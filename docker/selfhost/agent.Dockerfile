FROM node:24-bookworm-slim AS deps
WORKDIR /repo
RUN npm install -g pnpm@11.28.5
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/agent/package.json apps/agent/

FROM deps AS build
RUN --mount=type=cache,id=feynman-pnpm,target=/store pnpm --filter agent... install --store-dir /store --frozen-lockfile
COPY packages/contracts packages/contracts
COPY apps/agent apps/agent
RUN pnpm --filter agent build && (sha256sum apps/agent/dist/bootstrap.mjs apps/agent/dist/backend.mjs pnpm-lock.yaml && find apps/agent/drizzle -type f -print0 | sort -z | xargs -0 sha256sum) | sha256sum | cut -d' ' -f1 > apps/agent/dist/build-id

FROM build AS migrate
CMD ["pnpm","--filter","agent","db:migrate"]

FROM deps AS production
RUN --mount=type=cache,id=feynman-pnpm,target=/store pnpm --filter agent... install --store-dir /store --prod --frozen-lockfile

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=production /repo/node_modules /node_modules
COPY --from=production /repo/apps/agent/node_modules ./node_modules
COPY --from=build /repo/apps/agent/dist ./dist
USER node
CMD ["sh","-c","if [ \"$TELEMETRY_ENABLED\" = true ] && [ \"$BACKEND_APM_ENABLED\" = true ]; then exec node dist/bootstrap.mjs; else exec node dist/backend.mjs; fi"]
