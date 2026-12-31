import {
  checkTheme,
  bindRole,
  previewBatch,
  commitBatch,
  undoBatch,
  getTheme,
  extractTheme,
  updateResources,
} from './resource-core.js'
import { parseJSON, layout, render } from './engine/index.js'
import { esc, download } from './ui.js'
import {
  action,
  button,
  field,
  select,
  title,
  val,
  dialog,
  preview,
  figures,
  chooseFile,
  strDate,
} from './resource-view.js'

const presetsKey = 'ccf.resources.themes.1'
// Exercise the production renderer with the current draft, without changing
// any saved figure. The actual before-and-after comparison remains separate.
function styleDiagram(theme, role) {
  const p = theme[theme.active]
  const names = Object.keys(theme.roles)
  const first = role || names[0],
    second = names.find((n) => n !== first)
  const block = (id, x, name) => {
    const stroke = theme.roles[name] || p.arrowColor
    return {
      id,
      type: 'block',
      text: name || id,
      x,
      y: 13,
      w: 144,
      h: 52,
      style: { stroke, fill: stroke + '22', radius: p.radius },
    }
  }
  const doc = {
    version: '1.0',
    canvas: { width: 380, height: 78, background: 'transparent' },
    theme: { fontFamily: p.fontFamily, fontSize: p.fontSize, color: p.color, strokeWidth: p.strokeWidth },
    elements: [
      block('Input', 12, first),
      block('Output', 224, second),
      {
        id: 'edge',
        type: 'arrow',
        from: 'Input',
        to: 'Output',
        head: p.head,
        style: { stroke: p.arrowColor },
      },
    ],
  }
  return render(doc)
}
export function bindDialog(ctx) {
  const cur = ctx.current()
  if (!cur?.ids?.length) throw Error('请先选中需要绑定的图元')
  const theme = getTheme(ctx.project),
    first = layout(cur.doc).get(cur.ids[0])?.node
  const role = first?.meta?.ccfRole || {}
  const keys = [
    ['fill', '填充'],
    ['stroke', '描边'],
    ['color', '文字'],
  ]
  const defaultKey =
    Object.keys(role)[0] || { text: 'color', arrow: 'stroke', polyline: 'stroke' }[first?.type] || 'fill'
  const d = dialog(
    ctx,
    '绑定角色色',
    `<p>选中 ${cur.ids.length} 项。分组按其中可编辑的图元绑定，跳过渐变填充、公式和热力图。</p>
    ${select('channel', '颜色通道', keys, defaultKey)}<div data-picker></div><div data-sample></div>
    <p class="rs-note">解绑后保留当前颜色。直接在属性面板更改已绑定的颜色将形成局部覆盖，重新绑定即可跟随主题。</p>`,
    '确认绑定',
    async (d) => {
      const next = bindRole(cur.doc, cur.ids, val(d, 'channel'), val(d, 'role'), theme.roles[val(d, 'role')])
      await ctx.commit(next, cur.ids)
      ctx.toast('已修改当前图稿，请保存后再批量更新')
    },
  )
  const reset = () => {
    const key = val(d, 'channel')
    d.querySelector('[data-picker]').innerHTML = select(
      'role',
      '角色',
      [...Object.entries(theme.roles).map(([name, c]) => [name, name + ' · ' + c]), ['', '解除此通道的绑定']],
      role[key]?.name,
    )
    const update = () => {
      const name = val(d, 'role')
      d.querySelector('[data-sample]').innerHTML = name
        ? `<div class="rs-swatch" style="background:${theme.roles[name]}"></div>`
        : ''
      d.querySelector('[data-res="accept"]').textContent = name ? '确认绑定' : '确认解绑'
    }
    d.querySelector('[name=role]').onchange = update
    update()
  }
  d.querySelector('[name=channel]').onchange = reset
  reset()
}

export async function renderThemes(root, ctx) {
  const presets = (await ctx.storage.get(presetsKey)) || []
  let theme = getTheme(ctx.project),
    mode = 'roles',
    role = ''
  function draw() {
    const p = theme[theme.active],
      batch = ctx.project.resources?.batch
    root.innerHTML =
      title(
        '项目主题',
        '设置双栏与单栏样式，按语义统一跨图配色。',
        button('import', '导入主题', 'open') +
          button('export', '导出', 'download') +
          button('save', '保存主题', 'save', true),
      ) +
      `<div class="rs-grid">
      <section class="rs-card">
        <div class="rs-row">${field('name', '主题名称', theme.name, 'text', 'maxlength="96"')}${select(
          'active',
          '当前栏宽',
          [
            ['single', '单栏'],
            ['double', '双栏'],
          ],
          theme.active,
        )}</div>
        <div class="rs-row">${select('source', '复用样式', [['', '从项目图稿或个人主题提取'], ...figures(ctx).map(([k, v]) => ['fig:' + k, v]), ...presets.map((p, i) => ['preset:' + i, '个人 · ' + p.name])])}
          ${button('extract', '载入', 'down')}${button('preset', '存为个人主题', 'bookmark')}</div>
        <hr><h2>文字</h2>
        <div class="rs-row">${field('titleFont', '标题字体', p.titleFont)}${field('titleSize', '标题字号 px', p.titleSize, 'number')}</div>
        <div class="rs-row">${field('fontFamily', '正文字体', p.fontFamily)}${field('fontSize', '正文字号 px', p.fontSize, 'number')}${field('color', '文字颜色', p.color, 'color')}</div>
        <div class="rs-font"><b>Model architecture</b><span>Input sequence → Tokenizer → Encoder</span></div>
        <hr><h2>线条与形状</h2><div class="rs-row">
        ${field('strokeWidth', '线宽 px', p.strokeWidth, 'number')}${field('radius', '圆角 px', p.radius, 'number')}
        ${select(
          'head',
          '箭头',
          [
            ['yes', '实心箭头'],
            ['no', '无箭头'],
          ],
          p.head ? 'yes' : 'no',
        )}
        ${field('arrowColor', '连线颜色', p.arrowColor, 'color')}</div>
        <p class="rs-note">ID 或名称含独立 title、heading 或「标题」的文字使用标题样式。保存主题将保留已有图稿的画面，更新图稿请先预览。</p>
      </section>
      <div class="rs-stack">
        <section class="rs-card">
          <div class="rs-between"><h2>角色色</h2>${button('add', '添加角色', 'plus')}</div>
          ${Object.entries(theme.roles)
            .map(
              ([name, c], i) =>
                `<div class="rs-role"><input aria-label="${esc(name)} 配色" name="role${i}" type="color" value="${c}"><strong>${esc(name)}</strong><input aria-label="${esc(name)} 色值" name="hex${i}" value="${c}" maxlength="7"></div>`,
            )
            .join('')}
          <p class="rs-note">在编辑器选中图元，使用「绑定角色色」建立关联。未绑定的同色对象保持原样。</p>
        </section>
        <section class="rs-card">
          <h2>更新项目图稿</h2>
          ${select(
            'mode',
            '应用范围',
            [
              ['roles', '仅更新已绑定的角色色'],
              ['styles', '角色色与样式，保留局部覆盖'],
              ['replace', '覆盖文字和线条样式，保留角色色覆盖'],
            ],
            mode,
          )}
          ${select('role', '更新角色', [['', '全部角色'], ...Object.keys(theme.roles).map((k) => [k, k])], role)}
          <div class="rs-diagram" aria-label="角色、线宽、箭头和圆角示例"></div>
          ${button('preview', '预览受影响的图稿', 'compare', true)}
          ${batch ? `<hr><p class="rs-note">${strDate(batch.time)} · ${batch.rows.length} 张图</p>${button('undo', batch.pending ? '恢复中断的变更' : '撤回上次批量更新', 'undo')}` : ''}
        </section>
      </div></div>`
    const input = (k) => root.querySelector('[name="' + k + '"]')
    const read = () => {
      const next = structuredClone(theme),
        values = next[theme.active]
      next.name = val(root, 'name')
      for (const key of Object.keys(p)) {
        if (!input(key)) continue
        values[key] =
          key === 'head'
            ? val(root, key) === 'yes'
            : input(key).type === 'number'
              ? input(key).valueAsNumber
              : val(root, key)
      }
      Object.keys(theme.roles).forEach((name, i) => {
        next.roles[name] = val(root, 'hex' + i)
      })
      mode = val(root, 'mode')
      role = val(root, 'role')
      return checkTheme(next)
    }
    function styleSample() {
      const s = root.querySelector('.rs-font')
      s.style.color = val(root, 'color')
      for (const [el, prefix] of [
        [s.firstChild, 'title'],
        [s.lastChild, 'font'],
      ]) {
        el.style.fontFamily = val(root, prefix === 'title' ? 'titleFont' : 'fontFamily')
        el.style.fontSize = Math.max(8, Math.min(32, +val(root, prefix + 'Size'))) + 'px'
      }
      const demo = root.querySelector('.rs-diagram')
      try {
        demo.innerHTML = styleDiagram(read(), role)
      } catch (e) {
        demo.textContent = e.message
      }
    }
    root.oninput = styleSample
    styleSample()
    Object.keys(theme.roles).forEach((name, i) => {
      input('role' + i).oninput = (e) => (input('hex' + i).value = e.target.value)
      input('hex' + i).oninput = (e) => {
        if (/^#[0-9a-f]{6}$/i.test(e.target.value)) input('role' + i).value = e.target.value
      }
    })
    action(
      root,
      input('active'),
      ctx,
      (el) => {
        try {
          theme = read()
          theme.active = el.value
          draw()
        } catch (e) {
          el.value = theme.active
          throw e
        }
      },
      'change',
    )
    action(root, 'add', ctx, async () => {
      theme = read()
      const name = (await ctx.prompt('新角色名称', 'Key'))?.trim()
      if (!name) return
      if (Object.hasOwn(theme.roles, name)) throw Error('已有同名角色')
      theme = checkTheme({ ...theme, roles: { ...theme.roles, [name]: '#4176bc' } })
      draw()
    })
    action(root, 'save', ctx, async () => {
      theme = read()
      await updateResources(ctx, { theme })
      draw()
      ctx.toast('已保存项目主题，现有图稿保持原样')
    })
    action(root, 'preset', ctx, async () => {
      theme = read()
      const i = presets.findIndex((x) => x.name === theme.name)
      if (i !== -1 && !(await ctx.confirm('已存在同名个人主题，是否替换？'))) return
      const list = [structuredClone(theme), ...presets.filter((x) => x.name !== theme.name)]
      await ctx.storage.set(presetsKey, list)
      presets.splice(0, presets.length, ...list)
      draw()
      ctx.toast('已保存到个人主题，可在其他项目中载入')
    })
    action(root, 'extract', ctx, async () => {
      const source = val(root, 'source')
      if (!source) throw Error('请先选择图稿或主题')
      theme = source.startsWith('fig:')
        ? extractTheme(await ctx.read(source.slice(4)), read())
        : checkTheme(structuredClone(presets[+source.slice(7)]))
      role = ''
      draw()
    })
    action(root, 'import', ctx, () =>
      chooseFile(ctx, '.json', async (file) => {
        theme = checkTheme(parseJSON(await file.text()))
        role = ''
        draw()
      }),
    )
    action(root, 'export', ctx, () => download('ccf-project-theme.json', JSON.stringify(read(), null, 2)))
    action(root, 'preview', ctx, async () => {
      theme = read()
      const rows = await previewBatch(ctx, theme, mode, role)
      if (!rows.length) return ctx.toast('没有需要更新的图元。请检查绑定和局部覆盖')
      const notes = rows.some((r) => r.error)
        ? '<p class="rs-warning">整批暂停。请先解决冲突，或取消勾选受影响的图稿。</p>'
        : ''
      const d = dialog(
        ctx,
        '更新前后对照',
        notes +
          `<p class="rs-note">保留勾选的图稿才会写入磁盘。确认后会保存当前主题，并替换上一次批量撤回记录。</p>` +
          rows
            .map(
              (row, i) => `<section class="rs-card">
          ${checkRow(row, i)}
          ${row.error ? `<p class="rs-warning">${esc(row.error)}</p>` : ''}
          ${
            row.before
              ? `<div class="rs-pair"><div>更新前${preview(row.before)}</div><div>更新后${preview(row.after)}</div></div>
          <details><summary>${row.changed.length} 个受影响的图元</summary>${row.changed.map(esc).join('、')}</details>`
              : ''
          }
        </section>`,
            )
            .join(''),
        '确认应用',
        async (d) => {
          const chosen = rows.filter((r, i) => d.querySelector('[name="row' + i + '"]').checked)
          await commitBatch(ctx, theme, chosen)
          draw()
          ctx.toast('已更新 ' + chosen.length + ' 张图稿')
        },
        920,
      )
      function checkRow(row, i) {
        return `<label class="rs-check"><input type="checkbox" name="row${i}" checked> ${esc(row.path)}</label>`
      }
      const update = () => {
        const selected = rows.filter((r, i) => d.querySelector('[name="row' + i + '"]').checked)
        const btn = d.querySelector('[data-res=accept]')
        btn.disabled = !selected.length || selected.some((r) => r.error)
        btn.textContent = selected.some((r) => r.error)
          ? '等待处理冲突'
          : '确认应用 · ' + selected.length + ' 张'
      }
      d.onchange = update
      update()
    })
    action(root, 'undo', ctx, async () => {
      if (
        !(await ctx.confirm(
          '将恢复该批次中的 ' +
            batch.rows.length +
            ' 张图和当时的项目主题。批次之后单独保存的主题会保留。要继续吗？',
        ))
      )
        return
      const n = await undoBatch(ctx)
      theme = getTheme(ctx.project)
      role = ''
      draw()
      ctx.toast('已恢复 ' + n + ' 张图稿')
    })
  }
  draw()
}
