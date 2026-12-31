# Art direction

**An ink illustration lit by real magic.** Keep the drawing unmistakable and aim for photorealistic light, water and electricity. Fire belongs to the drawing. The reference is the contrast in Minecraft with high-end shaders, where sunlight, reflections and atmosphere give a deliberately stylized world a startling physical presence.

These captures come from the game. The lighting and material goals below describe where we want to take it.

## The drawing

![A yellow-helmeted fighter in a pink jacket beside the inked Splotch title](images/menu.jpg)

The visor, large gloves and boots give the fighter a silhouette that survives the pull back to a shared camera. Let pose and cloth carry the movement. Keep knockouts playful. In menus, echo the heavy contours with bold condensed type, angled panels and a clear splash of color for the current choice.

![An inked court with a small splash of paint across the central emblem](images/crossing.jpg)

Use warm, pale stone, dark edges, broken pen strokes, halftones and hatched shadows in indigo ink. The sky under the court belongs to the page too: flat banks of cloud, always darker than the stone. Leave room for paint. A landmark or a change in elevation should read from its shape before it needs color.

Type and panels move like the ink they’re printed in. A slab falls onto the page, flattens and springs back, then whips away when it’s done. Something always answers a press or a blow, in the direction it came from. Keep every move short enough to finish before the next decision, never fade where something could land, and let the page hold still between moves. The current choice is the exception: its outline is redrawn a few times a second, like a held drawing in a film. The [shared moves](../src/motion.ts) keep one timing across menus and fights, and people who ask for reduced motion get none of it.

[Health and mana](../src/inkBar.ts) are ink in a tube. A blow knocks a piece off, a cast draws some back and healing pours in. The front of the ink always rests on the true value, so a loss shows at once and only what has already gone is in the air. Keep it still when nothing has changed.

## The light

![A fighter charges Meteor beside a jagged pool of inked fire on a painted court](images/charged.jpg)

Keep the elemental hues recognizable. Water starts cyan, Fire hot pink, Spark yellow and Growth green. Let intensity, reflection and distance change how they appear. The clearest sign of a convincing effect is what happens to the surfaces around it.

- **Water** is the exception to the drawing. It is lit, bent and moved like the real thing, with no key line and no flat plates. Pools carry waves from whatever touches them, refract the ink lines below, gather light on the stone and reflect the tower. A wave or a jet is the same water in the air. Its edge must still show exactly where the pool ends.
- **Clouds** are the second exception. Around the High Court they are [volumes](../src/cloudscape.ts) that a low sun shines through, gold at their thin edges and violet inside. The palace standing in them stays drawn, and the contrast is the point. They stop at the edge of the court and stay low on the near side, so nothing hides a fighter. No stone may run deep below the court there, because dark walls show through the soft edge.
- **Electricity** branches in sharp, brilliant pulses. A wet floor catches the flash and nearby relief throws a momentary shadow.
- **Fire** is printed in a few flat colors, from crimson to a pale core, with halftone between them and a broken ink edge. Its motion and the light it throws stay real. Light flickers across a fighter’s coat and falls away across the stone.
- **Growth** pushes up through the paving. Leaves catch light along thin edges and cast small moving shadows.

Each floor stands in [its own light](../src/stageLight.ts). The sun has a place in the sky and a color, the shadows have an ink, and something hangs over the court: the bars of a sluice, a glass roof with leaves, tall windows, storm cloud. Its shade is a flat wash with a dotted edge. Hatching belongs to solid things, so a fighter can always tell cover from a passing cloud. Keep the lit stone close to white and the shade light enough that a warning reads the same in both.

Every element leaves its own outline on the ground. Water pools in soft lobes, Fire throws out tongues and Growth opens like leaves. Avoid a plain circle. Wherever a spell lands, the line a player sees is the line that counts.

A camera’s own marks belong to the moments when nobody is playing: a boss coming in or going down, and a knockout. There a shot may have a [lens](../src/optics.ts), a lean and something in focus. What is out of focus breaks into flat six-sided plates, and a body in motion keeps a clean edge in front and drags the rest behind it. Speed lines and numbers lie on top and stay sharp. A fight in progress is sharp everywhere.

When the energy fades, let the illustration take over again. The world had colors of its own before they were washed away, and a fight brings them back wherever it lands. Splatter arrives in the color of the spell, then dries away within seconds and leaves the planned colors of that place. What stays on the ground is one picture, whoever fought there and with whatever. Keep [its tones](../src/worldColor.ts) paler and duller than any spell, so full color on the ground means something is live. Don’t draw rings or red shapes into the floor, because those are warnings. Scorched stone is printed like the flame above it, in flat charcoal with a screen of dots at the rim.

Weather [settles](../src/settle.ts) on whatever stands, and builds up while a team stays. Snow lies in mounds on cover and hangs from its edges, moss climbs from the ground, soot and dust lie on top, and rain runs down in streaks. It is laid on in two flat plates with an ink line, like everything else. Spells and blows knock it off, and a prop keeps most of its own color, because that says what is inside. Cover [wears](../src/wear.ts) as it is struck: the paint chips off its edges first, so a player can see which piece is about to go.

Metal is drawn as metal, a few flat plates with the black line of a horizon through them. What it mirrors slides as a blade swings, and a spell close by throws a glint of its own color off it. Slimes, leaves and capes let the light of a spell through. The sun never shows the grain of the stone. Only a spell [rakes across it](../src/relief.ts), which is one more way that light looks real on a drawn floor.

The place answers small things too. Boots leave prints, a blast bends the plants and lifts a coat, and broken stone rolls out a little grit. Prints only darken the stone and sit under every spell and warning. Keep all of it quieter than anything a player has to react to.

## What makes a creature?

Bosses and enemies are cut from the same paper as the fighters.

- **An ink line goes round every piece**, not only round the outside.
- **The face is black glass with one lit shape in it**, and the shape changes with what the creature is doing. No cartoon eyeballs, brows or rows of teeth.
- **Cuts are big and flat with a rolled edge**, ten sides at most. Nothing is smooth.
- **Black, white, one loud color and one glow.** The glow belongs to the face and to the place to hit. Red stays with warnings.
- **It is dressed for its job**, and something on it hangs loose and arrives late.
- **Threat comes from size, lean, stillness and a slow wind-up.** Joints bend, feet stay where they were put, and the wind-up opens the silhouette before the blow closes it.
- **The shape shows how to beat it.** Kingpin has almost no foot to stand on. Bellows lights another bolt with every hit until it bursts.

Cut one with [Sculpt](../src/sculpt.ts), move it with [Creature](../src/creatures/creature.ts), and look at it on plain paper with `tools/creatures/shoot.mjs` before it goes on a court.

## What can a player see?

Enemies come first. A bright contour holds a dark body apart from scorched ground and flames. Warnings about an enemy stay vivid while a player’s own marks step back. A warning is inked on the stone: it draws itself in, swells as the blow nears, flashes if it lands and flakes away. It bends over broken ground and stops where the floor does. Splatter records the hit in front of you, then dries. The color it brings back stays until the party leaves the floor.

![Four players sharing a court beneath overlapping fire and growth effects](images/crossfire.jpg)

In this frame the brightest flare nearly washes out the paving beside P2. That’s a useful place to judge the glow at match speed. Can the player still pick out a landing ring?

**Bloom** spreads light around a bright source. Use it to sell intensity. It tints the stone outside a spell and leaves the spell’s own lines alone. Only magic casts it, never paint, paper or a warning. If an ordinary cast accidentally whites out the next decision, pull the glow back.

**Smoke can be tactical cover.** A fighter should be able to disappear into a dense cloud and leave an opponent guessing which way they went. Make the cloud’s boundary and dispersal legible. For intentional concealment, consider what nameplates and targeting reveal, and preserve the cover across graphics settings.

A deliberate flash that blinds players would be a separate combat effect with a cue and a clear recovery. That’s a possible spell idea. Ordinary bloom shouldn’t decide who loses sight of the fight.
