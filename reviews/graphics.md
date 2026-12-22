# Splotch graphics and performance review

The deciding test was whether a player could follow a spell from aim to impact, see the response in the arena and still read the next threat on a shared screen. The [art direction](../docs/ART_DIRECTION.md) calls for pale printed stone, stepped fire and convincing light, water and electricity.

## Decisions

All 345 entries appear below in their original order, including Cloud Shadows in both categories. Rows group entries with the same recommendation. The numbers count checklist entries. A single change can serve several entries, and a local approximation can deliver the useful part of a technique.

| Decision | Entries | Meaning                                                                                             |
| -------- | ------: | --------------------------------------------------------------------------------------------------- |
| Improved |      74 | This pass adds or refines a relevant effect or optimization.                                        |
| Keep     |      83 | Existing behavior already serves the purpose.                                                       |
| Later    |       4 | There is a specific future use or measurement that could justify it.                                |
| Skip     |     184 | The technique is redundant, conflicts with combat readability or needs an engine or content change. |

## What changed

- A spell picks up ridges of wet ink and leaves short shadows around cover. Stained paving tints the lower part of nearby gates. Sunlit stone stays pale.
- Water distorts around a footfall and catches local spell lights. Storm flashes track the discharge. Growth sways and casts shadows. Filtered glints and halftone dots reduce flicker.
- The camera respects reduced motion. The score makes room for boss warnings, cracks and local knockouts. Steps sound different on stone, in pools and among leaves.
- The renderer skips out-of-view fighters separately in the main and reflected views. Cloth contours draw both faces together. Auto can reduce secondary effects after running out of resolution steps.
- Combat, hit areas, input timing and room state stay in their existing systems.

## How to check

Run `node tools/render.mjs` with the project dependencies and Chrome or Playwright Chromium available. The script starts its own loopback dev server and uses the [dev lab](../CONTRIBUTING.md#dev-lab). It samples about 100 frames per view at 1920 × 1080. It freezes simulation to compare equivalent scenes while the renderer keeps animating. The crowd views add 24 grunts. The script includes the shadow and reflection passes in its counts. GPU time uses asynchronous WebGL timer queries where available. CPU submission and GPU work can overlap.

The checklist evaluates fit. The measurements cover the changes applied to this game.

## Results from the standalone graphics pass

These measurements predate the integration with the tower, room and footfall changes.

Compared with `5674dbc` in headless Chrome on an RTX 3080, at full effect detail. Each cell gives the median across three runs before → after. CPU and GPU columns use the median within each run. The last column tracks the slower frames. **Median frame time stayed at 16.7 ms in all four views.** This display limit makes draw counts more informative than average FPS.

| View            | Draw calls |             Triangles |  CPU (ms) |    GPU (ms) | 95th percentile frame (ms) |
| --------------- | ---------: | --------------------: | --------: | ----------: | -------------------------: |
| Court           |    42 → 39 |     189,918 → 186,894 | 1.5 → 2.1 | 3.69 → 3.18 |                16.9 → 17.3 |
| Pool            |    57 → 54 |     214,316 → 211,292 | 1.7 → 2.2 | 3.43 → 3.46 |                17.2 → 17.0 |
| Pool and crowd  |  273 → 234 | 1,093,916 → 1,042,940 | 6.9 → 5.2 | 5.07 → 4.04 |                17.2 → 17.4 |
| Crowd from gate |  210 → 183 |     974,478 → 947,262 | 6.1 → 4.7 | 2.86 → 4.91 |                16.9 → 17.1 |

The crowded pool used 14% fewer draws and the gate used 13% fewer. The CPU took longer in the two small scenes. GPU time increased at the gate. Grouping body and cloth draws did not reliably help, so the original order stays.

To isolate the outline cost under load, a separate diagnostic repeated the gate render four times per frame on the updated game. With the original outline code, GPU time for the four renders was 7.10 and 7.59 ms. With the updated outlines it was 5.97 and 6.02 ms. GPU clock speeds varied between samples. The lower draw count was consistent, and the timing benefit depended on workload.

- The production cold-start check (`node tools/hitches.mjs --quick`) recorded no shader links during 1,195 fight frames. Four intervals exceeded 50 ms, with a worst interval of 150 ms. Hitches remain possible.
- `node tools/swarm.mjs` cleared all 3,072 enemies. Median simulation time was 0.80 ms and the 95th percentile was 1.79 ms. This measures simulation separately from drawing.
- Played through water, storm, fire, growth, Kiln, Dynamo, four-player combat and Swarm practice. Checked reduced motion, Ultra, Low and a handheld-sized viewport. Monitored Web Audio output and the music gain during a Kiln warning.
- `vp run verify` passed all 206 tests, type checks and the production build. Three existing lint warnings remain. The full production browser playtest passed, including the tutorial, a loopback private match and reconnect, touch emulation, four simulated controllers, shared keyboard, both couch modes and Swarm practice.
- The checks used desktop Chrome. Physical mobile hardware, gamepads, wide-area network conditions and speaker balance remain unverified.

## Lighting

| No.   | Technique                                                                                                                                                                                                                                                                     | Decision | What it means for Splotch                                                                                                                                                 |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1–13  | Global Illumination (GI) · Real-time GI · Baked GI · Lightmaps · Light Probes · Irradiance Volumes · DDGI (Dynamic Diffuse Global Illumination) · Radiance Cache · Surfel GI · Voxel GI (VXGI) · Screen-Space GI (SSGI) · Lumen-style Hybrid GI · Multi-Bounce Indirect Light | Skip     | Arena sections rise and break. A baked solution would go stale, and solving indirect light every frame would add a large second lighting system for a small visible gain. |
| 14    | Color Bleeding                                                                                                                                                                                                                                                                | Improved | Gate and barrier bases pick up nearby pigment. A local texture sample approximates the bounce.                                                                            |
| 15    | Sky Light                                                                                                                                                                                                                                                                     | Keep     | A hemisphere fill keeps silhouettes readable in shadow.                                                                                                                   |
| 16    | Skylight Occlusion                                                                                                                                                                                                                                                            | Keep     | Contact shading darkens recesses as an approximation of sky occlusion.                                                                                                    |
| 17–18 | Bent Normals · Spherical Harmonics (SH) Lighting                                                                                                                                                                                                                              | Skip     | A fixed overhead key and simple fill need no per-surface direction field or irradiance coefficients.                                                                      |
| 19–21 | Image-Based Lighting (IBL) · HDRI Environment Lighting · Physical Sun & Sky                                                                                                                                                                                                   | Skip     | There is little visible sky. A controlled key, analytic sky reflection and haze protect the paper whites.                                                                 |
| 22    | Directional Light                                                                                                                                                                                                                                                             | Keep     | A fixed sun ties the ink hatching and real cast shadows together.                                                                                                         |
| 23    | Point / Spot / Rect / Area Lights                                                                                                                                                                                                                                             | Improved | The existing point lights now affect paint ridges, storm water and nearby cover. The arena has no geometric lamps that need the other light shapes.                       |
| 24–25 | LTC Area Lights · IES Light Profiles                                                                                                                                                                                                                                          | Skip     | There are no architectural fixtures or panel lights with measured beam profiles.                                                                                          |
| 26    | Light Functions / Gobos / Cookies                                                                                                                                                                                                                                             | Later    | A patterned window could motivate a projected light in a future indoor court. A pattern across today’s floor would compete with warnings.                                 |
| 27    | Emissive Lighting                                                                                                                                                                                                                                                             | Keep     | Hot seams, the visor and spell cores glow. Selected sources also illuminate their surroundings via pooled lights.                                                         |
| 28–29 | Practical Lights · Motivated Lighting                                                                                                                                                                                                                                         | Improved | Storm bolts illuminate the ground along the visible discharge and the light reflects in the water.                                                                        |
| 30–32 | Three-Point Lighting · Rim Light · Bounce Card / Fill Light                                                                                                                                                                                                                   | Keep     | The sun, hemisphere fill and rear directional light already separate the puppet from the page. No physical bounce card is needed.                                         |
| 33    | Light Portals                                                                                                                                                                                                                                                                 | Skip     | No enclosed rooms or doorway lighting.                                                                                                                                    |
| 34–38 | Clustered Forward / Deferred Lighting · Tiled Lighting · Many-Light Sampling · ReSTIR · MegaLights-style Stochastic Lighting                                                                                                                                                  | Skip     | The scene reuses three local lights. Building light lists or sampling a large light population would cost more than this small loop warrants.                             |
| 39    | Light Leaking Prevention                                                                                                                                                                                                                                                      | Improved | The contact mask attenuates local light near cover. This is short-range occlusion, so some light can still pass through tall objects.                                     |
| 40–41 | Physically Based Light Units (Lux, Lumens, Candela) · Kelvin Color Temperature                                                                                                                                                                                                | Skip     | Palette-relative light levels are easier to keep consistent across the HUD, spells and ink.                                                                               |
| 42    | Time-of-Day Lighting                                                                                                                                                                                                                                                          | Skip     | Changing the sun mid-match would change the contrast of warnings and imply a passage of time the game lacks.                                                              |

## Shadows & Occlusion

| No.   | Technique                                                                            | Decision | What it means for Splotch                                                                                                       |
| ----- | ------------------------------------------------------------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 43    | Shadow Maps                                                                          | Keep     | A single directional map covers the fight.                                                                                      |
| 44–46 | Cascaded Shadow Maps (CSM) · Cascade Blending · Virtual Shadow Maps                  | Skip     | The camera covers a small court with a bounded depth range. Extra cascades and page management have little to resolve.          |
| 47    | PCF Soft Shadows                                                                     | Keep     | A steady tent filter replaces the noisy stock kernel, so the hatched keyline has a clean edge.                                  |
| 48    | PCSS (Percentage-Closer Soft Shadows)                                                | Skip     | Variable penumbra sampling adds texture reads where the drawing deliberately uses hard edges.                                   |
| 49    | Contact Shadows                                                                      | Improved | Local spell lights now account for props on the floor. Fighter contact blobs remain.                                            |
| 50–53 | Screen-Space Shadows · Distance Field Shadows · Capsule Shadows · Ray-Traced Shadows | Skip     | The sun map, foot contacts and short local occlusion cover these cases without another shadow representation.                   |
| 54    | Cloud Shadows                                                                        | Skip     | Moving patches of darkness would compete with the dimming that announces a hazard.                                              |
| 55    | Shadow Bias / Slope Bias                                                             | Keep     | Separate menu and court bias settings keep contact without obvious self-shadow streaks.                                         |
| 56    | Ambient Occlusion (AO)                                                               | Improved | Reuse the existing contact texture as local light occlusion. It updates with destroyed structures.                              |
| 57–61 | SSAO · HBAO+ · GTAO · Ray-Traced AO (RTAO) · Distance Field AO                       | Skip     | A second occlusion pass would darken black linework and risk halos around small fighters.                                       |
| 62    | Baked AO                                                                             | Keep     | A court mask is generated at runtime and reused until the geometry changes. A fixed offline bake would be incorrect.            |
| 63–64 | Specular Occlusion · Micro-Shadowing                                                 | Improved | The same local visibility reduces reflections and direct highlights near contacts, an approximation at the scale of the paving. |
| 65    | Horizon-Based Occlusion                                                              | Skip     | Already addressed by the contact mask at this camera angle.                                                                     |

## Reflections

| No.   | Technique                                                                             | Decision | What it means for Splotch                                                                                        |
| ----- | ------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------- |
| 66–67 | Screen-Space Reflections (SSR) · Hi-Z SSR                                             | Skip     | Screen-space tracing loses objects outside the camera. Water already has a separate reflected view.              |
| 68–70 | Reflection Probes · Reflection Captures · Box-Projected / Parallax-Corrected Cubemaps | Skip     | Captures would need refreshing as towers and cover break. The pooled planar view already sees those changes.     |
| 71    | Planar Reflections                                                                    | Improved | The mirror crops to visible pools and skips fighters outside the sampled rectangle.                              |
| 72–74 | Ray-Traced Reflections · Hybrid Reflections (SSR + RT Fallback) · Stochastic SSR      | Skip     | One shallow water plane makes reflected geometry predictable without stochastic rays or fallback reconstruction. |
| 75    | Glossy Reflections                                                                    | Improved | Paint lips, wet surfaces and fabric folds catch highlights at grazing angles.                                    |
| 76    | Fresnel                                                                               | Keep     | Water already reflects more at glancing angles.                                                                  |
| 77–78 | Specular Highlights · Specular Anti-Aliasing                                          | Improved | Filter narrow sun glints with screen derivatives and compress overlapping local highlights.                      |

## Ray Tracing & Path Tracing

| No.   | Technique                                                                                                  | Decision | What it means for Splotch                                                                                     |
| ----- | ---------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------- |
| 79–80 | Hardware Ray Tracing · Ray Queries / Inline Ray Tracing                                                    | Skip     | The current Three.js WebGL renderer has no hardware ray-query path.                                           |
| 81–82 | BVH (Bounding Volume Hierarchy) · TLAS / BLAS                                                              | Skip     | No new ray workload needs acceleration structures. Existing grids handle arena collision.                     |
| 83–88 | RT Global Illumination (RTGI) · RT Reflections · RT Shadows · RT Translucency · RT Caustics · Path Tracing | Skip     | A separate ray renderer would be an engine change with no demonstrated benefit to reading a cast.             |
| 89–91 | Denoising · SVGF / Temporal Denoiser · NRD-style Denoising                                                 | Skip     | The current direct shading and planar pass produce no stochastic ray noise to reconstruct.                    |
| 92–93 | Importance Sampling · Blue Noise Sampling                                                                  | Skip     | The renderer uses deterministic lights, analytic edges and authored noise. It needs no new sampling sequence. |

## Materials & Surfaces

| No.     | Technique                                                        | Decision | What it means for Splotch                                                                                                  |
| ------- | ---------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------- |
| 94–95   | PBR (Physically Based Rendering) · Metallic / Roughness Workflow | Skip     | Switching the court to a uniform physically based model would remove control of the ink bands and add asset work.          |
| 96      | Albedo / Base Color                                              | Keep     | Printed art and the player and element palettes supply the base colors.                                                    |
| 97      | Normal Maps                                                      | Keep     | The water flow texture packs slopes for normal perturbation. Stone uses geometry and procedural relief.                    |
| 98–99   | Detail Normal Maps · Roughness Maps                              | Skip     | More surface noise and texture reads would work against the open paving. Wetness and material masks control shine.         |
| 100     | Height Maps                                                      | Keep     | The court height texture carries crater depth.                                                                             |
| 101     | Parallax Occlusion Mapping (POM)                                 | Skip     | A false relief offset would misregister the ink, footprints and collisions.                                                |
| 102     | Displacement                                                     | Keep     | Damaged slabs displace with the floor.                                                                                     |
| 103–104 | Tessellation · Micro-Displacement                                | Skip     | Relief is already large enough to read at the game camera. Finer geometry would be subpixel.                               |
| 105     | Triplanar Mapping                                                | Keep     | Molten rocks sample noise along three axes.                                                                                |
| 106–107 | Layered Materials · Material Blending                            | Improved | Local lighting now follows pigment thickness and mixes with the printed stone.                                             |
| 108     | Vertex Color Blending                                            | Improved | Instanced plant tips and midribs use vertex tint and directional shading.                                                  |
| 109     | Height-Based Blending                                            | Improved | The pigment gradient acts as a shallow height signal and bleed diminishes up the face of a prop.                           |
| 110–111 | Clear Coat · Anisotropy                                          | Skip     | The printed surfaces need only the localized wet shine supplied by the existing gloss masks.                               |
| 112     | Sheen                                                            | Improved | Cloth folds pick up the color of passing spells at grazing angles.                                                         |
| 113     | Thin-Film Iridescence                                            | Skip     | Rainbow shifts would borrow colors used for elemental identity.                                                            |
| 114–115 | Subsurface Scattering (SSS) · Screen-Space Subsurface Scattering | Skip     | No exposed skin, wax or other thick scattering material dominates the view.                                                |
| 116     | Translucency                                                     | Improved | Water, mist, spray and thin leaves convey different kinds of transmitted light.                                            |
| 117     | Two-Sided Foliage Shading                                        | Improved | Both sides of the blades draw, and the sun lights thin tips from behind.                                                   |
| 118     | Transmission                                                     | Keep     | Tinted light passes through water to the warped court print below.                                                         |
| 119–120 | Multi-Scatter Energy Compensation · GGX / Microfacet BRDF        | Skip     | A full microfacet model would add cost to materials designed around a small number of stylized bands.                      |
| 121     | Detail Textures                                                  | Keep     | Paper, cracks, water slopes and halftones carry the close detail.                                                          |
| 122     | Texture Atlases                                                  | Skip     | Digits use instanced geometry. Existing packed flow channels and a single sigil texture leave little to atlas.             |
| 123     | Trim Sheets                                                      | Skip     | Procedural borders and generated bevels already follow the modular stone.                                                  |
| 124     | Tileable Textures                                                | Keep     | Seamless textures drive water, haze and fire.                                                                              |
| 125–126 | Texture Bombing / Anti-Tiling · Stochastic Texturing             | Keep     | Per-tile variations, rotated cracks and layered noise break repetition. No new stochastic texture fetches.                 |
| 127     | Decals                                                           | Keep     | The arena accumulates persistent pigment and separately draws active spell decals.                                         |
| 128     | Deferred Decals                                                  | Skip     | The renderer has no deferred material buffer.                                                                              |
| 129     | Mesh Decals                                                      | Keep     | Instanced ground marks conform to displaced tiles.                                                                         |
| 130–132 | Wear & Tear / Edge Wear · Weathering · Grime / Dirt Masks        | Improved | Existing cracks, soot, charring and wet stains record actual fight damage. The new ridge and fold shading brings them out. |
| 133     | Curvature Maps                                                   | Skip     | Authored cuts and screen derivatives already define the important edges.                                                   |
| 134     | Wetness / Rain Puddles                                           | Improved | Live water and wet pigment respond to flashes. Rain would imply extra playable water.                                      |
| 135–136 | Snow Accumulation · Moss / Age Layers                            | Skip     | Persistent snow or moss would blur the distinction between dry stone and active elemental ground.                          |
| 137     | Procedural Materials                                             | Improved | The ink, cloth, foliage, water and atmosphere all reuse generated material data.                                           |

## Geometry & Detail

| No.     | Technique                                                                              | Decision | What it means for Splotch                                                                                               |
| ------- | -------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------- |
| 138     | Level of Detail (LOD)                                                                  | Improved | Auto can now reduce secondary effect detail at the resolution floor. It keeps the active footprints and camera framing. |
| 139–141 | HLOD (Hierarchical LOD) · Virtual Geometry (Nanite-style) · Meshlets / Cluster Culling | Skip     | The court has a small set of repeated meshes, with no distant city or high-density scanned assets.                      |
| 142–143 | GPU-Driven Rendering · Indirect Draw                                                   | Skip     | The existing WebGL path submits batches directly. A GPU command pipeline would require a backend change.                |
| 144     | Instancing                                                                             | Improved | The instanced two-sided cloth outline now draws in one pass.                                                            |
| 145     | Hierarchical Instanced Meshes                                                          | Skip     | The compact batches do not need a second spatial hierarchy.                                                             |
| 146–147 | Impostors · Octahedral Impostors                                                       | Skip     | Stand-ins would sacrifice pose and contour accuracy. Background buildings repeat cheaply.                               |
| 148     | Billboards                                                                             | Keep     | Camera-facing sparks, plumes and glows give volume to small details.                                                    |
| 149     | Mesh Simplification                                                                    | Later    | Test a lower-poly contour mesh only if low-end profiling points to vertex cost. Preserve weapons and silhouettes.       |
| 150     | Bevel / Chamfer Edges                                                                  | Keep     | Paving, cover and raised damage glyphs have bevels to catch the light.                                                  |
| 151–152 | Weighted Normals · Smoothing Groups                                                    | Skip     | Cut stone uses faceted normals derived after deformation. Smoothing would round off the drawn edges.                    |
| 153     | Silhouette Detail                                                                      | Improved | Keep the contours and weapon profiles while reducing repeated passes over cloth.                                        |
| 154–155 | Kitbashing · Modular Assets                                                            | Keep     | The art pipeline assembles fighters from swap-in parts and the arena from a reusable kit.                               |
| 156     | Frustum Culling                                                                        | Improved | Cull against the water crop and the game camera separately. Keep a shadow margin and exempt tumbling parts.             |
| 157–158 | Occlusion Culling · Hi-Z Occlusion                                                     | Skip     | Fighters must remain traceable through cover. Visibility queries could remove their outlines or introduce stalls.       |
| 159     | Distance Culling                                                                       | Improved | Skip out-of-range lighting calculations. Keep distant threats visible on a shared camera.                               |
| 160     | Streaming                                                                              | Keep     | Menu assets load first. The match code and remaining roster can prepare in the background.                              |
| 161–162 | Virtual Texturing · Runtime Virtual Texturing                                          | Skip     | The paint, terrain and live masks fit in a few resident textures.                                                       |
| 163     | Mipmapping                                                                             | Keep     | Use filtered mip levels on static art. Live data masks need accurate edges and change frequently.                       |
| 164     | Texture Streaming                                                                      | Skip     | Keeping small procedural textures resident avoids new mid-combat uploads.                                               |

## Atmosphere & Sky

| No.     | Technique                                                      | Decision | What it means for Splotch                                                                                 |
| ------- | -------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------- |
| 165–167 | Physical Sky Atmosphere · Rayleigh Scattering · Mie Scattering | Skip     | A steep, downward camera gives atmospheric scattering models little sky to shade.                         |
| 168     | Aerial Perspective                                             | Improved | Cooler haze separates the mechanical skyline from pale paving.                                            |
| 169–171 | Height Fog · Exponential Height Fog · Volumetric Fog           | Improved | Keep the exponential vertical falloff and depth-tested volume. Calculate height terms once per slice.     |
| 172     | Froxel Fog                                                     | Skip     | The fixed camera pitch allows ordered slices without building a view-space grid.                          |
| 173–174 | God Rays / Light Shafts · Crepuscular Rays                     | Improved | Align bands of brighter mist to the sun and attenuate them near structures. These are approximate shafts. |
| 175     | Volumetric Clouds                                              | Skip     | Distant clouds already sit below the floating court. A second volume would raise fill cost.               |
| 176     | Cloud Shadows                                                  | Skip     | As in the shadow review, a moving darkness cue would conflict with combat warnings.                       |
| 177–179 | Sky Dome · Star Field / Night Sky · Moonlight                  | Skip     | The floating court looks down into a void. A night lighting mode would need a separate readability pass.  |
| 180     | Weather System                                                 | Skip     | Weather could imply changes to fire and conductivity that the rules do not support.                       |
| 181     | Rain / Snow Particles                                          | Keep     | Frost spells already shed snow. Reserve rain for a real water effect.                                     |
| 182     | Wind System                                                    | Improved | Use the mist’s drift direction for plant movement. No new physical wind simulation.                       |
| 183     | Dust / Haze                                                    | Improved | Tinted mist and debris retain depth without adding glare over the playfield.                              |
| 184     | Heat Shimmer                                                   | Skip     | Refracting a hot region would move a warning relative to its hit area.                                    |

## Water

| No.     | Technique                                  | Decision | What it means for Splotch                                                                                                   |
| ------- | ------------------------------------------ | -------- | --------------------------------------------------------------------------------------------------------------------------- |
| 185–186 | FFT Ocean · Gerstner Waves                 | Skip     | Ocean-scale displacement is out of scale for shallow pools on stone.                                                        |
| 187     | Water Caustics                             | Keep     | Animated cell boundaries suggest focused light on the bed at low cost.                                                      |
| 188     | Underwater Fog                             | Skip     | The camera never goes underwater.                                                                                           |
| 189     | Refraction                                 | Improved | Shore motion and boot ripples disturb the refracted stone print.                                                            |
| 190–191 | Foam · Shoreline Waves                     | Improved | Foam stays inside live water. Ripples bend along the merged shore and spread from moving feet.                              |
| 192     | Flow Maps                                  | Keep     | Scrolling noise with packed slopes provides flow. No directed river currents are needed.                                    |
| 193     | Depth-Based Water Color                    | Keep     | Distance from shore approximates depth for absorption in a shallow spell patch.                                             |
| 194–196 | Water Reflections · Wet Surfaces · Ripples | Improved | The planar view, glints, reflected strikes and footsteps share the water surface. Low retains analytic sky and ripple cues. |

## Foliage & Nature

| No.     | Technique                                | Decision | What it means for Splotch                                                                                            |
| ------- | ---------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------- |
| 197     | Foliage Wind Animation                   | Improved | Tufts lean from the root with a traveling breeze and cast moving shadows at full detail.                             |
| 198–199 | Vertex Wind · Pivot Painter              | Skip     | Small sprigs can bend as whole instances. Per-vertex deformation and baked pivot metadata would duplicate that work. |
| 200     | Grass Instancing                         | Keep     | Flowering and plain blades stay in two instanced batches.                                                            |
| 201     | Grass Interaction                        | Improved | Existing actor clearance lowers plants near feet. Their shadows now follow that movement.                            |
| 202     | Tree Impostors                           | Skip     | There are no distant tree crowns to represent.                                                                       |
| 203–204 | Foliage Translucency · Leaf Backlighting | Improved | Thin tips brighten in backlight using a cheap directional approximation.                                             |
| 205     | Alpha-to-Coverage                        | Skip     | The blades have polygon edges and no cutout masks.                                                                   |
| 206     | Dithered LOD Transition                  | Skip     | The effect fallback changes infrequently. Screen-door noise would spoil small leaves.                                |
| 207     | Procedural Scattering                    | Keep     | Field emitters and the skyline already use repeatable placement patterns.                                            |
| 208     | Biome Rules                              | Skip     | There is no biome simulation.                                                                                        |
| 209     | Ground Cover                             | Improved | New depth and color cues keep reactive Growth distinct from inactive green paint.                                    |
| 210     | Rocks & Debris Scattering                | Keep     | Broken stone and scattered skerries establish the scale of the floating arena.                                       |
| 211–212 | Terrain Blending · Landscape Layers      | Keep     | Generated paving, damage, lasting ink and timed fields share world coordinates. No additional landscape stack.       |

## Post-Processing & Camera

| No.     | Technique                                                                                  | Decision | What it means for Splotch                                                                                                              |
| ------- | ------------------------------------------------------------------------------------------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 213     | HDR Rendering                                                                              | Skip     | A floating-point scene target would add bandwidth and complicate compositing with the existing direct-to-canvas effects.               |
| 214     | Tone Mapping                                                                               | Improved | Compress extreme light locally in the stone, water, mist and glow shaders.                                                             |
| 215–217 | ACES · Filmic Tone Curve · AgX                                                             | Skip     | A film display transform over the entire frame would remap the printed whites and the element palette.                                 |
| 218     | Color Grading                                                                              | Improved | Cool the recesses and distant air while preserving neutral lit stone.                                                                  |
| 219     | LUTs                                                                                       | Skip     | The shading changes are local and need no extra full-screen lookup.                                                                    |
| 220–221 | Auto-Exposure / Eye Adaptation · EV100 Exposure                                            | Skip     | A sudden cast should not dim every player’s view. Existing hazard and charge dimming is intentional.                                   |
| 222     | Local Exposure                                                                             | Improved | Limit hot contributions at the source. This approximates local exposure without an image pyramid.                                      |
| 223     | Bloom                                                                                      | Improved | Only spell meshes feed a small blurred halo, so paper and paint never bloom. It tints the stone outside the spell under a low ceiling. |
| 224–225 | Lens Flare · Anamorphic Flare                                                              | Skip     | Flares read like a second strike or aiming line.                                                                                       |
| 226–230 | Depth of Field (DoF) · Bokeh · Motion Blur · Per-Object Motion Blur · Chromatic Aberration | Skip     | Blur, ghosting and color fringes obscure enemy windups, contact edges and peripheral players.                                          |
| 231     | Vignette                                                                                   | Skip     | The corners can contain a player or a landing warning.                                                                                 |
| 232–234 | Film Grain · Lens Distortion · Sharpening                                                  | Skip     | The drawing already supplies grain and high contrast. Screen grain, lens warping or sharpening would disturb those lines.              |
| 235–237 | Physical Camera (Aperture, Shutter, ISO) · Cine Camera · Focal Length / Sensor Size        | Keep     | Perspective field of view and the final push-in provide the useful camera controls. Physical optics add no new decision.               |
| 238     | Camera Shake                                                                               | Improved | Respect reduced motion for camera impulses, entry zoom and automatic menu movement.                                                    |
| 239     | White Balance                                                                              | Keep     | Keep the paper neutral so the spell colors stay consistent with the input bar.                                                         |

## Anti-Aliasing & Upscaling

| No.     | Technique                                                                          | Decision | What it means for Splotch                                                                                                |
| ------- | ---------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------ |
| 240–244 | TAA (Temporal Anti-Aliasing) · TSR (Temporal Super Resolution) · DLSS · FSR · XeSS | Skip     | Temporal reconstruction and vendor upscalers need extra inputs or runtime integration and risk ghosting on thin strokes. |
| 245     | MSAA                                                                               | Keep     | The WebGL canvas requests multisampling. Shader derivatives handle subpixel highlights and dots.                         |
| 246–247 | FXAA · SMAA                                                                        | Skip     | An additional full-frame edge pass would soften ink and add bandwidth.                                                   |
| 248–250 | Temporal Reprojection · Jitter · Motion Vectors                                    | Skip     | No temporal resolve consumes these buffers. Jitter alone would move the keylines.                                        |
| 251     | Dynamic Resolution                                                                 | Improved | Keep the pixel steps. At the minimum budget, sustained slow frames can also trim cosmetic detail.                        |
| 252     | Frame Generation                                                                   | Skip     | Generated frames would add delay to fast input and fabricate in-between warnings.                                        |

## Animation & Characters

| No.     | Technique                                       | Decision | What it means for Splotch                                                                                         |
| ------- | ----------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------- |
| 253     | Skeletal Animation                              | Keep     | A skinned puppet provides all the character poses.                                                                |
| 254     | Control Rig                                     | Keep     | Code drives a joint hierarchy at runtime. No external control-rig editor is necessary.                            |
| 255     | IK (Inverse Kinematics)                         | Keep     | Two-link legs solve to ankle targets.                                                                             |
| 256     | Full-Body IK                                    | Skip     | Whole-body solving could move the attack silhouette away from its committed aim.                                  |
| 257     | Foot IK / Foot Placement                        | Keep     | Soles follow the local terrain grade and release during knock-up.                                                 |
| 258     | Motion Matching                                 | Skip     | The gait is procedural. There is no motion library to search.                                                     |
| 259–260 | Animation Blending · Blend Spaces               | Keep     | The rig blends forward, lateral, dash, aim and attack weights in code, covering the useful part of a blend space. |
| 261     | State Machines                                  | Keep     | Pose transitions follow current actor state. A second gameplay state machine would risk divergence.               |
| 262–263 | Root Motion · Motion Warping                    | Skip     | The shared simulation owns displacement, launch and aim. Animation follows it.                                    |
| 264–265 | Procedural Animation · Additive Animation       | Keep     | Breathing, movement, flinch and windup layer over one another.                                                    |
| 266–267 | Ragdoll · Physical Animation                    | Keep     | Knockout tumbling and ground contact already give physical follow-through.                                        |
| 268     | Cloth Simulation                                | Improved | Keep the seam simulation, light the folds, and skip singe math on dry fabric.                                     |
| 269–270 | Hair / Groom · Strand Hair                      | Skip     | The helmets and accessories carry the silhouette. Strand rendering has no subject.                                |
| 271–272 | Facial Animation · Blend Shapes / Morph Targets | Skip     | Faces are bold visor glyphs. Facial deformation would disappear at combat distance.                               |
| 273     | Eye Shading                                     | Keep     | The visor has stylized gleam and selectable eye graphics.                                                         |
| 274     | Skin Shading                                    | Skip     | The cast is armored and masked.                                                                                   |
| 275     | Secondary Motion                                | Improved | Cloth, swaying foliage and ripples respond to movement and local conditions.                                      |
| 276     | Retargeting                                     | Skip     | The game poses its own rigs directly. There is no imported clip set to retarget.                                  |

## VFX & Physics

| No.     | Technique                             | Decision | What it means for Splotch                                                                                                                    |
| ------- | ------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 277     | Particle Systems                      | Improved | The particle batches reuse directions and skip imperceptible glow stamps.                                                                    |
| 278     | GPU Particles                         | Later    | Simulation stays on the CPU and effects draw in instances. Consider GPU simulation only if future particle counts make CPU updates dominant. |
| 279     | Niagara-style VFX                     | Skip     | The typed spell drawing system already supports custom effects without adding another authoring runtime.                                     |
| 280     | Flipbook Textures                     | Skip     | The current procedural plume and flow animation avoids a sequence of sprite frames.                                                          |
| 281     | Soft Particles                        | Keep     | Plume and billboard intersections feather against the terrain. A scene-depth copy would add work.                                            |
| 282     | Fluid Simulation                      | Skip     | A fluid solver could drift away from the authoritative spell outline. Shading supplies local water motion.                                   |
| 283     | Smoke / Fire Simulation               | Improved | Procedural smoke and stepped fire retain their ink plates. Fine dots filter out at a distance.                                               |
| 284–285 | Destruction · Fracture                | Keep     | Damage already produces cracks, craters, fragments and falling barriers.                                                                     |
| 286     | Rigid Body Physics                    | Keep     | Custom shard motion and tumbling cover the required contacts without a general physics engine.                                               |
| 287     | Vehicle Physics                       | Skip     | No vehicles.                                                                                                                                 |
| 288     | Soft Body                             | Skip     | Loose cloth already has a specialized solver. Fighters need firm readable shapes.                                                            |
| 289     | Debris                                | Keep     | Capped, instanced rubble makes destruction visible.                                                                                          |
| 290–291 | Impact Effects · Screen-Space Effects | Improved | Bound ordinary highlights and retain the special contact print for major hits.                                                               |

## Game Feel

| No.     | Technique                     | Decision | What it means for Splotch                                                                                             |
| ------- | ----------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------- |
| 292     | Hit Stop                      | Keep     | A brief captured contact pose gives the visual beat while simulation and input continue.                              |
| 293     | Screen Shake                  | Improved | Honor reduced motion as well as the player’s shake setting.                                                           |
| 294     | Camera Lag / Smoothing        | Keep     | The follow camera smooths movement and pulls back faster than it closes in.                                           |
| 295     | Camera Look-Ahead             | Skip     | Movement and aim can oppose each other. Steering the view toward one fighter’s velocity would pull it off the others. |
| 296     | Coyote Time                   | Skip     | There is no player jump input.                                                                                        |
| 297     | Input Buffering               | Keep     | Existing rules buffer attack taps and dash requests.                                                                  |
| 298     | Animation Canceling           | Keep     | Players can clear a charge. More cancel windows would change combat balance.                                          |
| 299     | Juice                         | Improved | Water ripples, local lighting, shifting leaves and footfalls reinforce contact.                                       |
| 300     | Haptics / Rumble              | Keep     | Hits and heavy casts already trigger controller feedback.                                                             |
| 301     | Responsive Controls           | Keep     | Input remains independent of animation and visual hit holds.                                                          |
| 302     | Easing Curves                 | Keep     | Poses, camera distance and body responses already use time-based easing.                                              |
| 303     | Squash & Stretch              | Keep     | The rig compresses its stance, and pods swell before opening. Preserve the hard shape of helmets and weapons.         |
| 304–305 | Anticipation · Follow-Through | Keep     | Windups, visible attack arcs, recoil and cloth motion already communicate timing.                                     |

## Audio

| No.     | Technique                              | Decision | What it means for Splotch                                                                                                              |
| ------- | -------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 306     | Spatial Audio                          | Improved | Reuse fixed stereo panners for effects. Local shared-screen steps also pan by position.                                                |
| 307     | HRTF                                   | Skip     | One headphone listener cannot represent several couch players.                                                                         |
| 308–309 | Occlusion / Obstruction · Reverb Zones | Skip     | Cover changes during play. Muffling critical attack sounds would weaken warning cues.                                                  |
| 310     | Convolution Reverb                     | Keep     | The band already uses a short stereo convolution room.                                                                                 |
| 311     | Ambisonics                             | Skip     | The fixed shared view has no rotating listener or surround recording.                                                                  |
| 312     | Procedural Audio                       | Improved | Synthesize stone, splash and leaf contacts on the existing Web Audio buses.                                                            |
| 313     | Adaptive Music                         | Keep     | The score already follows player activity, danger and match progress.                                                                  |
| 314     | Dynamic Mixing                         | Improved | Briefly lower the score for armor breaks, local knockouts and specific boss cues. Retain volume preferences.                           |
| 315     | Footstep Surface Detection             | Improved | Use traveled distance and live spell footprints. Dried paint sounds like stone.                                                        |
| 316     | Doppler Effect                         | Skip     | Pitch sweeps would distort the notes that identify spells.                                                                             |
| 317     | Ambient Soundscapes                    | Later    | A quiet ambient bed could distinguish future courts. Check it against the score and warnings before layering another continuous sound. |

## World Building

| No.     | Technique                                          | Decision | What it means for Splotch                                                                                            |
| ------- | -------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------- |
| 318–319 | World Partition / Streaming · Open World Streaming | Skip     | A match occupies one small arena and has no long-distance traversal.                                                 |
| 320     | Procedural Content Generation (PCG)                | Keep     | Seeds already control arena layout, distant scenery and encounter composition.                                       |
| 321–322 | Data Layers · Level Instances                      | Skip     | The current match assembles a single court out of modular parts. Extra scene-management layers bring little benefit. |
| 323     | Landscape Sculpting                                | Keep     | Impacts sculpt the playing surface through the existing terrain rules.                                               |
| 324–325 | Spline Tools · Road Generation                     | Skip     | There are no player roads or paths to author here.                                                                   |
| 326     | Set Dressing                                       | Keep     | Gears, locks, masonry and emblems establish the setting without crowding the center.                                 |
| 327     | Environmental Storytelling                         | Improved | Persistent damage and pigment now affect nearby light and reflections.                                               |
| 328–329 | Composition · Leading Lines                        | Keep     | Court arrows, lanes and the shared framing guide attention toward the fight.                                         |
| 330     | Value Hierarchy                                    | Improved | Cool shadows, subdued atmospheric light and bounded highlights leave room for warnings.                              |
| 331     | Color Scripting                                    | Keep     | Element colors and deliberate dimming already distinguish charges, hazards and spent marks.                          |
| 332     | Silhouette Readability                             | Improved | Preserve enemy outlines and moving cloth while reducing overdraw and glare.                                          |
| 333     | Scale Reference                                    | Keep     | Paving, barriers and consistent player proportions convey reach.                                                     |
| 334     | Clutter / Props                                    | Skip     | Adding loose scenery to the lanes would make actual cover harder to identify.                                        |

## Performance

| No.     | Technique                       | Decision | What it means for Splotch                                                                                                        |
| ------- | ------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 335     | Frame Budget                    | Improved | Respond to repeated slow frames at the pixel floor without changing Ultra or Low.                                                |
| 336     | GPU Profiling                   | Improved | The new browser benchmark reports draw calls, triangles, CPU submission, WebGL timer queries when available and frame intervals. |
| 337     | Draw Call Batching              | Improved | Keep instanced VFX and consolidate both faces of a cloth contour into one draw.                                                  |
| 338     | Async Compute                   | Skip     | No separate compute queue on the current renderer.                                                                               |
| 339–340 | Shader Caching · PSO Precaching | Keep     | Three.js reuses programs. Sliced shader compilation and rehearsal draws warm driver pipelines before play.                       |
| 341     | Variable Rate Shading           | Skip     | The WebGL path controls workload through resolution and effect detail.                                                           |
| 342     | Overdraw Reduction              | Improved | Cull whole puppets in two views, combine cloth passes and reduce secondary work when needed.                                     |
| 343     | Memory Streaming                | Keep     | The menu, roster and band load in stages. The remaining match assets fit in memory.                                              |
| 344     | Bindless Rendering              | Skip     | The small material set uses ordinary WebGL bindings.                                                                             |
| 345     | Render Graph                    | Skip     | A sun pass, optional mirror, main draw and occasional captured impact are simple to order explicitly.                            |
