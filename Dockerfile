FROM node:26-bookworm-slim AS build
WORKDIR /game
COPY package.json pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile
COPY . .
RUN pnpm test && pnpm run build && CI=true pnpm prune --prod

FROM node:26-bookworm-slim
WORKDIR /game
ENV NODE_ENV=production
COPY --from=build /game/package.json ./
COPY --from=build /game/node_modules/ ./node_modules/
COPY --from=build /game/server/ ./server/
COPY --from=build /game/src/wardrobe.ts /game/src/enemies.ts ./src/
COPY --from=build /game/src/model.ts /game/src/terrain.ts /game/src/recipes.ts /game/src/protocol.ts /game/src/collision.ts /game/src/footprint.ts /game/src/combat.ts /game/src/alchemy.ts /game/src/sim.ts ./src/
COPY --from=build /game/src/ecs/ ./src/ecs/
COPY --from=build /game/src/systems/ ./src/systems/
COPY --from=build /game/dist/ ./dist/
USER node
EXPOSE 5173
CMD ["node", "server/start.ts"]
