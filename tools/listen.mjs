// Renders songs to WAV files, faster than they play.
// node tools/listen.mjs <outdir> [song,song] [--port=5173] [--energy=1223]
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const flag = (name, or) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? or
const [out = 'output/songs', only] = args.filter((a) => !a.startsWith('--'))
const energy = flag('energy', '1223')
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL,
  executablePath: process.env.CHROME_PATH,
})
const page = await browser.newPage()
page.on('pageerror', (e) => console.log('ERROR', e.message))
await page.goto(`http://127.0.0.1:${flag('port', process.env.PORT ?? 5173)}/src/profile.ts`)
const names =
  only?.split(',') ?? (await page.evaluate(async () => (await import('/src/trackMeta.ts')).tracks))
for (const name of names) {
  const pcm = await page.evaluate(
    async ([song, energy]) => {
      const { isWritten, score } = await import('/src/music.ts')
      const { Synth } = await import('/src/synth.ts')
      const { songs, stepSeconds } = await import('/src/trackMeta.ts')
      const { lengthOf, playersOf } = await import('/src/songbook.ts')
      const tick = stepSeconds(song)
      const steps = isWritten(song) ? lengthOf(song) : 512
      const ctx = new OfflineAudioContext(2, Math.ceil((steps * tick + 1.5) * 48000), 48000)
      const synth = new Synth(ctx)
      synth.master.gain.value = 0.68
      synth.music.gain.value = 0.7 * 1.22
      await synth.loadBand()
      if (isWritten(song)) await synth.orchestra.seat(playersOf(song), () => Promise.resolve())
      const { input } = synth.stage(song === 'classic')
      const { swing } = songs[song]
      let i = 0
      const queue = (until) => {
        for (; i < steps && i * tick < until; i++) {
          const level = Number(energy[Math.floor((i / steps) * energy.length)])
          score(synth.voice(input, tick * (i + swing[i % swing.length])), song, i, level, 5)
        }
      }
      // A few seconds at a time. Thousands of waiting notes slow a render down.
      queue(4)
      for (let at = 2; at < steps * tick; at += 2)
        void ctx.suspend(at).then(() => {
          queue(at + 4)
          void ctx.resume()
        })
      const mixed = await ctx.startRendering()
      const sides = [mixed.getChannelData(0), mixed.getChannelData(1)]
      const pcm = new Int16Array(mixed.length * 2)
      for (let i = 0; i < pcm.length; i++) pcm[i] = Math.max(-1, Math.min(1, sides[i % 2][i >> 1])) * 32767
      const bytes = new Uint8Array(pcm.buffer)
      let text = ''
      for (let i = 0; i < bytes.length; i += 32768)
        text += String.fromCharCode(...bytes.subarray(i, i + 32768))
      return btoa(text)
    },
    [name, energy],
  )
  const data = Buffer.from(pcm, 'base64')
  const head = Buffer.alloc(44)
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + data.length, 4)
  head.write('WAVEfmt ', 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(2, 22)
  head.writeUInt32LE(48000, 24)
  head.writeUInt32LE(192000, 28)
  head.writeUInt16LE(4, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36)
  head.writeUInt32LE(data.length, 40)
  writeFileSync(path.join(out, name + '.wav'), Buffer.concat([head, data]))
  console.log(name)
}
await browser.close()
