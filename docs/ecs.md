# Combat ECS

## Plan and acceptance criteria

1. Move every live combat object into one world per match. Share the rules across the browser and room server. Preserve seeded play, input edges, snapshot cloning, tutorial resets, paint deltas and previews.
2. Split the tick into ordered systems. Select by capability. A damageable body should participate in collisions, reactions, status, knockback and scoring without a loadout, player stats or spellcasting.
3. Prove the design with a boss attack. Telegraph the direction, emit successive ranks of individual roaches, then let survivors seek the team and stack. Give the player room to dodge, bait and clear with area magic. Include a practice shortcut.
4. Bound the cost of a sustained fight. Use neighborhood queries for separation, a shared path to each target, instanced visuals, small network records and bounded feedback. Measure a full swarm and check recovery after a clear.
5. Verify with seeded fights, existing gameplay and room tests, production build and real browser play.

## Ownership and queries

`ecs(game)` returns the match's `CombatWorld`. Each entity has a stable ID and a flat row of data. The registry stores a component mask alongside each row and maintains live, insertion-ordered joins. A query's TypeScript type is the intersection of the requested components. A tag changes membership without adding data. The same object flows through all matching queries, so a health change in combat is visible to AI and scoring immediately.

| Composition                                                        | Participation                                                        |
| ------------------------------------------------------------------ | -------------------------------------------------------------------- |
| Position, elevation, velocity, facing, body, health and conditions | Targeting, impacts, ground effects and movement                      |
| Solid                                                              | Physical separation. A cloud can cross a player without pushing them |
| Fighter, casting, score and a control tag                          | Human, rival, monster or dummy behavior                              |
| Brood                                                              | Independent windup and rank emission on a fighter                    |
| A boss gimmick named after its kind                                | That boss's module in `src/systems/bosses/`                          |
| Body, solid, fighter identity and prop, without casting or control | A boss's stationary target: damaged, never acting or counted         |
| Biter with rush, then seeking                                      | Initial wave travel, pursuit and contact damage                      |
| Lifetime with shot, mark or field                                  | Projectile flight, delayed strikes, reactive surfaces and expiry     |

Use the spawn methods for the initial composition. Attach capabilities with `add`. Change a component at a phase boundary, or iterate backward if detaching the current row. During a removal pass call `destroy` and then `flush` to compact all the joins once. Use `remove` outside iteration. Never splice or replace query arrays. Match clocks, terrain damage, the seeded generator, paint history and outgoing events are match resources.

Queries preserve spawn order when components change. For example, the first insect to start pursuing a player can be younger than the one still rushing beside it. Restoring a full match snapshot merges reinforcements and insects by their shared spawn sequence. This preserves aim ties, cover damage and event attribution.

The room server streams match updates and reconnects through a compact binary codec in `src/protocol.ts`. `StateEncoder` and `StateDecoder` maintain a private baseline for each stream. Deltas correct predicted motion, countdowns, held inputs, timed effects and swarms. A missing actor block advances the previous roster. An empty roster travels as an explicit removal. The client uses decoded snapshots for rendering, aim previews and reconciliation. `predictMotion` reuses movement and timers on a private copy of the local fighter. The server owns hits, terrain damage, spawns and scoring.

When a player reconnects mid-match, the next broadcast starts a fresh baseline for everyone. The returning player gets a full frame from `encodeState` with the same entities, clock, acknowledgements and event IDs plus the complete terrain history. Other players get just the new paint and damage. Never skip a delta on a live stream. A stalled connection resumes with a new decoder and a keyframe.

## Order of execution

Each input sample is split into steps of at most 1/60 s. The first step consumes discrete controls. All steps contribute to the same outgoing event list.

1. Retire fallen enemies, advance wave scheduling and handle respawns.
2. Apply ground effects, burn and countdowns. Resolve player and rival inputs, then gather, crawl and land [fallen teammates](../src/systems/revive.ts).
3. Advance brood warnings and releases, boss gimmicks, ordinary enemy decisions and swarm steering. Each newly emitted insect moves on the release step. Damage stops subsequent ranks as soon as their source dies.
4. Separate solids in a spatial grid, integrate bodies, constrain movement to the arena and resolve contact with cover. Tiny bodies share terrain and navigation with fighters.
5. Advance shots, detonate committed hazards, expire temporary entities and remove dead insects. Resolve team wipes, victory, wave breaks and revivals.

Sides come from [`crews.ts`](../src/crews.ts). In Versus a fighter's `crew` is their color and equal colors are allies. In every other mode players face monsters. Ask `opposed`, `friend` or `allied`, never the mode.

## Courts and props

[`COURTS`](../src/systems/courts.ts) describes each floor's main court. `plan` rolls one from the layout seed: its edge, its cover and up to nine places for a prop. It uses the layout's own generator and must stay free of `Math.random` and match state, because the room and every client build the court for themselves.

A prop is a cover block with `holds`. An empty place is that block broken, so the damage map is the only state and it already reaches late joiners. [`restock`](../src/systems/props.ts) stands props up at the start of a wave, and `refill` adds one every few seconds of it. `fracture` breaks one and queues `spill`, which goes through `land` like any strike. A prop with `rolls` leaves its place and becomes a `cask` hazard, which [casks.ts](../src/systems/casks.ts) moves with the shared rolling physics. A `blank` prop can't be chipped, so its damage records which element filled it. Read what is inside any prop with `contents`. Don't give a prop rules of its own. Cover with `falls` leaves a delayed `quake` mark where it will come down, and cover with `weak` breaks faster to that element. The models are in [stageProps.ts](../src/stageProps.ts), looked up by the name on the floor's card.

A lamp is a cover block with `lamp`, laid by a court's `lamps`. It never breaks: its entry in the damage map counts the oil left, and 0 is dark. [lamps.ts](../src/systems/lamps.ts) lights it, puts it out and burns it down, and `inLight` is the one question the rules ask about light. The picture is separate. [lampLight.ts](../src/lampLight.ts) gathers what glows each frame, and the stage's light pattern draws it, so lamps cost no light sources. Its red channel is how much light falls on a spot and the other three are its color. Everything a spell asks for with `fx.light` lands there too, and `fx.glow` lights the ground alone. Unlit stone is nearly black, and a monster there keeps only its eyes: `outlined` fades its outline and its health bar.

A coin in the Counting House is a hazard of kind `coin` that threatens nobody. It never moves: its direction, charge and age say where it was thrown from and how far along it is, so it costs the wire almost nothing. [coins.ts](../src/systems/coins.ts) holds every rule about mana there. `pay` turns damage into coins, `lean` says whether the stage is short of mana, and `settleUp` hands out what is left when a wave ends.

## Loose floors

A court with `loose` is cut into four pages that part, slide and close. `game.shift` is the only state: which pose the pages left, which one they are going to and how far along they are. [`pages.ts`](../src/pages.ts) turns that into an offset for each page, so the room, a snapshot and a late joiner agree without sending positions, and prediction rolls the same clock forward. `layout(game)` returns the court posed for that match, with every block's `x` and `z` where it is now and `hx` and `hz` where it stands when the floor is whole. The tile grid, damage, paint and every texture on the floor are kept in that closed frame. Use `tileAtXY` and `ground` for a point in the world, `homeX` and `homeZ` to look a block up, and `board()` in a shader.

[`drifts`](../src/systems/drift.ts) runs just before movement. It picks the next pose, or leaves that to a boss that calls `send`, and `carry` moves whatever stands on a page. A pool or a mark gets a `raft` when the floor comes apart, which names its page and clips it there. A pool across a seam becomes one per page. `plunges` runs just after movement and settles anyone who fell. Walkers stop at a cut edge and jump it with `leap`. People and anything thrown go over. A person gets a moment of grace past an edge: `slipped` lets a late jump off a ledge of an upright page count, and a dodge begun just past a cut edge still carries over. Neither has a timer. How fast or how far a body has fallen says how long ago it left, so the room, a snapshot and prediction agree from what already travels. A stage with a loose floor has no gates, because nothing outside may lock onto a page.

## Adding a behavior

The wave spawner calls `equipBrood` for any kind whose entry in `src/enemies.ts` has `brood`, which today is Monolith. To give a different enemy that attack, flag its entry or equip it after spawning the fighter. The brood system queries the component, and its ordinary AI yields while a volley is active. The windup fixes the direction. Each insect switches from rush to seeking independently. Removing the emitter leaves already spawned entities alive.

A boss is an entry in `src/enemies.ts` flagged `boss`. Ask `isBoss(kind)` rather than naming a kind, and read its volley, heavy queue and pull from its entry, so another boss is another entry. The wire sends an actor's kind as its index in that table, so append new kinds at the end. Every table about a stage is keyed by its name, and `STANDS` in [`tower.ts`](../src/systems/tower.ts) says where in the tower it may stand. `climb(runSeed)` deals the stages of one run. Look a stage up with `placeOf(game)`, never by floor number. [`STAGES`](../src/systems/stages.ts) names each stage's boss and residents, and [TOWER.md](TOWER.md) says why they are there.

Both sides derive the floor from `game.wave` and reconstruct its terrain with `game.layout`. During `intro` the phase timer advances and crossing touchdown triggers one landing impact and terrain fractures. Combat deadlines and movement prediction stay frozen. A floor's last kill opens `draft`. Players walk and dash but cannot cast, and `game.draft` holds the offer, where the two chests and the lever stand, and the votes. The timer rests until somebody stands in a ring. Once the vote is settled `won` is set, and the timer counts out the opening of that chest before `ascend`. During `ascend` the clock and ordinary movement run on, held to the deck, the few stones in the middle that every court shares, and anyone outside it is carried aboard on an arc that depends only on their position and the timer. Prediction follows the same rules. The swap to the next layout then moves nobody. On the top floor each wave has a court of its own: `turnsTo(wave)` says whether a page is turned instead, `ascend` then follows the last kill straight away and lasts `TURN`. Use `placeFor(game, wave)` rather than the floor when you ask where a wave is fought. The next floor keeps the same world, team entities and scores while replacing the layout and its damage and paint.

A boss with a gimmick adds a field list to `GIMMICK_FIELDS` in `model.ts` and a module in `src/systems/bosses/` under its kind. The module's type in `kit.ts` names the hooks: equip at spawn, a tick each step, an optional turn hold for its ordinary AI, a ward over its damage, a seal against marks and plating wear, and a plan for Horde team bots. All of them share the world's one `gimmick` component, because a mask has 32 bits, and `world.gimmick(kind)` lists the bosses of a kind. The codec sends every field not marked local in full frames, deltas and keyframes. The module never edits the protocol, the world or another module. Its moments use the reserved boss event kinds. Its drawing lives in `src/effects/bosses/` and reads only replicated state.

So a new boss with a trick is an entry appended to `src/enemies.ts`, a row in `GIMMICK_FIELDS`, a module registered in `src/systems/bosses/index.ts`, a look registered in `src/effects/bosses/index.ts`, its sounds in `sfx.ts` and a state line on the HUD's boss bar. Only fields the client must draw travel. The phase stays latched when a boss heals. Locked points use the same signed position precision as fighters, so a moving target sees the same danger zone on every client. Keep counters and schedules local. A tick drives gameplay only on the authority, and the HUD and looks read the replicated fields, so a replica never runs the rules.

A prop is the least that can be hit: a body, a solid and a fighter's identity, so health tags, puppets and the actor wire work, but no casting, score or control tag. Selecting by capability keeps it out of AI, cooldowns, respawns, the wave tally, kill credit and ordinary bot targets, while impacts, ground effects and marks still reach it. Its owner is a boss ID. The end of the tick removes it when the owner falls, so it never outlives the blow that ends a run. A prop never moves in separation. A kind flagged `free` is moved by its own module instead of physics, as Undertow's coils and the Maker's hands are, and a body in the air or underground can't be hit. A kind also flagged `rolls` keeps the speed a strike or a pull gives it, and its module moves it with `src/systems/rolling.ts`, which owns momentum, bounces and knocks for anything that rolls. Kingpin's ink balls use it. `game.actors` is the roster of fighters and props in spawn order, so code that walks it to count or pick foes checks `prop`.

A card is an entry in `src/systems/cards.ts` that changes values in `Mods`. Rules ask `mods(game)` for the value and never for a card by name. It returns the plain rules outside Horde, and it is cached against the `game.cards` array, so replace that array to add a card and never push to it. The offer comes from `game.runSeed`, like the stages, and travels with the votes. A vote is a body inside a ring, worked out each tick by [chests.ts](../src/systems/chests.ts), so it needs no message of its own. A card that changes a blow as it lands belongs in `combat.ts`. One that acts on its own clock belongs in [boons.ts](../src/systems/boons.ts). The wire sends a card as its index in the table, so append new cards at the end.

For a new component, define its fields in `model.ts`, add its schema and query in `ecs/world.ts`, and schedule a system in `sim.ts`. Include any persistent membership in the reconstruction path. Rendering consumes live query views locally. Room replicas use a full list of compact render records for bugs, with positions, velocity, HP and effect flags. Only the authoritative world advances timers or awards damage. Painting and debris use groups of up to 48 kills per effect, and contact damage combines the bugs in reach per victim five times a second.

## Elements, marks and armor

These rules apply in Horde to a target that is neither a player nor a roach. The counter wheel and its tuning live in `src/systems/rules.ts`. A kind's element and base armor are static entries in `src/enemies.ts`. Replicas derive the element from the kind, so it never travels. Armor scales with health when the wave spawner creates a monster.

The live state adds fields to components every fighter already has, so there is no new membership to rebuild. Armor belongs to health. The elemental mark, the exposed window and their timers belong to conditions. That mark is a field on a monster. The `mark` component and `world.marks` are delayed strikes. `actor()` declares every field on every fighter. Roaches never carry them.

The codec sends the mark, the armor and whether a monster is exposed in full and delta frames. The timers stay with the authority and read as zero on a replica. The fields travel on the fighter row, so a cloned match or a decoded packet rebuilds its world with them intact. A new field of this kind needs a default in `actor()` and a place in every actor path of the codec, including the delta comparison.

Damage to a Horde monster passes through `ward`, which `hurtFast` calls. It applies affinity, then armor, then the exposed bonus. Strikes, chain links, field and burn ticks and wall slams all arrive there. Route new damage through `hurt` and pass along the reaction that caused it, since a reaction ignores resistance and strips armor. A launch remembers the reaction that threw the body for the same reason. Keep the roach branch free of lookups and allocation.

A monster whose kind carries a `burst`, felled by fire or a reaction, goes off for its killer. The blast waits in a queue until the strike that felled it has finished. `impact`, `hurt` and the status pass drain it, so a packed line of them resolves in one loop and each goes off once.

`resolve` only detects a detonation, since previews call it every frame. It asks whether the plain strike would land on a marked monster, by contact, splash, sweep or hazard outline, and `impact` then always catches that monster in the blast. `strikeActor` sets a mark, `ward` spends it and the status system counts it down. Only team-owned strikes detonate a mark, and a chain link neither sets nor spends one. The Horde payoff is applied per monster in `strikeActor` and `chain`, so players and roaches in the same blast take the ordinary reaction bonus.

A field left by a reaction in Horde is flagged `spent`. It still burns or shocks, but `surfaceMix` skips it, so one primer cannot feed a chain of blasts. The flag travels with the field so the aim preview agrees.

## Stage weather

`climateOf(game)` in `src/systems/climate.ts` derives a stage's weather from where the match is, so nothing about it travels. It acts on fields and impacts and never on who cast them. `placeField` settles each new patch, `walk` asks `footing` for grip and pace, a landed Spark calls `answer`, a big blast calls `echo`, and the `climates` system grows shoots, boils pools and lets sliding monsters bowl each other over. On a windy stage `drift` moves the fields, and a small move travels in a delta as two signed bytes instead of a whole new row. A replica runs `drift` too, so a pool glides between snapshots. `slope` tips the court for Verdict, and `physics` slides everyone who is grounded, unrooted and not dashing. Ice is an ordinary water field on a cold stage, so it reacts and conducts as water. Put a new patch down through `placeField` and it gets the weather for free. Prediction runs the same `footing` on the replica's fields. `src/weather.ts` shares one uniform between the paving, the live water and the air.

## Versus on a stage

`game.venue` names the stage of a Versus round, and `placeOf(game)` answers with it, so the court, its props, its weather, its light and its songs follow without knowing the mode. Without a venue the round is on the plain court. It is set when the match is created and travels in full frames. `wave` stays 0, so never tell stages apart by floor in shared code.

[`Tour`](../src/systems/venues.ts) decides where the next round is fought. The browser keeps one for the couch and for bots, and each room keeps its own. A stage joins the shuffle by being in `VENUES`, and needs a `rule` on its [card](../src/floorCards.ts) that holds for both sides. `settleIn` in `match.ts` readies the court, because no wave ever starts there.

Versus has no monsters, so a rule that asks for one does nothing, or worse, spares every fighter. Ask `opposed` about an owner, never whether its id starts with `mob-` or whether a body is a player. A stage's own blows keep an owner like `mob-gap`. In Versus `hurtFast` hands them to `blame(game, fighter)`, the rival behind it, and without one leaves the fighter standing. What the weather does to a fighter is in `DUEL`, apart from what it does to a monster. Anything that changes how a fighter moves belongs in `footing` or `walk`, which prediction runs too.

Run `node tools/versus.mjs` after changing a stage or a rule that reaches one. It plays bot rounds on every stage and sets them beside the plain court.

## Verification

Run `vp run verify` and play the path you changed. For a repeatable stress run use `node tools/swarm.mjs`. It keeps a stationary Warrior invulnerable while actual volleys fill the court, samples 300 simulation ticks including a room packet every third tick, then releases Steam. Compare timings on the same machine with the browser test stopped. The script measures simulation and serialization only.
