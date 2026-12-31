import {
  createElement,
  House,
  FolderClosed,
  FolderPlus,
  FolderOpen,
  FolderInput,
  Shapes,
  Star,
  Heart,
  LayoutGrid,
  List,
  Rows3,
  FilePlus2,
  FileText,
  GitBranch,
  Image,
  Images,
  Clock3,
  Palette,
  Package,
  BookOpen,
  ChevronRight,
  ChevronDown,
  ArrowRight,
  ArrowLeft,
  PanelLeft,
  PanelsTopLeft,
  Columns2,
  Plus,
  Check,
  Download,
  Upload,
  Search,
  X,
  Settings2,
  Trash2,
  PencilLine,
  Pin,
  PinOff,
  Ellipsis,
  Copy,
  Layers,
  Grip,
  CheckSquare,
  RefreshCw,
  FileArchive,
  FolderSearch,
  CircleHelp,
  Undo2,
  History,
  Move,
  Tags,
  SquareArrowOutUpRight,
  RotateCcw,
  Files,
  ArrowUpRight,
  Library,
  BookOpenText,
  LockKeyhole,
  PanelRight,
  HardDrive,
} from 'lucide'
import { esc, toast } from './ui.js'
import { render } from './engine/index.js'
const symbols = {
  House,
  FolderClosed,
  FolderPlus,
  FolderOpen,
  FolderInput,
  Shapes,
  Star,
  Heart,
  LayoutGrid,
  List,
  Rows3,
  FilePlus2,
  FileText,
  GitBranch,
  Image,
  Images,
  Clock3,
  Palette,
  Package,
  BookOpen,
  ChevronRight,
  ChevronDown,
  ArrowRight,
  ArrowLeft,
  PanelLeft,
  PanelsTopLeft,
  Columns2,
  Plus,
  Check,
  Download,
  Upload,
  Search,
  X,
  Settings2,
  Trash2,
  PencilLine,
  Pin,
  PinOff,
  Ellipsis,
  Copy,
  Layers,
  Grip,
  CheckSquare,
  RefreshCw,
  FileArchive,
  FolderSearch,
  CircleHelp,
  Undo2,
  History,
  Move,
  Tags,
  SquareArrowOutUpRight,
  RotateCcw,
  Files,
  ArrowUpRight,
  Library,
  BookOpenText,
  LockKeyhole,
  PanelRight,
  HardDrive,
}
export function glyph(k, n = 17) {
  return createElement(symbols[k], { width: n, height: n, 'stroke-width': 1.75 }).outerHTML
}
export function button(action, symbol, label = '', classes = '', title = label) {
  return (
    '<button class="' +
    classes +
    '" data-go="' +
    esc(action) +
    '" title="' +
    esc(title) +
    '" aria-label="' +
    esc(title) +
    '">' +
    (symbol ? glyph(symbol) : '') +
    (label ? '<span>' + esc(label) + '</span>' : '') +
    '</button>'
  )
}
export const warn = (e) => toast(String(e.message || e), true)
export const htmlPic = (doc) =>
  '<img decoding="async" alt="" src="data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(render(doc)) +
  '">'
export const act =
  (fn) =>
  (...args) =>
    Promise.resolve()
      .then(() => fn(...args))
      .catch(warn)
export const choices = (arr, value) =>
  arr
    .map(
      ([k, v]) =>
        '<option value="' + esc(k) + '" ' + (k === value ? 'selected' : '') + '>' + esc(v) + '</option>',
    )
    .join('')
export function ask(title, body, buttons = ['确定'], setup = null, width = 460) {
  const d = document.createElement('dialog')
  d.className = 'ws-dialog'
  d.style.width = width + 'px'
  d.innerHTML =
    '<header><h2>' +
    esc(title) +
    '</h2>' +
    button('cancel', 'X', '', '', '关闭') +
    '</header><div class="body">' +
    body +
    '</div><footer><div class="push"></div><button data-go="cancel">取消</button>' +
    buttons
      .map(
        (b, i) =>
          '<button data-choice="' +
          i +
          '" class="' +
          (i === 0 ? 'primary' : 'outline') +
          '">' +
          esc(b) +
          '</button>',
      )
      .reverse()
      .join('') +
    '</footer>'
  document.body.append(d)
  return new Promise((resolve) => {
    function complete(index) {
      const result = index < 0 ? null : { index, d, value: d.querySelector('input')?.value }
      d.close()
      d.remove()
      resolve(result)
    }
    d.oncancel = (e) => {
      e.preventDefault()
      complete(-1)
    }
    d.addEventListener('click', (e) => {
      if (e.target.closest('[data-go=cancel]')) return complete(-1)
      const target = e.target.closest('[data-choice]')
      if (target) complete(+target.dataset.choice)
    })
    d.onkeydown = (e) => {
      if (!e.isComposing && e.key === 'Enter' && e.target.matches('input:not([type=checkbox])')) {
        e.preventDefault()
        d.querySelector('[data-choice="0"]')?.click()
      }
    }
    setup?.(d, complete)
    d.showModal()
    d.querySelector('input:not([type=checkbox])')?.select()
  })
}
export const confirm = async (m) => !!(await ask('请确认', '<p>' + esc(m) + '</p>'))
export const prompt = async (m, v = '') =>
  (await ask(m, '<input autofocus aria-label="' + esc(m) + '" value="' + esc(v) + '">'))?.value?.trim() ||
  null
export const readFiles = (accept = '', multiple = false, dir = false) =>
  new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = multiple
    input.webkitdirectory = dir
    input.hidden = true
    document.body.append(input)
    input.onchange = () => {
      resolve([...input.files])
      input.remove()
    }
    input.oncancel = () => {
      resolve([])
      input.remove()
    }
    input.click()
  })
export function popup(target, actions) {
  document.querySelector('.ws-popup')?.remove()
  const el = document.createElement('div')
  el.className = 'ws-popup'
  for (const [label, run, symbol] of actions.filter(Boolean)) {
    const b = document.createElement('button')
    b.innerHTML = (symbol ? glyph(symbol, 16) : '') + esc(label)
    b.onclick = act(async () => {
      el.remove()
      await run()
    })
    el.append(b)
  }
  document.body.append(el)
  const r = target.getBoundingClientRect?.() || { left: target.clientX, bottom: target.clientY }
  el.style.left = Math.max(4, Math.min(innerWidth - el.offsetWidth - 8, r.left)) + 'px'
  el.style.top = Math.max(4, Math.min(innerHeight - el.offsetHeight - 8, r.bottom + 5)) + 'px'
  el.querySelector('button')?.focus()
}
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('.ws-popup')) document.querySelector('.ws-popup')?.remove()
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') document.querySelector('.ws-popup')?.remove()
})
