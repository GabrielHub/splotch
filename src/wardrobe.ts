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
