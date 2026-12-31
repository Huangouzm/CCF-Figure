import { jsPDF } from 'jspdf'
import { svg2pdf } from 'svg2pdf.js'
import { normal, bold } from './export-font.js'

export function createPDF(size) {
  const width = size.width * 0.75,
    height = size.height * 0.75
  return new jsPDF({
    unit: 'pt',
    format: [width, height],
    orientation: width > height ? 'landscape' : 'portrait',
    putOnlyUsedFonts: true,
    compress: true,
    floatPrecision: 8,
  })
}

// jsPDF's standard fonts cannot represent common scientific superscripts.
// Resolve glyph coverage explicitly to avoid silently emitting missing text.
export function pdfTypesetter(pdf, userFont) {
  const loaded = new Map()
  function getFont(family, weight, bytes) {
    const key = family + '-' + weight
    if (!loaded.has(key)) {
      const file = key + '.ttf'
      pdf.addFileToVFS(file, bytes)
      pdf.addFont(file, family, weight)
      const info = pdf.getFont(family, weight).metadata
      if (!info?.characterToGlyph) throw Error('无法解析所选字体，请提供静态 TrueType 字体或用打印功能')
      loaded.set(key, { family, weight, info })
    }
    return loaded.get(key)
  }
  return function makeRuns(line, weight, id) {
    const runs = []
    for (const char of line.replaceAll('\t', ' ')) {
      const code = char.codePointAt(0)
      let font
      if (userFont) font = getFont('sfiguser', 'normal', userFont)
      if (!font?.info.characterToGlyph(code)) {
        font = getFont('sfigsans', weight, weight === 'bold' ? bold : normal)
      }
      if (code > 65535 || !font.info.characterToGlyph(code)) {
        throw Error(
          `图元 ${id} 的“${char}”缺少 PDF 字形。请选择含该字符的本地 TTF，或使用打印功能保存 PDF。`,
        )
      }
      if (runs.at(-1)?.font !== font) runs.push({ font, text: '' })
      runs.at(-1).text += char
    }
    return runs
  }
}

function prepareLabels(root, pdf, userFont) {
  const makeRuns = pdfTypesetter(pdf, userFont)
  const measure = document.createElement('canvas').getContext('2d')
  for (const el of root.querySelectorAll('text')) {
    const text = el.textContent
    const weight = el.getAttribute('font-weight')
    const size = Number(el.getAttribute('font-size'))
    const anchor = el.getAttribute('text-anchor')
    const x = Number(el.getAttribute('x'))
    measure.font = `${weight} ${size}px ${el.getAttribute('font-family')}`
    const width = measure.measureText(text).width
    const left = x - width * (anchor === 'middle' ? 0.5 : anchor === 'end' ? 1 : 0)
    const style = weight === 'bold' || +weight >= 600 ? 'bold' : 'normal'
    const runs = makeRuns(text, style, el.parentElement.getAttribute('data-id'))
    let natural = 0
    for (const run of runs) {
      pdf.setFont(run.font.family, run.font.weight)
      pdf.setFontSize(size)
      run.start = natural
      natural += pdf.getTextWidth(run.text)
    }
    // Match the original browser-measured label width and alignment even when
    // the embedded font has different advances. Keep text selectable in PDF.
    const scale = natural > 0 && width > 0 ? width / natural : 1
    for (const run of runs) {
      const copy = el.cloneNode(false)
      copy.textContent = run.text
      copy.setAttribute('font-family', run.font.family)
      // svg2pdf skips the weight argument for its default 'normal'. jsPDF
      // would then inherit the last weight, even after restoring SVG state.
      copy.setAttribute('font-weight', run.font.weight === 'bold' ? '700' : '400')
      copy.setAttribute('text-anchor', 'start')
      copy.setAttribute('x', String(run.start))
      copy.setAttribute('transform', `matrix(${scale} 0 0 1 ${left} 0)`)
      el.before(copy)
    }
    el.remove()
  }
}

function normalizeAlpha(root) {
  for (const el of root.querySelectorAll('[fill],[stroke],[stop-color]')) {
    for (const attr of ['fill', 'stroke', 'stop-color']) {
      const color = el.getAttribute(attr)
      if (!color || !/^#(?:[\da-f]{4}|[\da-f]{8})$/i.test(color)) continue
      const hex = color.length === 5 ? [...color.slice(1)].map((c) => c + c).join('') : color.slice(1)
      el.setAttribute(attr, '#' + hex.slice(0, 6))
      el.setAttribute(
        (attr === 'stop-color' ? 'stop' : attr) + '-opacity',
        String(parseInt(hex.slice(-2), 16) / 255),
      )
    }
    if (el.getAttribute('stroke-width') === '0') el.setAttribute('stroke', 'none')
  }
}

export async function readFont(file) {
  if (!file) return undefined
  if (file.size > 50 * 1024 * 1024 || !file.name.toLowerCase().endsWith('.ttf'))
    throw Error('请选用不超过 50 MiB 的静态 .ttf 文件')
  const signature = new DataView(await file.slice(0, 4).arrayBuffer())
  if (signature.byteLength < 4 || signature.getUint32(0) !== 65536) throw Error('请选择静态 TrueType 字体')
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result.split(',')[1])
    reader.onerror = () => reject(Error('读取本地字体失败'))
    reader.readAsDataURL(file)
  })
}

export async function exportPDF(svg, size, file) {
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
  if (root.localName !== 'svg') throw Error('SVG 解析失败')
  const pdf = createPDF(size)
  prepareLabels(root, pdf, await readFont(file))
  normalizeAlpha(root)
  await svg2pdf(root, pdf, {
    width: size.width * 0.75,
    height: size.height * 0.75,
    loadExternalStyleSheets: false,
  })
  return pdf.output('blob')
}

// The browser print path uses original fonts and SVG. No content is sent to a
// service. The user chooses the printer or Save as PDF in the system dialog.
export async function printSVG(svg, size) {
  const page = document.createElement('div')
  page.id = 'sfig-print-sheet'
  const style = document.createElement('style')
  style.textContent = `
    #sfig-print-sheet {display:none}
    @page {size:${size.width}px ${size.height}px;margin:0}
    @media print {
      html,body {margin:0!important;padding:0!important;width:${size.width}px;height:${size.height}px;overflow:hidden}
      body > :not(#sfig-print-sheet), dialog::backdrop {display:none!important}
      #sfig-print-sheet {display:block;line-height:0;print-color-adjust:exact;-webkit-print-color-adjust:exact}
      #sfig-print-sheet svg {display:block}
    }`
  page.innerHTML = svg
  document.head.append(style)
  document.body.append(page)
  const cleanup = () => {
    page.remove()
    style.remove()
  }
  try {
    await document.fonts.ready
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    window.addEventListener('afterprint', cleanup, { once: true })
    window.print()
  } catch (err) {
    cleanup()
    throw err
  }
}
