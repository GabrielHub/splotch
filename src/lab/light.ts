// The light of the stage you are standing on, to turn while the match runs. It
// writes to the same row the game reads, so what you see is what a player gets
// once the copied row is pasted into stageLight.ts.
import { placeOf } from '../systems/tower.ts'
import { DAYLIGHT, daylight, RIM, type Daylight } from '../stageLight.ts'
import type { LabApi } from './index.ts'
import { registerLab } from './registry.ts'

type Loose = { -readonly [K in keyof Daylight]: Daylight[K] }
const round = (n: number, places = 2) => +n.toFixed(places)

// Which way the sun lies, as an angle round the court and one above it.
export const angles = ([x, y, z]: Daylight['sun']) => ({
  round: (Math.atan2(x, z) * 180) / Math.PI,
  up: (Math.atan2(y, Math.hypot(x, z)) * 180) / Math.PI,
})
export function toward(round_: number, up: number): [number, number, number] {
  const [a, b] = [(round_ * Math.PI) / 180, (up * Math.PI) / 180]
  return [round(Math.sin(a) * Math.cos(b)), round(Math.sin(b)), round(Math.cos(a) * Math.cos(b))]
}

// Key, fill and rim for a camera that looks from the near side, where z is
// positive. The key comes over one shoulder. The fill is cooler and comes from
// everywhere. The rim stands behind on the other side, low enough to catch an edge.
export function threePoint(side: -1 | 1, from: Daylight): Daylight {
  return {
    ...from,
    sun: toward(side * 45, 52),
    fill: 0.8,
    rim: { from: [round(-side * 14), 11, -15], strength: 1.3 },
  }
}

// The row as it is written in the table.
export function row(name: string | undefined, light: Daylight) {
  const list = (n: readonly number[]) => '[' + n.join(', ') + ']'
  const { sun, key, ink, haze, pattern, shade, fill, rim, gloom } = light
  const lines = [
    `sun: ${list(sun)},`,
    `key: '${key}',`,
    `ink: '${ink}',`,
    `haze: '${haze}',`,
    `pattern: ${pattern},`,
    `shade: ${shade},`,
    fill !== undefined && fill !== 1 && `fill: ${fill},`,
    rim && `rim: { from: ${list(rim.from)}, strength: ${rim.strength} },`,
    gloom && 'gloom: true,',
  ].filter(Boolean)
  const title = !name ? 'const COURT: Daylight =' : /^\w+$/.test(name) ? name + ':' : `'${name}':`
  return `${title} {\n${lines.map((l) => '  ' + l).join('\n')}\n}${name ? ',' : ''}`
}

// What the art direction asks of every stage.
export function faults({ sun, key }: Daylight) {
  const [r, g, b] = [1, 3, 5].map((i) => (parseInt(key.slice(i, i + 2), 16) / 255) ** 2.2)
  return [
    sun[1] / Math.hypot(...sun) <= 0.7 && 'The sun is so low that level stone goes dark. Keep it above 45°.',
    0.2126 * r + 0.7152 * g + 0.0722 * b <= 0.82 && 'The key is too strong a color. A spell has to win.',
  ].filter((s) => s !== false)
}

const SLIDERS = [
  ['round', 'Sun round', -180, 180, 1],
  ['up', 'Sun up', 20, 89, 1],
  ['shade', 'Shade', 0, 1, 0.01],
  ['fill', 'Fill', 0, 2, 0.05],
  ['rimRound', 'Rim round', -180, 180, 1],
  ['rim', 'Rim', 0, 3, 0.05],
] as const
const COLORS = ['key', 'ink', 'haze'] as const

class LightPanel {
  private readonly root = document.createElement('div')
  private readonly first = new Map<Daylight, Daylight>()
  private place?: string
  constructor() {
    this.root.id = 'lab-light'
    this.root.addEventListener('keydown', (e) => e.code !== 'Backquote' && e.stopPropagation())
    this.root.addEventListener('input', (e) => this.set(e.target as HTMLInputElement))
    this.root.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act
      const light = this.light
      if (act === 'left') this.write(threePoint(-1, light))
      if (act === 'right') this.write(threePoint(1, light))
      if (act === 'reset') this.write(this.first.get(light)!)
      if (act === 'copy') void this.copy()
      if (act === 'close') this.root.remove()
    })
  }
  private get light() {
    return daylight(this.place) as Loose
  }
  private write(next: Daylight) {
    const { light } = this
    delete light.fill
    delete light.rim
    Object.assign(light, next)
    this.fill()
  }
  private set({ name, value }: HTMLInputElement) {
    const { light } = this
    const n = Number(value)
    const { round, up } = angles(light.sun)
    const rim = light.rim ?? RIM
    if (name === 'round') light.sun = toward(n, up)
    if (name === 'up') light.sun = toward(round, n)
    if (name === 'shade') light.shade = n
    if (name === 'pattern') light.pattern = n
    if (name === 'fill') light.fill = n
    if (name === 'rim') light.rim = { ...rim, strength: n }
    if (name === 'rimRound') {
      const a = (n * Math.PI) / 180
      const [x, y, z] = rim.from
      const r = Math.hypot(x, z)
      light.rim = { ...rim, from: [Math.round(Math.sin(a) * r), y, Math.round(Math.cos(a) * r)] }
    }
    if (COLORS.includes(name as 'key')) light[name as 'key'] = value
    this.say()
  }
  open(lab: LabApi) {
    this.place = lab.game && placeOf(lab.game)
    if (!this.first.has(this.light)) this.first.set(this.light, { ...this.light })
    document.body.append(this.root)
    this.fill()
    return this.place ?? 'Plain court'
  }
  private fill() {
    const { light } = this
    const { round: around, up } = angles(light.sun)
    const [x, , z] = (light.rim ?? RIM).from
    const now = {
      round: around,
      up,
      shade: light.shade,
      fill: light.fill ?? 1,
      rim: (light.rim ?? RIM).strength,
      rimRound: (Math.atan2(x, z) * 180) / Math.PI,
    }
    const patterns = Math.max(...Object.values(DAYLIGHT).map((d) => d.pattern))
    this.root.innerHTML = `<div class="lab-head"><b>Light</b><span>${this.place ?? 'Plain court'}</span><button type="button" data-act="close" aria-label="Close light">×</button></div>
      ${COLORS.map((c) => `<label>${c[0].toUpperCase() + c.slice(1)}<input type="color" name="${c}" value="${light[c]}"></label>`).join('')}
      ${SLIDERS.map(([k, label, min, max, step]) => `<label>${label}<input type="range" name="${k}" min="${min}" max="${max}" step="${step}" value="${now[k]}"><output>${round(now[k])}</output></label>`).join('')}
      <label>Pattern<input type="number" name="pattern" min="0" max="${patterns}" value="${light.pattern}"></label>
      <div class="lab-foot"><button type="button" data-act="left">Three-point, key left</button><button type="button" data-act="right">Key right</button></div>
      <div class="lab-foot"><button type="button" data-act="copy">Copy the row</button><button type="button" data-act="reset">Put back</button></div>
      <p class="lab-note"></p><pre></pre>`
    this.say()
  }
  private say(note = faults(this.light).join(' ')) {
    this.root.querySelector('.lab-note')!.textContent = note
    this.root.querySelector('pre')!.textContent = row(this.place, this.light)
    for (const f of this.root.querySelectorAll<HTMLInputElement>('input[type=range]'))
      f.nextElementSibling!.textContent = String(round(+f.value))
  }
  private async copy() {
    const text = row(this.place, this.light)
    try {
      await navigator.clipboard.writeText(text)
      this.say('Copied. Paste it over the row in src/stageLight.ts.')
    } catch {
      getSelection()?.selectAllChildren(this.root.querySelector('pre')!)
      this.say('The browser refused. The row is selected, so copy it from here.')
    }
    return text
  }
}
let panel: LightPanel | undefined
registerLab({
  id: 'light.panel',
  group: 'Light',
  label: 'Light panel',
  run: (lab) => (panel ??= new LightPanel()).open(lab),
})
