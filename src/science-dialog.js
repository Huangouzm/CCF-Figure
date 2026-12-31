import { catalog, paramLabels, component } from './science.js'
import { formula } from './formula.js'
import { render } from './engine/index.js'
import { $, btn, esc, modal, field } from './ui.js'
const all = {
  formula: {
    label: 'LaTeX 公式',
    defaults: {
      latex: String.raw`\mathrm{softmax}\left(\frac{QK^{\mathsf T}}{\sqrt{d_k}}\right)V`,
      fontSize: 30,
      color: '#202C47',
    },
  },
  ...catalog,
}
const symbols = {
  formula: 'formula',
  tensor: 'box',
  feature: 'layers',
  network: 'network',
  embedding: 'grid',
  vector: 'matrix',
  attention: 'heat',
  series: 'line',
  patch: 'grid',
  samples: 'scatter',
  panels: 'compare',
  heatmap: 'heat',
}
export function canEdit(node) {
  return (
    node.type === 'group' &&
    typeof node.meta?.component?.kind === 'string' &&
    Object.hasOwn(all, node.meta.component.kind)
  )
}
export function scienceDialog(createId, apply, node) {
  if (node) edit(node.meta.component.kind)
  else {
    modal(
      '插入科研组件',
      `<div class="catalog">${Object.entries(all)
        .map(([k, item]) => btn('insert:' + k, item.label, symbols[k] || k, item.label, 'outline'))
        .join(
          '',
        )}</div><p class="muted">每个组件都是一组可编辑的图元。双击图元修改细节，选中组可重新配置参数。</p>`,
    )
    $('#dialog .catalog')
      .querySelectorAll('button')
      .forEach((b) => (b.onclick = () => edit(b.dataset.act.slice(7))))
  }
  function edit(kind) {
    const { defaults, label } = all[kind],
      params = node?.meta.component.params || {}
    const labels = { ...paramLabels, latex: '公式主体（不含 $）', fontSize: '字号', color: '颜色' }
    const inputs = Object.entries(defaults)
      .map(([k, def]) => {
        const val = params[k] ?? def
        if (k === 'data')
          return `<h3>${labels.data}</h3><textarea data-field="data" class="code" rows="6" spellcheck="false">${esc(val)}</textarea>
      <label class="field"><span>导入 CSV / TSV</span><input type="file" accept=".csv,.tsv,.txt" id="csv"></label>`
        if (k === 'latex')
          return `<h3>${labels.latex}</h3><textarea data-field="latex" rows="4" spellcheck="false">${esc(val)}</textarea>`
        if (typeof def === 'boolean')
          return `<label class="row"><input type="checkbox" data-field="${k}" ${val ? 'checked' : ''}>${labels[k]}</label>`
        return field(labels[k], k, val, typeof def === 'number' ? 'number' : 'text')
      })
      .join('')
    const id = node?.id || createId(kind)
    function build() {
      const input = {}
      for (const t of $('#params').querySelectorAll('[data-field]'))
        input[t.dataset.field] =
          t.type === 'checkbox' ? t.checked : t.type === 'number' ? t.valueAsNumber : t.value
      if (
        node &&
        'data' in input &&
        params.demo &&
        !input.demo &&
        params.data.replace(/\s/g, '') === input.data.replace(/\s/g, '')
      )
        throw Error('请先替换示意数据，再取消标记')
      return kind === 'formula' ? formula(input, id) : component(kind, input, id)
    }
    modal(
      (node ? '编辑' : '插入') + ' · ' + label,
      `<div class="configure"><div id="params">${inputs}</div>
      <div><div class="preview" id="sciencePreview"></div><p class="muted">${'data' in defaults ? '表头第一列为横轴或类别，后续各列为数值。请核实真实数据后再取消示意标记。' : ''}${node ? '按参数重建会替换该组的子图元。保留原始子项可先复制或解组。' : ''}</p></div></div>`,
      node ? '重建组件' : '插入画布',
      () => apply(build()),
      840,
    )
    function preview() {
      if (!$('#sciencePreview')) return
      try {
        const g = build()
        $('#sciencePreview').innerHTML = render({
          version: '1.0',
          canvas: { width: Math.max(1, g.w) + 20, height: Math.max(1, g.h) + 20 },
          elements: [{ ...g, x: 10, y: 10 }],
        })
        $('#error').textContent = ''
      } catch (e) {
        $('#error').textContent = e.message
        $('#sciencePreview').textContent = '请检查参数'
      }
    }
    if ($('#csv'))
      $('#csv').onchange = async (e) => {
        const file = e.target.files[0]
        if (file)
          try {
            if (file.size > 4e6) throw Error('请导入不超过 4 MB 的表格')
            $('#params textarea').value = new TextDecoder('utf-8', { fatal: true }).decode(
              await file.arrayBuffer(),
            )
            preview()
          } catch (e) {
            $('#error').textContent = e.message
          }
      }
    let t
    const form = $('#params')
    form.oninput = (e) => {
      clearTimeout(t)
      if (e.target.type === 'checkbox') preview()
      else
        t = setTimeout(() => {
          if (form.isConnected) preview()
        }, 180)
    }
    preview()
  }
}
