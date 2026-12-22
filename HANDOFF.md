# Horde tower: handoff

Written 2026-12-17, checked against `main` at `3848f21` on 2026-12-22. Delete this file when the work below is finished.

**The direction changed on 2026-12-22.** Read "New direction" below first. Where an older plan in this file differs, the new direction wins.

The original goal was to turn Horde from an endless list of similar waves into a repeatable roguelite run: a tower of five floors, a boss with its own gimmick every fifth wave, a choice of two rule-changing cards after each boss, more enemy and boss models, an arena that changes as you climb, and combat where elemental reactions and planning beat spamming one attack.

**Since #45**, each floor has a fixed boss: Monolith, Undertow, Thicket, Hellbox and the Maker. Overprint, Kiln and Dynamo are gone, so what follows about them is history. [docs/TOWER.md](docs/TOWER.md) has the stages, the story behind them and the current fights.

## Where it stands

| Step                                                               | State                                          | Where                                                |
| ------------------------------------------------------------------ | ---------------------------------------------- | ---------------------------------------------------- |
| Combat: affinities, armor, mark-and-detonate                       | Merged                                         | [#33](https://github.com/GabrielHub/splotch/pull/33) |
| Tower run: 5 floors of 5 waves, boss roster, Wick, Binder, Shellac | Merged                                         | [#34](https://github.com/GabrielHub/splotch/pull/34) |
| Dev lab                                                            | Merged                                         | [#35](https://github.com/GabrielHub/splotch/pull/35) |
| Bosses: Kiln, Dynamo, Thicket                                      | Merged                                         | [#36](https://github.com/GabrielHub/splotch/pull/36) |
| Tower arenas: a layout per floor, floor resets, the lift           | Merged                                         | [#37](https://github.com/GabrielHub/splotch/pull/37) |
| Boss entrances, second phases, Monolith and Overprint gimmicks     | Merged                                         | [#37](https://github.com/GabrielHub/splotch/pull/37) |
| Stage redesign: enemies per stage, story, new bosses               | Not started                                    | "New direction" below                                |
| In-scene tower shift between stages                                | Not started                                    | "New direction" below                                |
| Simpler game screen and menus                                      | Merged                                         | [#42](https://github.com/GabrielHub/splotch/pull/42) |
| Preset hazards and pre-boss repairs                                | Not built, to be settled in the stage redesign | "Tower arenas" below                                 |
| Lab action to reset the current floor's paint and damage           | Not started                                    | "Tower arenas" below                                 |
| Card draft after each boss                                         | Not started                                    | design below                                         |
| Full run play-through, online included                             | Not started                                    | checklist below                                      |

Also done along the way: GitHub Actions CI removed ([#30](https://github.com/GabrielHub/splotch/pull/30)), Dependabot removed ([#32](https://github.com/GabrielHub/splotch/pull/32)), required status checks dropped from `main`'s branch protection, Dependabot security updates turned off.

## New direction

Gabe reviewed Horde on 2026-12-22: it is unfinished and did not go the way it was planned. This is the planned direction. Only the simpler menus are merged so far, and the merged work above is what the rest starts from.

- **Stages.** Every five waves is a stage that ends in a boss. Beating the boss leads to the next stage, with different enemies or variants, at a harder difficulty, up to another boss fight. Today the floors share one enemy pool that new kinds join as the waves climb.
- **Story.** The stages weave together a small story. It is never told to the player directly, but we should have one in mind. It is not written yet.
- **Bosses and enemies.** Gabe is not happy with the current ones. Each boss should be completely different, with designs drawn from popular games. The boss that sends out swarms of bugs is a good example of a unique mechanic. Another idea of Gabe's is a boss off the stage with many hands, each weak to an element the team has to trigger, whose arms slam down on the stage.
- **The climb.** No loading screen or portal. Moving on should feel like going up or down a tower: the whole place shifts into a different environment inside the 3D scene, changing under the players' feet. Today the team walks through the lift and the next layout replaces the old one at once, behind a floor card.
- **Multiplayer.** Horde should work in multiplayer. Rooms can already host it, but there is no record of a boss or a floor change played in a real one.
- **Simpler screens.** The UI, the game screen most of all, shows too many options, modes and text at once. Cut the choice paralysis.

The new direction does not mention the card draft. Its plan is kept below, to be checked against the stage redesign before anyone builds it.

## How to work in this repo

- **No CI.** Nothing runs on GitHub and nothing should be added there. The gate is local: `vp run verify` (format, lint, tests, build). For crowd or sim changes also run `node tools/swarm.mjs`.
- **No full playtest per PR.** `tools/playtest.mjs` is for releases and broad changes. Play the path you changed instead.
- **Use the dev lab** to reach that path. See "Dev lab" in [CONTRIBUTING.md](CONTRIBUTING.md): `?lab&mode=horde&wave=10`, `?boss=kiln`, backquote for the panel, `window.__lab` for scripts. Add lab actions for new features through `registerLab` in a module under `src/lab/`.
- **Keep tests and gates light.** A few behavior tests per rule, with mixed entities where targeting or membership is involved, plus one `structuredClone` replay.
- **One PR per step**, branch from `main`, open it as a draft, and once Gabe approves, squash-merge with `gh pr merge <n> --squash`. `main` requires a PR and linear history.
- **Read [AGENTS.md](AGENTS.md) and [docs/ecs.md](docs/ecs.md) first.** The ECS rules there are binding: live query views are read-only, spawn through the registry, stable ids and seeded `rand(game)`, every replicated field through the codec.
- **Models** come from the Blender generator: `"C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" --background --factory-startup --python art/fighter.py`, then `vp run build` packs them. The five bosses are the exception: since #37 a match draws them from code in `src/beasts.ts` and `src/guardian.ts`. The combined fighter pack has about 1 KiB left under the 145 KiB pin in `tests/fighterPack.test.ts`, so the next model work has to raise the pin or trim.
- **If Claude subagents do the work:** use Opus for subagents, mix effort from medium to extra high, and use extra high for 3D asset work. The pattern that worked for each step: one agent lays the foundation and reports a contract; several build in parallel on disjoint files; two reviewers (sim and wire, play and art); one fix agent; one lean verifier that plays the change and reads its screenshots.

## What the bosses PR added

[#36](https://github.com/GabrielHub/splotch/pull/36) is merged. This is what the next steps build on.

- **Seam.** `src/systems/bosses/` has one module per boss, Monolith and Overprint included since #37, behind a small interface (`equip`, `tick`, `busy`, `ward`, `sealed`, `bot`) in `kit.ts`, mapped in `index.ts`. Telegraphs live in `src/effects/bosses/`. [docs/ecs.md](docs/ecs.md) lists everything a new boss needs.
- **Gimmick state.** `GIMMICK_FIELDS` in `src/model.ts` is the single source for the component type, the world query and the wire. Adding a row replicates a field with no protocol edit.
- **Props.** `pylon` and `pod` are bodies with a `prop` component, not fighters. They take damage through the normal path, never act, don't count toward the wave, and are swept when their boss dies.
- **Kiln** (fire): heat climbs, faster when hit with Fire. A Water hit while white-hot quenches it: armor cracks, long stun. At full heat it fires an arena-wide blast that spares only players standing in a Water pool.
- **Dynamo** (spark): shielded while pylons stand, with telegraphed beams between pylons. Breaking the last pylon overloads it for a burst window, then a new set rises.
- **Thicket** (growth): plants pods that ripen and bloom, healing it and rooting nearby players. Fire burns pods before they bloom.
- **Lab actions** for each gimmick are in `src/lab/bosses.ts` (set Kiln white-hot, start a firing, break all pylons, end the overload, plant, ripen), also reachable as `__lab.run('kiln.whitehot')` and so on.

Checked when #36 merged: 200 tests pass, swarm benchmark unchanged, each gimmick seen in a browser on Normal with its punishment and payoff. Bot runs with three players clear Normal in 6 of 12 seeds (3 of 12 before the bosses) in about 10.6 minutes, and Easy in 12 of 12. Those runs have not been repeated since #37 changed the bosses and the arenas.

Known soft spots, none blocking. The play notes date from #36 and nobody has recorded playing them again:

- On Easy floor 2 the bosses die fast enough that spamming the counter element is about as quick as playing the gimmick.
- Kiln's white-hot look still whitens the body through the hit-flash channel. It reads as a slow throb in stills; look at it in motion.
- The Kiln shelter case (standing in Water through a firing) was staged through the lab with direct calls, not played with inputs. Not seen in a browser at all: a bloom or vine root, Easy and Hard, a boss in an online room.
- Boss sounds, including the ones #37 added for the second phases, were written but there is no record of anyone listening to them.
- Dynamo's beams pass through cover. In its first phase, solo Dynamo has no beam once one of its two pylons is down. In Phase II the last pylon fires at Dynamo.

## What the tower PR added

[#37](https://github.com/GabrielHub/splotch/pull/37) is merged.

- **Phases.** `intro` opens each floor and each boss wave and freezes the fight. `exit` follows a boss clear and lasts until a living human player walks through the lift. There is no timed break after a boss any more.
- **Second phases.** Every boss enters Phase II at half health and stays there. Monolith gained claw strikes and a Steam counter, Overprint a ring to dodge in and out of, Kiln three fire jets and Thicket a stagger when its whole crop is cleared.
- **Room client.** `src/roomClient.ts` handles stalls and reconnects. A new layout makes the room send a keyframe with fresh damage and paint.

## Earlier plan: card draft after each boss

After the boss of floors 1 to 4 the team chooses one of two cards. A card must change how the run plays, not add a few percent.

**Flow**

- New game phase `draft` (the phase field on the wire has room; append it). It starts when a boss wave is cleared and ends in `exit`, so the team votes and then walks to the lift. This plan was written before #37, when a timed break followed the boss.
- Two cards are offered, drawn without repeats from the pool by a pure function of the run seed and the floor, like `bossFor`. `game.runSeed` is not on the wire, so the offer itself must be replicated game state.
- Each player votes for one card. Majority wins, a tie is broken by seeded `rand(game)`, and a timer (about 15 seconds) resolves a missing vote. Everyone voting ends it early. Bots vote by a fixed rule. The vote needs a one-time input edge through the input codec.
- `game.cards` holds the chosen cards for the run and is replicated.

**Effects**

- Derive one `mods` struct from `game.cards`, cached per game, and read it at the few sites that need it (combat, statuses, match spawning). Do not scatter card-name checks.
- Cards do nothing in Versus, training or the tutorial.

**Starter pool** (aim for ten to twelve; each is a boon with a cost or a rule twist)

- **Volatile Ink:** a detonation also detonates nearby marked enemies; marks fade faster.
- **Glass Cannon:** the team deals much more damage and has less health.
- **Leech:** detonations heal the detonator; breaks between waves no longer heal.
- **Conductor:** Spark chains to an extra target; electrified Water also hurts players.
- **Wildfire:** burning enemies burst when they die, like a Wick; enemy deaths leave burn pools that hurt players.
- **Crack Shot:** cracked enemies stay exposed twice as long; every enemy has more armor.
- **Bounty:** each wave adds one armored elite; killing it heals the team.
- **Tithe:** bosses have less health; ordinary waves are larger.
- **Heavy Ink:** heavy casts charge faster; light casts hit softer.
- **Featherweight:** dash recharges twice as fast; knockback taken is doubled.
- **Surge:** one element, shown on the card, is stronger for the rest of the run and its counter is weaker.

**Presentation**

- A draft screen readable on a shared screen and a phone: two large cards, each player's vote, the timer.
- A strip of active cards in the HUD, and the cards listed on the results screen.
- Lab actions: grant a card, open a draft.

**Tests**

- The offer is a pure function of seed and floor and survives a snapshot.
- Vote resolution: majority, tie, timeout, a player who leaves.
- One behavior test per card pinning its rule and its cost.
- Draft state and cards round-trip in full and delta frames.

## Tower arenas: the first version

[#37](https://github.com/GabrielHub/splotch/pull/37) built the climb. Each item of the original plan, checked against the code:

| Item                                             | State                                                                             | Where                                                                                               |
| ------------------------------------------------ | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Move to a new arena after the boss               | Done, as the `exit` and `intro` phases instead of one `ascend` phase              | `src/systems/match.ts`, `src/lift.ts`                                                               |
| Layout per floor from the run seed and the floor | Done                                                                              | `floorSeed` in `src/systems/tower.ts`, `courts` in `src/terrain.ts`                                 |
| Reset damage, fields, shots and paint on arrival | Done, in the match, the room, the client and the renderer                         | `newWave` in `src/systems/match.ts`, `snapshot` in `server/rooms.ts`, `src/main.ts`, `src/arena.ts` |
| Five themes                                      | Done, under new names: Floodgate, Spillway, Glasshouse, Type Foundry, Crown Press | `src/floorCards.ts`, `src/stands.ts`                                                                |
| One pre-placed hazard per floor                  | Not built, to be settled in the stage redesign                                    | below                                                                                               |
| Arena repaired before each boss wave             | Not built, to be settled in the stage redesign                                    | below                                                                                               |
| Lab: jump to a floor's theme                     | Done. Changing floor also clears paint and damage                                 | `run.floor` in `src/lab/entries.ts`                                                                 |
| Lab: reset the current floor's paint and damage  | Not started. Restarting the run or changing floor are the only ways               | `src/lab/`                                                                                          |

**To be settled in the stage redesign:**

- **Preset hazards.** The plan gave each theme one, such as standing Water, burn pools or growth. No floor starts with any today.
- **Pre-boss repairs.** The plan repaired the arena so the boss fight starts clean. The game now says the opposite: the [player guide](docs/PLAYING.md) says cover you break stays broken until you leave the floor, and the Glasshouse floor card says to save some cover for the boss. Adding repairs would mean changing both.

## Last: play the whole thing

- A full 25-wave run by hand on Normal and on Easy, with the climb, and the draft once it exists.
- Two clients in an online room through a boss, a draft and the lift, including a reconnect. Boss, floor change and reconnects are covered in a real room by `tests/roomTower.test.ts`. The draft is not built yet.
- Touch and gamepad layouts for the draft screen and the boss bar. The boss bar has touch styles in `src/touch.css`, but no record of a check on a real phone.
- Listen to the boss sounds.

## Small open items

- A first sighting can arrive as a pair. In solo Normal openings it happens about 5% of the time for Binder and 7% for Wick, and more often for Arcwing (47%), Brute (27%) and Sower (13%). The sighting slot in `spawn()` ignores the per-kind cap, and the cap itself allows two of most kinds.
- A Binder's mend can target a boss. The heal is small next to a boss's health.
- A leftover worktree from the lab work is still on Gabe's PC at `.claude/worktrees/agent-a9f1e182adb974d8e` on the merged branch `feat/dev-lab`. It can be removed with `git worktree remove`.
