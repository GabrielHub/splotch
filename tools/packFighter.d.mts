import type { Plugin } from 'vite-plus'

export function fighterFiles(): Plugin
export function packFighter(glbBuffer: ArrayBuffer): { core: Uint8Array; roster: Uint8Array }
