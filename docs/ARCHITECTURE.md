# Following a cast through Splotch

Start at the decision you want to change. A spell can be queued correctly, resolve correctly and still look wrong.

Combat runs in one [entity component system](ecs.md) per match. The [combat world](../src/ecs/world.ts) owns entities and live queries. The [simulation](../src/sim.ts) orders the systems. Use the same queries for regular fighters and swarms wherever their capabilities overlap.

1. **Input.** [Controls](../src/controls.ts), [gamepads](../src/gamepads.ts) and [touch](../src/touch.ts) interpret player actions. [Main](../src/main.ts) connects those actions to the running match.
2. **Rules.** [Recipes](../src/recipes.ts) define mixes. [Enemy definitions](../src/enemies.ts) supply the stats and attack patterns shared by spawning, combat and on-screen warnings. [Simulation](../src/sim.ts) advances the game. [Combat](../src/combat.ts) resolves casts and impacts, and [alchemy](../src/alchemy.ts) handles reactions. [Terrain](../src/terrain.ts) and [collision](../src/collision.ts) determine what the shot can reach. [Footprints](../src/footprint.ts) give every spell its outline, and the renderer draws that same outline.
3. **Authority.** Local play runs the simulation in the browser. Online, the [room server](../server/rooms.ts) runs it and communicates over the [shared protocol](../src/protocol.ts). Match state snapshots (keyframes and stateful deltas) and live player inputs travel as compact binary WebSocket frames, while lobby and error control messages remain uncompressed JSON to keep private reconnect tokens out of compressed streams. The WebSocket transport compresses large snapshots when the client supports it. Keep shared rules independent of the DOM and Three.js. The [Dockerfile](../Dockerfile) explicitly copies server dependencies into the runtime image.
4. **Presentation.** [World](../src/world.ts) brings together the arena, fighters and [effects](../src/effects.ts). [Pigment](../src/pigment.ts) and [spell surfaces](../src/spellSurfaces.ts) give the ground its visual history. [Audio](../src/audio.ts) turns events into [sound effects](../src/sfx.ts) and schedules the [score](../src/music.ts) on the Web Audio clock. The score reads match state without advancing the simulation’s random sequence.

For example, whether a patch can conduct belongs in the shared rules. How its water reflects a fighter belongs in the renderer. If smoke ever conceals players in combat, its effective area and duration should survive a change of graphics settings.

The [wardrobe](../src/wardrobe.ts) assigns the same cosmetic indices to saved profiles, couch seats and room messages. The [Blender generator](../art/fighter.py) exports swappable parts, visor artwork and cloth patterns. [Fighter art](../src/fighterArt.ts) combines the chosen parts. [Cloth](../src/cloth.ts) moves the fitted seams and simulates at most one set of loose panels per wearer. These choices affect presentation only.

The [arm poses](../src/arms.ts) use the hand bone as the elbow pivot. Author gloves and held items together in the Blender generator, with +Z toward the knuckles and +Y toward the thumb. The generator bakes them into the hanging pose and exports equipment tips for [knockout floor contact](../src/tumble.ts). [Hero](../src/hero.ts) turns the puppet for a spin while the match keeps control of aim.

See [Contributing](../CONTRIBUTING.md) for running, testing and shipping the game.
