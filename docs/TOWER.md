# The tower and its story

A Horde run climbs seven stages. Each stage is five waves in one place: four waves of the creatures that live there, then the one that keeps it. The top floor is the exception. There every wave is a new page. This page holds the story we tell ourselves so every stage, creature and boss agrees with it. **The game never states it.** Players get places, shapes and behavior. If a line of dialogue has to explain the plot, change the stage instead.

## What is going on

The tower is a printing press, and the town at its feet is what it prints. Someone at the top, the Maker, has never been happy with a page. When a printing disappoints, the press stops, the floodgate opens and the whole town is washed off. The ink runs down, is pumped back up and becomes the next one.

The fighters are ink that didn't wash off. They still have their colors in a town that is drawn in black and white. They climb because the press has started again.

The rooms of the tower are set like type. Each time the press starts, the Maker pulls them all, locks up a new order in the frame and leaves some in the case. So no two climbs pass through the same rooms in the same order, and whoever keeps a room has no idea what is above or below it. Two things hold. The bottom of the frame takes a room the washing-off runs into. The top is always the press bed.

Nobody they meet on the way is a villain. Each boss does a job in the tower, or is hiding something from it. The only one that wants the page blank is the last. It is not cruel, only never satisfied, and it has never had any color of its own. For most of the climb all anyone sees of it is its hands.

## The stages

| Group  | Stage               | What the place is                                                             | Who lives there                              | Boss      |
| ------ | ------------------- | ----------------------------------------------------------------------------- | -------------------------------------------- | --------- |
| foot   | **Floodgate**       | Where washed-off pages collect                                                | Smudge, Pouncer, Blot                        | Monolith  |
| foot   | **Spillway**        | The pump hall. Black ink is drawn up through the pipes                        | Pouncer, Arcwing, Drip                       | Undertow  |
| low    | **Drowned Quarter** | A street that was washed off with its lamps still lit, and never drained      | Smudge, Drip, Arcwing, Binder, Spit, Pouncer | Bellows   |
| low    | **Color Kitchen**   | Where the colors are mixed, for a press that only prints in black and white   | The four slimes, Smudge, Blot                | Dollop    |
| middle | **Glasshouse**      | A garden grown around one house saved from an earlier printing                | Sower, Binder, Arcwing, Smudge               | Thicket   |
| middle | **Skittle Alley**   | Where the press crew played between printings, until they were washed off too | Smudge, Drip, Blot, Binder, Pouncer          | Kingpin   |
| middle | **High Court**      | A palace in the clouds where every finished town is weighed                   | Arcwing, Pouncer, Spit, Wick, Shellac        | Verdict   |
| middle | **Counting House**  | Where ink is counted out to the presses, one drop at a time                   | Magpie, Smudge, Blot, Pouncer, Drip, Shellac | Penny     |
| high   | **Type Foundry**    | Where the letters that print the town are cast and melted down                | Spit, Wick, Shellac, Blot, Pouncer           | Hellbox   |
| high   | **Bindery**         | Where finished pages are folded and sewn into a book that never gets finished | Smudge, Pouncer, Spit, Arcwing, Binder       | Gutter    |
| high   | **Choir Loft**      | The room every sound in the town was put away in                              | Arcwing, Pouncer, Spit, Binder, Shellac      | Hush      |
| high   | **Lamp House**      | A shut room where lamps burn day and night. Soot is what black ink is made of | Smudge, Moth, Wick, Pouncer, Blot, Spit      | Lampblack |
| crown  | **Crown Press**     | The press bed at the top. The court is the page being printed                 | Misprint, with the hardest of the climb      | Maker     |

A run is seven of these, and it gets harder as it climbs because the stages are grouped by how much they ask of a party. Floors one and two come from the _foot_ and _low_ groups, and only a _foot_ stage can open a run. Floors three and four come from _middle_, five and six from _high_, and the Crown Press is always last. [`climb`](../src/systems/tower.ts) deals them from the run's seed, so everyone in a room gets the same tower. A run also varies through its courts, its packs and what the team brings. Each stage keeps its proportions and its way of setting cover, and rolls the rest: [courts.ts](../src/systems/courts.ts) has an entry for each.

**Numbers belong to the floor, not the stage.** A group says where a stage goes. It never scales it. The size of a wave and the health and damage of everything in it come from the wave number, and a boss on the first two floors has less health than it would higher up. The bot runs in `tools/horde.mjs` report each stage low and high in the tower, so one that is out of line shows. Horde is meant to be hard to finish. The aim is that the bots clear about one Normal run in four and one Hard run in ten, with few losses before floor five. Run them alone too, with `--roles mage`: nobody can call a lone fighter back, so `REVIVE.alone` softens every hit, and one bot should still clear about one Normal run in six. About half of the Normal runs that reach the top floor should clear it, and most of the rest should fall to the Maker and not to a page before it.

**The story has to work in any order.** Never have a line, a sign or a creature refer to the stage before or after it, or to a floor number. Each room tells its own part, and the parts that build up are tied to the climb itself: the shadow of the hand, the press getting louder, the hands at the top.

### Adding a stage

1. Give it a name and a row in `STANDS` in [tower.ts](../src/systems/tower.ts). That alone puts it in the draw. The type checker then lists the tables that need an entry.
2. Pick its group by what it asks. A boss with one simple question goes low. One that asks for several things at once, or a stage that takes something away, goes high. `foot` is for a low stage with a gentle first wave, and it also needs a print for the opening spread in [chapterArt.ts](../src/chapterArt.ts).
3. Give its boss, and any props it raises, the health they should have from floor three up. Never scale by stage.
4. Build the place itself. [Dressing a stage](DRESSING.md) goes from the light to the last cobble.
5. Try it with `?boss=<kind>` in the dev lab, which moves to a run that has it, then run the bots.

## The top floor

The Maker knows four ways to get ink off a page. On the top floor it tries them in turn, one to a wave, and then it tries the rest of what it has. Between waves a bare hand takes the page by its edge and turns it over under everyone's feet. No lift, no cards, no loading screen.

| Wave | Page            | What the Maker tries | What it asks of the team                                                                          |
| ---- | --------------- | -------------------- | ------------------------------------------------------------------------------------------------- |
| 31   | **Crown Press** | Press it flat        | A plate comes down over the whole page. Stand where its holes are                                 |
| 32   | **Loose Leaf**  | Tip it off           | The page stands on its edge. Fight up and down its ledges, seen from the side, and don't fall off |
| 33   | **High Water**  | Wash it off          | The sea comes over the rooftops. Get behind a house, while there are any                          |
| 34   | **Clean Sheet** | Rub it out           | The page is blank and so are you, unless you stand in ink. An eraser takes the ink away           |
| 35   | **Final Proof** | Everything           | The Maker                                                                                         |

The Maker is no more careful of its own creatures than of the team, so a plate or a wave can be used against them. The rules are in [crown.ts](../src/systems/crown.ts). Each threat is a hazard whose whole path follows from its row, so a client draws exactly the ground that will be struck.

**A page on its edge is still the ground.** A fight there happens on the same x and z as any other. Down is +z, ledges are cover, and the camera looks straight at the page from above it. So every spell, warning and monster works without knowing. See [upright.ts](../src/systems/upright.ts). A client predicts it with the same code.

These pages are not in the draw. `CROWN` in [tower.ts](../src/systems/tower.ts) lists them in order.

## The weather

Each place does one thing to a spell, usually to one element, and looks like it does before anyone casts. It acts after a spell lands and never changes what two elements make. Friend, foe and boss meet the same weather, except that in Horde only ordinary monsters lose their feet on the waxed lane or in deep water. The table is about Horde. Between rivals a few of these work differently, because a fighter has no mark to keep and is never helpless for long. See `DUEL` in [climate.ts](../src/systems/climate.ts).

| Stage           | What it looks like                                | What it does                                                                                                                |
| --------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Floodgate       | Standing water, drips                             | Water pools spread wide and stay. Ground fire gutters out                                                                   |
| Spillway        | Rime in the joints, snow                          | Water sets as slippery ice and freezes a dry monster. It is still wet                                                       |
| Glasshouse      | Moss, drifting seed                               | Growth creeps outward and drags at whoever it was not planted for                                                           |
| Skittle Alley   | Long waxed boards                                 | A shoved monster slides and bowls over whatever monster it hits                                                             |
| Drowned Quarter | Light through deep water, fish overhead, bubbles  | A monster knocked off its feet floats up and sinks slowly, helpless until it lands                                          |
| Type Foundry    | Hot joints, soot, rising cinder                   | Ground fire keeps burning. Water boils off into mist                                                                        |
| Bindery         | Thread across two long folds                      | The floor comes apart in four pages that slide and close again. What falls between them is gone                             |
| Choir Loft      | Still dust, shaken into figures                   | A big blast echoes once, smaller, a beat later. Hush swallows echoes until its parts come back                              |
| High Court      | Cloud blowing over the stone                      | Wind carries water, fire, steam and storms across the court. Growth has roots and stays                                     |
| Counting House  | Dry ledger paper, gold dust                       | Mana barely comes back. Every hit knocks out coins, and a coin is mana                                                      |
| Color Kitchen   | Spilled paint that never set                      | An element's mark stays on a monster until something reacts with it                                                         |
| Lamp House      | No daylight, soot in the air, five standing lamps | Creatures take more where light falls. Fire and Spark light a lamp, Water puts it out, and each burns down in half a minute |
| Crown Press     | Dark wet stone, driving rain                      | The sky answers each Spark with a second bolt on the same spot                                                              |

## The bosses

Each boss moves, threatens and opens in a way no other does.

**Monolith: the swarm.** A beetle grown fat on discarded pages. It floods the court with roaches and rakes the lanes behind them. _Question: where do you stand, and when do you spend Steam?_ Story: this is what happens to a town nobody keeps.

**Undertow: the chase.** A serpent of drained ink trying to swim back down to the town. The body is the wall and the hazard, its plates turn every hit, and only the glowing tail is soft. Each lost tail makes it shorter and faster. It dives and comes up under someone. When there is no tail left the head beaches. _Question: can you get behind it?_ Drawn from Moldorm in Zelda and the segmented worms of Terraria.

**Thicket: the garden.** It never leaves its spot, because it is wrapped around the house. Long vines sweep the court like clock hands while pods ripen between them. Burn the crop and the vines drop and it goes limp. _Question: can you garden while you dodge?_ Drawn from Cuphead's rooted flower.

**Kingpin: the alley.** The crew that ran the press bowled here with their ink balls, the round leather pads that type is inked with. Nobody has come up for a game since they were washed off. The biggest pin still sets the rack, still takes its turn, and will not let anyone leave before the game is over. Spells glance off it and its pins but shove the ink balls. Clear the pins, roll a ball into it and it falls flat. It bowls back. _Question: what can you knock into what?_ Drawn from pool, bowling and the volleys of Ganon in Zelda.

**Bellows: the held breath.** When the street went under, a pufferfish swallowed the last of its air, and has held it ever since for whoever comes back. Everyone who hits it makes it hold on harder. Each hit fills it, and it does more with its body the bigger it is: small, it bristles and looses its quills in straight lines, and past half full it rises and drops on somebody. It gulps for more, which drags everyone in front of it towards its mouth and leaves its mouth open to a spell. Full, it bursts, tears round the court on its own breath and bowls over its own escorts, then lies flat. _Question: how big do you dare let it get, and where will you be when it goes?_ Drawn from the way King Dedede and Kirby inhale, and from every balloon ever let go in a room.

**Hellbox: the furnace.** In a print shop, the hellbox is the bin where broken type waits to be melted. This one got up and walked. It is an iron crate on legs of stacked type, heaped with letters. It leaps, stamps down on a marked spot, and each landing drives a wave of type out through the floor. Hits glance off cold metal. Heat it with Fire until it glows, then shock it with Water and it cracks. _Question: who heats it, who quenches it, and can you keep your footing meanwhile?_ Story: every name in every washed-off town has been through it.

**Gutter: the fold.** The gutter is the fold down the middle of a book, where words get lost. This one is all the pages the Bindery sewed in and never read again, and it has pulled its own mouth shut with the thread. It climbs up through the floor, takes hold of all four pages and drags them apart and past each other with everyone on them. Its hide is thick while it holds on, but heavy hits tear its hands loose. When the last one goes, the pages slam shut on it. Leave it alone and it lets go in its own time, and the floor is whole while it rests underneath. _Question: which page are you on, and is it close enough?_ Drawn from the rafts and platforms that come and go in Mario's castles and Smash's stages. Story: it only wants to hold the book together.

**Hush: the silence.** It led the choir. Before each washing-off it climbed down to the town and carried every sound up here so that none would be lost. It never gave them back, because a page that makes no noise is one the Maker doesn't look at. It writes a bar of music across the floor, gives you time to read it, then plays it, and each note lands where it was written. Between bars three stolen notes hang in the air, and each answers only to its own color. Ring all three and the chord breaks the silence, which is the only time Hush can really be hurt. _Question: can you read the bar, and who has which note?_ Drawn from the duel of musical notes in Doctor Strange in the Multiverse of Madness. The tune is ours.

The music is the health bar. Every quarter Hush loses gives one part back: bass, drums, chords and, when it falls, the melody it had been attacking with all along. The parts come back on Ink Rush's groove, so it's the game's own band returning. The scale brightens each time by raising one note a semitone, from a scale with a flat fourth and fifth to plain F minor, the key of the rest of the score. The elements sound F, A flat and C, all in that home chord. C is out of tune with the room until the third part comes back. The place loses its color with its sound and gets both back together. Nothing in the fight has to be heard: every note is drawn before it lands.

**Lampblack: the dark.** Lampblack is soot scraped off the glass of an oil lamp, and it is what printers made black ink from. This one keeps the lamps, and is a candle that has kept itself out for years: a snuffer pulled down over its own wick, and an empty lantern where a heart would be. It wants them out. In the dark a hit passes through it, and it is only solid where light falls. It lunges out of the shadows, then goes to a burning lamp and holds a snuffer over the flame. That is the moment: feed the lamp Fire or Spark and it flares, and the keeper is caught in its own light. At half health it swallows every flame in the room. Whoever hides behind cover loses the lamps, then the cover. _Question: which light do you keep, and do you stand by it when it comes?_ Drawn from the lantern rooms of Zelda and the light fights of Alan Wake. Story: somebody has to make the black, and nobody asked what it does to them.

**Verdict: the scales.** Before a town is kept or washed off, somebody has to weigh it. Verdict puts each one in a pan with a blank page in the other, and in all its years the blank page has never lost. Its arms are the beam, its sword hangs down its robe like the needle of a balance, and it wears a blindfold so that it never has to see what it is weighing. The court hangs from the same beam, so a weight in one pan tips the whole floor and everyone slides toward it. Every hit on the other pan counts as a weight there. Level the beam and the judge has to look, which is the only time it can really be hurt. Hit too often and it tips the other way. Leave it uneven and the low half of the court is struck off. _Question: how much is enough, and who stops hitting?_ Drawn from Themis and the scales of Zeus, and from the tipping floors of platform games.

**Penny: the bank.** A china pig the size of a cart. Hits knock coins out of the slot in its back, and on this stage coins are the only mana worth having. It wants them back. It runs through them, breathes them in and sneezes them out red-hot. Those burn where they land, then cool and are yours. Bait its charge into a safe, or set off a reaction while it is breathing in, and it rolls onto its side, slot toward you, and pours. Let it eat its fill and it leaps instead, and shakes everything out hot. _Question: do you spend what you have on it now, or go and pick up what it dropped?_ Drawn from the thieves and hoarders of treasure games, and from Mario's coin blocks. Story: it was broken once and somebody mended it with gold and painted a flower over the join. Somebody small was saving up in it, for a color of their own. They were washed off with the rest, and it is still saving.

**Dollop: the leftovers.** Every color was mixed for the town, and the Maker used none of them. They were left in the vat so long that they stuck together, and one day they got out. It is huge, soft and very slow, and gets about in single heavy bounces that crush what they land on. Its next few colors show through its skin before it spits them out. Each of those slimes takes nothing from its own color and a lot from the one that beats it. They are also pieces of its body: letting them go costs it health and size, and landing on one takes it back. It lies flat for a moment after spitting, the only time a hit lands on it in full. _Question: which color first, and can you finish them before it lands on them?_ Drawn from King Slime in Terraria. Story: it is what the town would look like if anyone had used the paint.

**Maker: the page.** A printer at a bench, in an apron and an eyeshade, with a loupe screwed in over one eye. It is too big for the court and stands off the page. Four hands reach over the edge, each gloved in one element. They slam down on a marked spot or drag across a whole row. Either leaves a hand flat on the page for a moment, and the element that beats its glove pins it there. Pin enough of them and the Maker leans in to look, which is when it can be hurt. _Question: which hand is that, and who has its answer?_ Drawn from Bongo Bongo in Ocarina of Time and Master Hand in Smash.

Every time it has been hurt enough it lets go, and has another idea. It plays in four acts:

1. **By hand**, with a plate now and then.
2. **On edge.** The page is stood up and the hands come down through the ledges.
3. **Blank.** The page is wiped, and the only ink on it is what the team and the hands leave.
4. **In person.** It slips out of its gloves and walks onto the page in its boots. The bosses it drove off earlier in this run come back and sit on its hands. It has no color at all. Each element it is hit with fills one part of it, and it takes only so much of each, so a team that has leaned on one element all night has to stop.

When it holds all four it looks at its own hands, and lets the whole town go. Everything it ever washed off comes back in color, morning comes, and the bosses jump for joy. Nobody says a word about it.

The start of each act picks up whoever is down and gives everyone some health back, so a long fight does not only wear a team out.

## New creatures

- **Drip** (Spillway). A fat bead of ink that splits into two Smudges when it bursts. A reaction boils it away whole. It asks: with what do you finish it?
- **Magpie** (Counting House). It would rather steal than fight. It carries off loose coins and keeps its distance while it holds any. Felled, it gives back everything it took and more. It asks: do you chase your mana, or make more?
- **Misprint** (Crown Press). A colorless copy of a fighter on the team, throwing back whatever color its target last loaded. It is the last printing's attempt at you.

## What a player can notice

Hints are for the second or third run. None of them stops play.

- The rooms come in a different order every time, as if somebody had reset the page. The press is always at the top.
- A huge hand's shadow passes over the court each time a boss falls on the first six floors. On the last floor the hands arrive.
- The press comes down once, somewhere above, as each stage begins. It is a little louder every floor. Only the Choir Loft shuts it out. The last floor is the press.
- The Glasshouse is the only stage with a home in it, and its boss is the only one that never comes to meet you.
- The music sounds farther off with every wave in the Choir Loft. The melody goes first, then the chords, then the drums, and the bass stops when Hush arrives. The tune it attacks with is the one that plays when it is gone.
- Penny has a mend down one side and a flower painted on the other. Somebody tied a pawn ticket to its ear and never came back. When it breaks, one coin is still rolling.
- Misprints wear the team's own heads and outfits without their color.
- The Maker's own hands are bare. The gloves are for handling ink, and it has never touched any.
- The bosses that hold its hands at the end are the ones this team beat, in the order it met them.
- The four parts of the Maker that take color are the four gloves it used to wear.
