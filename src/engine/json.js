// JSON.parse silently drops duplicate keys. Check each object's decoded names
// before constructing it, including escaped forms and extension data.
export function parseJSON(source) {
  if (typeof source !== 'string') throw new Error('$ 请输入 UTF-8 JSON 文本')
  if (source.length > 32 * 1024 * 1024) throw new Error('$ 文本过大，请缩小嵌入素材（上限 32 Mi 字符）')
  let pos = source.startsWith('\ufeff') ? 1 : 0
  function fail(path, message) {
    const lines = source.slice(0, pos).split('\n')
    throw new Error(`${path} 第 ${lines.length} 行第 ${lines.at(-1).length + 1} 列，${message}`)
  }
  function skip() {
    while (/[ \t\n\r]/.test(source[pos])) pos++
  }
  function string(path) {
    if (source[pos] !== '"') fail(path, '请用双引号包围字段名')
    const start = pos++
    while (pos < source.length) {
      const c = source[pos++]
      if (c === '\\') pos++
      else if (c === '"') {
        try {
          return JSON.parse(source.slice(start, pos))
        } catch {
          fail(path, '非法字符串，请检查转义字符和换行')
        }
      }
    }
    fail(path, '缺少配对的双引号')
  }
  const primitive = /(?:true|false|null|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[Ee][+-]?[0-9]+)?)/y
  function read(path, depth) {
    if (depth > 100) fail(path, '嵌套过深，请减少分组或扩展数据层级')
    skip()
    const c = source[pos]
    if (c === '"') return string(path)
    if (c === '{' || c === '[') {
      const object = c === '{'
      const end = object ? '}' : ']'
      const out = object ? {} : []
      pos++
      skip()
      if (source[pos] !== end) {
        while (true) {
          if (object) {
            const key = string(path)
            const next = path + '.' + key
            if (Object.hasOwn(out, key)) fail(next, '重复键，请只保留一个同名字段')
            skip()
            if (source[pos++] !== ':') fail(next, '字段名后请写冒号')
            // Define an own property, never invoke a prototype setter.
            Object.defineProperty(out, key, {
              value: read(next, depth + 1),
              enumerable: true,
              writable: true,
              configurable: true,
            })
          } else out.push(read(path + '[' + out.length + ']', depth + 1))
          skip()
          if (source[pos] === end) break
          if (source[pos++] !== ',') fail(path, '请用逗号分隔，并检查是否缺少 ' + end)
          skip()
        }
      }
      pos++
      return out
    }
    primitive.lastIndex = pos
    const match = primitive.exec(source)
    if (!match) fail(path, '不是有效的 JSON 值，请检查引号、逗号或括号')
    pos = primitive.lastIndex
    const value = JSON.parse(match[0])
    if (typeof value === 'number' && !Number.isFinite(value)) fail(path, '请缩小数值范围')
    return value
  }
  const value = read('$', 0)
  skip()
  if (pos !== source.length) fail('$', '请移除 JSON 之后的内容')
  return value
}
