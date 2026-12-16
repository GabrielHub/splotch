# Splotch

[![CI](https://github.com/GabrielHub/splotch/actions/workflows/ci.yml/badge.svg)](https://github.com/GabrielHub/splotch/actions/workflows/ci.yml)

**[Play Splotch at splotch-production.up.railway.app](https://splotch-production.up.railway.app)**

An original 3D arena brawler for the browser. Cast elemental magic across a monochrome citadel. Hits stain the stone. A knockout drenches nearby stonework in color. Knock a rival through a lock, sprint onto a rising district and turn a crater into cover.

## Run locally

Use Node 24 and [Vite+](https://viteplus.dev/guide/). Vite+ manages the pinned pnpm version. The Blender export is included. No account, external services, API keys, or local database are required.

```sh
vp install --frozen-lockfile
vp run dev
```

Use `vp run dev` so the game server handles multiplayer and controller input alongside Vite. Open [localhost on port 5173](http://localhost:5173). For a local production build run `vp run build` followed by `vp run start`. Stop the development server first or set a different `PORT`. The development server binds to loopback, and the production server binds to all interfaces by default. Both accept `HOST` and `PORT`.

## First match

Choose a class below the fighter. Drag the model to inspect it. **Play → Tutorial** or **How to play → Start tutorial** starts _First Whiteout_, a guided battle designed for about five minutes. Follow Pulse, Rook and Jinx through nine chapters at the Waterworks. Combat pauses during radio conversations. Select **Ready** to continue, or use **Pause → Radio log** to reread a chapter. **Retry chapter** lets you repeat it without starting over.

Learn to move, dash and aim, then practice these two-cast sequences. Land each cast with Light before loading the next spell. Time slows for the first follow-up in each drill. Repeat at battle speed while the patch is fresh.

| Situation      | First cast      | Follow-up | Result                                           |
| -------------- | --------------- | --------- | ------------------------------------------------ |
| Make space     | Water           | Fire      | Steam pushes back a group                        |
| Stop a pack    | Water           | Spark     | Storm stuns and jumps between nearby targets     |
| Catch a runner | Growth + Growth | Fire      | Bramble roots the target, then Wildfire burns it |

Practice healing with Bloom, charge Meteor, dodge two Pouncer leaps, clear a misfire and try Supernova. Three live fights last 30, 35 and 50 seconds plus time to clear the remaining enemies. For the final defense, choose the bridge for crowds or the pump for heavy Blots. Enemies leave your last HP intact. The recap shows the hits from the four damage drills. Meteor’s number is the rock’s impact alone.

- **For speed**, circle the target and tap light Storm (Water + Spark). The instant beam or close Warrior sweep can stun. Keep your dash for the enemy’s landing circle.
- **For power**, load Meteor (Fire + Fire + Spark) before the leap. Dash sideways, then charge heavy while the Pouncer recovers. Aim at the center of the landing area or stay close as a Warrior. In regular matches, ranged splash can hurt you too.
- **Two pairs? Clear!** After a double, stop at three inputs or choose a third color. The recap shows all six Backfires. Even alternating the colors makes two pairs.

Pause to restart or switch to **Free practice** with three respawning targets and all elements available. **How to play → Mix book** lists 63 working recipes and six unstable mixes grouped by slot count. Use the arrows to page through a tier.

| Action                           | Xbox        | Keyboard and mouse    |
| -------------------------------- | ----------- | --------------------- |
| Move                             | Left stick  | WASD                  |
| Aim                              | Right stick | Mouse                 |
| Water · push and slow            | X           | 1 or Q                |
| Fire · burn                      | B           | 2 or E                |
| Spark · chain                    | Y           | 3 or R                |
| Growth · drain life              | A           | 4 or F                |
| Light / heavy                    | LT / RT     | Left / right mouse    |
| Clear the mix or cancel a charge | LB          | Shift                 |
| Dash                             | RB          | Space                 |
| Pause or resume                  | Menu        | Escape                |
| Menu navigation                  | D-pad, A, B | Arrows, Enter, Escape |
| Cycle classes in menus           | LB / RB     | Q / E                 |

Use a browser with WebGL 2. For controllers, open the game on localhost or HTTPS, focus the game and press A. Release the right stick for automatic targeting. Tilt partway to pick a landing distance. At full tilt, aim toward a target for assistance. If browser audio is suspended, click once or press a keyboard key. Touch controls support simultaneous movement, mixing and casting. Tap Light or Heavy for automatic aim or drag the button to aim.

Big hits briefly freeze the image in black, white and the spell’s color. Combat keeps moving. Turn off **Settings → Shake & impact frames** to disable both effects. The system’s reduced motion preference also disables impact frames.

### Xbox on Windows

**Connect pad** on the main menu and **Controller test** in Settings or Pause show live sticks, triggers and button presses. Press Menu or click Done to return. If the browser or embedded preview never shows the controller, select **Use Windows Xbox input** in that panel.

Run Splotch directly on Windows via HTTP on localhost or 127.0.0.1 for that option. It reads up to four controllers via the Windows XInput library. Its PowerShell helper runs while connected and stops when you switch back or close the game. Raw pad input stays on this computer. Reloading restores browser input. Rumble is available only through compatible browser drivers.

### Casting

Your bar holds the last four inputs in the order you entered them. The spell depends on which elements you chose and how many times each appears. Change it even while charging. An empty bar casts Pulse. Two pairs of different elements, such as X X B B, cause Backfire. Clear the warning with LB or Shift, or replace one slot. Releasing a dud costs 5–8 HP, kicks you backward and briefly stuns you. It cannot take your last HP. Training lets you practice without the health cost.

Spells can also combine in flight, on a fighter, or on fresh ground. Soak an enemy with Water, then hit them with Fire to erupt in Steam. Spark striking water creates a Storm that can travel through four touching pools. Solid cover stops conduction. Water and Growth produce Bloom, Fire and Growth produce Wildfire, Spark and Fire produce Flare, and Spark and Growth produce Magnet.

**Watch the outline.** Water and Growth stay reactive for 5.5 seconds, Fire for 4 seconds and Inferno and other burning-ground spells for 5.25 seconds. Over the last 2.25 seconds, fire damage falls from 8 to 2 HP per second. The coals can still react across the full patch. Overlapping hazards only deal the strongest ground damage. Steam puts out nearby fires.

When the outline disappears, the paint, tide lines, char, lightning scars and leaf prints are harmless. A knockout leaves a larger splash without adding a hazard. Shock briefly reveals a skeleton, soaked fighters drip, vines wrap rooted fighters and scorched armor cools to soot.

| Try           | Xbox    | Keys    | Result                                   |
| ------------- | ------- | ------- | ---------------------------------------- |
| Tsunami       | X X X   | 1 1 1   | Launch targets along a rolling wave      |
| Meteor        | B B Y   | 2 2 3   | Drop one burning rock                    |
| Meteor shower | B B B Y | 2 2 2 3 | Call down a staggered barrage            |
| Glacier       | X X Y   | 1 1 3   | Freeze foes in a line                    |
| Supernova     | X B Y A | 1 2 3 4 | Pull fighters together before detonation |

Two inputs give standard damaging attacks a 21% base boost over a single input with the same delivery and charge. A beam, a dart and a sweep have different starting values. Three or four inputs in a working mix add a delayed effect. The initial strike, if any, uses 72% of base power. A fourth input increases the summon’s base power by 22% over three and adds 0.21 seconds of recovery. Patterns split damage differently and grazing the edge of a blast deals less. The marks on the ground show where it will hit. A Mage can place a heavy summon directly. A Ranger adds a smaller summon to a volley. A Warrior empowers a close swing, with a forward strike on light and a centered blast on heavy. With a mouse, point at the ground to position a summon or mortar. With a controller, aim toward your target or release the right stick for assistance.

| Class   | Light             | Heavy                                               |
| ------- | ----------------- | --------------------------------------------------- |
| Mage    | Arc bolt          | Arcing mortar with a splash preview                 |
| Ranger  | Fast dart         | Fan of three, growing to five when charged          |
| Warrior | Directional sweep | Lunging spin. Both swings can return incoming shots |

The mix changes delivery for Mage and Ranger. Spark, Lightning and Storm fire instant beams. Double Fire and double Growth arc over cover. Projectiles burst on the first fighter or obstacle, including teammates. Dash to dodge. Bloom fires a direct healing shot on light and a lob on heavy. Use the mouse or partial stick tilt to set its landing point, or release the stick to assist an injured ally. Without an injured ally it blooms under you.

**Friendly fire is on.** A crossed red target warns when you or a teammate risk getting hit. An accidental hit deals 28% damage to an ally, capped at 16 HP. Ranged splash can hurt the caster for 18%, capped at 12 HP. A shared 0.72 second grace period limits overlapping blasts. Friendly hits can knock you back and finish you off, but cannot inflict persistent burn, root or stun, and give no damage or KO credit. Healing fields are safe for allies.

**Damage numbers** can be toggled in Settings or Pause. White and gold show ordinary and heavy damage, orange shows incoming damage, green shows healing and a pink exclamation marks friendly fire or recoil. The digits are extruded meshes in the arena. Continuous field effects change the health bars without flooding the scene with digits.

## Couch play

Choose **Play → Couch play** with the first player's device. Additional players press **A** on their own controller. A keyboard player can join with Enter or the WASD button. Use **+ Arrow keys** or **K** to assign a second keyboard layout. Combine keyboard layouts and controllers for up to four players. A controller or keyboard is needed for each local seat. Touch controls are available in the other modes.

Select a player to customize their class, avatar, outfit, headwear, color and visor. Each pad can use LB / RB for its class and X for its avatar. Switch **Mode** between Horde and Versus with left / right. Select **Start match** or press Menu. One camera follows the team. Each player's tag color matches their HUD and spells have independent queues. A disconnected pad pauses the match. Reconnect it to resume, or choose **Change players** to set up a new match.

| Second keyboard layout        | Keys                           |
| ----------------------------- | ------------------------------ |
| Move                          | Arrow keys, with automatic aim |
| Water / Fire / Spark / Growth | U / I / O / P                  |
| Light / heavy                 | J / K                          |
| Dash / clear                  | L / semicolon key              |

Shared keyboard combinations depend on hardware key rollover. Couch and online rooms are separate. Local players earn XP toward the same browser profile.

## Terrain

Each seed changes the central court, cover, locks, outer districts and bridge routes. Break any of the four locks to lift its district. Two pairs of neighboring gates also raise shortcut bridges once both locks are gone. Hits against the ground deform traversable slabs up to 1.2 m deep. Deep craters slow walking by up to 30 percent and their lips intercept low shots. Dash through them or arc a mortar over the rim. The outer lip keeps fighters on the stage.

## Play modes

**Play → Difficulty** cycles through Easy, Normal and Hard for Versus bots and Horde. Easy is the starting setting with more time to dodge and recover. In a private Horde room the host selects the difficulty before creating the room. It stays with the room even when the host leaves.

Horde introduces three creatures over the opening waves. Dash out of the Pouncer's landing zone or root it before it lands. Slip between the Arcwing's three sparks. Close in on the Sower as it backs away to lob rooting spores.

- **Horde** is endless solo or 1–4 player cooperative survival. Every third wave brings a boss, alternating Monolith and Overprint. A cleared wave revives fallen teammates and restores some health. A team wipe ends the run.
- **Versus** is a four-way free-for-all against bots, or a 2–4 player match on the couch or in a private room. First to five KOs wins. At three minutes the game ranks KOs, fewer deaths, then damage.
- **Multiplayer** lets one person host a room. Use the room code or the copy button to invite friends on the same server. Choose a class and cosmetics before joining. The host starts the match. Each person uses a separate browser client. The world keeps running when someone opens their menu online.
- **Fighter** saves your name, class, avatar (Pulse, Rook or Jinx), outfit, headwear, colorway and visor. Finish matches to earn XP from damage, KOs, cleared waves and victories. Training is for practice. Progress lives in local storage for the current browser and origin. It is suitable for friends and casual play. There is no account sync or ranked economy.

## Deployment

Production runs on Railway at [splotch-production.up.railway.app](https://splotch-production.up.railway.app). Deploys are manual to conserve usage: merging to `main` does not update production. To release, open the service in Railway, press Ctrl+K (Cmd+K on macOS) and run **Deploy latest commit**.

The repository includes a Dockerfile and Railway configuration. Deploy the repository root as a single persistent web service. Expose the assigned port through HTTPS and allow WebSocket upgrades to `/play`. The same process serves the built game, the rooms and `GET /health`. No separate frontend hosting or environment secrets are needed.

```sh
docker build -t splotch .
docker run --rm -p 5173:5173 splotch
```

The Node process simulates at 60 Hz and sends 20 updates per second with paint and damage deltas. It holds private rooms in memory. A server restart ends active matches. Keep a single replica unless room routing or external state is added. A standalone static upload will not host rooms.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, the branch and pull request workflow and the checks CI runs. Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## Art and implementation

- `art/fighter.py` builds the authored geometry, equipment, expressions and enemy variants with Blender. Open `art/Splotch.blend` to edit the model. Enable alternate equipment and visor collections in the Outliner. Regenerate the Blender file and the shipped GLB with `blender --background --factory-startup --python art/fighter.py`. Blender 5.2 was used for the included asset.
- Jacket panels, scarf tails and flight harness straps use a 90 Hz cloth simulation on the client. In Blender, each panel's first UV row is sewn to the body. The fitted coat and sleeves have shorter travel. Water weighs fabric down and slows scorching until it dries. Fire leaves char and frayed edges until respawn. Cloth motion and damage are cosmetic and stay local to each viewer.
- Three.js drives the skinned fighter, foot placement, mechanical scenery and debris. The renderer and simulation share the seed and height field. The court combines pen strokes, halftones and hatched shadows with a persistent layer of paint. Active spells add colored light, refracted paving, ripples, branching electricity and rising smoke.
- On High, visible water and storm pools share a reflection of fighters, cover and debris. Flames and explosions sample a 3D turbulence field. Low skips the reflection and volumetric plumes, keeps the lighter sprite effects and reduces the fog slice count.
- The shared simulation resolves hits, charges, knockback, movement, cover, waves, paint interactions and scores. On knockout the client separates the articulated figure into bouncing, non-graphic parts. It reassembles on respawn. Cosmetic debris and fallen bodies do not affect live collisions.
- Sound effects and percussion are synthesized with Web Audio. Barlow and Barlow Condensed are bundled via Fontsource.

## Verification

`vp test run` exercises combat, room lifecycle and the GLB-driven ragdoll. `vp run playtest` builds the production client, runs a temporary server and uses Playwright to exercise all nine chapters at game speed, the saved fighter, two-player room, four simulated gamepads, blocked browser input with a simulated Windows reader, saved combat settings, pause and reconnect, and both couch modes. The room tests also drive four actual WebSocket clients. These automated checks do not exercise physical gamepad drivers or vibration. Browser screenshots go to `output/playwright`. Use `vp exec playwright install chromium` if neither Playwright Chromium nor Chrome is installed. `BROWSER_CHANNEL=chrome` explicitly selects the system browser.

## License

[MIT](LICENSE). Bundled third-party notices are in `public/licenses`.
