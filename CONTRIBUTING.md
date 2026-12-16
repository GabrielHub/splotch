# Contributing

## Setup

Use Node 24 (`.nvmrc`) and [Vite+](https://viteplus.dev/guide/). Vite+ manages the pinned pnpm version.

```sh
vp install --frozen-lockfile
vp run dev
```

The game runs on [localhost port 5173](http://localhost:5173). No accounts, keys or database are needed.

## Workflow

`main` is protected. Merging does not deploy: production is released manually from Railway, as described in the README's Deployment section. A deploy restarts the server and ends any matches in progress.

1. Branch from `main`. Use a short descriptive name such as `fix/storm-chain-range` or `feat/spectator-camera`.
2. Make the change and add or update tests under `tests/` when it touches the simulation, the rooms or the protocol.
3. Run the checks below.
4. Open a pull request. CI must pass before it can merge.

## Checks

| Command           | What it covers                                                 |
| ----------------- | -------------------------------------------------------------- |
| `vp fmt`          | Rewrites files with Oxfmt                                      |
| `vp check`        | Checks formatting and lint rules                               |
| `vp test run`     | Combat, rooms, terrain and ragdoll unit tests                  |
| `vp run build`    | Type check and production bundle                               |
| `vp run playtest` | Builds, then drives the real game in a browser with Playwright |

CI runs formatting and lint checks, the tests and the build, then builds the production Docker image and checks `/health`. It does not run `vp run playtest`, so run that locally for gameplay, input, menu or room changes. It needs Chromium (`vp exec playwright install chromium`) or an installed Chrome.

## Where things live

- `src/sim.ts`, `src/combat.ts`, `src/alchemy.ts`, `src/terrain.ts`, `src/collision.ts`, `src/protocol.ts`, `src/model.ts` and `src/recipes.ts` are shared by the browser and the server. Keep them free of DOM and Three.js imports. If the server needs another file from `src/`, add it to the `COPY` line in the `Dockerfile`.
- The rest of `src/` is the browser client: rendering, input, menus, HUD and audio.
- `server/` serves the built game and hosts the rooms over the `/play` WebSocket.
- `art/` holds the Blender source. `public/fighter.glb` is generated from it, so change the script and re-export instead of editing the GLB.

## Commits

Write the subject as an imperative sentence that says what changed, as the existing history does. Keep unrelated changes in separate pull requests.
