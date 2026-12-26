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

For Horde difficulty, run `node tools/horde.mjs` before and after the change. It plays full runs with three bots and prints the clear rate and where runs end. `--runs`, `--difficulty`, `--seed` and `--roles` change the sample.

For anything that reaches a stage in Versus, run `node tools/versus.mjs`. It plays rounds between bots on every stage and sets them beside the plain court: how long they last, what did the damage and which class wins. `--rounds`, `--difficulty`, `--seed`, `--roles`, `--crews` and `--stages` change the sample. Add `--crews 0,1,0,1` for teams.

## Dev lab

The dev server includes a lab for reaching any point of a match quickly. A production build leaves it out entirely, and it never acts in an online room or the tutorial. A match the lab started or acted on records no XP, best floor or clear to the profile.

- **Home menu.** Choose **Lab** to fill in a scenario and start it. Backquote (`` ` ``) opens the same form from the menus.
- **In a local match.** Backquote toggles the lab panel. It jumps to a wave or floor, starts a boss wave, forces a clear or a wipe, restarts with the same seed, spawns any enemy kind or boss, kills monsters with credited damage, switches god mode, heals and revives the team, pauses, steps one tick and changes the speed.
- **URL.** `lab`, `wave` or `boss` starts a scenario directly, for example `/?lab&mode=horde&wave=10` or `/?boss=hellbox&seed=7&god=1`.

| Parameter    | Values                                                                                     |
| ------------ | ------------------------------------------------------------------------------------------ |
| `mode`       | `horde` (default), `versus` or `pvp`, `training`                                           |
| `wave`       | Horde wave to start on, 1 to 35                                                            |
| `boss`       | A boss kind. Starts the boss wave that kind guards, on the floor of `wave` if one is given |
| `difficulty` | `easy`, `normal`, `hard`. Defaults to the profile's                                        |
| `players`    | Horde team size, 1 to 4. Seats after the first are bots                                    |
| `bots`       | Bot allies in Horde, CPU rivals in Versus (default 3)                                      |
| `stage`      | Versus only. A stage by name, such as `skittle-alley`, or `shuffle`. Plain court without   |
| `role`       | `mage`, `ranger` or `warrior` for player 1                                                 |
| `seed`       | Match seed. Random when left out                                                           |
| `god`        | `1` keeps the team from taking damage                                                      |
| `speed`      | `0.25`, `0.5`, `1`, `2` or `4`                                                             |

Scripts drive the same actions through `window.__lab`. Actions apply between sim steps and their events reach the screen with the next frame.

| Call                                                   | Effect                                                                            |
| ------------------------------------------------------ | --------------------------------------------------------------------------------- |
| `game`, `state()`                                      | The live match and a readout of mode, wave, floor, seeds, counts and lab switches |
| `start(params)`, `restart()`                           | Start a scenario from an object or query string, or rerun this one with its seed  |
| `jump(wave)`, `floor(n)`, `next()`, `boss(kind?)`      | Start a wave through the real wave start. `boss()` is this floor's boss wave      |
| `spawn(kind, count?, 'player' \| 'center')`            | Spawn from the enemy table with the wave's stats, armor and boss parts            |
| `killAll()`, `killMinions()`, `clearRoaches()`         | Kill through the damage path, credited to player 1                                |
| `clear()`, `wipe()`                                    | End the run as a win or a wipe through the normal objectives                      |
| `god(on?)`, `heal()`, `sweep()`                        | God mode, heal and revive with refilled timers, remove shots and fields           |
| `pause(on?)`, `step(ticks?)`, `speed(x)`               | Time controls. `step` resolves once the ticks have run                            |
| `act(fn)`, `run(id, ...args)`, `actions()`, `bosses()` | Run a function on the match or a panel entry by id, list entries and boss kinds   |
| `open()`, `close()`, `form()`                          | Show the panel or the scenario form                                               |

**Effects** throws the pieces that fly off a blow again and again while you change their recipe, and copies the result for `src/effects/throws.ts`. **Pose** opens a table with one fighter or monster on it: pick a move, stop the clock anywhere, then drag a glove, a boot, the hips or the head and the body follows.

While a boss with a gimmick lives, the panel adds a **Bosses** group. Each entry sets that boss's own state so its own rule acts on the next tick, or deals damage through the normal path. Script it with `__lab.run(id)`.

| Id                | Entry                          | Effect                                                                |
| ----------------- | ------------------------------ | --------------------------------------------------------------------- |
| `<kind>.phase2`   | Enter phase II                 | Drops that boss to half health                                        |
| `undertow.shed`   | Undertow: cut the tail         | Fells the last coil, credited to player 1                             |
| `undertow.beach`  | Undertow: beach it             | Fells every coil. The next tick beaches the head                      |
| `undertow.dive`   | Undertow: dive now             | The next dive falls due                                               |
| `thicket.plant`   | Thicket: plant now             | The next planting falls due, up to the live cap                       |
| `thicket.ripen`   | Thicket: ripen all pods        | Every pod blooms on the next tick, healing Thicket and rooting nearby |
| `kingpin.clear`   | Kingpin: clear its pins        | Every pin falls. The next ball puts it over                           |
| `kingpin.bowl`    | Kingpin: bowl now              | The next bowl falls due                                               |
| `bellows.fill`    | Bellows: one hit from bursting | It is full of air. The next hit pops it                               |
| `bellows.move`    | Bellows: next attack now       | It gulps, or does what its size is good for                           |
| `dollop.spit`     | Dollop: spit now               | It swells on the next tick, then spits                                |
| `hellbox.heat`    | Hellbox: heat it through       | Hot enough for a Water quench                                         |
| `hellbox.leap`    | Hellbox: leap now              | The next leap falls due                                               |
| `hush.hang`       | Hush: hang the notes           | The current bar ends now and leaves its notes hanging                 |
| `hush.chord`      | Hush: break the silence        | Counts as three rung notes. The next tick opens it                    |
| `verdict.level`   | Verdict: level the scales      | The beam comes level and the next tick opens it                       |
| `verdict.condemn` | Verdict: pass sentence         | Its patience runs out now, against the low half                       |
| `maker.drop`      | Maker: lay the free hands down | Free hands lie flat where they hang, ready for their counter          |
| `maker.lean`      | Maker: lean in                 | Counts as four pins. The next tick leans it in                        |
| `piggy.charge`    | Penny: charge now              | Its next move is a charge, and falls due                              |
| `piggy.sneeze`    | Penny: sneeze now              | Its next move is a sneeze, and falls due                              |
| `piggy.stuff`     | Penny: stuff it full           | Fills it, so its next move is the leap                                |
| `piggy.tip`       | Penny: tip it over             | A reaction catches it breathing in                                    |

The **View**, **Light**, **Two metre figure**, **Ground** and **Kit** groups are for building and judging a stage. [Dressing a stage](docs/DRESSING.md) says when to reach for which.

| Id                                     | Effect                                                                                                       |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `view.color`, `view.gray`              | The game as it is, or without its color                                                                      |
| `view.three-values`                    | Dark, middle and light, and nothing between                                                                  |
| `view.bodies`, `view.every-solid`      | Creatures in flat black, alone or with everything that stands on the court                                   |
| `view.lines`                           | Thirds, the area of the HUD, the way to every gate and where long cover points                               |
| `view.stand-out`                       | Measures each body in view against the floor behind it and names the hardest to see. The table is in the log |
| `light.panel`                          | Turn the light of this stage live, start from three-point lighting, and copy its row                         |
| `figure.put` (where), `figure.clear`   | A person two metres tall, beside you or at the nearest piece, which it also measures                         |
| `ground.raise`, `ground.lower`         | Shape the stones around you, by steps and by how many stones around                                          |
| `ground.copy`                          | The hill you stand on, with its cover, as a row for `units.ts`                                               |
| `unit.try` (unit, how many)            | Lay this court again with units on it, until the page is reloaded                                            |
| `layer.hold` (set, up/down/as written) | Hold one of this court's sets of cover up or down                                                            |
| `kit.sheet`                            | Save a picture of every part the courts are built from                                                       |

`node tools/sheet.mjs stages <out.png>` photographs every stage onto one sheet over its colors, and `--view gray` or any other view does it through that view. `--only bindery,high-court` narrows it. `node tools/sheet.mjs kit <out.png>` prints the kit.

The **Team** group knocks out a teammate (`team.fell`), ready to be called back.

The **Cards** group opens a draft on the current floor (`cards.draft`) or adds a card to the run (`cards.take` with its id).

Coils, hands and pods are props, not fighters. Spawn leaves them out, and they rise only beside a live boss through its own module. **All monsters** fells the boss and its props go with it. **All but bosses** leaves a boss's props standing. The readout lists each live boss's gimmick state and the prop count, and `state().bosses` carries the same.

A feature adds panel entries with `registerLab` from a module under `src/lab/` that `src/lab/index.ts` imports. An entry's `when` shows it only while it applies. See `src/lab/entries.ts` for the built-in ones and `src/lab/bosses.ts` for the boss ones.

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

The build also bundles the server into `dist-server/start.js`, which production runs because it needs less memory than the TypeScript source. `vp run start` runs the source.

Built files under `/assets/` carry a hash of their content and are cached for good. Import a new asset from `src` so that it gets one. Files in `public` keep their name and can be a day old in a returning player's browser.

The Node process simulates matches and sends updates with paint and damage deltas. It holds private rooms in memory. A server restart ends active matches. Keep a single replica unless room routing or external state is added. A standalone static upload will not host rooms.

## Fighter assets

Use the [head turnarounds](art/concepts/heads.png), [Beat turnaround](art/concepts/beat.png) and [cloth patterns](art/concepts/cloth.png) for modeling reference. Edit [the Blender generator](art/fighter.py) and regenerate both the scene and the shipped model with the command below. Open [Splotch.blend](art/Splotch.blend) to inspect equipment and visor collections. Regenerating replaces edits made directly in Blender.

The [street](art/concepts/street.png) and [arena](art/concepts/arena.png) sheets show each outfit from the front and back. To preview one in Blender, hide `Classic` and `Jacket` and enable the outfit’s collection. Keep `Classic` visible when previewing `Jacket`, `Wrap` or `Flightsuit` because they share the same sleeves, coat and shorts.

```sh
blender --background --factory-startup --python art/fighter.py
```

Edges are softened when the model loads ([chamfer.ts](src/chamfer.ts)), so model hard edges and keep the download small. Enemies skip it, because they come in crowds and stay far from the camera. In a match everyone is also [thinned](src/detail.ts) to what their size on the screen can show, and an outline follows the ink shells alone. Outlines, silhouettes and raycasts use the shape from before that step, through `shapeOf`. [clear.ts](src/emotes/clear.ts) keeps hands and weapons out of the body, and the helmet out of the collar, in emotes and in fights, and measures each outfit by itself. After adding an outfit or weapon, run `vp test run tests/clearance.test.ts`.

## Browser checks

The [playtest script](tools/playtest.mjs) drives the production build through public controls. Screenshots go to `output/playwright`. Controller tests use simulated devices. Physical drivers and vibration need a hardware check. Use `BROWSER_CHANNEL=chrome` to select system Chrome.

To watch menus, the match HUD and results in motion, run the dev server and then `node tools/filmUi.mjs <outdir> <port> --film`. It also times the same tour with `--timing`.

The [hitch script](tools/hitches.mjs) checks for stutter on the local GPU. It opens a visible browser with a cold shader cache, enters a Versus match and casts every mix. It then lists long frames and any shaders compiled after loading. Run it after `vp run build` when you add a material, a render pass or an effect that appears mid-match.

Run `node tools/looks.mjs <folder>` to photograph every stage, boss and spell surface at a fixed clock, and `node tools/looks.mjs --compare <folder a> <folder b>` to see which pictures changed. `--only` takes a few scenes, `--without` switches looks off, `--query webgl` draws with the fallback and `--root` photographs another checkout. Weather and drifting light differ a little from run to run, so compare a checkout with itself first.

Run `node tools/cost.mjs <look>` to measure what a [look](src/looks.ts) costs at 3840 x 2160. Frames are counted with it off and on in turn. `--scene` picks a boss or an empty court, `--stage` a stage of Versus, and `--rounds 12` suits a busy computer. Write the result into the look. After raising the version of Three, run `node tools/shadeTypes.mjs`, and check [thrift](src/thrift.ts) and [the picture](src/picture.ts), which reach into parts of Three that are not public.

Run `node tools/render.mjs` to compare rendering cost on the same machine before and after a change. The [render benchmark](tools/render.mjs) starts its own dev server and pauses combat in four views. Compare runs at the same pixel count and effect detail. GPU timing depends on browser support.

To see where a frame goes, run `node tools/frame.mjs --scene crowd`. It counts whole frames with no cap, the page's own code and what is sent to the graphics card. `--passes` times each pass on the card, `--profile <file>` lists the functions that cost the most, and `--root <checkout>` measures another copy of the game.

Run `node tools/measure.mjs <label>` to time every boss intro and fight at the display's own pace. `--amd` picks the low-power GPU, `--phone` a phone-sized screen, and `--bosses` and `--only` narrow the run. Close other browsers first, and alternate runs from before and after a change, because a busy machine skews the result.

Run `node tools/loading.mjs <label>` after `vp run build` to time a first visit: the first picture, a usable menu, and how long play takes to start when pressed at once or after the warm-up. `--slow` imitates a phone on slow 4G. Run `node tools/shaders.mjs --eager` to list how long each shader takes to become ready during that wait. It marks those that a frame had to wait for.

Run `node tools/bosses.mjs <outdir>` to film the entrance and death of every boss one picture at a time. `--bosses` narrows it, `--size=540x960` checks a phone held upright, and `--calm` turns on reduced motion.

Run `node tools/clipping.mjs` to measure how far each boss goes into the floor, the gates and the cover during its entrance and death, and whether a part comes too near the camera. `--bosses` and `--seeds` narrow it. Some lines are meant: the Monolith holds on to its gate, and Thicket comes up through the floor.

Run `node tools/emotes.mjs` to film the entrances, dances and sulks on the start screen, in the closet, on the couch and after a match. Add `--stills` for screenshots.

With the dev server running, `node tools/listen.mjs <outdir> [song,song]` renders songs from the [songbook](src/songbook.ts) to WAV, rising from a quiet fight to a loud one. A song is a chart: sections of chords, and parts that play a tune, a rhythm, a figure or a bass line over them. Keep it in a key that holds F, A flat, C and E flat, which the elements sound.

Run `node tools/earshot.mjs <outdir> [clip,clip]` after changing how a fight sounds. It plays short pieces of a real match through the game's own sound, writes a WAV of each, and prints levels, clipping, spectra and how far apart the two ears are. `--root` renders another checkout, to compare. It can't tell whether something sounds good, so listen to the files too.

The main screen's trailer is filmed from the game. With the dev server running, `node tools/trailer/film.mjs` films every shot in [shots.mjs](tools/trailer/shots.mjs), and `--only=` picks a few. `node tools/trailer/cut.mjs` then cuts them to the music. Copy both files from `output/trailer` to `src`. Refilm when the look of the game changes.
