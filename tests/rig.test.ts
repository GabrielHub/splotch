import { Bone } from 'three'
import { expect, test } from 'vite-plus/test'
import { enemies } from '../src/enemies'
import { carved } from '../src/puppets'
import { BONES, Frame } from '../src/rig'

// A shader is made for one size of skeleton, so another size would be a new
// shader, made in the middle of a fight.
test('every carved creature fits the one skeleton size', () => {
  const made = Object.keys(enemies).flatMap((kind) => carved(kind) ?? [])
  expect(made.length).toBeGreaterThan(15)
  for (const { solid } of made) expect(solid.mesh.skeleton.bones.length).toBe(BONES)
})

test('spare places in a skeleton move nothing', () => {
  const bone = new Bone()
  bone.position.x = 2
  bone.updateMatrixWorld()
  const frame = new Frame([bone])
  bone.position.x = 5
  bone.updateMatrixWorld()
  frame.update()
  expect(frame.boneMatrices!.length).toBe(BONES * 16)
  expect(frame.boneMatrices![12]).toBeCloseTo(3)
  expect(frame.boneMatrices!.slice(16).every((v) => v === 0)).toBe(true)
})
