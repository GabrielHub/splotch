// Indices are shared by saved profiles, couch seats and room packets.
export const AVATARS = ['Pulse', 'Rook', 'Jinx', 'Reef', 'Skip', 'Stag', 'Pip', 'Beat']
export const GEAR = [
  'Jacket',
  'Wrap',
  'Flight suit',
  'Varsity',
  'Overalls',
  'Parka',
  'Dojo',
  'Racer',
  'Knight',
]
export const ACCESSORIES = ['None', 'Scarf', 'Bolt cape', 'Split cape']
const eyes = [
  { name: 'Grin', xp: 0 },
  { name: 'Rush', xp: 0 },
  { name: 'Lovestruck', xp: 50 },
  { name: 'Knockout', xp: 375 },
  { name: 'Bolt', xp: 0 },
  { name: 'Joy', xp: 0 },
  { name: 'Glimmer', xp: 0 },
  { name: 'Ovals', xp: 0 },
  { name: 'Levels', xp: 0 },
]
export const FACES = eyes.map((eye) => eye.name)
export const faceCosts = eyes.map((eye) => eye.xp)
export const SKINS = [
  { name: 'High Voltage', primary: 0xffe400, secondary: 0xf21a72 },
  { name: 'Afterglow', primary: 0x21ebfc, secondary: 0x9431e5 },
  { name: 'Citrus', primary: 0xccff32, secondary: 0xff6810 },
  { name: 'Wildfire', primary: 0xff3344, secondary: 0xffefdf },
  { name: 'Daydream', primary: 0xba77ff, secondary: 0x23febb },
  { name: 'Eclipse', primary: 0x34303f, secondary: 0xffc300 },
]
// How a weapon sits in the hand: swung, aimed level, planted upright or
// carried in an open palm.
export type Hold = 'blade' | 'level' | 'pole' | 'open'
// Each class swaps between its own weapons. They all fight the same way.
export const WEAPONS: Record<'mage' | 'ranger' | 'warrior', readonly { name: string; hold: Hold }[]> = {
  mage: [
    { name: 'Gloves', hold: 'open' },
    { name: 'Brush staff', hold: 'pole' },
    { name: 'Ink lantern', hold: 'pole' },
    { name: 'Stamp seal', hold: 'open' },
  ],
  ranger: [
    { name: 'Paint rail', hold: 'level' },
    { name: 'Spray can', hold: 'level' },
    { name: 'Slingshot', hold: 'level' },
    { name: 'Fat marker', hold: 'level' },
  ],
  warrior: [
    { name: 'Brushblade', hold: 'blade' },
    { name: 'Palette knife', hold: 'blade' },
    { name: 'Pen spear', hold: 'blade' },
    { name: 'Paint roller', hold: 'blade' },
  ],
}
// The first one takes the suit's own paint.
export const TINTS: readonly { name: string; paint?: number; trim?: number }[] = [
  { name: 'Match suit' },
  { name: 'Tangerine', paint: 0xff6a1a, trim: 0xffe14a },
  { name: 'Lagoon', paint: 0x12c9b4, trim: 0x0d4b8c },
  { name: 'Orchid', paint: 0xb04dff, trim: 0xffc7f0 },
  { name: 'Moss', paint: 0x5dab2c, trim: 0xf6e45c },
  { name: 'Bubblegum', paint: 0xff8cc4, trim: 0x5f2bd6 },
  { name: 'Bone', paint: 0xfff0dc, trim: 0xff3b3b },
  { name: 'Midnight', paint: 0x2b2740, trim: 0x2ce2ff },
]
export const FINISHES = ['Clean', 'Dripping', 'Halftone', 'Checkered', 'Cracked gold', 'Pearl', 'Foil']
export const CHARMS = ['None', 'Ink drop', 'Bolt', 'Star', 'Die']
// How many choices each weapon index has, wherever one arrives from outside.
export const KIT = {
  weapon: WEAPONS.mage.length,
  tint: TINTS.length,
  finish: FINISHES.length,
  charm: CHARMS.length,
}
export const KIT_KEYS = ['weapon', 'tint', 'finish', 'charm'] as const
