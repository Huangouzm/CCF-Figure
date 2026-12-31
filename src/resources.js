import { esc } from './ui.js'
import { layout } from './engine/index.js'
import { readSnapshot, restoreVersion, saveSnapshot, setVersions, trimVersions } from './resource-core.js'
import { renderLibrary, saveCurrent } from './resource-library.js'
import { pinDialog, renderReferences } from './resource-reference.js'
import { renderThemes, bindDialog } from './resource-theme.js'
import { action, button, field, select, title, val, dialog, preview, strDate } from './resource-view.js'

const versions = (ctx) => ctx.project.resources?.versions || []
const size = (bytes) =>
  bytes >= 1048576 ? (bytes / 1048576).toFixed(2) + ' MiB' : (bytes / 1024).toFixed(1) + ' KiB'
async function nameVersion(ctx, figureId) {
  if (!figureId) throw Error('请先选择图稿')
  const name = await ctx.prompt('保存命名版本', '投稿版')
  if (!name) return
  const cur = ctx.current()
  let doc
  if (cur?.id === figureId) doc = cur.doc
  else {
    const f = ctx.figures().find((x) => x.id === figureId)
    if (!f || f.dirty) throw Error('请先在图稿所在的编辑器标签保存版本')
    doc = await ctx.read(figureId)
  }
  await saveSnapshot(ctx, figureId, doc, name)
  ctx.toast('已保存命名版本「' + name + '」')
}
function compare(ctx, pair) {
  const [a, b] = pair.map((x) => layout(x.doc))
  const diff = []
  for (const [id, e] of a) {
    if (!b.has(id)) diff.push('移除 ' + id)
    else if (
      JSON.stringify(e.node) !== JSON.stringify(b.get(id).node) ||
      JSON.stringify(e.style) !== JSON.stringify(b.get(id).style)
    )
      diff.push('修改 ' + id)
  }
  for (const id of b.keys()) if (!a.has(id)) diff.push('新增 ' + id)
  if (JSON.stringify(pair[0].doc.canvas) !== JSON.stringify(pair[1].doc.canvas)) diff.push('画板尺寸或背景')
  dialog(
    ctx,
    '版本对照',
    `<div class="rs-pair">${pair.map(({ entry, doc }) => `<div><h3>${esc(entry.name)}</h3><p class="rs-note">${strDate(entry.time)}</p>${preview(doc)}</div>`).join('')}</div>
    <details><summary>图元与画板变化 · ${diff.length} 处（含父分组）</summary>${diff.map(esc).join('、')}</details>`,
    '',
    null,
    1060,
  )
}
async function renderVersions(root, ctx) {
  let selected = ctx.current()?.id || versions(ctx)[0]?.figureId || ctx.figures()[0]?.id
  let generation = 0
  async function draw() {
    const gen = ++generation
    const items = versions(ctx)
    const keep = ctx.project.resources?.keep ?? 10
    const candidates = ctx.project.figures.filter((f) => !f.trash || items.some((x) => x.figureId === f.id))
    const unique = new Map(items.map((x) => [x.snapshot, x.bytes]))
    const bytes = [...unique.values()].reduce((sum, v) => sum + Number(v), 0)
    root.innerHTML =
      title(
        '历史版本',
        '已记录 ' + items.length + ' 个版本，快照合计 ' + size(bytes) + '。命名版本不会自动清理。',
        button('retention', '保留规则', 'settings') + button('save', '保存命名版本', 'plus', true),
      ) +
      `<div class="rs-row rs-filter">${select(
        'figure',
        '图稿',
        candidates.map((x) => [
          x.id,
          x.path + (!ctx.figures().some((f) => f.id === x.id) ? '（源文件不可用）' : ''),
        ]),
        selected,
      )}
        ${select('kind', '显示', [
          ['all', '全部版本'],
          ['manual', '命名版本'],
          ['auto', '自动历史'],
        ])}
        ${button('compare', '对比选中版本', 'compare')}</div><div class="rs-cards"></div>`
    selected = val(root, 'figure')
    action(root, 'retention', ctx, () => {
      dialog(
        ctx,
        '自动历史保留规则',
        field('keep', '每张图保留最近几次保存前的快照', keep, 'number', 'min="0" max="500"') +
          '<p class="rs-note">0 表示停止记录并清理现有自动历史，最多保留 500 个。清理时旧快照将移入项目内部回收目录，命名版本和恢复草稿不受影响。</p>',
        '应用规则',
        async (d) => {
          const n = d.querySelector('[name=keep]').valueAsNumber
          const expired = items.length - trimVersions(items, n).length
          if (expired && !(await ctx.confirm('这将移除 ' + expired + ' 个自动版本记录。是否继续？')))
            return false
          await setVersions(ctx, items, n)
          await draw()
        },
      )
    })
    action(root, 'save', ctx, async () => {
      await nameVersion(ctx, selected)
      await draw()
    })
    const checked = new Map()
    const grid = root.querySelector('.rs-cards')
    const compareBtn = root.querySelector('[data-res=compare]')
    compareBtn.disabled = true
    action(root, 'compare', ctx, () =>
      compare(
        ctx,
        [...checked.values()].sort((a, b) => a.entry.time - b.entry.time),
      ),
    )
    async function show() {
      const i = ++generation
      checked.clear()
      compareBtn.disabled = true
      const mode = val(root, 'kind')
      selected = val(root, 'figure')
      const entries = items.filter(
        (x) => x.figureId === selected && (mode === 'all' || (mode === 'auto') === !!x.auto),
      )
      grid.innerHTML = entries.length
        ? ''
        : '<p class="rs-note">暂无版本。可在编辑器的「项目资源」中保存命名版本。</p>'
      for (const entry of entries) {
        if (i !== generation) return
        const card = document.createElement('section')
        card.className = 'rs-card'
        grid.append(card)
        try {
          const doc = await readSnapshot(ctx, entry)
          card.innerHTML = `<label class="rs-check"><input type="checkbox" aria-label="选择 ${esc(entry.name)}"> ${esc(entry.name)}</label>
            ${preview(doc, entry.name)}<p class="rs-note">${entry.auto ? '自动' : '命名'} · ${size(entry.bytes)} · ${strDate(entry.time)}</p>
            <div class="rs-row">${button('copy', '创建副本', 'copy')}${button('restore', '恢复', 'undo')}${button('remove', '删除', 'delete')}</div>`
          action(
            card,
            card.querySelector('input'),
            ctx,
            (input) => {
              if (input.checked && checked.size >= 2) {
                input.checked = false
                throw Error('一次可比较两个版本，请先取消已有选择')
              }
              if (input.checked) checked.set(entry.id, { entry, doc })
              else checked.delete(entry.id)
              compareBtn.disabled = checked.size !== 2
            },
            'change',
          )
          action(card, 'copy', ctx, async () => {
            const name = await ctx.prompt('副本名称', (doc.name || '图稿') + ' · ' + entry.name)
            if (name) await ctx.open(await ctx.create({ ...doc, name }, name))
          })
          action(card, 'restore', ctx, async () => {
            if (!(await ctx.confirm('将「' + entry.name + '」恢复为当前稿？原稿将保留为独立命名版本。')))
              return
            const restored = await restoreVersion(ctx, entry)
            await draw()
            ctx.toast(restored ? '已恢复版本，原稿保留在历史中' : '图稿内容相同')
          })
        } catch (e) {
          card.innerHTML = `<h3>${esc(entry.name)}</h3><p class="rs-warning">${esc(e.message)}</p>${button('remove', '移除记录', 'delete')}`
        }
        action(card, 'remove', ctx, async () => {
          if (!(await ctx.confirm('删除版本「' + entry.name + '」？当前图稿和其他版本不受影响。'))) return
          await setVersions(
            ctx,
            versions(ctx).filter((x) => x.id !== entry.id),
          )
          await draw()
        })
      }
    }
    for (const input of root.querySelectorAll('select')) action(root, input, ctx, show, 'change')
    if (gen === generation) await show()
  }
  await draw()
}
export async function renderResources(host, ctx, section) {
  const root = document.createElement('div')
  root.className = 'rs'
  host.replaceChildren(root)
  const pages = {
    themes: renderThemes,
    library: renderLibrary,
    'library-favorites': renderLibrary,
    references: renderReferences,
    versions: renderVersions,
  }
  await pages[section](root, ctx, section === 'library-favorites')
}
export function resourceActions(ctx) {
  return [
    { label: '绑定角色色', run: () => bindDialog(ctx) },
    { label: '存为资源或模板', run: () => saveCurrent(ctx) },
    { label: '保存命名版本', run: () => nameVersion(ctx, ctx.current()?.id) },
    { label: '固定参考图', run: () => pinDialog(ctx) },
    { label: '查看历史版本', run: () => ctx.navigate('versions') },
    { label: '打开资源库', run: () => ctx.navigate('library') },
    { label: '项目主题', run: () => ctx.navigate('themes') },
  ]
}
