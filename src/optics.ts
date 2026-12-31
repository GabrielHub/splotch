import { look } from './looks.ts'

// A camera the way a photographer knows it, for the moments the game stops to
// look at something: a boss coming in or going down, and a knockout. While
// people are playing there is no lens at all, and everything is sharp.

export const lenses = look('lenses', {
  title: 'Shots with a lens, a lean and a focus of their own',
  on: true,
  free: true,
  ms: 0,
})
export const bokeh = look('bokeh', {
  title: 'Shallow focus on bosses and knockouts, in flat six-sided plates',
  on: true,
  gpu: true,
  // For as long as a shot lasts. A fight pays nothing for it, nor for the blur.
  ms: 1.9,
  // The six blades of the iris are at their widest at 1.
  amount: 1,
})
export const shutter = look('shutter', {
  title: 'Motion blur on whatever moves in those shots, and nowhere else',
  on: true,
  gpu: true,
  ms: 2.4,
  amount: 1,
})
export const CINE = [bokeh, shutter]

// The picture is as tall as a frame of 65 mm film, in millimetres. A film this
// big throws the distance out of focus even from ten metres away.
export const SENSOR = 48.5
// The angle a fight is seen at, and the length of lens that sees as much.
const FIGHT = 43
const HALF = Math.PI / 360
export const lengthOf = (fov: number) => SENSOR / 2 / Math.tan(fov * HALF)
export const fovOf = (mm: number) => Math.atan(SENSOR / 2 / mm) / HALF
export const NORMAL = lengthOf(FIGHT)

export type Glass = {
  // Focal length. Longer sees less and flattens it.
  mm: number
  // The f-number. The smaller it is, the less is in focus.
  stop: number
  // How long each picture is exposed for, in seconds.
  shutter: number
  // How sensitive the film is. Without it the film is whatever suits the light.
  iso?: number
}
// The fastest lens a film was ever shot with. Its shutter is twice as quick as
// usual, so a pen line smears for an instant and is a line again.
export const GLASS: Glass = { mm: NORMAL, stop: 0.7, shutter: 1 / 100 }
// What faces are shot with. It keeps them in proportion and lets the rest go.
export const PORTRAIT = 88

// The light that a camera set like this is made for, on the scale photographers
// use. Every step up is twice as bright.
export const ev100 = ({ stop, shutter }: Glass, iso = 100) => Math.log2((stop * stop) / shutter / (iso / 100))
// Every page is lit for the usual glass and film of 100.
const LIGHT = ev100(GLASS)
// The film that suits another glass, so that the picture comes out as bright.
export const film = (glass: Glass) => 100 * 2 ** (ev100(glass) - LIGHT)
// How much brighter or darker than that it comes out, in steps.
export const over = (glass: Glass) => (glass.iso ? LIGHT - ev100(glass, glass.iso) : 0)

// How wide a point far behind the focus is spread, as a share of the picture's
// height. Nearer to the focus it is this much times the distance between them,
// over how far away the point is.
export const spread = ({ mm, stop }: Glass, focus: number) => {
  const f = mm / 1000
  return (f * f) / (stop * Math.max(0.05, focus - f)) / (SENSOR / 1000)
}

// The lab can put one glass on every shot, to see what it does.
export const trial: Partial<Glass> = {}

// What the shot on now asks of the camera. The stage and the close-up of a
// knockout fill it in, and the picture reads it.
export class Lens {
  readonly glass: Glass = { ...GLASS }
  // Metres to what is in focus, and how far before and behind it stays sharp.
  focus = 10
  deep = 1
  // From 0, every plane sharp, to 1.
  open = 0
  // How much of the motion blur is left, from 1 down to 0. The way back to the fight
  // stays sharp, and that must not count as a quicker shutter, which lets in less light.
  smear = 1
  // Seconds since the last picture, and whether that one was of another shot.
  passed = 0
  cut = true

  set(glass: Partial<Glass> | undefined, focus: number, deep: number, open: number) {
    Object.assign(this.glass, { iso: undefined }, GLASS, glass, trial)
    this.focus = focus
    this.deep = deep
    this.open = open
    this.smear = 1
  }
}
