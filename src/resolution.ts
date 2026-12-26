import { uniform } from 'three/tsl'

// How many pixels to draw. Low and Ultra are fixed. Auto starts at the full
// resolution of the display and gives some up if this computer can't keep pace.
export type Quality = 'auto' | 'ultra' | 'low'
export const QUALITIES: readonly Quality[] = ['auto', 'ultra', 'low']
export const nextQuality = (q: Quality) => QUALITIES[(QUALITIES.indexOf(q) + 1) % QUALITIES.length]

const UHD = 3840 * 2160
const LOW = 950000
const steps = [UHD, 5500000, 3700000, 2450000]
// A device that still can't keep pace after shedding detail goes softer.
const soft = [1700000, 1200000]
// A frame this long is a stall, such as a shader compiling, unless it repeats.
const STALL = 0.09
const SLOW = 1 / 48
const WINDOW = 0.75
// Past this Auto counts a computer as busy, though the picture still holds up.
const BUSY = 1 / 57

// Weight of a pen line in device pixels, relative to a 1080p frame.
export const penWeight = uniform(1)

export class Resolution {
  quality: Quality = 'auto'
  // Dots to a CSS pixel in the finished picture. More than were drawn, unless this
  // computer has no time left to enlarge them well.
  sharpest = 1
  private plain = false
  private step = 0
  private native = UHD
  private frames = 0
  private elapsed = 0
  private settle = 0
  private last = 0
  private trim = false
  // Matches that this computer had to give detail up in.
  private tired = 0
  private depth = 0
  private pace = 0

  // At 1080p and below Auto has no sharp step left. Use the lighter particle
  // and haze counts there if the device still misses the budget.
  get fullEffects() {
    return this.quality === 'ultra' || (this.quality === 'auto' && !this.trim)
  }

  // Whether this computer has no time to spare. Sliding the panels in costs a
  // weak graphics chip several frames, so there they are simply put up.
  get busy() {
    return !this.fullEffects || (this.quality === 'auto' && this.pace > BUSY)
  }

  get pixels() {
    const auto = this.depth ? soft[this.depth - 1] : steps[this.step]
    return Math.min(this.native, { low: LOW, ultra: UHD, auto }[this.quality])
  }
  // Pixel ratio for a window of this size, in CSS pixels.
  fit(width: number, height: number, ratio: number) {
    this.native = width * height * ratio ** 2
    const fitted = Math.sqrt(this.pixels / (width * height))
    this.sharpest = this.plain ? fitted : Math.sqrt(Math.min(this.native, UHD) / (width * height))
    penWeight.value = Math.max(1, (height * fitted) / 1080)
    return fitted
  }
  // Give a sharper picture another try with each match. Detail gets one more try.
  // After that it stays off, or it would vanish in the middle of every match.
  begin() {
    this.step = Math.max(0, this.step - 1)
    this.trim = this.tired > 1
    this.plain = false
    this.depth = 0
    this.last = 0
    this.rest(1.5)
  }
  private rest(seconds: number) {
    this.settle = seconds
    this.frames = this.elapsed = 0
  }
  // Returns true when the picture should be resized.
  measure(dt: number) {
    const stalled = dt >= STALL && this.last < STALL
    this.last = dt
    if (this.quality !== 'auto' || stalled || this.plain) return false
    if (this.settle > 0) {
      this.settle -= dt
      return false
    }
    this.frames++
    this.elapsed += dt
    if (this.elapsed < WINDOW) return false
    const mean = (this.pace = this.elapsed / this.frames)
    const before = this.pixels
    this.rest(0)
    if (mean < SLOW) return false
    if (this.depth === soft.length) return (this.plain = true)
    if (this.trim) {
      do this.depth++
      while (this.depth < soft.length && this.pixels === before)
      this.rest(0.5)
      return this.pixels !== before
    }
    // Skip steps that are larger than the display or still far too slow.
    const afford = Math.min(before * 0.95, (before / mean) * (SLOW * 0.9))
    while (this.step < steps.length - 1 && this.pixels > afford) this.step++
    if (this.pixels === before) {
      this.trim = true
      this.tired++
      this.rest(0.5)
      return false
    }
    this.rest(0.5)
    return true
  }
}
