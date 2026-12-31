import { validate, parseJSON } from './engine/index.js'
import { field, color, btn, modal, download, $, esc } from './ui.js'
const props = ['fontFamily', 'fontSize', 'strokeWidth', 'color', 'fill', 'stroke']
export function applyTheme(doc, theme, override) {
  if (!theme || typeof theme !== 'object' || Array.isArray(theme)) throw Error('主题必须是 JSON 对象')
  for (const key of Object.keys(theme)) if (!props.includes(key)) throw Error('不支持的主题字段 ' + key)
  const next = structuredClone(doc)
  next.theme = { ...next.theme, ...theme }
  if (override) {
    const clear = (s) => {
      if (!s) return
      for (const key in theme) if (Object.hasOwn(theme, key)) delete s[key]
      if (theme.fill) delete s.gradient
    }
    const apply = (nodes) =>
      nodes.forEach((n) => {
        if (n.meta?.component?.kind === 'formula') return
        clear(n.style)
        if (n.children) apply(n.children)
      })
    Object.values(next.styles || {}).forEach(clear)
    apply(next.elements)
  }
  return validate(next)
}
export function themeDialog(doc, commit) {
  const defaults = {
    fontFamily: 'Arial, sans-serif',
    fontSize: 16,
    strokeWidth: 1.5,
    color: '#1e293b',
    fill: '#eef2ff',
    stroke: '#494689',
  }
  const labels = {
    fontFamily: '字体',
    fontSize: '字号',
    strokeWidth: '线宽',
    color: '文字',
    fill: '填充',
    stroke: '描边',
  }
  const controls = props
    .map((key) => {
      const value = doc.theme?.[key] ?? defaults[key]
      return `<div class="row"><input type="checkbox" id="use-${key}" ${doc.theme?.[key] !== undefined ? 'checked' : ''}>
    ${['color', 'fill', 'stroke'].includes(key) ? color(labels[key], key, value) : field(labels[key], key, value, key === 'fontFamily' ? 'text' : 'number')}</div>`
    })
    .join('')
  function read() {
    const theme = {}
    for (const k of props)
      if ($('#use-' + k).checked) {
        const fields = $('#theme').querySelectorAll('[data-field=' + k + ']'),
          el = fields[fields.length - 1]
        theme[k] = el.type === 'number' ? el.valueAsNumber : el.value
      }
    if (!Object.keys(theme).length) throw Error('请勾选需要应用的字段')
    return theme
  }
  modal(
    '全局主题',
    `<div id="theme">${controls}</div><label class="row"><input type="checkbox" id="forceTheme">同步覆盖已有样式（含图表色块）</label>
  <p class="muted">只提交勾选的字段。默认保留局部覆盖。覆盖数据图表配色可能改变信息含义，应用后请核对图例与热力图。</p>
  <label class="field"><span>读取主题 JSON</span><input id="themeFile" type="file" accept=".json"></label>`,
    '应用主题',
    () => {
      commit(applyTheme(doc, read(), $('#forceTheme').checked))
    },
    490,
    btn('downloadTheme', '保存主题', 'download', '保存主题', 'outline'),
  )
  $('#theme').oninput = (e) => {
    const t = e.target,
      k = t.dataset.field
    if (!k) return
    $('#use-' + k).checked = true
    if (t.type === 'color') t.nextElementSibling.value = t.value
  }
  $('#themeFile').onchange = async (e) => {
    try {
      const data = parseJSON(await e.target.files[0].text())
      applyTheme(doc, data, false)
      for (const key of props) {
        $('#use-' + key).checked = Object.hasOwn(data, key)
        if (Object.hasOwn(data, key))
          $('#theme')
            .querySelectorAll('[data-field=' + key + ']')
            .forEach((t) => (t.value = data[key]))
      }
      $('#error').textContent = ''
    } catch (e) {
      $('#error').textContent = e.message
    }
  }
  $('#dialog [data-act=downloadTheme]').onclick = () => {
    try {
      const theme = read()
      applyTheme(doc, theme, false)
      download('ccf-theme.json', JSON.stringify(theme, null, 2))
    } catch (e) {
      $('#error').textContent = e.message
    }
  }
}
