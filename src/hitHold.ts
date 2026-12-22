// A blow that lands holds its victim for a beat before the body reacts. Only
// the drawing waits. The match, the controls and everyone else keep moving,
// and the drawing catches up as it lets go.
const REST = 0.22
const REACH = 0.7

export class HitHold {
  private left = 0
  private rest = Infinity
  private age = 0
  private grip = 0
  private dx = 0
  private dz = 0
  private setX = 0
  private setZ = 0
  // How far the drawing stands from where the match has the body.
  private x = 0
  private z = 0

  // `grip` is 1 for something light and 0 for a body too heavy to stop.
  hit(value: number, dx: number, dz: number, grip: number, fatal = false) {
    // A stream of small hits must not turn into a slideshow.
    if (!fatal && (value < 6 || this.rest < REST)) return
    const length = Math.hypot(dx, dz) || 1
    this.left = fatal ? 0.085 : Math.min(0.095, 0.04 + value * 0.0011)
    this.grip = grip
    this.dx = dx / length
    this.dz = dz / length
    this.rest = this.age = 0
  }

  // The share of this frame's time that the pose may use. `x` and `z` are how
  // far the match moved the body since the last frame.
  update(dt: number, x: number, z: number) {
    this.rest += dt
    if (this.left <= 0) {
      const settle = Math.exp(-dt * 24)
      this.x = Math.abs(this.x) < 0.002 ? 0 : this.x * settle
      this.z = Math.abs(this.z) < 0.002 ? 0 : this.z * settle
      return 1
    }
    this.left -= dt
    this.age += dt
    this.x -= x * this.grip
    this.z -= z * this.grip
    const far = Math.hypot(this.x, this.z)
    if (far > REACH) {
      this.x *= REACH / far
      this.z *= REACH / far
    }
    return 0.08
  }

  // Move a drawn body off its true position, and put it back before the match
  // moves it again. A room eases bodies from where they were last drawn.
  place(at: { x: number; z: number }) {
    at.x += this.setX = this.x + this.dx * this.shiver
    at.z += this.setZ = this.z + this.dz * this.shiver
  }
  restore(at: { x: number; z: number }) {
    at.x -= this.setX
    at.z -= this.setZ
    this.setX = this.setZ = 0
  }

  // The shiver along the blow while the body is held.
  private get shiver() {
    return this.left > 0 ? 0.075 * this.grip * Math.cos(this.age * 190) * Math.min(1, this.left * 30) : 0
  }
}
