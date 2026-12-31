import { TeX } from 'mathjax-full/js/input/tex.js'
import { SVG } from 'mathjax-full/js/output/svg.js'
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js'
import { HTMLHandler } from 'mathjax-full/js/handlers/html/HTMLHandler.js'
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js'
import 'mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js'

// Only a small mathematical language reaches TeX. The chosen packages are
// bundled statically. There is no autoloader, extension loader or HTML input.
const commands = new Set(
  `
  alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa varkappa
  lambda mu nu xi pi varpi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega
  Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega
  frac dfrac tfrac binom dbinom tbinom sqrt sum prod coprod int iint iiint oint
  bigcup bigcap bigoplus bigotimes bigvee bigwedge bigodot limits nolimits
  sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh coth exp log ln lg
  lim limsup liminf max min sup inf arg dim det ker gcd deg Pr mod bmod pmod
  times div cdot circ ast star bullet pm mp oplus otimes odot oslash ominus diamond
  partial nabla infty ell hbar imath jmath Re Im prime angle perp parallel sim simeq
  approx equiv cong propto asymp neq ne le leq ge geq lt gt ll gg prec succ preceq succeq
  lesssim gtrsim leqslant geqslant nleq ngeq
  in notin ni forall exists nexists neg emptyset varnothing subset subseteq supset supseteq
  subsetneq supsetneq cup cap setminus smallsetminus mid nmid land lor lnot wedge vee
  to mapsto gets implies iff rightarrow leftarrow leftrightarrow Rightarrow Leftarrow
  Leftrightarrow longrightarrow longleftarrow longleftrightarrow Longrightarrow Longleftarrow
  Longleftrightarrow uparrow downarrow updownarrow xrightarrow xleftarrow
  ldots cdots dots ddots vdots therefore because top bot triangle checkmark
  left right middle big Big bigg Bigg bigl bigr Bigl Bigr biggl biggr Biggl Biggr
  langle rangle lceil rceil lfloor rfloor lbrace rbrace vert Vert lvert rvert lVert rVert
  hat widehat bar overline underline tilde widetilde vec dot ddot check breve acute grave
  overbrace underbrace overrightarrow overleftarrow overset underset stackrel
  mathbf mathit mathrm mathsf mathtt mathbb mathcal mathfrak boldsymbol
  mathop mathbin mathrel mathord operatorname text textit textbf textrm
  displaystyle textstyle scriptstyle scriptscriptstyle quad qquad thinspace
  begin end
`
    .trim()
    .split(/\s+/),
)
const escapes = new Set([' ', ',', ':', ';', '!', '|', '{', '}', '%', '#', '&', '_', '\\'])
const environment =
  /^\s*\{(matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|smallmatrix|cases|aligned|gathered)\}/

function check(ok, message) {
  if (!ok) throw Error(message)
}

function checkLatex(source) {
  check(
    typeof source === 'string' && source.length <= 512 && source.trim(),
    '请输入 1 至 512 字符的 LaTeX 公式',
  )
  check(!source.includes('$'), '只输入公式主体，不需要 $ 定界符')
  check(
    !/\^\^|(?:https?|javascript|file|data|blob):|<\/?(?:script|iframe|img|svg|object|a\s)\b/i.test(source),
    '公式中不支持转义编码、链接或标签',
  )
  const env = []
  let depth = 0,
    delimiters = 0,
    count = 0,
    rows = 0,
    cells = 0
  for (let i = 0; i < source.length; i++) {
    const c = source[i]
    if (c === '\\') {
      const rest = source.slice(i + 1)
      const cmd = /^[A-Za-z]+/.exec(rest)?.[0] ?? rest[0]
      check(cmd && (commands.has(cmd) || escapes.has(cmd)), '不支持的公式命令 \\' + (cmd ?? ''))
      check(++count <= 128, '请将公式命令数控制在 128 以内')
      i += cmd.length
      if (cmd === 'begin' || cmd === 'end') {
        const match = source.slice(i + 1).match(environment)
        check(match, '只支持矩阵、分段函数及对齐公式环境')
        if (cmd === 'begin') {
          env.push(match[1])
          check(env.length <= 4, '公式环境最多嵌套 4 层')
        } else check(env.pop() === match[1], '请检查公式环境是否成对')
        i += match[0].length
      } else if (cmd === '\\') {
        check(
          env.length && ++rows <= 16 && !/^\s*\[/.test(source.slice(i + 1)),
          '换行仅可在公式环境中使用，最多 16 次，不支持自定义行距',
        )
      } else if (cmd === 'left') {
        check(++delimiters <= 16, '请减少左右定界符的嵌套')
      } else if (cmd === 'right') check(--delimiters >= 0, '请检查左右定界符是否成对')
    } else if (c === '{') check(++depth <= 16, '公式花括号最多嵌套 16 层')
    else if (c === '}') check(--depth >= 0, '请检查公式花括号是否成对')
    else if (c === '&') check(env.length && ++cells <= 64, '列分隔符仅可在公式环境中使用，最多 64 次')
    else
      check(
        /[A-Za-z0-9+\-=()_^\[\]<>'.!?,:;/|*~ \r\n\t\u0370-\u03ff\u2190-\u22ff±×÷…]/.test(c),
        '公式含不支持的字符，请改用数学命令或将说明作为普通文字插入',
      )
  }
  check(!(env.length || depth || delimiters), '请检查公式中的花括号、左右定界符和环境是否成对')
}

const adaptor = liteAdaptor()
let mathDocument
function typeset(latex) {
  mathDocument ??= new HTMLHandler(adaptor).create('', {
    InputJax: new TeX({
      packages: ['base', 'ams', 'boldsymbol'],
      maxBuffer: 2048,
      maxMacros: 128,
      formatError: (_, e) => {
        throw Error(e.message)
      },
    }),
    OutputJax: new SVG({ fontCache: 'none' }),
  })
  try {
    const container = mathDocument.convert(latex, { display: true })
    return adaptor.firstChild(container)
  } catch (e) {
    // Discard incomplete parser state before the next edit.
    mathDocument = undefined
    throw Error('LaTeX 排版失败，请检查命令及参数。' + e.message)
  }
}

const attr = (el, key) => adaptor.getAttribute(el, key)
const number = (el, key) => Number(attr(el, key) ?? 0)
const round = (v) => Math.round(v * 10000) / 10000
const invalid = '无法将该公式转为离线矢量图，请简化表达式或改用常用数学命令'
function viewBox(el) {
  const box = (attr(el, 'viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  check(box.length === 4 && box.every(Number.isFinite) && box[2] > 0 && box[3] > 0, invalid)
  return box
}

// MathJax's TeX SVG font uses only axis-aligned scale and translation,
// including the root's Y reflection and smaller superscript glyphs.
function transform(parent, raw = '') {
  let [sx, sy, x, y] = parent
  let index = 0
  for (const match of raw.matchAll(/(translate|scale)\(([^()]+)\)/g)) {
    check(!raw.slice(index, match.index).trim(), invalid)
    index = match.index + match[0].length
    const args = match[2]
      .trim()
      .split(/[\s,]+/)
      .map(Number)
    check(args.length <= 2 && args.every(Number.isFinite), invalid)
    if (match[1] === 'scale') {
      sx *= args[0]
      sy *= args[1] ?? args[0]
    } else {
      x += sx * args[0]
      y += sy * (args[1] ?? 0)
    }
  }
  check(!raw.slice(index).trim(), invalid)
  return [sx, sy, x, y]
}

function rectangle(matrix, left, top, w, h) {
  const [sx, sy, x, y] = matrix
  return {
    x: x + sx * left + Math.min(0, sx * w),
    y: y + sy * top + Math.min(0, sy * h),
    w: Math.abs(sx * w),
    h: Math.abs(sy * h),
  }
}

// Transform absolute font commands directly. Path coordinates always come
// from the bundled font, never from source text. The control-point envelope
// gives each child a local selection box even after the group is dissolved.
function glyph(d, matrix, clip) {
  const min = [Infinity, Infinity],
    max = [-Infinity, -Infinity]
  const parts = []
  let axis = 0,
    fixed = false,
    index = 0
  for (const match of d.matchAll(/[MLHVQTZ]|-?\d+(?:\.\d+)?/g)) {
    check(!d.slice(index, match.index).trim(), invalid)
    index = match.index + match[0].length
    const token = match[0]
    if (/^[A-Z]/.test(token)) {
      fixed = token === 'V' || token === 'H'
      axis = token === 'V' ? 1 : 0
      parts.push(token)
    } else {
      let p = matrix[axis + 2] + Number(token) * matrix[axis]
      // Only straight extender pieces of tall delimiters and wide accents
      // use a nested viewport. Constrain the ends to the overlap region.
      if (clip) p = Math.min(clip[axis + 2], Math.max(clip[axis], p))
      min[axis] = Math.min(min[axis], p)
      max[axis] = Math.max(max[axis], p)
      parts.push([axis, p])
      if (!fixed) axis = 1 - axis
    }
  }
  check(!d.slice(index).trim() && parts[0] === 'M', invalid)
  const [x, y] = min,
    w = round(max[0] - x),
    h = round(max[1] - y)
  check(w >= 0.001 && h >= 0.001, invalid)
  const local = parts.map((v) => (typeof v === 'string' ? v : round(v[1] - min[v[0]]))).join(' ')
  return { type: 'path', x, y, w, h, d: local }
}

function convert(svg, fontSize, id) {
  check(adaptor.kind(svg) === 'svg', invalid)
  const [left, top, w, h] = viewBox(svg)
  const unit = fontSize / 1000,
    children = []
  let x = 0,
    y = 0,
    right = w * unit,
    bottom = h * unit,
    length = 0
  function visit(el, parent, clip) {
    const tag = adaptor.kind(el)
    check(attr(el, 'data-mml-node') !== 'merror', invalid)
    const m = transform(parent, attr(el, 'transform'))
    if (tag === 'svg' || tag === 'g') {
      if (tag === 'svg') {
        const [vx, vy, vw, vh] = viewBox(el),
          px = number(el, 'x'),
          py = number(el, 'y')
        check(number(el, 'width') === vw && number(el, 'height') === vh, invalid)
        const box = rectangle(m, px, py, vw, vh)
        clip = [box.x, box.y, box.x + box.w, box.y + box.h]
        m[2] += (px - vx) * m[0]
        m[3] += (py - vy) * m[1]
      }
      for (const child of adaptor.childNodes(el)) visit(child, m, clip)
      return
    }
    let item
    if (tag === 'path') {
      const d = attr(el, 'd')
      if (!d) return
      item = glyph(d, m, clip)
      length += item.d.length
    } else if (tag === 'rect') {
      const box = rectangle(m, number(el, 'x'), number(el, 'y'), number(el, 'width'), number(el, 'height'))
      if (!box.w || !box.h) return
      item = { type: 'rect', ...box, w: round(box.w), h: round(box.h) }
    } else throw Error(invalid)
    check(children.length < 512 && length <= 1000000, '公式过于复杂，请拆成多个公式')
    x = Math.min(x, item.x)
    y = Math.min(y, item.y)
    right = Math.max(right, item.x + item.w)
    bottom = Math.max(bottom, item.y + item.h)
    children.push({ id: id + '_g' + children.length, ...item })
  }
  const initial = [unit, unit, -left * unit, -top * unit]
  for (const child of adaptor.childNodes(svg)) visit(child, initial)
  check(children.length, '请至少输入一个可见的数学符号')
  check(right - x <= 100000 && bottom - y <= 100000, '公式尺寸过大，请减小字号或拆分公式')
  for (const n of children) {
    n.x = round(n.x - x)
    n.y = round(n.y - y)
  }
  return { w: round(right - x), h: round(bottom - y), children }
}

export function formula(params, id = 'formula') {
  check(
    typeof id === 'string' && /^[A-Za-z_][A-Za-z0-9_.:-]{0,99}$/.test(id),
    '公式 ID 请以字母或下划线起始，最长 100 字符',
  )
  const { latex, fontSize = 24, color = '#202C47' } = params ?? {}
  checkLatex(latex)
  check(Number.isFinite(fontSize) && fontSize >= 1 && fontSize <= 512, '公式字号需为 1 至 512 的数值')
  check(
    typeof color === 'string' && /^#(?:[a-f0-9]{3}|[a-f0-9]{6})$/i.test(color),
    '公式颜色请使用 #RGB 或 #RRGGBB',
  )
  const geometry = convert(typeset(latex), fontSize, id)
  return {
    id,
    type: 'group',
    name: 'LaTeX 公式',
    x: 0,
    y: 0,
    ...geometry,
    style: { fill: color, stroke: 'none', strokeWidth: 0, radius: 0 },
    meta: { component: { kind: 'formula', params: { latex, fontSize, color } } },
  }
}
