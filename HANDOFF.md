# Horde tower: handoff

Written 2026-12-17. Delete this file when the work below is finished.

The goal is to turn Horde from an endless list of similar waves into a repeatable roguelite run: a tower of five floors, a boss with its own gimmick every fifth wave, a choice of two rule-changing cards after each boss, more enemy and boss models, an arena that changes as you climb, and combat where elemental reactions and planning beat spamming one attack.

## Where it stands

| Step                                                               | State       | Where                                                |
| ------------------------------------------------------------------ | ----------- | ---------------------------------------------------- |
| Combat: affinities, armor, mark-and-detonate                       | Merged      | [#33](https://github.com/GabrielHub/splotch/pull/33) |
| Tower run: 5 floors of 5 waves, boss roster, Wick, Binder, Shellac | Merged      | [#34](https://github.com/GabrielHub/splotch/pull/34) |
| Dev lab                                                            | Merged      | [#35](https://github.com/GabrielHub/splotch/pull/35) |
| Bosses: Kiln, Dynamo, Thicket                                      | Merged      | [#36](https://github.com/GabrielHub/splotch/pull/36) |
| Card draft after each boss                                         | Not started | design below                                         |
| Tower arenas and floor resets                                      | Not started | design below                                         |
| Full run play-through, online included                             | Not started | checklist below                                      |

Also done along the way: GitHub Actions CI removed ([#30](https://github.com/GabrielHub/splotch/pull/30)), Dependabot removed ([#32](https://github.com/GabrielHub/splotch/pull/32)), required status checks dropped from `main`'s branch protection, Dependabot security updates turned off.

## How to work in this repo

- **No CI.** Nothing runs on GitHub and nothing should be added there. The gate is local: `vp run verify` (format, lint, tests, build). For crowd or sim changes also run `node tools/swarm.mjs`.
- **No full playtest per PR.** `tools/playtest.mjs` is for releases and broad changes. Play the path you changed instead.
- **Use the dev lab** to reach that path. See "Dev lab" in [CONTRIBUTING.md](CONTRIBUTING.md): `?lab&mode=horde&wave=10`, `?boss=kiln`, backquote for the panel, `window.__lab` for scripts. Add lab actions for new features through `registerLab` in a module under `src/lab/`.
- **Keep tests and gates light.** A few behavior tests per rule, with mixed entities where targeting or membership is involved, plus one `structuredClone` replay.
- **One PR per step**, branch from `main`, squash-merge with `gh pr merge <n> --squash`. `main` requires a PR and linear history.
- **Read [AGENTS.md](AGENTS.md) and [docs/ecs.md](docs/ecs.md) first.** The ECS rules there are binding: live query views are read-only, spawn through the registry, stable ids and seeded `rand(game)`, every replicated field through the codec.
- **Models** come from the Blender generator: `"C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" --background --factory-startup --python art/fighter.py`, then `vp run build` packs them. The combined fighter pack has about 1 KiB left under the 145 KiB pin in `tests/fighterPack.test.ts`, so the next model work has to raise the pin or trim.
- **If Claude subagents do the work:** use Opus for subagents, mix effort from medium to extra high, and use extra high for 3D asset work. The pattern that worked for each step: one agent lays the foundation and reports a contract; several build in parallel on disjoint files; two reviewers (sim and wire, play and art); one fix agent; one lean verifier that plays the change and reads its screenshots.

## What the bosses PR added

[#36](https://github.com/GabrielHub/splotch/pull/36) is merged. This is what the next steps build on.

- **Seam.** `src/systems/bosses/` has one module per boss behind a small interface (`equip`, `tick`, `busy`, `ward`, `sealed`, `bot`) in `kit.ts`, mapped in `index.ts`. Telegraphs live in `src/effects/bosses/`. A new boss is one entry in `src/enemies.ts` plus one module.
- **Gimmick state.** `GIMMICK_FIELDS` in `src/model.ts` is the single source for the component type, the world query and the wire. Adding a row replicates a field with no protocol edit.
- **Props.** `pylon` and `pod` are bodies with a `prop` component, not fighters. They take damage through the normal path, never act, don't count toward the wave, and are swept when their boss dies.
- **Kiln** (fire): heat climbs, faster when hit with Fire. A Water hit while white-hot quenches it: armor cracks, long stun. At full heat it fires an arena-wide blast that spares only players standing in a Water pool.
- **Dynamo** (spark): shielded while pylons stand, with telegraphed beams between pylons. Breaking the last pylon overloads it for a burst window, then a new set rises.
- **Thicket** (growth): plants pods that ripen and bloom, healing it and rooting nearby players. Fire burns pods before they bloom.
- **Lab actions** for each gimmick are in `src/lab/bosses.ts` (set Kiln white-hot, start a firing, break all pylons, end the overload, plant, ripen), also reachable as `__lab.run('kiln.whitehot')` and so on.

Checked: 200 tests pass, swarm benchmark unchanged, each gimmick seen in a browser on Normal with its punishment and payoff. Bot runs with three players clear Normal in 6 of 12 seeds (3 of 12 before the bosses) in about 10.6 minutes, and Easy in 12 of 12.

Known soft spots, none blocking:

- On Easy floor 2 the bosses die fast enough that spamming the counter element is about as quick as playing the gimmick.
- Kiln's white-hot look whitens the body through the hit-flash channel. It reads as a slow throb in stills; look at it in motion.
- The Kiln shelter case (standing in Water through a firing) was staged through the lab with direct calls, not played with inputs. Not seen in a browser at all: a bloom or vine root, Easy and Hard, online rooms.
- Boss sounds were written but not listened to.
- Dynamo's beams pass through cover. Solo Dynamo has no beam once one of its two pylons is down.

## Next: card draft after each boss

After the boss of floors 1 to 4 the team chooses one of two cards. A card must change how the run plays, not add a few percent.

**Flow**

- New game phase `draft` (the phase field on the wire has room; append it). It starts when a boss wave is cleared, in place of the long boss break, and ends in the normal break before the next floor.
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

## Then: tower arenas

The run should feel like climbing. Today every floor is the same arena with the same accumulated damage and paint.

- New phase `ascend` after the draft: the floor lifts (or drops) and the team arrives in a new arena for the next floor.
- Each floor reseeds the layout. `src/terrain.ts` has `generate(seed)` and `layout(game)` with a `pinned` WeakMap; derive the floor's layout seed from the run seed and the floor.
- Reset on arrival: structure damage (`game.damage` must become a new object), fields, shots, and the renderer's paint. Online rooms keep their own copy (`room.damage`) and clients keep painted state, so both need the reset through the codec.
- Before each boss wave the current arena is repaired, so the boss fight starts clean.
- Five themes, one per floor, mostly palette and prop changes on the existing kit, each with one pre-placed hazard: Citadel (today's look), Cistern (standing Water), Kiln (burn pools), Undercroft (growth), Aerie (open edges).
- Lab: jump to a floor's theme, and reset floor paint. The lab cannot reset paint or terrain damage today because the renderer keeps its own record; this step adds that reset.

## Last: play the whole thing

- A full 25-wave run by hand on Normal and on Easy, with the draft and the climb.
- Two clients in an online room through a boss, a draft and an ascend, including a reconnect. Boss, floor change and reconnects are covered in a real room by `tests/roomTower.test.ts`. The draft and ascend are not built yet.
- Touch and gamepad layouts for the draft screen and the boss bar.
- Listen to the boss sounds.

## Small open items

- A first sighting can arrive as a pair about 6% of the time, because the sighting slot in `spawn()` ignores the per-kind cap.
- A Binder's mend can target a boss. The heal is small next to a boss's health.
- The docs say the run seed decides which boss guards which floor. That is true now that there are five bosses; check the wording still reads right after cards and arenas land.
- `vp check` reports three lint warnings (two in `tests/bosses.test.ts`, one unused import in `src/effects/bosses/thicket.ts`). They do not fail the gate.
- A leftover worktree from the lab work is at `.claude/worktrees/agent-a9f1e182adb974d8e` on the merged branch `feat/dev-lab`. It can be removed with `git worktree remove`.
