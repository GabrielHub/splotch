// Cut the filmed shots to the game's own song.
//
//   node tools/trailer/cut.mjs [--in=dir] [--out=trailer.mp4] [--fps=60]
//     [--size=1920x1080] [--port=5173] [--draft]
//
// Needs the dev server for the band, and ffmpeg. --draft encodes
// quickly. Without it both of the files the main screen
// offers are written beside --out.
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { BAR, INTRO, shots } from './shots.mjs'

const val = (n, d) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=')[1] ?? d
const from = val('in', 'output/trailer'),
  out = val('out', 'output/trailer/trailer.mp4'),
  fps = Number(val('fps', 60)),
  [width, height] = val('size', '1920x1080').split('x').map(Number),
  draft = process.argv.includes('--draft'),
  root = `http://127.0.0.1:${val('port', 5173)}/`,
  work = path.join(from, 'work')

let bars = 0
const edit = Object.entries(shots).map(([name, shot]) => {
  const start = bars
  bars += shot.bars
  return { name, start, end: bars, crop: shot.crop }
})
const startOf = (name) => edit.find((shot) => shot.name === name).start

rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args.map(String)])
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL,
  executablePath: process.env.CHROME_PATH,
})

// Overprint. Leave space for the landing, then hit the last downbeat
// with the title and give the chord room to decay.
async function band({ BAR, bars, intro, mix, resume, landing, riff, title }) {
  const [{ score, drums, thin }, { Synth }, { songs }, { hz }] = await Promise.all(
    ['music', 'synth', 'trackMeta', 'band'].map((name) => import(`/src/${name}.ts`)),
  )
  const ctx = new OfflineAudioContext(2, 48000 * (BAR * bars + 0.5), 48000)
  const synth = new Synth(ctx)
  synth.master.gain.value = 0.9
  await synth.loadBand()
  const { input } = synth.stage()
  const { swing } = songs.print
  const tick = BAR / 16
  // Ink strikes the page. A piano pickup and the rhythm section bring us
  // round the fighter before the whole band kicks in as the fight starts.
  const ink = synth.voice(input, 0)
  ink('brush', 0.93, 0.93, 0.43, 0.19, 0, 0.004, -0.35, 0.24)
  const stamp = synth.voice(input, 3.5 * tick)
  stamp('slap', 0.64, 0.64, 0.38, 0.16, 0, 0.001, 0, 0.23)
  stamp('sine', 108, 46, 0.55, 0.21)
  score(stamp, 'print', 0, 0, 5)
  for (const [at, pitch] of [
    [8, 68],
    [10, 72],
    [12, 75],
  ]) {
    const f = hz(pitch)
    ink('grand', f, f, 0.57, 0.11, at * tick, 0.002, 0.16, 0.14)
  }
  ink('brush', 1.2, 1.2, 0.4, 0.19, 13.7 * tick, 0.003, 0.4, 0.25)
  // The tray clicks in time with the first three notes. The meteor
  // lands six beats in, then Water and Spark answer on the next two.
  for (let i = 0; i < title * 16; i++) {
    if (i >= landing * 16 && i < (landing + 0.5) * 16) continue
    const time = i * tick + tick * swing[i % 4]
    const play = synth.voice(input, time)
    if (i < intro * 16) {
      if (i >= 16) score(thin(play, 2), 'print', i + 6 * 16, 2, 5)
    } else if (i >= mix * 16 && i < resume * 16) {
      const step = i - mix * 16
      score(thin(play, step < 24 ? 2 : 3), 'print', 3 * 16 + step, 1, 5)
      if ([2, 6, 10, 28, 32].includes(step)) {
        const f = hz(step === 28 ? 65 : step === 10 || step === 32 ? 72 : 60)
        play('grand', f, f, 0.51, 0.15, 0, 0.002, 0, 0.1)
      }
    } else if (i >= riff * 16) drums(play, 'print', (i - riff * 16) % 16, 2, 0, 5)
    else if (i < (riff - 0.5) * 16) {
      // Resume the original phrase after the spell demonstration.
      const step = i - (intro + (i >= resume * 16 ? resume - mix : 0)) * 16
      score(play, 'print', step, step < 16 ? 1 : step < 8 * 16 ? 2 : 3, 5)
    }
  }
  // The falling press and the nova take the place of the kick. Build
  // into contact, then let the loose pieces settle in the stereo field.
  const thud = (at, tail) => {
    const play = synth.voice(input, at)
    play('triangle', 168, 52, 0.19, 0.14)
    play('sine', 83, 36, tail, 0.23, 0.028, 0.012)
    play('noise', 1150, 110, tail, 0.37, 0.01, 0.008, 0, 0.06)
    play('rubble', 0.67, 0.67, tail, 0.29, 0.04, 0.001, -0.45, tail / 2)
    play('rubble', 0.91, 0.91, tail, 0.18, 0.13, 0.001, 0.58, tail / 2)
    return play
  }
  thud((mix + 1.5) * BAR, 0.46)
  const press = thud((landing + 0.25) * BAR, 0.57)
  press('noise', 340, 2800, 0.38, 0.11, -0.36, 0.33)
  press('glass', 0.48, 0.48, 0.5, 0.14, 0.02, 0.001, 0.1, 0.25)
  const nova = thud((riff - 0.5) * BAR - 0.03, 1.04)
  nova('arc', 0.78, 0.78, 0.22, 0.16, -0.21, 0.012, -0.15, 0.12)
  nova('noise', 1800, 120, 0.94, 0.16, 0.04, 0.09, 0, 0.13)
  // Three picked strings through one overdriven amp. The quick strokes,
  // held bend and jump follow the hand in Encore, starting on beat five.
  const amp = ctx.createWaveShaper()
  amp.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(4 * (i / 512 - 1)))
  amp.oversample = '2x'
  const cab = ctx.createBiquadFilter()
  cab.frequency.value = 3600
  cab.Q.value = 0.48
  const level = ctx.createGain()
  level.gain.value = 0.097
  amp.connect(cab).connect(level).connect(input)
  const string = ctx.createPeriodicWave(
    new Float32Array(15),
    [0, 1, 0.64, 0.39, 0.14, -0.09, -0.22, -0.17, -0.05, 0.04, 0.1, 0.08, 0.03, -0.02, -0.03],
  )
  function strike(beat, root, beats, bend = 0) {
    for (const [i, interval] of [0, 7, 12].entries()) {
      const start = riff * BAR + (beat * BAR) / 4 + i * 0.009
      const end = start + (beats * BAR) / 4
      const note = ctx.createOscillator()
      note.setPeriodicWave(string)
      const f = hz(root + interval)
      note.frequency.setValueAtTime(f * 1.012, start)
      note.frequency.exponentialRampToValueAtTime(f, start + 0.035)
      if (bend) note.frequency.exponentialRampToValueAtTime(hz(root + interval + bend), end - 0.1)
      const pick = ctx.createGain()
      pick.gain.setValueAtTime(0, start)
      pick.gain.linearRampToValueAtTime(0.29, start + 0.002)
      pick.gain.exponentialRampToValueAtTime(0.065, end - 0.04)
      pick.gain.linearRampToValueAtTime(0, end)
      note.connect(pick).connect(amp)
      note.start(start)
      note.stop(end)
    }
  }
  strike(0, 41, 0.42)
  strike(0.5, 41, 0.3)
  strike(1, 44, 0.42)
  strike(1.5, 48, 1.32, 3)
  strike(3, 48, 0.42)
  strike(3.5, 44, 0.32)
  strike(4, 41, 0.78)
  // The title falls for a little under half a beat before it hits the page.
  const downbeat = synth.voice(input, title * BAR + 0.2)
  score(downbeat, 'print', 0, 2, 5)
  score(downbeat, 'print', 0, 0, 5)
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
  Buffer.from(
    await studio.evaluate(band, {
      BAR,
      bars,
      intro: INTRO,
      mix: startOf('mix'),
      resume: startOf('duel'),
      landing: startOf('drop'),
      riff: startOf('winners'),
      title: startOf('logo'),
    }),
    'base64',
  ),
)
await browser.close()

// Round the running total, so individual shots can't drift from the beat.
// Carry the last fraction of each sound across the cut to let impacts land.
const frame = (bars) => Math.round(bars * BAR * fps)
const inputs = [],
  graph = []
const length = frame(bars) / fps
edit.forEach(({ name, start, end, crop }, i) => {
  const count = frame(end) - frame(start)
  const seconds = count / fps
  inputs.push('-i', path.join(from, name + '.mkv'))
  graph.push(
    `[${i}:v]fps=${fps},trim=end_frame=${count},setpts=PTS-STARTPTS${crop ? ',' + crop : ''},scale=${width}:${height}:flags=lanczos:out_range=tv:out_color_matrix=bt709,setsar=1[v${i}]`,
    `[${i}:a]atrim=duration=${seconds + 0.18},asetpts=PTS-STARTPTS,afade=in:d=0.012,afade=out:st=${seconds}:d=0.18,adelay=${Math.round((frame(start) * 48000) / fps)}S:all=1[a${i}]`,
  )
})
inputs.push('-f', 's16le', '-ar', 48000, '-ac', 2, '-i', path.join(work, 'band.pcm'))
graph.push(
  edit.map((_, i) => `[v${i}]`).join('') +
    `concat=n=${edit.length}:v=1:a=0,format=yuv420p,setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709[film]`,
  // Tame the repeated slaps around the snare. Keep the low end of the big hits.
  edit.map((_, i) => `[a${i}]`).join('') +
    `amix=inputs=${edit.length}:normalize=0,equalizer=f=2600:t=q:w=0.8:g=-3,acompressor=threshold=0.085:ratio=2.5:attack=2:release=90,volume=1.65[fx]`,
  `[fx][${edit.length}:a]amix=inputs=2:normalize=0,atrim=duration=${length},loudnorm=I=-15:TP=-1.5:LRA=11,aresample=48000,afade=out:st=${length - 0.45}:d=0.45[mix]`,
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
  // Screens that can't decode AV1 get a smaller picture.
  const web = `-r ${fps} -pix_fmt yuv420p -g ${fps * 2} -movflags +faststart`
  ffmpeg(
    '-i',
    master,
    '-vf',
    'scale=-2:720:flags=lanczos',
    ...flags(
      `-c:v libx264 -preset slower -profile:v high -crf 22 -maxrate 4.2M -bufsize 9M ${web} -c:a aac -b:a 160k`,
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
        ? '-c:v libsvtav1 -preset 4 -b:v 4.5M'
        : '-c:v av1_nvenc -preset p7 -tune hq -multipass fullres -rc vbr -b:v 4.5M -maxrate 9M -bufsize 12M -spatial-aq 1 -temporal-aq 1 -rc-lookahead 32') +
        ` ${web} -c:a libopus -b:a 128k`,
    ),
    out.replace(/\.mp4$/, '-av1.mp4'),
  )
}
console.log(out, length + ' s')
