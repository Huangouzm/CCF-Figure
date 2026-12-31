import {
  createElement,
  MousePointer2,
  Hand,
  Square,
  Circle,
  Triangle,
  Type,
  Waypoints,
  PenTool,
  Pencil,
  Image,
  MoveUpRight,
  ArrowRight,
  ArrowDownToLine,
  ChevronDown,
  ChevronRight,
  FilePlus2,
  FolderOpen,
  Save,
  FileJson,
  Undo2,
  Redo2,
  Download,
  Layers,
  Group,
  Box,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  Minus,
  Plus,
  Maximize,
  Columns2,
  Trash2,
  X,
  Settings2,
  Copy,
  Scissors,
  CopyPlus,
  Search,
  Check,
  PanelLeft,
  AlignStartVertical,
  AlignEndVertical,
  AlignCenterVertical,
  AlignStartHorizontal,
  AlignEndHorizontal,
  AlignCenterHorizontal,
  AlignHorizontalSpaceAround,
  AlignVerticalSpaceAround,
  Grid2x2,
  BringToFront,
  SendToBack,
  ArrowUp,
  ArrowDown,
  Workflow,
  Ungroup,
  SlidersHorizontal,
  ScanLine,
  ChartSpline,
  ChartColumn,
  ChartScatter,
  Table2,
  Blocks,
  Variable,
  Grid3x3,
  Ruler,
  Magnet,
  BookmarkPlus,
  Keyboard,
  Palette,
  SquareDashed,
  FileText,
  Scan,
  ClipboardPaste,
  CodeXml,
  History,
  Sparkles,
  SquareMousePointer,
  Ellipsis,
  FileDown,
  CheckCheck,
  LockKeyhole,
  PanelRight,
  Component,
  FlipHorizontal2,
  Focus,
  CircleHelp,
  ListTree,
  FileInput,
} from 'lucide'
const icons = {
  select: MousePointer2,
  hand: Hand,
  rect: Square,
  ellipse: Circle,
  polygon: Triangle,
  text: Type,
  polyline: Waypoints,
  path: PenTool,
  free: Pencil,
  image: Image,
  arrow: MoveUpRight,
  right: ArrowRight,
  download: ArrowDownToLine,
  down: ChevronDown,
  next: ChevronRight,
  new: FilePlus2,
  open: FolderOpen,
  save: Save,
  source: FileJson,
  undo: Undo2,
  redo: Redo2,
  export: Download,
  layers: Layers,
  group: Group,
  box: Box,
  show: Eye,
  hide: EyeOff,
  lock: Lock,
  unlock: LockOpen,
  minus: Minus,
  plus: Plus,
  fit: Maximize,
  compare: Columns2,
  delete: Trash2,
  close: X,
  settings: Settings2,
  copy: Copy,
  cut: Scissors,
  duplicate: CopyPlus,
  search: Search,
  check: Check,
  leftPanel: PanelLeft,
  left: AlignStartVertical,
  rightAlign: AlignEndVertical,
  center: AlignCenterVertical,
  top: AlignStartHorizontal,
  bottom: AlignEndHorizontal,
  middle: AlignCenterHorizontal,
  spaceX: AlignHorizontalSpaceAround,
  spaceY: AlignVerticalSpaceAround,
  grid: Grid2x2,
  front: BringToFront,
  back: SendToBack,
  up: ArrowUp,
  below: ArrowDown,
  network: Workflow,
  ungroup: Ungroup,
  tune: SlidersHorizontal,
  scan: ScanLine,
  line: ChartSpline,
  bar: ChartColumn,
  scatter: ChartScatter,
  heat: Table2,
  blocks: Blocks,
  formula: Variable,
  matrix: Grid3x3,
  ruler: Ruler,
  snap: Magnet,
  bookmark: BookmarkPlus,
  keys: Keyboard,
  palette: Palette,
  area: SquareDashed,
  block: FileText,
  crop: Scan,
  paste: ClipboardPaste,
  code: CodeXml,
  draft: History,
  ai: Sparkles,
  pick: SquareMousePointer,
  more: Ellipsis,
  file: FileDown,
  done: CheckCheck,
  local: LockKeyhole,
  rightPanel: PanelRight,
  component: Component,
  flip: FlipHorizontal2,
  focus: Focus,
  help: CircleHelp,
  tree: ListTree,
  import: FileInput,
}
export const $ = (s) => document.querySelector(s)
export const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const cache = {}
export function icon(k, n = 17) {
  return (cache[k + n] ??= createElement(icons[k] || Square, {
    width: n,
    height: n,
    'stroke-width': 1.8,
  }).outerHTML)
}
export function btn(id, title, symbol = id, label = '', classes = '', disabled = false) {
  return `<button data-act="${esc(id)}" title="${esc(title)}" aria-label="${esc(title)}" class="${classes}" ${disabled ? 'disabled' : ''}>${symbol ? icon(symbol) : ''}${label ? `<span>${esc(label)}</span>` : ''}</button>`
}
let timeout
export function toast(s, err = false) {
  clearTimeout(timeout)
  const el = $('#toast')
  el.textContent = s
  el.className = err ? 'error visible' : 'visible'
  timeout = setTimeout(() => (el.className = ''), err ? 5400 : 2400)
}
const saveBridge = globalThis.webkit?.messageHandlers?.ccfSave
export const desktop = Boolean(saveBridge)
if (desktop)
  globalThis.ccfSaveResult = (success, filename) => {
    if (success) toast('已保存 ' + filename)
  }
export function download(name, content, type = 'application/json') {
  const blob = content instanceof Blob ? content : new Blob([content], { type })
  if (desktop) {
    const reader = new FileReader()
    reader.onerror = () => toast('文件读取失败，请重试', true)
    reader.onload = () => {
      try {
        saveBridge.postMessage({ name, data: reader.result })
      } catch (error) {
        toast('保存失败 ' + error.message, true)
      }
    }
    reader.readAsDataURL(blob)
    return
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.download = name
  a.href = url
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
export const num = (n) => Math.round(n * 100) / 100
export function field(label, key, v, type = 'number', attrs = '') {
  return `<label class="field"><span>${esc(label)}</span><input data-field="${key}" aria-label="${esc(label)}" type="${type}" value="${esc(type === 'number' ? num(v) : v)}" ${type === 'number' ? 'step="any"' : ''} ${attrs}></label>`
}
export function choice(label, key, v, options) {
  return `<label class="field"><span>${esc(label)}</span><select aria-label="${esc(label)}" data-field="${key}">${options
    .map((o) => {
      const [k, t] = Array.isArray(o) ? o : [o, o]
      return `<option value="${esc(k)}" ${v === k ? 'selected' : ''}>${esc(t)}</option>`
    })
    .join('')}</select></label>`
}
export function color(label, key, v) {
  let c = v || 'none'
  const hex =
    c === 'white'
      ? '#ffffff'
      : /^#[0-9a-f]{3}$/i.test(c)
        ? '#' + [...c.slice(1)].map((t) => t + t).join('')
        : /^#[0-9a-f]{6}/i.test(c)
          ? c.slice(0, 7)
          : '#000000'
  return `<label class="field color"><span>${esc(label)}</span><input type="color" aria-label="${esc(label)}" data-field="${key}" value="${hex}"><input type="text" data-field="${key}" value="${esc(c)}"></label>`
}
export function modal(title, body, ok, onOK, width = 580, buttons = '') {
  const d = $('#dialog')
  d.style.width = width + 'px'
  d.innerHTML = `<header><h2>${esc(title)}</h2>${btn('cancel', '关闭', 'close')}</header><div class="body">${body}</div><p id="error" role="alert"></p>
  <footer>${buttons}<div class="push"></div>${btn('cancel', '取消', null, ok ? '取消' : '关闭')}${ok ? btn('ok', ok, null, ok, 'primary') : ''}</footer>`
  d.querySelectorAll('[data-act="cancel"]').forEach((b) => (b.onclick = () => d.close()))
  if (ok)
    d.querySelector('[data-act="ok"]').onclick = async () => {
      try {
        if ((await onOK()) !== false) d.close()
      } catch (e) {
        $('#error').textContent = e.message
      }
    }
  if (!d.open) d.showModal()
}
