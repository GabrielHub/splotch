// Cut the filmed shots to the game's own song.
//
//   node tools/trailer/cut.mjs [--in=dir] [--out=trailer.mp4] [--fps=60]
//     [--size=1920x1080] [--port=5173] [--draft]
//
// Needs the dev server, for the band and the type, and ffmpeg. --draft encodes
// quickly at the clips' own size. Without it both of the files the main screen
// offers are written beside --out.
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { BAR } from './shots.mjs'

const val = (n, d) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=')[1] ?? d
const from = val('in', 'output/trailer'),
  out = val('out', 'output/trailer/trailer.mp4'),
  fps = Number(val('fps', 60)),
  [width, height] = val('size', '1920x1080').split('x').map(Number),
  draft = process.argv.includes('--draft'),
  root = `http://127.0.0.1:${val('port', 5173)}/`,
  work = path.join(from, 'work')

// Shot, seconds into its clip and length in bars. `look` is an ffmpeg filter.
const EDIT = [
  ['open', 0, 4],
  ['jet', 0.5, 1],
  ['steam', 0.95, 1],
  ['storm', 0.95, 1],
  ['explosion', 0.95, 1],
  ['tsunami', 1.05, 1],
  ['shower', 1.35, 1],
  ['supernova', 1.95, 1],
  ['fighter', 0, 2],
  ['ride', 0.4, 3],
  ['monolith', 0.6, 1],
  ['undertow', 0.6, 1],
  ['thicket', 0.6, 1],
  ['kingpin', 2.1, 1],
  ['hellbox', 0.6, 1],
  ['hush', 0.6, 1],
  ['maker', 0.6, 1],
  ['crowd', 0.6, 1],
  ['versus', 0, 1],
  ['winners', 1.2, 1, 'crop=iw*0.64:ih*0.64:iw*0.36:ih*0.06'],
  ['logo', 0, 2],
]
const starts = EDIT.map((_, i) => EDIT.slice(0, i).reduce((sum, [, , bars]) => sum + bars, 0))
const bar = (name) => starts[EDIT.findIndex(([shot]) => shot === name)]
const BARS = 28
// Words, the bar they land on and how many bars they stay.
const BOSSES = ['monolith', 'undertow', 'thicket', 'kingpin', 'hellbox', 'hush', 'maker']
const WORDS = [
  ['Mix four elements', bar('jet'), 2],
  ['Make it yours', bar('fighter') + 0.25, 1.75],
  ['Climb the tower', bar('ride') + 0.5, 2.25],
  ...BOSSES.map((name) => [name, bar(name), 1]),
  ['Team up', bar('crowd'), 1],
  ['Or don’t', bar('versus'), 1],
]

rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args.map(String)])
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL,
  executablePath: process.env.CHROME_PATH,
})

// Overprint, played by the game's band. It enters two bars before the top of the
// tune, so the hook starts with the color and the last chorus with the logo.
async function band({ BAR, BARS, hush }) {
  const [{ score }, { Synth }, { songs }] = await Promise.all(
    ['music', 'synth', 'trackMeta'].map((name) => import(`/src/${name}.ts`)),
  )
  const ctx = new OfflineAudioContext(2, 48000 * (BAR * BARS + 0.5), 48000)
  const synth = new Synth(ctx)
  synth.master.gain.value = 0.9
  await synth.loadBand()
  const { input } = synth.stage()
  const { swing } = songs.print
  const tick = BAR / 16
  for (let i = 0; i < BARS * 16; i++) {
    const at = i >> 4
    // The band stops dead for the boss that steals sound.
    if (at === hush) continue
    let energy = at < 2 ? 0 : at >= 14 && at < 26 ? 3 : 2
    // One last downbeat, then the chord rings out.
    if (at >= 26 && i > 26 * 16) energy = 0
    if (at === 27 && i % 16) continue
    const time = i * tick + tick * swing[i % 4]
    // Six bars are left of the form's thirty-two when the film begins.
    score(synth.voice(input, time), 'print', i + 30 * 16, energy, 5)
  }
  const mixed = await ctx.startRendering()
  const [l, r] = [mixed.getChannelData(0), mixed.getChannelData(1)]
  const pcm = new Int16Array(l.length * 2)
  for (let i = 0; i < l.length; i++) {
    pcm[2 * i] = Math.max(-1, Math.min(1, l[i])) * 32767
    pcm[2 * i + 1] = Math.max(-1, Math.min(1, r[i])) * 32767
  }
  const bytes = new Uint8Array(pcm.buffer)
  let text = ''
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(text)
}
const studio = await browser.newPage({ viewport: { width, height } })
studio.on('pageerror', (e) => console.log('ERROR', e.message))
await studio.goto(root)
await studio.locator('.home nav').waitFor({ timeout: 90000 })
writeFileSync(
  path.join(work, 'band.pcm'),
  Buffer.from(await studio.evaluate(band, { BAR, BARS, hush: bar('hush') }), 'base64'),
)

// The words are slabs of ink like the game's own calls. They slam in, sit and
// whip away.
await studio.evaluate(() => {
  document.head.insertAdjacentHTML(
    'beforeend',
    `<style>html, body { background: none !important }
    #slab { position: fixed; left: 5.2vw; bottom: 9vh; padding: 0.1em 0.42em 0.14em; font: italic 800 11vh/1 'Barlow Condensed';
      text-transform: uppercase; letter-spacing: -0.02em; color: white; background: #151319; transform-origin: 0 100%;
      box-shadow: 0.07em 0.07em 0 #ff1b68 }</style>`,
  )
  // Only the words. The menu keeps running with nowhere to draw.
  for (const el of document.body.children)
    if (el.tagName !== 'SCRIPT') el.style.setProperty('display', 'none', 'important')
  document.getElementById('poster').remove()
  document.getElementById('scene').remove()
  const slab = document.createElement('div')
  slab.id = 'slab'
  document.body.append(slab)
})
const words = []
for (const [i, [text, at, bars]] of WORDS.entries()) {
  const dir = path.join(work, 'word' + i)
  mkdirSync(dir)
  const frames = Math.round(bars * BAR * fps)
  await studio.evaluate((text) => (document.getElementById('slab').textContent = text), text)
  let still
  for (let f = 0; f < frames; f++) {
    const t = f / fps,
      left = (frames - 1 - f) / fps
    // Overshoot, settle, hold and leave.
    const enter = 1 - Math.exp(-15 * t) * Math.cos(15 * t),
      leave = Math.max(0, 1 - left / 0.13)
    const holding = t > 0.6 && !leave
    if (!holding || !still) {
      await studio.evaluate(
        ([enter, leave]) => {
          const x = (enter - 1) * 75 - leave ** 2 * 110
          document.getElementById('slab').style.transform =
            `translateX(${x}vw) rotate(-3deg) skewX(${-8 + (1 - enter) * 22 - leave * 20}deg)`
        },
        [t ? enter : 0.35, leave],
      )
      const picture = await studio.screenshot({ omitBackground: true, type: 'png' })
      if (holding) still = picture
      writeFileSync(path.join(dir, String(f).padStart(4, '0') + '.png'), picture)
    } else writeFileSync(path.join(dir, String(f).padStart(4, '0') + '.png'), still)
  }
  words.push({ dir, at })
}
await browser.close()

// Every cut falls on a whole frame, so the picture never drifts from the beat.
const frame = (bars) => Math.round(bars * BAR * fps)
const inputs = [],
  graph = []
EDIT.forEach(([shot, at, bars, look], i) => {
  const count = frame(starts[i] + bars) - frame(starts[i])
  const seconds = count / fps
  inputs.push('-ss', at, '-i', path.join(from, shot + '.mkv'))
  // The world has no color until the first spell lands.
  const wash = shot === 'open' ? `,hue=s='min(1,max(0,(t-${2 * BAR})*5))'` : ''
  graph.push(
    `[${i}:v]setpts=PTS-STARTPTS,fps=${fps},trim=end_frame=${count}${look ? ',' + look : ''},scale=${width}:${height}:flags=lanczos,setsar=1${wash}[v${i}]`,
    `[${i}:a]atrim=duration=${seconds},asetpts=PTS-STARTPTS,apad=whole_dur=${seconds},afade=in:d=0.01,afade=out:st=${seconds - 0.03}:d=0.03[a${i}]`,
  )
})
graph.push(EDIT.map((_, i) => `[v${i}][a${i}]`).join('') + `concat=n=${EDIT.length}:v=1:a=1[cut][noise]`)
let last = 'cut'
words.forEach(({ dir, at }, i) => {
  const n = EDIT.length + i
  inputs.push('-framerate', fps, '-i', path.join(dir, '%04d.png'))
  graph.push(
    `[${n}:v]setpts=PTS-STARTPTS+${frame(at) / fps}/TB[w${i}]`,
    `[${last}][w${i}]overlay=eof_action=pass:format=auto[o${i}]`,
  )
  last = 'o' + i
})
const song = EDIT.length + words.length
inputs.push('-f', 's16le', '-ar', 48000, '-ac', 2, '-i', path.join(work, 'band.pcm'))
const length = frame(BARS) / fps
graph.push(
  `[noise]volume=2.4[fx]`,
  `[fx][${song}:a]amix=inputs=2:normalize=0:duration=first,loudnorm=I=-15:TP=-1.5:LRA=11,aresample=48000,afade=out:st=${length - 0.5}:d=0.5[mix]`,
  // The clips are JPEG colors. Browsers are surest of plain video ones.
  `[${last}]scale=out_range=tv:out_color_matrix=bt709,format=yuv420p,setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709[film]`,
)
const master = path.join(work, 'master.mkv')
const flags = (text) => text.split(' ')
ffmpeg(
  ...inputs,
  '-filter_complex',
  graph.join(';'),
  ...flags(
    `-map [film] -map [mix] -t ${length} -c:v libx264 -preset veryfast -crf ${draft ? 24 : 8} -c:a pcm_s16le`,
  ),
  master,
)
if (draft) ffmpeg('-i', master, ...flags('-c:v copy -c:a aac -b:a 160k -movflags +faststart'), out)
else {
  // About 24 MB each. Screens that can't decode AV1 get a smaller picture.
  const web = `-pix_fmt yuv420p -g ${fps * 2} -movflags +faststart`
  ffmpeg(
    '-i',
    master,
    '-vf',
    'scale=-2:720:flags=lanczos',
    ...flags(
      `-c:v libx264 -preset slower -profile:v high -crf 22 -maxrate 3.1M -bufsize 9M ${web} -c:a aac -b:a 160k`,
    ),
    out,
  )
  // Not every build of ffmpeg has the software encoder.
  const soft = execFileSync('ffmpeg', ['-v', 'error', '-encoders']).includes('libsvtav1')
  ffmpeg(
    '-i',
    master,
    ...flags(
      (soft
        ? '-c:v libsvtav1 -preset 4 -b:v 3.1M'
        : '-c:v av1_nvenc -preset p7 -tune hq -multipass fullres -rc vbr -b:v 3.1M -maxrate 8M -bufsize 12M -spatial-aq 1 -temporal-aq 1 -rc-lookahead 32') +
        ` ${web} -c:a libopus -b:a 128k`,
    ),
    out.replace(/\.mp4$/, '-av1.mp4'),
  )
}
console.log(out, length + ' s')
