FROM node:24-bookworm-slim AS build
WORKDIR /game
COPY package.json pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile
COPY . .
RUN pnpm test && pnpm run build

FROM node:24-bookworm-slim
WORKDIR /game
ENV NODE_ENV=production
COPY --from=build /game/package.json ./
COPY --from=build /game/dist-server/ ./dist-server/
COPY --from=build /game/dist/ ./dist/
USER node
EXPOSE 5173
CMD ["node", "dist-server/start.js"]
