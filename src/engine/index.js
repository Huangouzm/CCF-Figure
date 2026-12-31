import { parseJSON } from './json.js'
import { validate } from './validate.js'

export { parseJSON, validate }
export { layout, inverse, multiply, textSize, transformPoint } from './layout.js'
export { render, escapeXML } from './render.js'
export { schema } from './schema.js'
export const parse = (text) => validate(parseJSON(text))
export const serialize = (doc) => JSON.stringify(validate(doc), null, 2) + '\n'

// Copy only the path to the changed element. The editor treats snapshots as immutable.
export function patch(doc, id, changes) {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) {
    throw new Error('$.changes 请提供图元字段对象')
  }
  if (Object.hasOwn(changes, 'id') || Object.hasOwn(changes, 'type')) {
    throw new Error('$.changes 请保留原图元的 id 与 type')
  }
  let found = false
  function edit(elements) {
    for (let i = 0; i < elements.length; i++) {
      const node = elements[i]
      let updated
      if (node.id === id) {
        found = true
        updated = { ...node, ...changes }
        if (changes.style && typeof changes.style === 'object' && !Array.isArray(changes.style)) {
          updated.style = { ...node.style, ...changes.style }
        }
      } else if (node.children) {
        const children = edit(node.children)
        if (found) updated = { ...node, children }
      }
      if (found) {
        const next = elements.slice()
        next[i] = updated
        return next
      }
    }
    return elements
  }
  const elements = edit(doc.elements)
  if (!found) throw new Error('$.id 未找到图元，请核对 ID ' + id)
  return validate({ ...doc, elements })
}
