# Contributing

## Setup

Use Node 24 (`.nvmrc`) and [Vite+](https://viteplus.dev/guide/). Vite+ manages the pinned pnpm version.

```sh
vp install --frozen-lockfile
vp run dev
```

The game runs on [localhost port 5173](http://localhost:5173). No accounts, keys or database are needed.

## Workflow

`main` is protected. Merging does not deploy: production is released manually from Railway, as described in the [Deployment](#deployment) section. A deploy restarts the server and ends any matches in progress.

1. Branch from `main`. Use a short descriptive name such as `fix/storm-chain-range` or `feat/spectator-camera`.
2. Make the change and add or update tests under `tests/` when it touches the simulation, the rooms or the protocol.
3. Run `vp run verify`.
4. Open a pull request. Nothing runs on GitHub, so the checks you ran are the gate.

## Checks

| Command           | What it covers                                                 |
| ----------------- | -------------------------------------------------------------- |
| `vp fmt`          | Rewrites files with Oxfmt                                      |
| `vp check`        | Checks formatting and lint rules                               |
| `vp test run`     | Combat, rooms, terrain and ragdoll unit tests                  |
| `vp run build`    | Type check and production bundle                               |
| `vp run verify`   | The three checks above, in order                               |
| `vp run playtest` | Builds, then drives the real game in a browser with Playwright |

For gameplay, input, menu or room changes, also play the path you changed in a browser. The full playtest takes several minutes and is worth running before a release or after a broad change to menus, input or rooms. It needs Chromium (`vp exec playwright install chromium`) or an installed Chrome.

See [Architecture](docs/ARCHITECTURE.md) for the path from player input to a rendered spell and [AGENTS.md](AGENTS.md) for a short project orientation.

## Commits

Write the subject as an imperative sentence that says what changed, as the existing history does. Keep unrelated changes in separate pull requests.

## Deployment

Production runs on Railway at [splotch-production.up.railway.app](https://splotch-production.up.railway.app). Deploys are manual to conserve usage: merging to `main` does not update production. To release, open the service in Railway, press Ctrl+K (Cmd+K on macOS) and run **Deploy latest commit**.

For a local production build, stop the dev server and run `vp run build` followed by `vp run start`. Both servers accept `HOST` and `PORT`. Development defaults to loopback and production to all interfaces.

The repository includes a Dockerfile and Railway configuration. Deploy the repository root as a single persistent web service. Expose the assigned port through HTTPS and allow WebSocket upgrades to `/play`. The same process serves the built game, the rooms and `GET /health`. No separate frontend hosting or environment secrets are needed.

```sh
docker build -t splotch .
docker run --rm -p 5173:5173 splotch
```

The Node process simulates matches and sends updates with paint and damage deltas. It holds private rooms in memory. A server restart ends active matches. Keep a single replica unless room routing or external state is added. A standalone static upload will not host rooms.

## Fighter assets

Use the [head turnarounds](art/concepts/heads.png), [Beat turnaround](art/concepts/beat.png) and [cloth patterns](art/concepts/cloth.png) for modeling reference. Edit [the Blender generator](art/fighter.py) and regenerate both the scene and the shipped model with the command below. Open [Splotch.blend](art/Splotch.blend) to inspect equipment and visor collections. Regenerating replaces edits made directly in Blender.

The [street](art/concepts/street.png) and [arena](art/concepts/arena.png) sheets show each outfit from the front and back. To preview one in Blender, hide `Classic` and `Jacket` and enable the outfit’s collection. Keep `Classic` visible when previewing `Jacket`, `Wrap` or `Flightsuit` because they share the same sleeves, coat and shorts.

```sh
blender --background --factory-startup --python art/fighter.py
```

## Browser checks

The [playtest script](tools/playtest.mjs) drives the production build through public controls. Screenshots go to `output/playwright`. Controller tests use simulated devices. Physical drivers and vibration need a hardware check. Use `BROWSER_CHANNEL=chrome` to select system Chrome.

The [hitch script](tools/hitches.mjs) checks for stutter on the local GPU. It opens a visible browser with a cold shader cache, enters a Versus match and casts every mix. It then lists long frames and any shaders compiled after loading. Run it after `vp run build` when you add a material, a render pass or an effect that appears mid-match.
