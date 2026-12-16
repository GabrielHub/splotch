# Splotch

An original 3D arena brawler for the browser. Cast elemental magic across a monochrome citadel. Hits stain the stone. Knock a rival through a lock, sprint onto a rising district and turn a crater into cover.

## Run locally

Use Node 24 and npm. The Blender export is included. No account, external services, API keys, or local database are required.

```sh
npm ci
npm run dev
```

Open [localhost on port 5173](http://localhost:5173). For a local production build run `npm run build` followed by `npm start`. Stop the development server first or set a different `PORT`. The development server binds to loopback, and the production server binds to all interfaces by default. Both accept `HOST` and `PORT`.

## First match

Choose your class below the fighter. Drag the model to inspect it. **How to play → Start tutorial** opens a practice pit with respawning targets. Try Water + Fire for Steam. Use Fire + Fire + Spark to summon a Meteor. Hold a trigger to charge, then release. **How to play → Mix book** has 69 recipes grouped by slot count. Use the arrows to page through a tier. Pause during training to restart or leave.

| Action | Xbox | Keyboard and mouse |
| --- | --- | --- |
| Move | Left stick | WASD |
| Aim | Right stick | Mouse |
| Water · push and slow | X | 1 or Q |
| Fire · burn | B | 2 or E |
| Spark · chain | Y | 3 or R |
| Growth · drain life | A | 4 or F |
| Light / heavy | LT / RT | Left / right mouse |
| Clear the mix or cancel a charge | LB | Shift |
| Dash | RB | Space |
| Pause or resume | Menu | Escape |
| Menu navigation | D-pad, A, B | Arrows, Enter, Escape |
| Cycle classes in menus | LB / RB | Q / E |

Use a browser with WebGL 2. For controllers, open the game on localhost or HTTPS and press a button to connect. Release the right stick for automatic targeting. If browser audio is suspended, click once or press a keyboard key. Touch controls support simultaneous movement, mixing and casting. Tap Light or Heavy for automatic aim or drag the button to aim.

Your bar holds the last four inputs in the order you entered them. The spell depends on which elements you chose and how many times each appears. Change it even while charging. An empty bar casts Pulse. Soaking a foe makes Spark chain farther and Fire erupt as Steam. Bloom heals allies and Inferno burns enemies for 3.2 seconds. The color remains after the magic fades.

| Try | Xbox | Keys | Result |
| --- | --- | --- | --- |
| Tsunami | X X X | 1 1 1 | Launch targets along a rolling wave |
| Meteor | B B Y | 2 2 3 | Drop one burning rock |
| Meteor shower | B B B Y | 2 2 2 3 | Call down a staggered barrage |
| Glacier | X X Y | 1 1 3 | Freeze foes in a line |
| Supernova | X B Y A | 1 2 3 4 | Pull fighters together before detonation |

Three or four inputs add a delayed effect. The marks on the ground show where it will hit. A Mage can place a heavy summon directly. A Ranger adds a smaller summon to a volley. A Warrior empowers a close swing, with a forward strike on light and a centered blast on heavy. With a mouse, point at the ground to position a summon or mortar. With a controller, aim toward your target or release the right stick for assistance.

| Class | Light | Heavy |
| --- | --- | --- |
| Mage | Arc bolt | Arcing mortar with a splash preview |
| Ranger | Piercing dart | Fan of three, growing to five when charged |
| Warrior | Directional sweep | Lunging spin. Both swings can return incoming shots |

## Couch play

Choose **Play → Couch play** with the first player's device. Additional players press **A** on their own controller. A keyboard player can join with Enter or the WASD button. Use **+ Arrow keys** or **K** to assign a second keyboard layout. Combine keyboard layouts and controllers for up to four players. A controller or keyboard is needed for each local seat. Touch controls are available in the other modes.

Select a player to customize their class, avatar, outfit, headwear, color and visor. Each pad can use LB / RB for its class and X for its avatar. Switch **Mode** between Horde and Versus with left / right. Select **Start match** or press Menu. One camera follows the team. Each player's tag color matches their HUD and spells have independent queues. A disconnected pad pauses the match. Reconnect it to resume, or choose **Change players** to set up a new match.

| Second keyboard layout | Keys |
| --- | --- |
| Move | Arrow keys, with automatic aim |
| Water / Fire / Spark / Growth | U / I / O / P |
| Light / heavy | J / K |
| Dash / clear | L / semicolon key |

Shared keyboard combinations depend on hardware key rollover. Couch and online rooms are separate. Local players earn XP toward the same browser profile.

## Terrain

Each seed changes the central court, cover, locks, outer districts and bridge routes. Break any of the four locks to lift its district. Two pairs of neighboring gates also raise shortcut bridges once both locks are gone. Hits against the ground deform traversable slabs up to 1.2 m deep. Deep craters slow walking by up to 30 percent and their lips intercept low shots. Dash through them or arc a mortar over the rim. The outer lip keeps fighters on the stage.

## Play modes

- **Horde** is endless solo or 1–4 player cooperative survival. Every third wave brings a boss, alternating Monolith and Overprint. A cleared wave revives fallen teammates and restores some health. A team wipe ends the run.
- **Versus** is a four-way free-for-all against bots, or a 2–4 player match on the couch or in a private room. First to five KOs wins. At three minutes the game ranks KOs, fewer deaths, then damage.
- **Multiplayer** lets one person host a room. Use the room code or the copy button to invite friends on the same server. Choose a class and cosmetics before joining. The host starts the match. Each person uses a separate browser client. The world keeps running when someone opens their menu online.
- **Fighter** saves your name, class, avatar (Pulse, Rook or Jinx), outfit, headwear, colorway and visor. Finish matches to earn XP from damage, KOs, cleared waves and victories. Training is for practice. Progress lives in local storage for the current browser and origin. It is suitable for friends and casual play. There is no account sync or ranked economy.

## Deployment

The repository includes a Dockerfile and Railway configuration. Deploy the repository root as a single persistent web service. Expose the assigned port through HTTPS and allow WebSocket upgrades to `/play`. The same process serves the built game, the rooms and `GET /health`. No separate frontend hosting or environment secrets are needed.

```sh
docker build -t splotch .
docker run --rm -p 5173:5173 splotch
```

The Node process simulates at 60 Hz and sends 20 updates per second with paint and damage deltas. It holds private rooms in memory. A server restart ends active matches. Keep a single replica unless room routing or external state is added. A standalone static upload will not host rooms.

## Art and implementation

- `art/fighter.py` builds the authored geometry, equipment, expressions and enemy variants with Blender. Open `art/Splotch.blend` to edit the model. Enable alternate equipment and visor collections in the Outliner. Regenerate the Blender file and the shipped GLB with `blender --background --factory-startup --python art/fighter.py`. Blender 5.2 was used for the included asset.
- Three.js drives the skinned fighter, directional movement, foot placement, layered spell shaders, contact and directional shadows, mechanical scenery and debris. The renderer and simulation share the seed and height field. The client uses instanced decals, turbulent flames, foam and smoke, dynamic lights and camera-facing ribbons. Paint appears on impact.
- The shared simulation resolves hits, charges, knockback, movement, cover, waves, paint interactions and scores. On knockout the client separates the articulated figure into bouncing, non-graphic parts. It reassembles on respawn. Cosmetic debris and fallen bodies do not affect live collisions.
- Sound effects and percussion are synthesized with Web Audio. Barlow and Barlow Condensed are bundled via Fontsource.

## Verification

`npm test` exercises combat, room lifecycle and the GLB-driven ragdoll. `npm run playtest` builds the production client, runs a temporary server and uses Playwright to exercise the tutorial, saved fighter, two-player room, four simulated gamepads, pause and reconnect, and both couch modes. The room tests also drive four actual WebSocket clients. These automated checks do not exercise physical gamepad drivers or vibration. Browser screenshots go to `output/playwright`. Use `npx playwright install chromium` if neither Playwright Chromium nor Chrome is installed. `BROWSER_CHANNEL=chrome` explicitly selects the system browser.
