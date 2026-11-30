import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import decode, { init } from '@jsquash/webp/decode.js'
import { sniff, readDimensions, isComplete } from '../../supabase/functions/process-upload/imageMeta.ts'

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
let decoder

export async function sourceFile(root, name) {
  if (
    typeof name !== 'string' ||
    /[:\\]/.test(name) ||
    isAbsolute(name) ||
    name.split('/').some((part) => !part || part === '.' || part === '..')
  ) {
    throw new Error('Artwork filename must be relative to artwork/')
  }
  const file = await realpath(resolve(root, name))
  const subpath = relative(await realpath(root), file)
  if (
    isAbsolute(subpath) ||
    subpath === '..' ||
    subpath.startsWith('..' + sep) ||
    !(await stat(file)).isFile()
  ) {
    throw new Error('Artwork must be a file inside artwork/')
  }
  return file
}

// Decode the pixels using the same codec release as the existing Edge pipeline.
export async function inspectWebp(file, digest) {
  if (!file.toLowerCase().endsWith('.webp') || !/^[0-9a-f]{64}$/.test(digest))
    throw new Error('Reviewed artwork needs a WebP file and its SHA-256')
  const bytes = await readFile(file)
  if (sha256(bytes) !== digest) throw new Error('Artwork differs from the reviewed SHA-256')
  const dimensions = readDimensions(bytes, 'webp')
  if (
    sniff(bytes) !== 'webp' ||
    !isComplete(bytes, 'webp') ||
    !dimensions?.width ||
    !dimensions.height ||
    dimensions.width * dimensions.height > 32_000_000 ||
    bytes.readUInt32LE(4) + 8 !== bytes.length
  ) {
    throw new Error('Invalid or oversized WebP')
  }
  if (bytes.toString('ascii', 12, 16) === 'VP8X' && bytes[20] & 2) throw new Error('Expected a still WebP')
  decoder ??= readFile(new URL(import.meta.resolve('@jsquash/webp/codec/dec/webp_dec.wasm')))
    .then((bytes) => WebAssembly.compile(bytes))
    .then((module) => init(module))
  await decoder
  const pixels = await decode(bytes)
  if (pixels.width !== dimensions.width || pixels.height !== dimensions.height)
    throw new Error('WebP dimensions disagree')
  return dimensions
}

export async function installArtwork(assets, publicDir) {
  for (const { file, digest } of assets) {
    const final = resolve(publicDir, 'compendium', 'images', digest + '.webp')
    await mkdir(dirname(final), { recursive: true })
    try {
      if (sha256(await readFile(final)) !== digest)
        throw new Error('Existing public artwork has the wrong SHA-256: ' + digest)
      continue
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    const bytes = await readFile(file)
    if (sha256(bytes) !== digest) throw new Error('Artwork changed during import')
    const temp = final + '.' + randomUUID() + '.tmp'
    try {
      await writeFile(temp, bytes, { flag: 'wx' })
      try {
        await rename(temp, final)
      } catch (error) {
        if (!['EEXIST', 'EPERM', 'EACCES'].includes(error.code) || sha256(await readFile(final)) !== digest)
          throw error
      }
    } finally {
      await unlink(temp).catch((error) => {
        if (error.code !== 'ENOENT') throw error
      })
    }
  }
}
