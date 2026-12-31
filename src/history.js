import { validate } from './engine/index.js'
export class Editor {
  constructor(doc) {
    this.doc = validate(doc)
    this.selected = []
    this.past = []
    this.future = []
  }
  snapshot() {
    return { doc: this.doc, selected: this.selected }
  }
  commit(doc, selected = this.selected) {
    validate(doc)
    if (JSON.stringify(doc) === JSON.stringify(this.doc)) return false
    this.past.push(this.snapshot())
    if (this.past.length > 80) this.past.shift()
    this.doc = doc
    this.selected = selected
    this.future = []
    return true
  }
  edit(fn, selected) {
    const d = structuredClone(this.doc)
    fn(d)
    return this.commit(d, selected)
  }
  step(redo = false) {
    const [src, dst] = redo ? [this.future, this.past] : [this.past, this.future]
    if (!src.length) return false
    dst.push(this.snapshot())
    Object.assign(this, src.pop())
    return true
  }
}
