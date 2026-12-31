# Dressing a stage

A stage has a few seconds to say where you are and then has to get out of the way of a fight. This is how to put one together, what to check it with, and what the tools in the [dev lab](../CONTRIBUTING.md#dev-lab) are for. The look itself is in the [art direction](ART_DIRECTION.md) and the story is in [The tower](TOWER.md).

## Say one thing

Write the place down in one sentence before cutting anything, the way the table in [The tower](TOWER.md#the-stages) does: a street that was washed off with its lamps still lit. Everything on the stage should be there because of that sentence. If you can't say which word a part comes from, leave it out.

**Show what happened, not what it means.** Boats lie keel up where the water let go of them. One tuning fork is still in its rack and one place in the ball rack is always empty. Somebody worked here, and then they stopped. A player should be able to tell what the room was for, who used it and what went wrong, without a word of it being written down.

- **From the lift** they see the biggest shapes and one color. That has to be enough to know the stage again.
- **In the fight** they see what they can use. Cover looks like something from the place, but its outline is always the shape that stops a shot.
- **The second time round** they see the small things: a stopped counting frame, a missing cobble. Put those beyond the rim or flat on the floor, where nothing is asked of anyone.

A thing told once is a detail. The same thing told three times at different sizes is a place: a pipe for cover, mains round the hall, a pipe in the seal.

## Build it from the outside in

1. **Light.** Open **Light panel** in the lab and set the sun, the haze and the ink of the shade. Start from **Three-point**: a key over one shoulder of the camera, a cool fill, and a rim behind that draws an edge round a body. The panel says when the sun is too low for level stone or the key too strong for a spell to win. Copy the row into [stageLight.ts](../src/stageLight.ts).
2. **Big shapes** beyond the rim, in [surroundings.ts](../src/surroundings.ts). Mass goes from the rim down into the depths, because the camera looks down. Print the kit with `node tools/sheet.mjs kit kit.png` first. Most of what a stage needs is a part you already have at another size, angle or color.
3. **Things in a line.** A main, a railing or a chain follows a few points through [curve.ts](../src/curve.ts). [dressing.ts](../src/dressing.ts) cuts a whole stage's worth as one part, so it costs one draw. A street over the court finds its own way from gate to gate. Name the two gates in [roads.ts](../src/roads.ts).
4. **The court.** Its size, its cover and what its props hold are a row in [courts.ts](../src/systems/courts.ts). Keep the axes open for the gates and the middle open for the fight.
5. **Ready-made corners.** A `unit` is a few stones, how high each stands and the cover on them, saved as one thing in [units.ts](../src/systems/units.ts). Shape a hill with **Raise under me**, stand on it, and **Copy the hill as a unit**. A court asks for units by name and the builder finds them room.
6. **What changes.** A `layer` is a named set of cover that stands for some waves of the floor, or for one half of its boss's fight. Use one to show time passing. The tide in the Drowned Quarter takes two boats back and lets go of two others after the second wave.

## Rules that keep a fight fair

- A court comes from its seed, on the server and on every client by itself. Never draw a number from the court's generator for a stage that didn't ask for the feature, or every court of every stage changes. After changing what a court is laid from, raise `ROOM_PROTOCOL`.
- Ground stands at most `STEPS` steps high, so that a level shot still clears it. Hills are gentle, so [pen strokes](../src/hachure.ts) run down their sides the way a map draws them.
- Every set of cover is part of the layout from the start, so all of them have a lane round them. A set that isn't wanted is put away. A piece comes up only once nobody is standing there, and one that somebody broke stays broken.
- Nothing red and no rings on the floor, whatever the story says. Those are warnings.
- A thing that people might try to stand behind has to stop a shot. If it can't, put it beyond the rim.

## Look at it without the color

| Question                                        | Tool                                                                                                                                                             |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Do the fighters stand out by value alone?       | **View → Gray** and **Three values**. Floor light, cover dark, bodies with both. **Who stands out** measures each body against the stone right behind it         |
| Can you tell who is who from the shape?         | **View → Bodies**. Every creature flat black. **Every solid** does the same to cover, so you can see where one hides the other                                   |
| Where does the picture lead?                    | **View → Thirds, HUD and lines**. The way to each gate, where each long piece of cover points, and how much the HUD covers                                       |
| How big is that?                                | **Two metre figure → Set down**, beside you or at the nearest piece                                                                                              |
| Does it look like itself, and not the last one? | `node tools/sheet.mjs stages tower.png` prints every stage in the order a run meets it, over the colors it is lit with. Add `--view gray` or `--view bodies` too |

Then play it. Nobody ever looked at a stage standing still.
