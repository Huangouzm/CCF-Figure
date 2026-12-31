import { zipSync, unzipSync, strToU8 } from 'fflate'
const limit = 256 * 1024 * 1024
export function relative(path) {
  if (
    typeof path !== 'string' ||
    path.length > 1024 ||
    /[\\:\x00-\x1f]/.test(path) ||
    path.split('/').some((k) => !k.trim() || ['.', '..', '__proto__', 'prototype', 'constructor'].includes(k))
  )
    throw Error('无效的相对路径，请检查文件名与目录层级')
  return path
}
export async function zip(files) {
  const out = Object.create(null)
  let size = 0
  for (const [path, v] of Object.entries(files)) {
    const bytes =
      typeof v === 'string' ? strToU8(v) : v instanceof Blob ? new Uint8Array(await v.arrayBuffer()) : v
    if (!(bytes instanceof Uint8Array) || (size += bytes.length) > limit)
      throw Error('文件内容无效或超过 256 MiB，请分批打包')
    out[relative(path)] = bytes
  }
  return new Blob([zipSync(out, { level: 4 })], { type: 'application/zip' })
}
export async function unzip(blob) {
  if (blob.size > limit) throw Error('压缩包超过 256 MiB')
  const bytes = new Uint8Array(await blob.arrayBuffer()),
    seen = new Set()
  let size = 0
  return unzipSync(bytes, {
    filter(entry) {
      const { name, originalSize } = entry
      const key = relative(name.replace(/\/$/, '')).normalize('NFC').toLowerCase()
      if (seen.has(key) || seen.size >= 4096 || (size += originalSize) > limit)
        throw Error('压缩包包含重名项目或超过安全上限')
      seen.add(key)
      return !name.endsWith('/')
    },
  })
}
