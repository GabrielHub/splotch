# Splotch

An original 3D arena brawler for the browser. Each hit splashes color across a monochrome stadium. Break a wall, then knock a rival through the opening. Paint a healing pool and fight to stay inside it.

## Run locally

Use Node 24 and npm. The Blender export is included. No account, external services, API keys, or local database are required.

```sh
npm ci
npm run dev
```

Open [localhost on port 5173](http://localhost:5173). For a local production build run `npm run build` followed by `npm start`. Stop the development server first or set a different `PORT`. The development server binds to loopback, and the production server binds to all interfaces by default. Both accept `HOST` and `PORT`.

## First match

Choose your class below the fighter. Drag the model to inspect it. **How to play → Start tutorial** opens a practice pit with respawning targets. Try Water + Fire for Steam, then fire a charged heavy attack at a stack. **How to play → Mix book** lists all ten two-color recipes. Pause during training to restart or leave.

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

Load zero, one, or two colors. The newest two stay loaded until release. Repeat a color to intensify it or mix in either order. Hold a trigger to charge. Change the mix during the windup. Water makes Spark chain farther and reacts with Fire on a soaked target. Fresh Bloom heals allies and fresh Inferno burns enemies for 3.2 seconds. The stains remain after the effect dries.

| Class | Light | Heavy |
| --- | --- | --- |
| Mage | Ink orb | Arcing mortar with a splash preview |
| Ranger | Piercing dart | Fan of three, growing to five when charged |
| Warrior | Directional sweep | Lunging spin. Both swings can return incoming shots |

## Play modes

- **Horde** is endless solo or 1–4 player cooperative survival. Every third wave brings a boss, alternating Monolith and Overprint. A cleared wave revives fallen teammates and restores some health. A team wipe ends the run.
- **Versus** is a four-way free-for-all against bots locally or a 2–4 player match in a private room. First to five KOs wins. At three minutes the game ranks KOs, fewer deaths, then damage.
- **Multiplayer** lets one person host a room. Use the room code or the copy button to invite friends on the same server. Choose a class and cosmetics before joining. The host starts the match. Each person uses a separate browser client. The world keeps running when someone opens their menu online.
- **Fighter** saves your name, class, colorway and visor. Finish matches to earn XP from damage, KOs, cleared waves and victories. Training is for practice. Progress lives in local storage for the current browser and origin. It is suitable for friends and casual play. There is no account sync or ranked economy.

## Deployment

The repository includes a Dockerfile and Railway configuration. Deploy the repository root as a single persistent web service. Expose the assigned port through HTTPS and allow WebSocket upgrades to `/play`. The same process serves the built game, the rooms and `GET /health`. No separate frontend hosting or environment secrets are needed.

```sh
docker build -t splotch .
docker run --rm -p 5173:5173 splotch
```

The Node process simulates at 60 Hz and sends 20 updates per second with paint and damage deltas. It holds private rooms in memory. A server restart ends active matches. Keep a single replica unless room routing or external state is added. A standalone static upload will not host rooms.

## Art and implementation

- `art/fighter.py` builds the authored geometry, equipment, expressions and enemy variants with Blender. Open `art/Splotch.blend` to edit the model. Enable alternate equipment and visor collections in the Outliner. Regenerate the Blender file and the shipped GLB with `blender --background --factory-startup --python art/fighter.py`. Blender 5.2 was used for the included asset.
- Three.js drives the skinned fighter, animated audience, projected surface paint, contact and directional shadows, charging indicators, splash sheets, droplets and debris. Floor tiles fracture into lowered walkable pieces. Cover vanishes when broken. Each outer wall takes its attached stands down with it and creates a ring-out opening.
- The shared simulation resolves hits, charges, knockback, movement, cover, waves, paint interactions and scores. The client animates constrained ragdolls and bouncing fragments. Cosmetic debris and fallen bodies do not affect live collisions.
- Sound effects and percussion are synthesized with Web Audio. Barlow and Barlow Condensed are bundled via Fontsource.

## Verification

`npm test` exercises combat, room lifecycle and the GLB-driven ragdoll. `npm run playtest` builds the production client, runs a temporary server and uses Playwright to exercise the tutorial, saved fighter and two-player room. Browser screenshots go to `output/playwright`. Use `npx playwright install chromium` if neither Playwright Chromium nor Chrome is installed. `BROWSER_CHANNEL=chrome` explicitly selects the system browser.
