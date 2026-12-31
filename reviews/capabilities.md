# Splotch capability audit

Where each of 349 checklist features stands now that the game draws with WebGPU. The first audit, on 2026-12-25, found 148 of them. This records what was done about the rest. Nine reviewers who had not built any of it then tried each built entry in the finished game, and the notes say so where an effect turned out to be hard to see.

## Totals

| Category                     | There before | Built   | Covered | Not used |
| ---------------------------- | ------------ | ------- | ------- | -------- |
| Lighting                     | 12           | 14      | 16      | 4        |
| Shadows and occlusion        | 7            | 10      | 3       | 3        |
| Reflections                  | 4            | 1       | 6       | 2        |
| Ray tracing and path tracing | 0            | 10      | 1       | 4        |
| Materials and surfaces       | 23           | 16      | 3       | 2        |
| Geometry and detail          | 10           | 2       | 4       | 11       |
| Atmosphere and sky           | 13           | 7       | 0       | 0        |
| Water                        | 8            | 4       | 0       | 0        |
| Foliage and nature           | 11           | 4       | 0       | 1        |
| Post-processing and camera   | 5            | 22      | 0       | 0        |
| Anti-aliasing and upscaling  | 3            | 7       | 0       | 3        |
| Animation and characters     | 11           | 7       | 3       | 3        |
| VFX and physics              | 5            | 9       | 0       | 1        |
| Game feel                    | 12           | 2       | 0       | 0        |
| Audio                        | 7            | 4       | 1       | 0        |
| World building               | 10           | 5       | 1       | 1        |
| Performance                  | 6            | 0       | 2       | 3        |
| **All**                      | **147**      | **124** | **40**  | **38**   |

## What the answers mean

- **There before:** the game had it before the move to WebGPU, and still does.
- **Built:** it works in the game, or in the dev lab for tools. Names in `code` are looks in [src/looks.ts](../src/looks.ts). **Looks → Say which are on** in the dev lab lists them, with what each costs and why some are off.
- **Covered:** another entry gives the same result better, and the note says which.
- **Not used:** it was tried or measured and has no place here, or no browser allows it. The note says why.

Ray tracing works in a browser, but not on ray tracing hardware, which no browser opens to pages. The rays here are followed by ordinary shaders. The first audit called that too slow for play. That was wrong for the way they are used here. They start from points of the floor and not from every pixel, so they cost the same on any screen: 1.6 ms of the 2.8 ms that all looks add to a crowded fight at 4K on a GTX 1080 Ti, and 0.6 ms more when it rains.

## Built

### Lighting

| Feature                      | What it does                                                                                                                                                                                                                                                                           |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| global illumination (GI)     | Rays from the stone find whoever stands over it, and their color stains the paper (`softShade`, [src/rayFloor.ts](../src/rayFloor.ts)). Clear under something large and bright, such as the Maker's hands. Subtle at a fighter's feet. The stone already threw its color back at them. |
| real-time GI                 | The same look. A quarter of 36,864 points of the floor take their turn 60 times a second and add to what they learned before.                                                                                                                                                          |
| light probes                 | In spellMap: a body reads the court's light map under it and its slope, so spells color it from the right side. The effect is subtle on pale enemies.                                                                                                                                  |
| radiance cache               | The points of `softShade` are one: they keep what earlier rays found in a storage buffer, so two rays a turn are enough.                                                                                                                                                               |
| light leaking prevention     | Light in spellMap is stopped by cover and bodies through the distance map. Gates and outer walls are not in that map, so they do not stop it.                                                                                                                                          |
| skylight occlusion           | In skyLight: bodies beside cover darken at the feet and on the side facing it. So faint that it takes two pictures side by side to see.                                                                                                                                                |
| bent normals                 | In skyLight: near cover, the way a surface faces is bent towards the open side, using the slope of the distance map. Worked out live, not baked. Nobody could tell it apart from the shading beside cover in a picture.                                                                |
| spherical harmonics lighting | In skyLight: nine coefficients worked out on the CPU when the light changes, read per pixel on bodies. tests/skyLight.test.ts checks every floor that has a sun.                                                                                                                       |
| image-based lighting (IBL)   | Look skyLight, [src/skyLight.ts](../src/skyLight.ts): 96 directions of each floor's own drawn sky, sun glow and stone color light fighters and cloth from all sides. The floor itself is unchanged.                                                                                    |
| time-of-day lighting         | Look hours: the sun swings about 30 degrees either side of the floor's own angle from wave 1 to wave 5. Horde only; its height never changes, so level stone stays bright.                                                                                                             |
| spot light                   | In spellMap: lamps with a hard-edged pool on the floor. Used in the entrances of Hush (seen) and Verdict (there the pool on the floor is hard to see).                                                                                                                                 |
| area light                   | In spellMap: lightning, beams, fire walls, fire jets and boss lanes light the floor along their whole length, using the exact integral for a line.                                                                                                                                     |
| IES light profiles           | The stage lamp follows a nine-step brightness curve: hot middle, dip, lens ring, hard edge. At the brightness the bosses use, only the hard edge shows. The curve is hand-made, not read from an IES file.                                                                             |
| Kelvin color temperature     | kelvin() in [src/hours.ts](../src/hours.ts) turns a temperature into a color. It cools the sun early on a floor (7600 K) and warms it late (4300 K). Tested.                                                                                                                           |

### Shadows and occlusion

| Feature                 | What it does                                                                                                                                                                                    |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PCSS                    | Look softShadow, [src/softShadow.ts](../src/softShadow.ts): the sun's shadow stays a pen line at the feet and breaks into halftone dots as the caster rises. WebGPU only, level floor only.     |
| screen-space shadows    | Look `contact`: ten steps toward the sun, fighters and cover only. Off: the sun's shadow map already covers this at about 2.4 cm per texel.                                                     |
| distance field shadows  | [src/courtField.ts](../src/courtField.ts) holds distances to cover and bodies. spellMap uses it for its shadows, and look fieldShadows gives WebGL and slow machines spell shadows they lacked. |
| capsule shadows         | Bodies are upright pillars of their own height in the distance map, so their spell shadows land in the right place but have no arms.                                                            |
| ray-traced shadows      | Spell light is blocked by the real shape of fighters and cover (`spellShadows`, `softSpells`, [src/rays.ts](../src/rays.ts)). WebGPU only. The fallback uses distances instead.                 |
| GTAO                    | Look `creases`: fighters and cover only, three slices, printed as ink dots without blur. Off: from this camera only slivers show, such as gaps between barrels.                                 |
| ray-traced AO (RTAO)    | How open the sky is over each point of the stone, traced (`softShade`) and printed as dots.                                                                                                     |
| distance field AO       | On bodies only, as the shading beside cover in skyLight, and as faint. The floor keeps its contact map, and `softShade` traces its own.                                                         |
| micro-shadowing         | Walls of cracks and seals block the sun (four steps), and low spell light can't reach the bottom of narrow chisel cuts.                                                                         |
| horizon-based occlusion | The same pass as GTAO: `creases` in [src/creases.ts](../src/creases.ts).                                                                                                                        |

### Reflections

| Feature                | What it does                                                                                                                                              |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ray-traced reflections | Rain puddles mirror fighters and cover (`puddleMirror`, [src/puddleMirror.ts](../src/puddleMirror.ts)), 640 x 360 rays at most and only where water lies. |

### Ray tracing and path tracing

| Feature                          | What it does                                                                                                                                                                                                             |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ray queries / inline ray tracing | In plain shader code: `rays.clear` and `rays.strike` can be asked from any compute shader. The hardware instruction itself has no browser.                                                                               |
| BVH                              | [src/boxTree.ts](../src/boxTree.ts): a better tree for spell shadows that follows moving parts instead of being rebuilt every frame. Rays also stop where the light is too faint. Spell shadows fell from 3.3 to 0.6 ms. |
| TLAS / BLAS                      | A tree for each stiff part of a model, built once, and one over all parts, refitted each frame and planted anew every tenth ([src/boxTree.ts](../src/boxTree.ts)).                                                       |
| RTGI                             | One bounce onto the stone. See real-time GI.                                                                                                                                                                             |
| RT reflections                   | See ray-traced reflections.                                                                                                                                                                                              |
| RT shadows                       | See ray-traced shadows.                                                                                                                                                                                                  |
| denoising                        | Look `softSpells`, on: one random ray a dot for spell shadows, smoothed over time and neighbors, then printed as dots that widen with distance. 0.8 ms at 4K. [src/softSpells.ts](../src/softSpells.ts).                 |
| SVGF / temporal denoiser         | `softSpells` follows it: history moved with the light, clamped to what is around it, then three widening rounds guided by variance. A sudden light is already clean in its first frame.                                  |
| importance sampling              | Shadow rays are aimed only at the ball of light. By calculation, a ray sent out blindly from three meters would hit it about once in seventy tries.                                                                      |
| blue noise sampling              | [src/blueNoise.ts](../src/blueNoise.ts). A 64x64 void-and-cluster grain, made in about 24 ms at load, replaces the diagonal weave in steam and the High Court clouds.                                                    |

### Materials and surfaces

| Feature                          | What it does                                                                                                                                                                                                                                      |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| metallic / roughness workflow    | Steel parts and Foil weapons have no plain shading, only what they mirror, tinted by their own color. Stone has a roughness map. [src/shine.ts](../src/shine.ts), [src/inkMaterial.ts](../src/inkMaterial.ts), [src/relief.ts](../src/relief.ts). |
| GGX / microfacet BRDF            | Sun and spells throw a GGX glint off steel, cracked gold and foil. Stone keeps its old highlight shape. [src/shine.ts](../src/shine.ts).                                                                                                          |
| clear coat                       | The new Pearl weapon finish has a second, sharper highlight above its shell colors. Seen in the closet.                                                                                                                                           |
| anisotropy                       | Steel is brushed along the blade: the glint stretches across the scratches, which show close up and fade to plain before they get finer than a pixel.                                                                                             |
| thin-film iridescence            | Rainbows in the air bubbles of the Drowned Quarter and of Bellows, plus the new Pearl and Foil weapon finishes.                                                                                                                                   |
| subsurface scattering (SSS)      | Spells shine through slimes, leaves and capes from behind. A cheap approximation, not a real scattering pass. Slime cores and black hems stay clear.                                                                                              |
| normal maps                      | Chisel marks on paving and cover, made in code. Only spell light shows them, so the sun's flat bands stay clean. [src/relief.ts](../src/relief.ts).                                                                                               |
| detail normal maps               | The same chisel picture again at 4.3 times the scale, added to the first. Seen as part of the relief look, not on its own.                                                                                                                        |
| roughness maps                   | Third channel of the chisel map: high places take a tighter highlight than the bottoms of cuts. Seen as part of the relief look, not on its own.                                                                                                  |
| curvature maps                   | Baked per corner when a piece is made: distance to each edge, whether it stands proud, and whether open sky is above. Chips, snow and ornament read it. [src/brinks.ts](../src/brinks.ts).                                                        |
| parallax occlusion mapping (POM) | Seven steps along the line of sight in the cracks of struck paving and cover, and in the seals on the gates. The seals read clearly as cut relief.                                                                                                |
| micro-displacement               | The finer tops are lifted into snow mounds up to about 0.2 m, coming down to nothing at the rim so no gap opens. Moss, sand and paint lie shallower.                                                                                              |
| trim sheets                      | One sheet with an ornament for every stage, printed along the court rail, gate rims and narrow bands on cover. [src/trims.ts](../src/trims.ts).                                                                                                   |
| stochastic texturing             | The chisel map blends two pieces of itself from random places along a wandering line, so the repeat does not show. Seen as part of the relief look.                                                                                               |
| wear and tear / edge wear        | Paint chips off proud edges, then in flakes off the faces, as cover and gates take damage. Props keep most of their paint so their element still reads.                                                                                           |
| snow accumulation                | Snow deepens over about a minute on cover, gates, rails and scenery, and spells or blows knock it off. Moss, soot, sand, dust, paint and rain streaks use the same code.                                                                          |

### Geometry and detail

| Feature             | What it does                                                                                                                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| LOD                 | [src/detail.ts](../src/detail.ts): three thinned steps for each fighter part, chosen to stray under one pixel. The outline follows the ink shell alone. Saves 0.6 ms with 24 grunts. Bosses are not thinned. |
| mesh simplification | Bundled meshoptimizer with its Permissive flag, run on load in 4 ms slices. Horn tips and thin grooves are protected. A grunt's outline fell from 8,656 to about 4,000 triangles at 4K, drawn six times.     |

### Atmosphere and sky

| Feature                 | What it does                                                                                                                                                                                                                |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| physical sky atmosphere | [src/sky.ts](../src/sky.ts), look realSky. Sky over the High Court worked out once into a 128x64 picture. Off: at this sun height real air is plain blue, and the painted dusk suits the clouds better.                     |
| Rayleigh scattering     | Half of realSky: blue scattering through 32 steps of thin air, with ozone. Shares that look and its default (off).                                                                                                          |
| Mie scattering          | The other half of realSky: dust and mist scatter forward, which makes the glow round the sun. Shares that look and its default (off).                                                                                       |
| froxel fog              | [src/atmosphere.ts](../src/atmosphere.ts). Mist filled into a 160x90x10 volume by compute. Looks the same as the current mist but costs 1.85 ms more in a full fight, so it is off.                                         |
| star field / night sky  | Look nightSky: hard twinkling stars with glints, over the High Court. Off, because it changes the hour of a whole floor. That is the owner's choice.                                                                        |
| moonlight               | Part of nightSky: a moon with a halo, blue-lit volumetric clouds, and a pale blue key light with deep ink on the stone. Warnings stayed vivid in a fight. Off.                                                              |
| heat shimmer            | [src/heat.ts](../src/heat.ts). Stone bends its own drawing behind a fire, so fighters and warnings cannot move. A first version that copied the frame cost about 2.5 ms and was dropped. Tile gaps and walls stay straight. |

### Water

| Feature         | What it does                                                                                                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| FFT ocean       | [src/ocean.ts](../src/ocean.ts). 128x128 transform in compute adds small waves and foam to High Water's sea. Matches a plain sum of the waves to 1.4e-7. The fallback uses Gerstner waves. |
| Gerstner waves  | [src/sea.ts](../src/sea.ts). A sea round the houses of High Water with sharp crests and foam, replacing grey cloud there. Six trains, or two long ones under the transform.                |
| shoreline waves | [src/currents.ts](../src/currents.ts), look shoreLap. Small waves run to a pool's edge and break in patches of foam. The edge that counts never moves.                                     |
| flow maps       | [src/currents.ts](../src/currents.ts), look poolFlow. Two-phase flow: water runs round the pool, down into sunken stone, and after a passing spell through the fluid simulation's wind.    |

### Foliage and nature

| Feature                 | What it does                                                                                                                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pivot Painter           | [src/sprig.ts](../src/sprig.ts), look bladeSway. Each leaf and petal stores its root, heading and phase and swings by itself, leaning after passing spells. Shadows follow. Flower stems hold still. |
| alpha-to-coverage       | [src/clothMaterial.ts](../src/clothMaterial.ts), look smoothHems. Burnt coat edges are cut by share of the pixel. Seen close up, and capes in the menu stay solid.                                   |
| dithered LOD transition | [src/spellSurfaces.ts](../src/spellSurfaces.ts), look dotFade. Past 16 fields the volumetric flame bodies used to vanish in one frame. Now they break up into halftone dots.                         |
| biome rules             | [src/biomes.ts](../src/biomes.ts). Growth takes its height, width, tint and flowers from the floor's climate and from a wall, pool or fire beside it. Picture only. The differences are subtle.      |

### Post-processing and camera

| Feature                                  | What it does                                                                                                                                                                                                                                      |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HDR rendering                            | [src/picture.ts](../src/picture.ts) holds the fight on a half-float, 4x multisampled sheet with stencil and readable depth, only when curve, exposure, adaptation or localExposure is on. Otherwise it draws straight to the canvas. WebGPU only. |
| tone mapping                             | Look `curve`, amount 1 to 4: ACES, AgX, filmic, Khronos neutral. Off: the first three visibly gray the paper. Neutral changes it least.                                                                                                           |
| ACES                                     | `curve` at 1. Seen in the spells scene: the stone turns gray and the yellow helmet pales.                                                                                                                                                         |
| filmic tone curve                        | `curve` at 3, Hable's Uncharted 2 curve with white at 11.2. Seen: it dims the stone about as much as AgX.                                                                                                                                         |
| AgX                                      | `curve` at 2. Seen: it dims the stone strongly and washes fire toward pink.                                                                                                                                                                       |
| color grading                            | Look `grade`: warm, cold and newsprint, plus three corrections for color blindness that keep warnings as dark on paper as they were. Off, since every floor has its own light. The last three could become a player setting.                      |
| LUTs                                     | The grades and white balance are baked into one 17x17x17 table ([src/grades.ts](../src/grades.ts)), read once per pixel and rebuilt only when changed.                                                                                            |
| auto-exposure / eye adaptation           | Look `adaptation`: a 48x27 light meter and one dot that follows it over time. Off: one spell would change the brightness of warnings elsewhere.                                                                                                   |
| EV100 exposure                           | Look `exposure`, amount in EV100. 15 leaves the paper as it is, and each step down doubles the light. Off.                                                                                                                                        |
| local exposure                           | Look `localExposure`, from the same meter read around each pixel. Works, with soft halos beside dark cover. Off.                                                                                                                                  |
| white balance                            | Look `whiteBalance`, in thousands of kelvin, 6.5 neutral. It adapts by cone response and keeps brightness, in the same table. Off.                                                                                                                |
| lens flare                               | Look `ghosts` in [src/flare.ts](../src/flare.ts), fed only by the spell glow. Works on WebGL2 too. Off: colored spots land on stone where nothing is happening.                                                                                   |
| anamorphic flare                         | Look `streak`, a horizontal band across the brightest magic, also from the glow. Works on WebGL2. Off: it bleaches the spark and could read as a beam.                                                                                            |
| depth of field                           | On for boss entrances and deaths, knockouts and finishers. Near things blur over sharp ones, and ink outlines of whatever is in focus stay sharp. 1.9 ms at 4K during a shot, nothing in a fight. [src/cinema.ts](../src/cinema.ts).              |
| bokeh                                    | Flat six-sided plates turned to the halftone angle, with bright points winning. Part of the depth of field, look `bokeh`.                                                                                                                         |
| per-object motion blur                   | Look `shutter`, only in shots. Each body keeps its leading edge and drags the rest. Replaces the old camera-only streak on knockouts. 2.4 ms at 4K while a shot lasts.                                                                            |
| film grain                               | Look `grain`, redrawn 12 times a second, strongest on middle grays. Off: still paper starts to crawl.                                                                                                                                             |
| lens distortion                          | Look `lensBend`, barrel bend with colored rims. Off: names and health bars are page elements and come loose from their fighters.                                                                                                                  |
| sharpening                               | RCAS. Runs after FSR by default when the resolution is lowered. Look `sharpen` applies it at full resolution too, off there because it mostly roughens hatching.                                                                                  |
| physical camera (aperture, shutter, ISO) | [src/optics.ts](../src/optics.ts): f-number sets the blur, shutter sets the smear, ISO brightens or dims against EV100. The lab group Lens tries values live. ISO needs `bokeh` on.                                                               |
| cine camera                              | Each boss shot in src/stagecraft can set lens, zoom, lean, focus and focus pull. Hush has a dolly zoom, Kingpin and Lampblack lean, Gutter pulls focus. The close-up in [src/impactCamera.ts](../src/impactCamera.ts) has its own lens.           |
| focal length / sensor size               | Millimeters on a 48.5 mm tall film frame. A longer lens steps back so the subject stays as big, but never so far that a wall or a teammate gets in front, and not on an upright phone. Both have a test. Works on WebGL2 too.                     |

### Anti-aliasing and upscaling

| Feature        | What it does                                                                                                                                                                           |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TAA            | Look `temporal` at full resolution, off. Smooth on stone, but spells and floor marks lag because they have no motion vectors. 3.7 ms at 4K.                                            |
| TSR            | `temporal` enlarging, off. Against FSR 1 (PSNR): +1.2 dB standing still, +0.6 running, -1.4 among spells. 1.0 ms more than FSR 1 on Low at 4K.                                         |
| FSR            | Version 1, when a machine lowers its resolution (`upscale`, [src/enlarge.ts](../src/enlarge.ts)). Later versions need motion for every pixel. See temporal upscaling.                  |
| FXAA           | Look `smooth` at 1, Three's version, downloaded only when switched on. Off: the four samples leave little to do, and it softens pen lines.                                             |
| SMAA           | Look `smooth` at 2, a separate 36 kB download. Off: next to no visible change over the existing four samples.                                                                          |
| jitter         | Sixteen sub-dot camera offsets (Halton), used only while the `temporal` look is on, which is off by default.                                                                           |
| motion vectors | [src/vectors.ts](../src/vectors.ts) draws bones, cloth points and debris copies from two shared lists, so a new fighter builds no shader. Swarm insects, spells and weather have none. |

### Animation and characters

| Feature            | What it does                                                                                                                                                                                                   |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| control rig        | Dev lab only, Pose view: drag gloves, boots, hips or head and the body follows. Pick who, move and face, scrub time, show bones, copy joint angles. [src/lab/pose.ts](../src/lab/pose.ts)                      |
| full-body IK       | [src/reach.ts](../src/reach.ts) solves waist, ribs, shoulder and elbow for a target, shifts the hips and keeps the boots planted. Used by bent swings and by the pose view.                                    |
| motion warping     | A light swing by a player or shared-rig monster bends through the nearest body in front, then recovers. Spins are left alone. Drawing only; the hit is already decided.                                        |
| physical animation | A hit throws head, spine and arms along its path on the knockout's own solver, and muscles pull them back. Boots stay planted. Humanoids only, not beasts or bosses. [src/recoil.ts](../src/recoil.ts)         |
| hair / groom       | The mage's brush staff has hair as one lock that bends along its length, whips past a swing and springs straight. Seen in a match. Helmets have no hair. [src/crest.ts](../src/crest.ts)                       |
| facial animation   | Player eyes blink, glance about, narrow on a charge, screw up when hit, cross out on a knockout and curve for a win. Result dances have faces. Monsters only blink and squint. [src/visor.ts](../src/visor.ts) |
| eye shading        | Eyes light the visor glass around them in halftone dots of their own color, brighter as they open, dim on a knockout. A branch of the shared ink shader.                                                       |

### VFX and physics

| Feature                 | What it does                                                                                                                                                                                                                                                                 |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GPU particles           | A compute shader moves up to 6,144 sparks, embers, drops, leaves, bolts, stone chips and, on a frozen stage, ice splinters, with bounces, eddies and gusts. Low effects or WebGL keeps the old sparks. [src/effects/motes.ts](../src/effects/motes.ts)                       |
| Niagara-style VFX       | Ten throws combine with eight materials as plain data in [src/effects/throws.ts](../src/effects/throws.ts). The lab's Effects group replays one, changes a number live, loops it and copies the recipe.                                                                      |
| flipbook textures       | Eight drawn animations of eight frames, made at load on one 512 x 512 sheet, turn over on every particle. Ink and water land as splats and rings. [src/effects/flipbook.ts](../src/effects/flipbook.ts)                                                                      |
| soft particles          | [src/bulk.ts](../src/bulk.ts). Smoke stops at walls with its own ink edge. At a fighter only the hard cut is softened, because smoke is cover. Barely visible on flat puffs, clear on fire blasts.                                                                           |
| fluid simulation        | [src/swirl.ts](../src/swirl.ts), look inkSwirl. 256x256 wind and 512x512 ink in compute, turned aside by walls. Spells leave loose ink that curls and dries. Fire leaves soot, never red.                                                                                    |
| smoke / fire simulation | [src/blaze.ts](../src/blaze.ts), look simFlames. Four flames simulated in compute and printed in the usual plates. Fire only: smoke bodies still use noise.                                                                                                                  |
| fracture                | Cover, element props and gates are cut ahead of time into 13, 6 and 16 inked pieces of their own model, on every stage. Each keeps the paint it had, and only the cut itself is bare stone. Up to about 16 ms each, one model a frame. [src/fracture.ts](../src/fracture.ts) |
| rigid body physics      | Those pieces fall, turn, knock corners on the stone, rest on each other and on standing cover, then shrink away within two seconds. Gates drop small so they hide nobody. [src/rubble.ts](../src/rubble.ts)                                                                  |
| soft body               | Slimes and the boss Dollop dent on the side they are hit, bulge to make room, ripple and settle. Landing makes them wobble. Eight sprung weights. [src/creatures/softBody.ts](../src/creatures/softBody.ts)                                                                  |

### Game feel

| Feature             | What it does                                                                                                                                                                                               |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| coyote time         | A jump up to 0.1 s after running off a Loose Leaf ledge counts; so does a dodge just past a Bindery page edge. Derived from position and speed, so nothing new travels. Mixed-room prediction test passes. |
| animation canceling | Visual only: a dodge ends the attack pose it interrupts, and a heavy spin turns home the nearer way. The rules already allowed the dodge. A blow thrown on the same frame still shows.                     |

### Audio

| Feature                 | What it does                                                                                                                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| spatial audio           | Fight sounds are placed and fade from the nearest local player, where a couch used to measure from its first player. Passing shots now move. Works on speakers and headphones.                       |
| HRTF                    | Settings, Audio, Headphones: off by default, saved. 16 directions plus height on upright pages. About 750 us between ears at the side. Level matched to speakers. Costs 57 against 45 ms per second. |
| occlusion / obstruction | Cover between a sound and every local player dulls it: share above 2 kHz falls from 25.7% to 0.5%. Never warnings, bosses or your own blows. A warning measured the same behind cover.               |
| Doppler effect          | Others' shots at 9 m/s or more passing within 5 m whistle, three at most. A dart measured 1711, 1110, then 707 Hz. Seen working locally and in a two-browser room.                                   |

### World building

| Feature             | What it does                                                                                                                                                                                                                                   |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| data layers         | Named cover sets per wave or boss half, in systems/layers.ts. Boats move after wave 2 in Drowned Quarter. Glasshouse gains a bed when Thicket reaches half health, and keeps it if Thicket heals. Carried by existing damage state.            |
| level instances     | systems/units.ts saves stones, heights and cover as one unit; the court builder finds it room and turns it. Glasshouse uses two. The lab copies a hill as a unit and tries any unit anywhere.                                                  |
| landscape sculpting | Stones can stand up to 0.55 m high. Movement, shots, swarm, prediction and shaders share one height field. Props stand on level ground there, or a little way into a slope. The lab raises or lowers ground live. Pen strokes draw the slopes. |
| spline tools        | [src/curve.ts](../src/curve.ts) walks a curve in even steps. It lays Spillway's mains, the Drowned Quarter's railing and lamp chains, and its street. No in-game point editor: points are written in code.                                     |
| road generation     | [src/roads.ts](../src/roads.ts) finds a cobbled street from gate to gate, round cover and the seal, from the layout alone. Drowned Quarter only. Drawn only; it changes no movement.                                                           |

## Covered by something better

### Lighting

| Feature                                             | By what                                                                                                                                                                       |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| lightmaps                                           | The existing 512 x 512 contact map is drawn when a court is laid. spellMap does the same live for spells. Floors come from a seed, so nothing can be baked ahead.             |
| irradiance volumes                                  | By the light probes entry. Bodies stay near one floor, so one layer of the map serves instead of a volume. High flyers get slightly wrong light.                              |
| DDGI                                                | By `softShade`. Its floor points are light probes laid where the light is seen, and they keep a running mean as DDGI does.                                                    |
| surfel GI                                           | By `softShade`. The court is one flat floor, so a grid on it does the work of loose patches.                                                                                  |
| voxel GI (VXGI)                                     | By `softShade`. Rays against the real triangles replace a cruder picture of the scene in cubes.                                                                               |
| Lumen-style hybrid GI                               | By `softShade`, `spellMap` and `skyLight` together: traced bounce, a map of every spell's light and light from the sky.                                                       |
| HDRI environment lighting                           | By skyLight. Not tried. Diffuse light from an HDRI ends up as the same nine colors; ours come from each floor's palette, with no photo to download or clash with the drawing. |
| rect light                                          | By the line light. Nothing in the game glows as a flat rectangle, so none was tried.                                                                                          |
| LTC area lights                                     | By the line light. Matte stone needs only the exact integral. LTC's tables add glossy highlights, which the map does not give. Not tried.                                     |
| light portals                                       | Choir Loft and Counting House already lay their windows on the floor through StageLight's pattern map. Portals only help path tracers aim rays.                               |
| clustered forward / deferred                        | By spellMap: the floor reads one texture however many spells there are, so there are no light lists to sort.                                                                  |
| tiled lighting                                      | By spellMap, for the same reason as clustered lighting.                                                                                                                       |
| many-light sampling                                 | spellMap adds up every light, up to 32, for about 0.3 ms, so nothing needs to be sampled.                                                                                     |
| ReSTIR                                              | By spellMap: 32 lights summed exactly, with no grain to clean up. ReSTIR itself was not tried.                                                                                |
| MegaLights-style stochastic lighting                | By spellMap, as for ReSTIR. Not tried.                                                                                                                                        |
| physically based light units (lux, lumens, candela) | By `exposure`, in EV100. The lights themselves are tuned by eye against ink and paper, so lumens would only rename the numbers.                                               |

### Shadows and occlusion

| Feature  | By what                                                                                                   |
| -------- | --------------------------------------------------------------------------------------------------------- |
| SSAO     | By `creases` (GTAO), the same result with real horizons and no noise to blur.                             |
| HBAO+    | By `creases` (GTAO), which searches the same horizons and weighs them correctly.                          |
| baked AO | Already there: the contact map darkens stone around cover, and shade is painted into every fighter model. |

### Reflections

| Feature                                           | By what                                                                                                                                                                     |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| screen-space reflections (SSR)                    | By the water mirror and the rays of `puddleMirror`. In a prototype, SSR found 43 to 53% of the stone where traced rays met something, and cut off at screen edges.          |
| Hi-Z SSR                                          | By the same two. It only speeds the search up. What SSR misses is not in the picture, however fast it looks.                                                                |
| stochastic SSR                                    | By the same two. It adds noise for rough surfaces, needs denoising over time, and misses the same half.                                                                     |
| reflection captures                               | The existing water mirror ([src/waterMirror.ts](../src/waterMirror.ts)) reflects the scene in pools, where reflections are big enough to see. Cube captures were not tried. |
| hybrid reflections (SSR with ray-traced fallback) | By `puddleMirror` and the water mirror. Screen-space reflections found only 43 to 53% of what the rays meet, so rays do all of it.                                          |
| glossy reflections                                | By the existing water mirror and wet stone sheen. rays.strike exists for a traced version, but nothing calls it yet. My visor version was removed as too small to see.      |

### Ray tracing and path tracing

| Feature             | By what                                                                                                                                                      |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| NRD-style denoising | By the smoother in `softSpells`. NVIDIA's NRD is a native library, and these shadows lie on a flat floor map, so its depth and normal handling adds nothing. |

### Materials and surfaces

| Feature         | By what                                                                                                                                                                                    |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| PBR             | Covered by the metal, GGX, roughness and clear coat entries. They apply to steel, foil, pearl and spell-lit stone. Everything else stays in flat ink on purpose.                           |
| tessellation    | WebGPU and WebGL2 have no tessellation stage. Tops of stage cover, props and gates are cut finer when made instead (gate 496 to 1,248 triangles). Rays still use the old triangles.        |
| deferred decals | The paint map is already projected onto cover and gates, and splashes land and run there. Checked with four elements. A deferred pass needs a G-buffer, which this renderer does not have. |

### Geometry and detail

| Feature                       | By what                                                                                                                                             |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| hierarchical instanced meshes | Paving, rubble, props and town are already plain instanced meshes. Culling them by group could only win part of the 0.30 ms of geometry in a crowd. |
| weighted normals              | [src/chamfer.ts](../src/chamfer.ts) already keeps big faces flat and leans only a narrow rim, which is what weighted normals are for.               |
| smoothing groups              | Models are cut in flat facets with their own corners, chamfer.ts rolls light over the edges, and cloth shares smooth normals.                       |
| runtime virtual texturing     | [src/pigment.ts](../src/pigment.ts) already bakes the court's print, paint and wear into maps at run time, and the stone reads those.               |

### Animation and characters

| Feature                      | By what                                                                                                                                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| retargeting                  | Moves are keyed once and clear.ts refits them to each outfit and weapon. Saw a brute play the player's Encore in the pose view. Monsters do not dance in matches: the wipe title hid it.               |
| root motion                  | The emote performer already carries the figure with its keyed steps in entrances, exits and dances. In a match the simulation must own movement, so a pose may not drive it.                           |
| blend shapes / morph targets | By weighted joints: eye signs scale in and out, and slime skin follows eight moving weights. One shared ink shader still draws everyone. Real morph targets would need another build of it. Not tried. |

### Audio

| Feature    | By what                                                                                                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ambisonics | HRTF does it better. First order gave 6.7 dB between ears at the side against 18.5, 208 us against 750, and cost more below 16 directions. The camera never turns, its main benefit. |

### World building

| Feature                     | By what                                                                                                                                                                                      |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| world partition / streaming | The arena already prepares the next stage during the chest vote and frees the old one. Measured per stage: scenery at most 7.5 ms and 1.4 MB, at most 10 draws, court layout at most 4.4 ms. |

### Performance

| Feature          | By what                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| memory streaming | Fighter data already arrives in two parts, and stages are built from code floor by floor. The simplifier is now a 15 KB chunk loaded only when needed.       |
| render graph     | matchWorld.draw orders about ten small passes by hand and skips those nobody reads. The mid-frame copy of the screen now happens only when water is visible. |

## Not used, and why

### Lighting

| Feature                     | Why                                                                                                                                                                                       |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| baked GI                    | Not tried. Courts are made from a seed as you play, cover breaks and stone changes color, so a bake would be wrong at once. `softShade` does it live.                                     |
| screen-space GI (SSGI)      | Prototyped and removed. Our materials write finished color, so there is no surface color to light: adding light turned black ink gray, and scaling by own color showed no visible change. |
| multi-bounce indirect light | Bodies color the stone and the stone colors bodies, which are two bounces. A third would add under a twentieth of the first, too little to see on printed paper.                          |
| physical sun and sky        | Not tried. The camera looks down and rarely shows sky, except High Court's volumetric clouds. Sun colors must also stay near white so that warnings read.                                 |

### Shadows and occlusion

| Feature                    | Why                                                                                                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| cascaded shadow maps (CSM) | Not tried; by calculation only. One 2048 map over 50 m gives 2.4 cm a texel, about 3 pixels at 4K, and the overhead camera has little depth range. Each cascade redraws the casters. |
| cascade blending           | There are no cascades to blend. See cascaded shadow maps.                                                                                                                            |
| virtual shadow maps        | Not tried. One 2048 map already covers the whole 50 m court; paging would add GPU feedback and page upkeep for a scene that fits in one map.                                         |

### Reflections

| Feature                                     | Why                                                                                                                                                                             |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| reflection probes                           | Tried as mirrored visors (floor, sky and the three lamps). A visor is about 35 x 10 pixels at 1440p: barely visible, and it greyed the black glass. Removed, not on the branch. |
| box-projected / parallax-corrected cubemaps | Tried the same idea without a cubemap: visor rays followed to the floor they would meet. Rejected with the visor mirror, about 35 x 10 pixels at 1440p.                         |

### Ray tracing and path tracing

| Feature              | Why                                                                                                                                                                                                                     |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| hardware ray tracing | No browser gives a page the ray tracing cores. A proposal for ray queries in WebGPU is open and unshipped. All rays here are followed by ordinary shaders.                                                              |
| RT translucency      | Slimes and leaves glow when a spell is behind them (`through`), worked out from their shape. Following rays through them would cost more and look the same at this size.                                                |
| RT caustics          | Pools gather light from how their surface curves, which already moves with every ripple. Traced light would need thousands of rays a pool to be free of specks.                                                         |
| path tracing         | Measured with the game's own rays, in a crowd on a GTX 1080 Ti: one path for each pixel, four rays long, takes 31 ms at 1080p and 92 ms at 4K, and that picture is still full of noise. A whole frame may take 16.7 ms. |

### Materials and surfaces

| Feature                           | Why                                                                                                                                                                          |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| multi-scatter energy compensation | Tried it and took it out. A blade between two spells got 0.4 of 255 brighter on average over 545 steel pixels, which nobody can see.                                         |
| screen-space SSS                  | Not tried, blocked by design: it blurs diffuse light separately, but materials write one finished color. There is also no skin to scatter, only shells, ink and black glass. |

### Geometry and detail

| Feature                         | Why                                                                                                                                                                                                                            |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| HLOD                            | With thinning on, both main passes of a 24-grunt crowd take 0.30 ms at 160 x 90, where mostly geometry is left. Scenery is already about a dozen instanced draws, so merged far proxies have almost nothing to save.           |
| virtual geometry (Nanite-style) | Tried Three's MeshletDrawingPipeline in the crowd scene. It accepted no meshes and drew 0 clusters: it refuses skinned, flat-faced, see-through and two-sided materials, which is nearly everything here.                      |
| impostors                       | Not built. Every fighter is posed anew each frame, so its card would be redrawn each frame too, and all crowd geometry is only about 0.30 ms after thinning.                                                                   |
| octahedral impostors            | Not built. Same limit as impostors: about 0.30 ms of geometry in a full crowd, and the far scenery is already instanced.                                                                                                       |
| meshlets / cluster culling      | Same trial: 0 clusters drawn. At 4K, card time did not improve (6.99 ms without, 9.53 ms with in a noisy run).                                                                                                                 |
| GPU-driven rendering            | Three's pipeline took none of our meshes. Outlines also need a different stencil number for each fighter, which one shared draw cannot set. The time was saved on the processor instead, in [src/thrift.ts](../src/thrift.ts). |
| indirect draw                   | Only useful with GPU-driven drawing, which accepted no meshes. This card offers no multi-draw-indirect either. Draw calls stay at about 265 in a crowd.                                                                        |
| occlusion culling               | The camera looks down on an open court, so little is hidden. Tested through Three's pipeline: 6.99 ms with and without. Whole fighters outside the view are already skipped.                                                   |
| Hi-Z occlusion culling          | Three's pipeline with its depth pyramid on: 6.99 ms against 6.99 ms, 0 clusters drawn, because it refuses our materials.                                                                                                       |
| virtual texturing               | The largest texture is one 4096 x 4096 court map of 43 MB, and the whole court is on screen at once, so there are no unseen tiles to leave out.                                                                                |
| texture streaming               | One horde stage holds about 156 MB of textures apart from screen-sized targets, mostly drawn in code on load. Nothing large enough to stream in and out.                                                                       |

### Foliage and nature

| Feature        | Why                                                                                                                                                            |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| tree impostors | Nothing to replace: all of the Glasshouse scenery is 8,764 triangles in 6 draws, and Loose Leaf 1,600. The camera distance hardly changes. Counted, not timed. |

### Anti-aliasing and upscaling

| Feature          | Why                                                                                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| DLSS             | Needs NVIDIA's native library. WebGPU's feature list on this machine has no vendor extension to reach it, and a GTX 1080 Ti can't run it anyway.                   |
| XeSS             | Ships as a native library with precompiled shaders. A web page can't load it, and WebGPU offers no extension for it.                                               |
| frame generation | WebGPU has one queue. A task that takes 3 ms alone took 50 ms behind a 50 ms one, so an in-between frame can't arrive on time. It would also add a frame of delay. |

### Animation and characters

| Feature         | Why                                                                                                                                                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| motion matching | It searches recorded movement and there is none: fighter.glb holds 0 animations and the gait is computed. Planted boots do slide, about 2.6 m/s at a 5 m/s run, as before.                 |
| strand hair     | Too fine to see. From the match camera one of forty strands across the brush would be 0.53 pixels wide at 1080p and 1.05 at 4K, by calculation. The art guide also asks for big flat cuts. |
| skin shading    | Nothing in the game has skin. Fighters are visor, gloves, cloth and boots, and none of the ten model colors in [art/fighter.py](../art/fighter.py) is skin.                                |

### VFX and physics

| Feature         | Why                                                                                                                                                                          |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| vehicle physics | No vehicle exists to drive: no fighter, monster or prop has wheels. Casks and ink balls roll by shared match rules, so a suspension solver would change play and prediction. |

### World building

| Feature              | Why                                                                                                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| open world streaming | There is no open world: the widest court is 46 m and stays loaded whole. A complete stage builds in under 10 ms and 1.5 MB, so streaming parts of one would save nothing. |

### Performance

| Feature               | Why                                                                                                                           |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| async compute         | WebGPU gives a page one queue per device, so compute cannot run beside drawing.                                               |
| variable rate shading | WebGPU has no way to ask for it. The adapter's feature list in Chrome 159 on this card has nothing for it.                    |
| bindless rendering    | WebGPU has no texture arrays of open size, and neither the adapter nor the shader language features on this machine list any. |

## There before

### Lighting

| Feature                           | What the game has                                                                                                                                                                                    |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| lighting in general               | One sun, one sky light, one rim light and three spell lights, recolored for each floor and read by the stone, fighters, cloth, fog and water.                                                        |
| color bleeding                    | Cover picks up the floor's color and live wet paint near its foot, and fighters take the floor color from below. It is a stylised tint, from floor upward.                                           |
| sky light                         | A two-color sky light fills shadows on fighters, tinted from each floor's ink above and stone below. The stone uses matching tints in its own shader.                                                |
| directional light                 | A sun with a 2048 shadow map moves and changes color for each floor, plus a second directional light from behind.                                                                                    |
| point light                       | Three reusable point lights follow the brightest spells and light stone, fighters, fog and water. When all three are busy, a brighter spell takes the dimmest.                                       |
| light functions / gobos / cookies | Moving patterns such as windows, leaves, bars, clouds and underwater light fall along the sun's angle on stone, fighters, cloth and fog. Most floors have their own.                                 |
| emissive lighting                 | Burning seams, visors and spells shine by themselves. Only the spell art spills a soft glow past its edges, and only at full effects. Spells also place a real light so their surroundings brighten. |
| practical lights                  | The Lamp House has standing oil lamps with visible flames that light the room, flicker, run out and cast shadows from fighters and cover.                                                            |
| motivated lighting                | Local lights come from something visible: a shot, fire, a lamp or a boss's furnace. Each floor's sun pattern comes from its roof, windows or weather.                                                |
| three-point lighting              | Fighters get a main sun, a soft sky fill and a light from behind, in menus and matches. Speaker portraits have only the first two.                                                                   |
| rim light                         | A light from behind plus an edge highlight in the fighter shader, stronger on the side facing the sun. The stone ignores the back light.                                                             |
| bounce card / fill light          | The sky light's lower half takes the floor's color and fills fighters from below. Stone shadows are filled with each floor's ink color.                                                              |

### Shadows and occlusion

| Feature                  | What the game has                                                                                                                                                                              |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| shadow maps              | One 2048 shadow map from the sun covers the whole 50 m court. Fighters, cloth, walls, props and plants cast into it.                                                                           |
| PCF soft shadows         | Paving and walls use a custom 5 x 5 smooth filter for a steady ink edge. Fighters and the menu use three's stock soft filter.                                                                  |
| contact shadows          | Soft dark blobs sit under every body and shrink as it jumps. Paving also checks two steps toward each spell light, so prop feet block it.                                                      |
| cloud shadows            | Drawn cloud patterns drift over Versus, Spillway, Crown Press, High Court, Loose Leaf, High Water and Final Proof as a flat wash with a dotted edge. The volumetric clouds shade only the air. |
| shadow bias / slope bias | A constant bias plus an offset along the surface normal, with separate offsets for the menu and the court.                                                                                     |
| ambient occlusion (AO)   | A contact map darkens the paving round walls and props, and is redrawn when one breaks. It covers the floor and low mist, not fighters or wall corners.                                        |
| specular occlusion       | The contact map also dims the shine of wet paint and puddles on the paving near walls and props. Fighters and live pools don't get it.                                                         |

### Reflections

| Feature                | What the game has                                                                                                                                                             |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| planar reflections     | A mirrored camera redraws walls and fighters at quarter resolution for water and ice, cropped to visible pools. It is off on low settings.                                    |
| Fresnel                | Pools, waves and puddles reflect more at glancing angles. Fighters and cloth get a similar edge light.                                                                        |
| specular highlights    | Sun glitter on water, glints and gloss strips on fighters, and shiny wet paving under spell light.                                                                            |
| specular anti-aliasing | Glints on pools and the gloss on fighters widen or dim when a pixel spans several surface angles. Waves, drops, paving puddles, cloth and wet coats don't get this treatment. |

### Materials and surfaces

| Feature                       | What the game has                                                                                                                                                                                                                      |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| sheen                         | Cloth folds get a soft fiber glow at glancing angles, tinted by nearby spell light.                                                                                                                                                    |
| translucency                  | Sunlight shows through the thin leaf tips of spell-grown plants from behind, and slime bodies let you see their colored cores inside. Scenery plants don't let light through.                                                          |
| two-sided foliage shading     | The grass and flowers that spells grow draw on both sides, and the side facing away from the sun is lit by light coming through. Scenery trees use the ordinary stone shader and don't get this.                                       |
| transmission                  | At full effects, pools, waves and drops show a bent, tinted copy of the court behind them, and pools absorb red first. With reduced effects pools bend a flat floor print, and waves and drops are plain tint. Glass props are opaque. |
| albedo / base color           | Every surface has a base color: the drawn court print, dye colors on props and a palette slot per fighter face.                                                                                                                        |
| height maps                   | One small texture stores how far each floor stone has sunk. Another stores live wave height in the pools.                                                                                                                              |
| detail textures               | Fine noise, dots and hatching sit over the broad court print, and fade out before they shimmer at a distance.                                                                                                                          |
| displacement                  | The vertex shader lowers paving by the height map, so stones sink and fold. Molten rocks and splotches are pushed out of shape too.                                                                                                    |
| triplanar mapping             | Molten rocks blend one texture from three sides. Fighters pick the best of three sides for their halftone dots, without blending.                                                                                                      |
| layered materials             | The floor stacks print, dye, restored color, weather, bare paper, wet paint and cracks in order, in one shader.                                                                                                                        |
| material blending             | Masks fade stone into paint, puddle, frost, sand or paper, changing both color and shine.                                                                                                                                              |
| vertex color blending         | Each cloth corner stores how wet and burnt it is, and the shader blends dry, soaked and charred cloth. Leaves blend painted corner colors.                                                                                             |
| height-based blending         | Puddles and sand fill the joints and low patches first. The height comes from noise and the distance to a joint, not from the real sunken stones.                                                                                      |
| texture atlases               | Two small atlases: the three bone drawings for a shocked fighter share a strip, and so do the ring, plate and arrow of the lift. Most other looks are generated in shaders.                                                            |
| tileable textures             | The game generates seamless repeating noise in 2D and 3D at load for fire, water, ice, growth, smoke and mist.                                                                                                                         |
| texture bombing / anti-tiling | Each slab turns and scales its crack drawing at random and varies in brightness. Moss tufts and raindrops are scattered one per cell with random offsets.                                                                              |
| procedural materials          | Almost every surface is made by code: floor patterns per stage, weather layers, weapon finishes, cloth cuts, water, ice, lava and moss.                                                                                                |
| decals                        | Splashes, scorch marks, boot prints, warnings and spell marks are stamped or drawn onto the floor. Splash color also runs down the steps of cover and stains cover tops and gates standing in it. Nothing lands on fighters.           |
| mesh decals                   | Floor marks are small grids that bend with the stones. Badges and lit faces on creatures are thin cut shapes laid on the body.                                                                                                         |
| weathering                    | Most stages lay their own weather on the paving: puddles, frost, moss, sand, soot, dust, wax or cloud. Walls, props and scenery stay clean.                                                                                            |
| grime / dirt masks            | Soot gathers in joints with scuffs worn through it, burnt fighters turn to patchy charcoal, and boots carry soot out of fires.                                                                                                         |
| wetness / rain puddles        | Flood and storm stages have falling rain, damp stone and puddles with drop rings and a reflected sky. Wet fighters and cloth darken and shine.                                                                                         |
| moss / age layers             | The Glasshouse floor has moss tufts that start in the joints and spread over damp patches, and boots press prints into it. Props get none.                                                                                             |

### Geometry and detail

| Feature               | What the game has                                                                                                                                                                                                     |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| billboards            | Glows, flashes, flames, smoke puffs, embers and bubbles are flat instanced cards that turn to face the camera. Small sparks are solid octahedra, and the big fire and steam plumes are volumes marched inside a ball. |
| instancing            | Paving, cover, scenery, particles, damage numbers, floor marks, swarm insects and outline copies are all drawn as instances.                                                                                          |
| frustum culling       | Whole fighters outside the camera are hidden before drawing, with room for shadows, and again for the water reflection. Most instanced batches opt out.                                                               |
| distance culling      | Stage scenery and shaft walls are skipped once too far above or below the court, and stone skips lights out of range. In a normal fight nothing is that far.                                                          |
| bevel / chamfer edges | Fighters and weapons get rolled edges at load, creatures get them when cut, and paving, cover and damage numbers have modeled bevels.                                                                                 |
| silhouette detail     | Heads, weapons and capes are modeled to differ in outline from the high camera, and opponents get a bright contour cut around them.                                                                                   |
| kitbashing            | Bosses share ready-made eyes, gloves and mitts, and fighters are assembled from swappable heads, suits, backs and weapons.                                                                                            |
| modular assets        | Courts are laid from reusable slabs, bumpers, gates and parapets, and the tower shaft repeats one eight metre bay.                                                                                                    |
| streaming             | The start screen loads a small fighter file first and the rest in the background. In a climb the next floor is built before the ride and the old one freed.                                                           |
| mipmapping            | The court print and noise texture carry smaller versions, and the court adds 8x sharpening at a slant. Live masks skip them on purpose.                                                                               |

### Atmosphere and sky

| Feature                                       | What the game has                                                                                                                                                                                                                             |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| aerial perspective                            | Distant scenery fades into each floor's haze color. At High Court only, far clouds also take the sky's color, warmer toward the sun.                                                                                                          |
| height fog                                    | Mist lies thickest near the floor and fills the drop below the court, colored by each floor's haze. At High Court, once the 3D clouds are ready, only the air above the stone is misted.                                                      |
| exponential height fog                        | Mist density falls off exponentially with height above the stone.                                                                                                                                                                             |
| volumetric fog                                | Up to ten stacked mist slices use drifting 3D noise, stop at solid surfaces, carry sun beams and glow near spells.                                                                                                                            |
| god rays / light shafts                       | The Drowned Quarter has 26 leaning light shafts, and the mist on other floors brightens where the sun gets through.                                                                                                                           |
| crepuscular rays                              | At High Court a map of sun passing through the clouds throws rays into the air between them.                                                                                                                                                  |
| volumetric clouds                             | High Court stands in ray-marched clouds, lit through by a low sun and smoothed across frames. Other floors have flat drawn clouds.                                                                                                            |
| cloud shadows (listed again under atmosphere) | Drifting cloud shade falls on the versus court, Spillway, Crown Press, High Court, Loose Leaf, High Water and Final Proof. It is a painted pattern, not cast by the 3D clouds.                                                                |
| sky dome                                      | A large sphere carries a sunset sky, sun and high thin cloud, but it only shows at High Court.                                                                                                                                                |
| weather system                                | Every Horde floor has a climate entry, and on most it drives what is in the air, the paving and the match rules, such as storm, freeze and wind. Loose Leaf, Clean Sheet and Final Proof are marked calm and have no weather rule.            |
| rain / snow particles                         | Up to 260 flat scraps move on the graphics card: rain streaks on Crown Press, falling drips on Floodgate and High Water, snowflakes on Spillway.                                                                                              |
| wind system                                   | Blasts send gusts that bend plants, cloth, weed and flakes. High Court also has a steady wind that carries pools, fire, steam and the loose scraps in the air. It does not push people. They slide only when the Verdict boss tips the floor. |
| dust / haze                                   | Dust motes and soot drift on several floors, haze tints the air everywhere and hard landings kick up grit.                                                                                                                                    |

### Water

| Feature                 | What the game has                                                                                                                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| water caustics          | Light gathers on the stone under a pool according to how the surface curves, ripples included. The Drowned Quarter has a floor-wide light net.                                                          |
| underwater fog          | The Drowned Quarter is a floor under water: things below and far off fade to the water color, and the stone is tinted blue.                                                                             |
| refraction              | Pools, waves and jets bend a copy of the finished court behind them, with a slight color split in pools. On weak devices pools bend only a flat print of the paving, and waves and jets are plain tint. |
| foam                    | Foam forms on fresh water, breaking ripples and wading, spreads, then bursts into lacy rafts.                                                                                                           |
| depth-based water color | Depth is estimated from the distance to the pool edge. Red fades first, then green, leaving turquoise in the deeper middle.                                                                             |
| water reflections       | A mirrored camera draws fighters, monsters, cover, lamps and gates into pools, with a calculated sky behind them. The tower scenery and the paving are not reflected. Low quality keeps only the sky.   |
| wet surfaces            | Flood and storm floors have damp stone and puddles that mirror a sky, and soaked coats darken and shine.                                                                                                |
| ripples                 | A real wave simulation carries ripples from boots, bodies, spells and rain across the pools.                                                                                                            |

### Foliage and nature

| Feature                     | What the game has                                                                                                                                                                                                 |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| foliage wind animation      | Growth tufts sway from the root in a breeze and lean away from blasts.                                                                                                                                            |
| vertex wind                 | Drowned Quarter weed bends along its length in the vertex shader, tip furthest. Growth tufts still tilt as whole pieces.                                                                                          |
| grass instancing            | Up to 520 tufts and 180 flowers draw in two batches. They appear only where Growth magic or the Thicket boss puts them. No floor has standing grass.                                                              |
| grass interaction           | Tufts flatten and part around nearby feet, trail the way a fighter moves, then spring back.                                                                                                                       |
| foliage translucency        | Leaves of the magic-grown tufts and flowers brighten when the sun is on the far side, a cheap stand-in for light passing through. Scenery such as the Glasshouse trees and Drowned Quarter weed does not have it. |
| leaf backlighting           | On the magic-grown tufts and flowers only, thin tips gain a warm green glow when lit from behind, and leaf edges catch light.                                                                                     |
| procedural scattering       | Seeded rules place rocks, trees, weed and buildings around each court, and tufts inside each Growth patch.                                                                                                        |
| ground cover                | Glasshouse stone grows painted moss from its joints, and Growth spells cover the floor with moss and tufts.                                                                                                       |
| rocks and debris scattering | Several floors scatter up to 96 floating rocks below the court, and broken stone throws up to 240 chips.                                                                                                          |
| terrain blending            | Sand, frost, moss and puddles blend into the paving by noise and by distance from the joints.                                                                                                                     |
| landscape layers            | The paving stacks printed stone, returned color, weather and wet paint, each with its own mask. Code sets the masks, not a paint tool.                                                                            |

### Post-processing and camera

| Feature              | What the game has                                                                                                                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| bloom                | Spell meshes are redrawn small, their hot parts are blurred at two sizes and laid over the picture. Paper and paint are left out on purpose. Low quality, and Auto on a struggling computer, turn it off. |
| motion blur          | During the camera move on a decisive hit, the frame is smeared along the camera's path with seven samples. Normal play has no blur.                                                                       |
| chromatic aberration | When you are hit, red and blue slide apart across the whole picture for a moment. Water also splits colors slightly as it bends the floor.                                                                |
| vignette             | Decisive-hit shots ink the edges of the frame, and damage brings in a red dotted border. Normal play has clean corners.                                                                                   |
| camera shake         | Hits kick the camera along the blow, boss beats shake it and the ride between floors rattles it. A menu setting and reduced motion turn it off.                                                           |

### Anti-aliasing and upscaling

| Feature               | What the game has                                                                                                                                                       |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MSAA                  | The game canvas asks the browser for multisampled edges. Small extra pictures such as the glow and water mirror have none, and shaders smooth their own dots and lines. |
| temporal reprojection | Clouds find where each bit was last frame, reuse it, and forget it sooner where stone cuts across or the view moves. Only clouds use it.                                |
| dynamic resolution    | Auto measures frame time and lowers the pixel count in steps when the computer falls behind. It tries a sharper step again at the next match.                           |

### Animation and characters

| Feature                  | What the game has                                                                                                                                                                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| skeletal animation       | Fighters, enemies and bosses are skinned meshes on bone skeletons, posed by code every frame. The tiny roaches of the swarm have no bones: they are one instanced mesh that wiggles in a vertex shader.                                                 |
| IK                       | Legs solve hip and knee to reach an ankle point. Boss arms and legs bend the same way to reach any point.                                                                                                                                               |
| foot IK / foot placement | Fighters' soles tilt to the slope under them, which only exists where stones have sunk, and let go in the air. Among bosses only Hellbox and Monolith plant their feet, and Kingpin plants its fists the same way. The others do not.                   |
| animation blending       | Dance, win and entrance moves ease in from the idle stance, hand over from one to the next and ease back out, bone by bone. This happens on the menu, wardrobe, lineup and results screens only. In a fight poses are mixed with eased weights instead. |
| blend spaces             | Forward and sideways speed feed one gait continuously, and the Pouncer's trot opens into a bound with speed. It blends formulas, not recorded clips.                                                                                                    |
| state machines           | Ten of the thirteen bosses run named states such as guard, aim and flat, and their bodies pose from them. Hellbox, Monolith and Thicket use timers and counters instead. Fighters blend weights and have no named states.                               |
| procedural animation     | Walking, breathing, swinging, flying and pouncing are all computed from speed, aim and time.                                                                                                                                                            |
| additive animation       | Enemy leans, looks and flinches are added on top of the shared pose. Dances add a continuous groove over their keys.                                                                                                                                    |
| ragdoll                  | A knocked-out fighter becomes linked points with gravity, floor bounce and joints, and the helmet and limbs pop loose.                                                                                                                                  |
| cloth simulation         | Capes, scarves and coat hems are simulated cloth. They hit legs, boots and floor, catch blasts, soak in water and singe in fire.                                                                                                                        |
| secondary motion         | Ears, fins, charms, lamps, cuffs, tails, chains and hats trail the body on springs and settle late.                                                                                                                                                     |

### VFX and physics

| Feature              | What the game has                                                                                                                                                                                                                                                             |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| particle systems     | Sparks, drops, chips, embers, smoke and snow are drawn in shared batches, with up to 1,900 live sparks moved each frame.                                                                                                                                                      |
| destruction          | Floor stones, cover, gates and props take damage, crack, and collapse or burst into shards. Only the tall cover at the Type Foundry and the Crown Press topples and crushes whoever is underneath.                                                                            |
| debris               | Up to 240 stone shards bounce off floor and walls, and boss scenes throw coins, chips, pages and drops.                                                                                                                                                                       |
| impact effects       | Full spell impacts get a flash, shockwave, ground mark, sparks and light, shaped by element. Smoke comes only with big, fire, prism or steam blows, and the small blows of a volley get a simpler splash and light without sparks. Big blows also get a printed freeze frame. |
| screen-space effects | Big blows redraw a copy of the screen as a halftone print, and the strongest ones smear it. The colors shift apart only when the player on this screen is hit. Water bends a copy of the screen on the high setting and is drawn flat below it.                               |

### Game feel

| Feature                | What the game has                                                                                                                                                                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| hit stop               | Decisive blows freeze the whole fight for 0.5 to 1.75 seconds, and ordinary hits hold only the victim's drawing for a few hundredths of a second.                                                                                                 |
| screen shake           | Blows kick the camera in the direction they came from, bosses and the lift rattle it, and a Screen shake setting turns it off.                                                                                                                    |
| camera lag / smoothing | The camera eases toward the fighters and pulls back much faster than it closes in.                                                                                                                                                                |
| camera look-ahead      | With one fighter on screen the view leads toward where they run and aim, further while charging. It does not lead on a shared couch view, in a boss fight, in the tutorial, while choosing a chest or riding the lift, or with reduced motion on. |
| input buffering        | An early dash or a tap during stun is remembered for 0.15 seconds, and inputs made during a freeze are kept until play resumes.                                                                                                                   |
| juice                  | Hits answer with a printed contact frame, colors slipping out of register, camera kick, rumble, sound, splatter, and jolts in the health bars and menus.                                                                                          |
| haptics / rumble       | Controllers get mixed rumble for each element, blow and boss move, including trigger motors where supported. Phones vibrate. Strength is a setting.                                                                                               |
| responsive controls    | Movement reaches speed in a few frames, turns faster than it starts, is never locked by an attack pose, and is predicted locally in online rooms.                                                                                                 |
| easing curves          | Menus share one overshooting spring curve, and the camera, lift and bosses use their own smooth start and stop curves.                                                                                                                            |
| squash and stretch     | Slimes and several bosses flatten and stretch on springs, and menu slabs do too. In a fight, player fighters only crouch on landing.                                                                                                              |
| anticipation           | Each enemy opens its shape in a windup before it strikes, fighters coil while charging, and warnings are inked on the floor first.                                                                                                                |
| follow-through         | Attack poses linger and recover after the blow, and coats, lamps and charms swing on after the body stops.                                                                                                                                        |

### Audio

| Feature                    | What the game has                                                                                                                                                                                                                                                       |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| reverb zones               | Every stage has its own echo length, darkness and first reflection, swapped as the party arrives. It is one echo per stage, with no smaller zones inside a court.                                                                                                       |
| convolution reverb         | Effects and music run through convolution, using room echoes the game generates itself instead of recordings.                                                                                                                                                           |
| procedural audio           | Impacts, footsteps, air, echoes and most instruments are computed in the browser. One recorded band file is the exception.                                                                                                                                              |
| adaptive music             | The band thickens with enemies, danger and match point, bosses hold parts back until half health, and songs change with the stage on a bar line.                                                                                                                        |
| dynamic mixing             | Crowded sounds are rationed, distant fights sit on a thinner bus, and warnings briefly push the crowd and the music down.                                                                                                                                               |
| footstep surface detection | Steps sound of water or leaves where spells lie, otherwise of the stage's stone, metal, wood, snow or tile. Only local players' steps are heard.                                                                                                                        |
| ambient soundscapes        | Each stage has its own bed of moving air, and most add rare calls such as drips, insects or creaks. Only the Type Foundry and Skittle Alley have a steady hum, and Choir Loft, High Water, Clean Sheet and Final Proof have no calls. The bed drops back during a wave. |

### World building

| Feature                             | What the game has                                                                                                                                                                                                                                                                                       |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| procedural content generation (PCG) | A seed builds each court's outline, bridges, cover and props, the scenery round it, and which stages a run climbs through.                                                                                                                                                                              |
| set dressing                        | Nearly every stage has its own modelled scenery round the court, such as sluices, organ pipes, giant pins or drowned houses, plus matching cover. The blank page is empty on purpose.                                                                                                                   |
| environmental storytelling          | Places tell the unwritten story: one house saved in the Glasshouse, a drowned street, and a town that returns in color at the end.                                                                                                                                                                      |
| composition                         | Scenery mass sits low and to the far side, the camera frames the living team above the HUD, and boss shots choose an unblocked viewpoint.                                                                                                                                                               |
| leading lines                       | Long printed inlays and arrows run from the middle out along the four sides, toward the gates where a court has them, and most stages add their own lanes, kerbs or ruled lines. The Bindery and the five last-floor courts have no gates, and Clean Sheet is wiped blank.                              |
| value hierarchy                     | Lit stone is kept near white, clouds darker than the stone, floor colors duller than any spell, so live magic stands out most.                                                                                                                                                                          |
| color scripting                     | Every stage has a planned floor palette, sun, shadow and haze color, and the ending turns to dawn. The first six floors are drawn from groups by difficulty, so they have no fixed color arc. The last floor always runs through the same five palettes in the same order.                              |
| silhouette readability              | Bright contours trace monsters through fire and smoke, cover that hides a fighter is cut away, and each enemy has its own shape and stance. In Versus rival players get a team-colored contour that smoke still hides, on purpose.                                                                      |
| scale reference                     | Two-metre paving gives scale on every court. Houses stand only round the Drowned Quarter, Glasshouse, Crown Press, Loose Leaf and High Water, and street lamps only in the Drowned Quarter. Giant pins and paint tubes play against scale on their own stages. Versus has only rocks, towers and gears. |
| clutter / props                     | Every ordinary stage has its own cover, and most have a breakable prop holding an element. Purely decorative clutter stays off the court so real cover is easy to spot.                                                                                                                                 |

### Performance

| Feature            | What the game has                                                                                                                                                                         |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| frame budget       | Auto measures frame time, lowers resolution when frames run slower than 48 a second, then thins effects. Paint stamps are also capped per frame.                                          |
| GPU profiling      | Two scripts time the graphics card per frame and count draws and triangles in fights and crowds. They give one total, not a time per pass.                                                |
| draw call batching | Particles of one kind share a draw, scenery is batched by piece, and a fighter's rigid parts merge into one skinned mesh.                                                                 |
| shader caching     | Rehearsal fighters and shadow materials are kept alive so three reuses compiled shaders between matches. Saving them to disk is left to the browser.                                      |
| PSO precaching     | Before a match every material compiles in the background, then tiny 16 by 16 draws make the driver build its final pipelines. [tools/hitches.mjs](../tools/hitches.mjs) checks for leaks. |
| overdraw reduction | Fighters and solid spell pieces draw first, then paving, then cover, scenery and sky, so little is painted twice. Round floor marks drop their corners before any costly work.            |

## Practices and their tools

These are ways of working. The dev lab now has a tool or guide for each.

| Tool or guide                       | What it does                                                                                                                                                                                          |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| three-point lighting tool           | Lab light panel edits the stage's DAYLIGHT row live, with key-left and key-right three-point presets, warnings, copy and reset. Rows gained optional fill and rim, which no stage uses yet.           |
| value hierarchy tool                | Lab views Gray and Three values, HUD included. Who stands out measures each body's brightness against the floor behind it and names the hardest to see.                                               |
| silhouette tool                     | Lab views Bodies (creatures flat black, cover pale) and Every solid (both black). Works on WebGPU and WebGL2.                                                                                         |
| composition and leading lines tool  | Lab overlay: thirds, HUD boxes and the share of screen they cover, lines from the fighter to every gate, and where long cover points.                                                                 |
| color scripting tool                | [tools/sheet.mjs](../tools/sheet.mjs) stages prints all 17 stages on one sheet in climb order, over lighting colors and the five commonest picture colors, in 44 s. --view gives gray or silhouettes. |
| scale reference tool                | Lab sets down a two metre figure with a rod marked every 0.25 m, beside you or at the nearest piece, whose size it reports.                                                                           |
| kitbashing and modular kit sheet    | [tools/sheet.mjs](../tools/sheet.mjs) kit, or the lab's Kit button, draws every court, cover, prop and scenery part beside a two metre figure, with metres and face count.                            |
| set dressing and storytelling guide | [docs/DRESSING.md](../docs/DRESSING.md): say one thing, build from outside in, fairness rules, and which lab tool answers which question. Linked from CONTRIBUTING, ARCHITECTURE and TOWER.           |
