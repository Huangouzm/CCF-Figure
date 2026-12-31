import { schema } from './schema.js'

const kinds = new Map(
  schema.definitions.element.oneOf.map((ref) => {
    const kind = ref.$ref.split('/').at(-1)
    return [kind, schema.definitions[kind]]
  }),
)
const patterns = new Map()
const names = { object: '对象', string: '字符串', number: '有限数值', array: '数组', boolean: '布尔值' }
const invalidXML = /[\x00-\x08\x0b\x0c\x0e-\x1f\uFFFE\uFFFF\uD800-\uDFFF]/u
const err = (path, message) => {
  throw new Error(path + ' ' + message)
}

function checkPath(d, path) {
  const counts = { m: 2, l: 2, t: 2, h: 1, v: 1, c: 6, s: 4, q: 4, a: 7, z: 0 }
  const number = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y
  let command,
    argc = 0
  function checkCount() {
    if (command && command !== 'z' && (!argc || argc % counts[command])) {
      err(path, '请为 ' + command + ' 命令提供每组 ' + counts[command] + ' 个参数')
    }
  }
  for (let i = 0; i < d.length; ) {
    const c = d[i].toLowerCase()
    if (/[ \t\r\n]/.test(c)) {
      i++
      continue
    }
    if (c === ',') {
      if (!argc || !/^[ \t\r\n]*[+\d.-]/.test(d.slice(i + 1))) err(path, '请仅在路径数值之间使用逗号')
      i++
      continue
    }
    if (Object.hasOwn(counts, c)) {
      checkCount()
      command = c
      argc = 0
      i++
      continue
    }
    number.lastIndex = i
    const token = number.exec(d)
    if (!command || command === 'z' || !token || Math.abs(Number(token[0])) > 1e7) {
      err(path, '请检查 SVG 路径命令及数值，位置 ' + (i + 1))
    }
    if (
      command === 'a' &&
      ((argc % 7 < 2 && Number(token[0]) < 0) ||
        ([3, 4].includes(argc % 7) && !['0', '1'].includes(token[0])))
    ) {
      err(path, '椭圆弧半径应非负，两个标志位请分别写 0 或 1')
    }
    i = number.lastIndex
    argc++
  }
  checkCount()
}

function patternHint(path) {
  if (/\.(id|styleRef|from|to)$/.test(path) && !path.includes('.gradient.'))
    return '请用英文字母或下划线开头，后续可含数字、点、冒号、连字符及下划线'
  if (path.endsWith('.d')) return '请使用 M 开头的 SVG 路径'
  if (path.endsWith('.src')) return '请嵌入 PNG 或 JPEG 的 base64 数据，不能使用外部链接'
  if (path.endsWith('.fontFamily')) return '请填写字体名，多个字体用逗号分隔'
  if (/^\$\.styles\.[^.]+$/.test(path)) return '请使用合法的样式名，例如 blue_box'
  return '请使用十六进制色值（如 #334155）、white、black、none 或 transparent'
}

// Interpret only the keywords used by our own generated schema. Discriminate
// element.oneOf by type for linear complexity and a single actionable error.
export function validate(doc) {
  const ids = new Map()
  const references = []
  const seen = new Set()
  let total = 0
  function check(value, spec, path, depth) {
    if (depth > 100) err(path, '请减少嵌套层级')
    if (spec.$ref) spec = schema.definitions[spec.$ref.slice(14)]
    const element = spec === schema.definitions.element
    if (element) {
      const type = value?.type
      if (!kinds.has(type)) err(path + '.type', '图元类型必须为 ' + [...kinds.keys()].join('、'))
      spec = kinds.get(type)
      if (++total > 20000) err(path, '请将图元总数控制在 20000 以内')
    }
    if (Object.hasOwn(spec, 'const') && value !== spec.const) {
      err(path, path === '$.version' ? '未知版本，仅支持 "1.0"，请先迁移或升级阅读器' : '请填 ' + spec.const)
    }
    if (spec.enum && !spec.enum.includes(value)) err(path, '请从这些选项中选择 ' + spec.enum.join('、'))
    if (value === null && !spec.type) return
    const type = Array.isArray(value) ? 'array' : typeof value
    if (value === null || (spec.type && type !== spec.type)) err(path, '请填写' + names[spec.type])
    if (type === 'string') {
      if (spec.maxLength && value.length > spec.maxLength && [...value].length > spec.maxLength) {
        err(path, '请将长度缩减至 ' + spec.maxLength + ' 字符以内')
      }
      if (invalidXML.test(value)) err(path, '请删除非法控制字符或不完整的 Unicode 字符')
      if (spec.pattern) {
        if (!patterns.has(spec.pattern)) patterns.set(spec.pattern, new RegExp(spec.pattern))
        if (!patterns.get(spec.pattern).test(value)) err(path, patternHint(path))
      }
    } else if (type === 'number') {
      if (!Number.isFinite(value)) err(path, '请使用有限数值')
      if (value < spec.minimum || value > spec.maximum)
        err(path, `请将数值限制在 ${spec.minimum} 至 ${spec.maximum}`)
    } else if (type === 'array' || type === 'object') {
      if (seen.has(value)) err(path, '禁止循环引用，请将嵌套值替换成独立的 JSON 数据')
      seen.add(value)
      if (type === 'array') {
        if (value.length < spec.minItems || value.length > spec.maxItems) {
          err(path, `请提供 ${spec.minItems} 至 ${spec.maxItems} 项`)
        }
        for (let i = 0; i < value.length; i++)
          check(value[i], spec.items || {}, path + '[' + i + ']', depth + 1)
      } else {
        if (![Object.prototype, null].includes(Object.getPrototypeOf(value)))
          err(path, '请使用普通 JSON 对象')
        for (const key of spec.required || []) {
          if (!Object.hasOwn(value, key)) err(path + '.' + key, '缺少必填字段，请补全')
        }
        for (const key of Object.keys(value)) {
          const field = path + '.' + key
          if (spec.propertyNames) check(key, spec.propertyNames, field, depth + 1)
          const def = Object.hasOwn(spec.properties || {}, key)
            ? spec.properties[key]
            : spec.additionalProperties
          if (def === false) err(field, '未知字段，请检查拼写或将扩展数据移入 meta')
          check(value[key], def || {}, field, depth + 1)
        }
      }
      seen.delete(value)
    } else if (type !== 'boolean') err(path, '请使用可保存的 JSON 值')
    if (element) {
      const { id, type, styleRef } = value
      if (ids.has(id)) err(path + '.id', '重复 ID，请为图元另取名称，已见 ' + ids.get(id).path + '.id')
      ids.set(id, { type, path })
      if (styleRef && !Object.hasOwn(doc.styles || {}, styleRef))
        err(path + '.styleRef', '请在 styles 定义该样式或删除引用')
      if (type === 'path') checkPath(value.d, path + '.d')
      if (type === 'image' && !/^data:image\/(?:png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/)/.test(value.src)) {
        err(path + '.src', '文件签名与 MIME 不一致，请重新导入 PNG 或 JPEG')
      }
      if (type === 'arrow') references.push([value, path])
    }
  }
  check(doc, schema, '$', 0)
  for (const [arrow, path] of references) {
    for (const key of ['from', 'to']) {
      const target = ids.get(arrow[key])
      if (!target || target.type === 'arrow')
        err(path + '.' + key, '请引用已存在的非箭头图元 ID，当前为 ' + arrow[key])
    }
    if (arrow.from === arrow.to) err(path + '.to', '请为箭头选择不同的起点与终点')
  }
  return doc
}
