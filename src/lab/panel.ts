// The lab's overlay and scenario form. Plain controls: it is a tool, not
// part of the game's look. Keys typed into its fields never reach the game.
import { BOSSES } from '../enemies.ts'
import { data } from '../profile.ts'
import { FLOOR_WAVES, RUN_WAVES } from '../systems/tower.ts'
import { VENUES } from '../systems/venues.ts'
import type { Lab } from './index.ts'
import './lab.css'
import { labEntriesFor, type LabEntry } from './registry.ts'
import { SPEEDS, scenario } from './scenario.ts'

const html = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

export class Panel {
  private readonly root = document.createElement('div')
  private readonly sheet = document.createElement('form')
  private timer = 0
  private drawn = ''
  private readonly lab: Lab
  constructor(lab: Lab) {
    this.lab = lab
    this.root.id = 'lab'
    this.root.hidden = true
    this.sheet.id = 'lab-form'
    this.sheet.hidden = true
    for (const el of [this.root, this.sheet] as HTMLElement[]) {
      el.addEventListener('keydown', guard)
      document.body.append(el)
    }
    this.root.addEventListener('click', (e) => {
      const button = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-lab]')
      if (!button) return
      if (e.detail) button.blur()
      if (button.dataset.lab === 'close') return this.close()
      const row = button.closest('[data-row]')!
      const args = [...row.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input,select')].map(
        (f) => f.value,
      )
      this.run(button.dataset.lab!, args)
    })
    this.root.addEventListener('change', (e) => {
      if (e.target instanceof HTMLSelectElement) e.target.blur()
    })
    this.sheet.addEventListener('submit', (e) => {
      e.preventDefault()
      const fields = Object.fromEntries(new FormData(this.sheet)) as Record<string, string>
      const s = scenario({ ...fields, god: fields.god ? '1' : '' }, data.difficulty)
      this.sheet.hidden = true
      void this.lab.start(s).catch((err: Error) => this.note(err.message))
    })
    this.sheet.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-lab="cancel"]')) this.sheet.hidden = true
    })
  }

  private run(id: string, args: string[]) {
    const entry = this.lab.api.actions().find((e) => e.id === id)
    try {
      const out = this.lab.api.run(id, ...args)
      if (out instanceof Promise)
        void out.then(
          (said: unknown) => typeof said === 'string' && this.note(entry?.label + ' · ' + said),
          (err: Error) => this.note(err.message),
        )
      const shown = Array.isArray(out) ? out.length : out
      this.note(entry?.label + (typeof shown === 'number' || typeof shown === 'string' ? ' · ' + shown : ''))
    } catch (err) {
      this.note((err as Error).message)
    }
    this.refresh()
  }

  private note(text: string) {
    const line = this.root.querySelector('.lab-note')
    if (line) line.textContent = text
  }

  open() {
    if (!this.lab.host.local()) return this.form()
    this.root.hidden = false
    this.drawn = ''
    this.refresh()
    clearInterval(this.timer)
    this.timer = window.setInterval(() => this.refresh(), 250)
  }

  close() {
    this.root.hidden = true
    clearInterval(this.timer)
  }

  toggle() {
    if (this.root.hidden) this.open()
    else this.close()
  }

  toggleForm() {
    if (this.sheet.hidden) this.form()
    else this.sheet.hidden = true
  }

  // Redraw the entries when the mode changes, and the readout every time.
  refresh() {
    if (this.root.hidden) return
    if (!this.lab.host.local()) return this.close()
    const game = this.lab.host.game()
    const entries = labEntriesFor(game)
    const key = game?.mode + ':' + entries.map((e) => e.id).join()
    if (key !== this.drawn) {
      this.drawn = key
      this.root.innerHTML =
        '<div class="lab-head"><b>Lab</b><span>` toggles</span><button type="button" data-lab="close" aria-label="Close lab">×</button></div><pre class="lab-state"></pre><div class="lab-note"></div>' +
        groups(entries)
    }
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('button[data-lab]')) {
      const entry = entries.find((e) => e.id === b.dataset.lab)
      if (entry?.pressed) b.setAttribute('aria-pressed', String(entry.pressed(this.lab.api)))
    }
    this.root.querySelector('.lab-state')!.textContent = summary(this.lab.state())
  }

  form() {
    const opt = (values: readonly string[], chosen = '') =>
      values
        .map((v) => `<option value="${v}"${v === chosen ? ' selected' : ''}>${v || '—'}</option>`)
        .join('')
    this.sheet.innerHTML = `<div class="lab-head"><b>Lab scenario</b></div>
      <label>Mode<select name="mode">${opt(['horde', 'versus', 'training'])}</select></label>
      <label>Wave<input name="wave" type="number" min="1" max="${RUN_WAVES}" placeholder="1"></label>
      <label>Boss<select name="boss">${opt(['', ...BOSSES])}</select></label>
      <label>Versus stage<select name="stage">${opt(['', 'Shuffle', ...VENUES])}</select></label>
      <label>Difficulty<select name="difficulty">${opt(['easy', 'normal', 'hard'], data.difficulty)}</select></label>
      <label>Players<input name="players" type="number" min="1" max="4" value="1"></label>
      <label>Bots<input name="bots" type="number" min="0" max="3" value="0"></label>
      <label>Role<select name="role">${opt(['mage', 'ranger', 'warrior'], data.role)}</select></label>
      <label>Seed<input name="seed" inputmode="numeric" placeholder="random"></label>
      <label>Speed<select name="speed">${opt(SPEEDS.map(String), '1')}</select></label>
      <label class="check"><input name="god" type="checkbox"> God mode</label>
      <div class="lab-foot"><button type="submit">Start</button><button type="button" data-lab="cancel">Cancel</button></div>`
    this.sheet.hidden = false
    this.sheet.querySelector('select')!.focus()
  }
}

function groups(entries: readonly LabEntry[]) {
  const by = new Map<string, LabEntry[]>()
  for (const e of entries) by.set(e.group, [...(by.get(e.group) ?? []), e])
  return [...by]
    .map(([group, list]) => `<div class="lab-group"><b>${html(group)}</b>${list.map(row).join('')}</div>`)
    .join('')
}

function row(e: LabEntry) {
  const fields = (e.args ?? []).map((a) =>
    a.type === 'number'
      ? `<input type="number" aria-label="${html(a.label)}" title="${html(a.label)}" min="${a.min}" max="${a.max}" value="${a.value}">`
      : `<select aria-label="${html(a.label)}" title="${html(a.label)}">${a
          .options()
          .map((o) => `<option>${html(o)}</option>`)
          .join('')}</select>`,
  )
  const button = `<button type="button" data-lab="${html(e.id)}">${html(e.label)}</button>`
  return fields.length
    ? `<div class="lab-row" data-row>${button}${fields.join('')}</div>`
    : button.replace('<button', '<button data-row')
}

function summary(s: ReturnType<Lab['state']>) {
  if (!('mode' in s) || !s.mode) return 'No match'
  const kinds = Object.entries(s.kinds ?? {})
    .map(([k, n]) => k + ' ' + n)
    .join(', ')
  return [
    `${s.mode} · ${s.difficulty} · ${s.phase}${s.winner ? ' · won by ' + s.winner : ''}`,
    s.mode === 'horde'
      ? `wave ${s.wave} · floor ${s.floor}, ${s.waveInFloor}/${FLOOR_WAVES} · remaining ${s.remaining}`
      : '',
    `seed ${s.seed} · run ${s.runSeed}`,
    kinds,
    `roaches ${s.roaches} · props ${s.props} · fields ${s.fields} · shots ${s.shots}`,
    ...(s.bosses ?? []).map(gimmick),
    `speed ${s.speed}×${s.paused ? ' · paused' : ''}${s.god ? ' · god' : ''}${s.lab ? ' · no profile' : ''}`,
  ]
    .filter(Boolean)
    .join('\n')
}

// One live boss's gimmick, as `hellbox heat 0.8 · leap 2.1s`.
function gimmick({ kind, id, whiteHot, ...state }: Record<string, string | number | boolean>) {
  const parts = Object.entries(state).map(([k, v]) => k + ' ' + v)
  return `${kind} ${id}${whiteHot ? ' · WHITE-HOT' : ''} · ${parts.join(' · ')}`
}

// Typing in a field, or pressing Enter or Space on a button, stays in the
// panel. Every other key on a button still reaches the game.
function guard(e: KeyboardEvent) {
  const t = e.target
  if (e.code === 'Backquote') return
  if (t instanceof HTMLInputElement || t instanceof HTMLSelectElement) {
    if (e.key === 'Escape') t.blur()
    e.stopPropagation()
  } else if (t instanceof HTMLButtonElement && (e.key === 'Enter' || e.key === ' ')) e.stopPropagation()
}
