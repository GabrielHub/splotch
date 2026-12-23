import { draw, type Player } from './orchestra'

onmessage = ({ data: [voice, root] }: MessageEvent<[Player, number]>) => {
  const note = draw(voice, root)
  postMessage(note, { transfer: [note.buffer] })
}
