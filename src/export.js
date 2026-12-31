import { layout } from './engine/index.js'
import { choice, desktop, download, esc, field, icon, modal, num, toast } from './ui.js'
import { exportRegion, exportSVG, exportSize, preflight, pngDensity } from './export-geometry.js'
import { createPDF, pdfTypesetter, exportPDF, printSVG } from './export-pdf.js'

const svgBlob = (text) => new Blob([text], { type: 'image/svg+xml;charset=utf-8' })

export async function exportPNG(svg, size, dpi) {
  const url = URL.createObjectURL(svgBlob(svg))
  const canvas = document.createElement('canvas')
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    canvas.width = size.width
    canvas.height = size.height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('无法创建位图，请缩小尺寸后重试')
    ctx.drawImage(image, 0, 0, size.width, size.height)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw Error('PNG 编码失败，请缩小尺寸后重试')
    return pngDensity(new Uint8Array(await blob.arrayBuffer()), dpi)
  } finally {
    URL.revokeObjectURL(url)
    canvas.width = canvas.height = 0
  }
}

function controls(doc, ids, scope) {
  const scopes = [
    ['canvas', '整张画板'],
    ['content', '可见内容'],
    ['custom', '指定矩形'],
  ]
  if (ids.length) scopes.splice(1, 0, ['selection', '仅选中图元'])
  return `<div id="exportForm" style="display:grid;gap:12px">
    <div class="row">
      ${choice('格式', 'format', localStorage.getItem('ccf.format') || 'svg', [
        ['svg', 'SVG · 矢量'],
        ['png', 'PNG · 位图'],
        ['pdf', 'PDF · 矢量'],
      ])}
      ${choice('范围', 'scope', scope, scopes)}
    </div>
    <div class="row" id="exportRect">
      ${field('X', 'x', 0)}${field('Y', 'y', 0)}
      ${field('宽', 'w', doc.canvas.width)}${field('高', 'h', doc.canvas.height)}
    </div>
    <div class="row">
      ${choice('尺寸', 'preset', 'original', [
        ['original', '原始尺寸'],
        ['single', '单栏 85 mm'],
        ['double', '双栏 178 mm'],
        ['custom', '自定义'],
      ])}
      ${field('导出宽度 px', 'width', doc.canvas.width)}
      ${choice('dpi', 'dpi', '300', ['96', '150', '300', '600'])}
    </div>
    <div class="row wrap" style="gap:14px">
      <label class="row"><input type="checkbox" id="transparent">透明背景</label>
      <label class="row"><input type="checkbox" id="clipCanvas" checked>裁到画板内</label>
      <div class="push"></div><small id="exportSize"></small>
    </div>
    <div style="padding:10px;display:flex;justify-content:center;border-radius:8px;background:#eff1f6">
      <img id="exportPreview" alt="导出范围预览" style="display:block;object-fit:contain;max-width:100%;max-height:20vh;background:repeating-conic-gradient(#eee 0 25%,white 0 50%) 0/12px 12px;box-shadow:0 1px 4px #0002">
    </div>
    <div id="pdfOptions" style="display:grid;gap:8px">
      <label class="field"><span>嵌入本地字体</span><input type="file" accept=".ttf" id="pdfFont"></label>
      <p class="muted">导出 PDF 默认嵌入 DejaVu Sans，保留文字和图形。中文可选用含相应字形的静态 TTF。要保留系统字体或阴影，可用打印功能并另存为 PDF。</p>
    </div>
    <div id="preflight" style="overflow-wrap:anywhere;font-size:12px"></div>
  </div>`
}

function showIssues(el, issues) {
  if (!issues.length) {
    el.innerHTML = `<div class="row" style="color:#157252">${icon('check', 15)}字号、线宽、文字边界和首选字体检查通过</div>`
    return
  }
  const kinds = [...new Set(issues.map((i) => i.kind))]
  el.innerHTML = `<details><summary style="color:#915b17;cursor:pointer">导出前提示 · ${issues.length} 项（${kinds.join('、')}）</summary>
    <div style="max-height:120px;overflow:auto;margin-top:7px">${issues
      .slice(0, 200)
      .map((i) => `<div>${esc(i.id)}　${esc(i.detail)}</div>`)
      .join('')}
    ${issues.length > 200 ? '仅展示前 200 项' : ''}</div></details>`
}

export function exportDialog(doc, ids = [], scope = 'canvas') {
  const entries = layout(doc)
  let previewURL, checkPDF
  const file = (doc.name || '未命名图稿').replace(/[\\/:?*"<>|]/g, '_').slice(0, 80)
  modal(
    '导出插图',
    controls(doc, ids, scope),
    '下载',
    async () => {
      const { format, size, svg, dpi } = current()
      const label = ok.textContent
      ok.disabled = true
      ok.textContent = '生成中…'
      try {
        const output =
          format === 'svg'
            ? svgBlob(svg)
            : format === 'png'
              ? await exportPNG(svg, size, dpi)
              : await exportPDF(svg, size, find('#pdfFont').files[0])
        if (!ok.isConnected || !dialog.open) return false
        download(file + '.' + format, output)
        if (!desktop) toast('已生成 ' + format.toUpperCase())
      } finally {
        ok.disabled = false
        ok.textContent = label
      }
    },
    610,
    '<button type="button" class="outline" id="printPDF">打印…</button>',
  )
  const dialog = document.querySelector('#dialog')
  const find = (selector) => dialog.querySelector(selector)
  const get = (name) => find('[data-field="' + name + '"]')
  const value = (name) => get(name).value
  const ok = find('[data-act="ok"]')
  function current() {
    const format = value('format'),
      scope = value('scope'),
      dpi = +value('dpi')
    const region = exportRegion(
      doc,
      ids,
      {
        scope,
        clip: find('#clipCanvas').checked,
        rect: {
          x: get('x').valueAsNumber,
          y: get('y').valueAsNumber,
          w: get('w').valueAsNumber,
          h: get('h').valueAsNumber,
        },
      },
      entries,
    )
    const size = exportSize(region.area, {
      format,
      dpi,
      preset: value('preset'),
      width: get('width').valueAsNumber,
    })
    const svg = exportSVG(region, size, find('#transparent').checked)
    return { format, size, svg, dpi, region }
  }
  function update(e) {
    const format = value('format')
    if (e?.target === get('width')) get('preset').value = 'custom'
    get('dpi').parentElement.style.display = format === 'png' ? 'flex' : 'none'
    find('#exportRect').style.display = value('scope') === 'custom' ? 'flex' : 'none'
    find('#pdfOptions').style.display = format === 'pdf' ? 'grid' : 'none'
    find('#printPDF').style.display = format === 'pdf' ? 'inline-flex' : 'none'
    find('#clipCanvas').disabled = value('scope') === 'canvas'
    find('#error').textContent = ''
    try {
      const { size, svg, region } = current()
      if (value('preset') !== 'custom') get('width').value = num(size.width)
      find('#exportSize').textContent =
        `${num(size.width)} × ${num(size.height)} px · ${num(size.mmWidth)} mm 宽`
      const preview = find('#exportPreview')
      if (previewURL) URL.revokeObjectURL(previewURL)
      previewURL = URL.createObjectURL(svgBlob(svg))
      preview.src = previewURL
      preview.style.aspectRatio = String(size.width / size.height)
      preview.style.width = Math.min(540, (innerHeight * 0.2 * size.width) / size.height) + 'px'
      const issues = preflight(region.items, size.ptPerUnit)
      if (format === 'pdf' && !find('#pdfFont').files.length) {
        checkPDF ??= pdfTypesetter(createPDF(size))
        for (const { node, style } of region.items) {
          if (!node.text) continue
          const weight = style.fontWeight === 'bold' || +style.fontWeight >= 600 ? 'bold' : 'normal'
          try {
            checkPDF(node.text.replace(/[\n\r]/g, ' '), weight, node.id)
          } catch (err) {
            issues.unshift({ kind: 'PDF 字形', id: node.id, detail: err.message })
            break
          }
        }
      }
      showIssues(find('#preflight'), issues)
      ok.textContent = (desktop ? '保存 ' : '下载 ') + format.toUpperCase()
      ok.disabled = false
    } catch (err) {
      find('#error').textContent = err.message
      ok.disabled = true
    }
  }
  find('#exportForm').oninput = update
  find('#printPDF').onclick = async () => {
    try {
      const { svg, size } = current()
      await printSVG(svg, size)
    } catch (err) {
      find('#error').textContent = err.message
    }
  }
  dialog.addEventListener(
    'close',
    () => {
      if (previewURL) URL.revokeObjectURL(previewURL)
    },
    { once: true },
  )
  update()
}
