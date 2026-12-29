FROM node:22.22.0-bookworm-slim@sha256:dd9d21971ec4395903fa6143c2b9267d048ae01ca6d3ea96f16cb30df6187d94 AS build
WORKDIR /build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/worker/package.json apps/worker/package.json
RUN npm install --global pnpm@9.15.9 --ignore-scripts && pnpm --filter @tea/worker install --frozen-lockfile --ignore-scripts --no-optional
COPY apps/worker apps/worker
RUN pnpm --dir apps/worker test && mkdir /runtime && \
    cp -RL apps/worker/node_modules/postgres apps/worker/node_modules/zod /runtime/

FROM node:22.22.0-bookworm-slim@sha256:dd9d21971ec4395903fa6143c2b9267d048ae01ca6d3ea96f16cb30df6187d94
WORKDIR /worker
COPY --from=build /runtime ./node_modules
COPY --from=build /build/apps/worker/dist ./dist
COPY apps/worker/package.json ./
COPY apps/worker/fixtures/plan.json ./fixtures/
USER node
ENTRYPOINT ["node", "--max-old-space-size=128", "dist/cli.js"]
CMD ["run-due", "--once"]
