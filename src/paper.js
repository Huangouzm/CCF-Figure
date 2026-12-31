import { esc as e, icon } from './ui.js'
import { unzip } from './archive.js'
import { readFont } from './export-pdf.js'
import {
  appendFigure,
  checkSettings,
  digest,
  loadBaseline,
  matching,
  moveFigure,
  ordered,
  paperFrom,
  validateNames,
} from './paper-model.js'
import { planRun, runBatch, snapshot, texPath } from './paper-run.js'

const sectionNames = { body: '正文', appendix: '附录' }
const states = { error: '错误', warn: '警告', note: '建议' }
const batchModes = { pending: '仅待更新', all: '全部', selected: '选中' }
const button = (key, label, symbol, cls = '', title = label) =>
  `<button type="button" data-paper="${key}" class="${cls}" title="${e(title)}" aria-label="${e(title)}">${symbol ? icon(symbol, 16) : ''}${e(label)}</button>`
const input = (label, key, value, type = 'text') =>
  `<label><span>${label}</span><input name="${key}" aria-label="${label}" type="${type}" value="${e(value)}" ${type === 'number' ? 'step="any"' : ''}></label>`
const select = (label, key, value, choices) =>
  `<label><span>${label}</span><select name="${key}" aria-label="${label}">${Object.entries(choices)
    .map(
      ([k, text]) => `<option value="${e(k)}" ${String(value) === k ? 'selected' : ''}>${e(text)}</option>`,
    )
    .join('')}</select></label>`
const numeral = new Set(['single', 'double', 'dpi', 'minFont', 'minLine', 'minDpi'])
function fields(d) {
  return Object.fromEntries(
    [...d.querySelectorAll('[name]')]
      .filter((el) => el.value !== '' || el.type === 'text' || el.tagName === 'TEXTAREA')
      .map((el) => [
        el.name,
        numeral.has(el.name)
          ? Number(el.value)
          : ['transparent', 'clip'].includes(el.name)
            ? el.value === 'true'
            : el.value.trim(),
      ]),
  )
}
const targets = (opt, override = false) => {
  function field(name, key, values) {
    return select(name, key, opt[key] ?? '', override ? { '': '沿用统一设置', ...values } : values)
  }
  return `<div class="pp-grid">
    ${field('图片格式', 'format', { pdf: 'PDF · 矢量', png: 'PNG · 位图', svg: 'SVG · 矢量' })}
    ${field('排版栏数', 'columns', { single: '单栏', double: '双栏' })}
    ${field('裁剪区域', 'scope', { canvas: '整张画板', content: '可见内容' })}
    ${field('超出画板', 'clip', { true: '裁到画板内', false: '保留可见内容' })}
    ${field('背景', 'transparent', { false: '原稿背景', true: '透明' })}
    ${field('PNG 分辨率', 'dpi', { 96: '96 dpi', 150: '150 dpi', 300: '300 dpi', 600: '600 dpi', 1200: '1200 dpi' })}
  </div>`
}

function dialog(title, html, ok, width = 614, extra = '') {
  const d = document.createElement('dialog')
  d.className = 'pp-dialog'
  d.style.width = width + 'px'
  d.innerHTML = `<header><h2>${e(title)}</h2>${button('dismiss', '', 'close', '', '关闭')}</header>
    <div class="body">${html}</div><div class="pp-error" role="alert"></div>
    <footer>${extra}<div class="push"></div>${button('dismiss', ok ? '取消' : '关闭')}${ok ? button('confirm', ok, null, 'primary') : ''}</footer>`
  document.body.append(d)
  const q = (s) => d.querySelector(s)
  const err = (s) => (q(':scope > .pp-error').textContent = s)
  d.querySelectorAll('[data-paper=dismiss]').forEach((el) => (el.onclick = () => d.close()))
  d.onclose = () => d.remove()
  d.showModal()
  return {
    d,
    q,
    err,
    close: () => d.close(),
    accept: (fn) => {
      const action = q('[data-paper=confirm]')
      action.onclick = async () => {
        action.disabled = true
        err('')
        try {
          await fn()
        } catch (ex) {
          err(ex.message)
        } finally {
          action.disabled = false
        }
      }
    },
  }
}

function issueList(rows) {
  const all = rows.flatMap((row) => row.issues)
  const summary = Object.keys(states)
    .map(
      (level) =>
        `<span class="pp-badge pp-${level}">${all.filter((i) => i.level === level).length} ${states[level]}</span>`,
    )
    .join('')
  return `<div class="pp-bar">${summary}</div><div class="pp-issues">${rows
    .map((row) => {
      if (!row.issues.length) return ''
      const sorted = [...row.issues].sort(
        (a, b) => Object.keys(states).indexOf(a.level) - Object.keys(states).indexOf(b.level),
      )
      return `<details><summary>Fig. ${row.index + 1}　${e(row.item.title)} · ${row.issues.length} 项</summary>
       ${sorted.map((i) => `<button data-locate="${row.index}" data-element="${e(i.id)}" title="打开图稿定位"><span class="pp-${i.level}">${states[i.level]} · ${e(i.kind)}</span> ${e(i.detail)} <small>${e(i.id)}</small></button>`).join('')}</details>`
    })
    .join('')}</div>`
}
const preview = (pic) =>
  pic
    ? `<img alt="插图预览" loading="lazy" draggable="false" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(pic.svg)}">`
    : icon('image', 24)
const recentTarget = (project) => 'last-paper-dir:' + project.id

export async function renderPaper(host, ctx) {
  if (!ctx.project) {
    host.innerHTML = '<div class="pp-empty"><h2>论文视图</h2>请先打开一个项目。</div>'
    return
  }
  const project = ctx.project
  let paper = paperFrom(project.paper)
  const root = document.createElement('div')
  root.className = 'pp-root'
  host.replaceChildren(root)
  let current,
    loading = false,
    filter = 'all',
    history,
    drag,
    prev
  const selected = new Set()
  const env = { dir: null, base: null, target: null, font: null }
  const canPick = ctx.directorySupported
  const showError = (message) => {
    if (!message && !root.querySelector('.pp-error')) return
    const el = root.querySelector('.pp-error')
    if (el) el.textContent = message
    else ctx.toast(message)
  }
  try {
    prev = await ctx.storage.get(recentTarget(project))
  } catch {}
  function draw() {
    const { rows, layout } = current
    const n = rows.filter((r) => !matching(r.state)).length
    const shown = rows.filter(
      (r) =>
        filter === 'all' ||
        (filter === 'pending' && !matching(r.state)) ||
        (filter === 'matched' && matching(r.state)) ||
        r.state === filter,
    )
    const pending = env.dir || env.base
    const stateClass = (state) =>
      matching(state) ? 'good' : state === '无法导出' ? 'error' : state === '未核验' ? 'note' : 'warn'
    const destination = env.dir ? env.dir.name : env.base ? '增量更新包 · ' + env.baseName : '完整投稿包'
    function card(r) {
      const { index: i, item, fig, opt, state } = r
      return `<div class="pp-card ${selected.has(item.id) ? 'pp-active' : ''}" data-index="${i}" draggable="true">
        <div class="pp-seq"><input type="checkbox" data-pick="${i}" ${selected.has(item.id) ? 'checked' : ''} aria-label="选择图 ${i + 1}"><span>Fig. ${i + 1}</span></div>
        <button class="pp-thumb" title="打开图稿" data-paper="open">${preview(r.pic)}</button>
        <div class="pp-meta"><button data-paper="edit" title="编辑图稿说明">${e(item.title)}</button>
        <div title="${e(item.caption)}">${e(item.caption || '未填图注')}</div>
        <small title="${e(fig?.path)}">${e(item.stem)}.${opt.format}　·　${e(item.label)}　·　${opt.columns === 'double' ? '双栏' : '单栏'} ${opt[opt.columns]} mm</small></div>
        <div class="pp-status"><span class="pp-badge pp-${stateClass(state)}">${state}</span></div>
        <div class="pp-actions">${button('edit', '', 'tune', '', '图注与单图设置')}${button('remove', '', 'minus', '', '移出论文清单')}</div>
        <div class="pp-order">${button('up', '', 'up', '', '上移')}${button('down', '', 'below', '', '下移')}</div>
      </div>`
    }
    const list = rows.length
      ? ['body', 'appendix']
          .map((group) => {
            const part = shown.filter((r) => r.item.section === group)
            return `<div class="pp-part" data-part="${group}"><h3>${sectionNames[group]} <span>${part.length}</span></h3>
        ${part.map(card).join('') || '<div class="pp-drop">拖动图稿到此处，或在单图设置里更改分区</div>'}</div>`
          })
          .join('')
      : `<div class="pp-empty">${icon('block', 36)}<h3>从项目中挑选论文插图</h3>加入清单后可调整图序、填写图注、生成 LaTeX。<br>项目内其他草稿保持原样。${button('add', '添加图稿', 'plus', 'primary')}</div>`
    const last = history
      ? `<div class="pp-bar pp-history">${e(history.summary)} ${button('report', '查看结果', 'tree')}${history.retry?.size ? button('retry', '重试失败项', 'undo') : ''}</div>`
      : ''
    root.innerHTML = `
      <div class="pp-bar pp-heading"><div><h1>论文视图</h1><small>${e(project.name)}　·　${rows.length} 张插图</small></div><div class="push"></div>
      ${button('settings', '导出设置', 'settings')}${rows.length ? button('add', '添加图稿', 'plus', 'outline') : ''}
      ${rows.length ? button('run', env.dir ? '批量导出' : '生成投稿包', 'export', 'primary') : ''}</div>
      <div class="pp-error" role="alert"></div>
      ${
        rows.length
          ? `<div class="pp-destination">
        <div class="pp-bar"><div class="pp-destname">${icon(env.dir ? 'open' : 'box', 18)} <b>${e(destination)}</b></div>
        <div class="push"></div>
        ${canPick ? button('choose', env.dir ? '切换目录' : '选择目录', 'open') : ''}
        ${canPick && prev && !env.dir ? button('last', '上次目录', 'draft') : ''}
        ${env.dir || env.base ? button('full', '完整包', 'box') : ''}
        ${button('base', '对比上次投稿包', 'import')}
        <input type="file" hidden data-zip accept=".zip"></div>
        <div class="pp-bar pp-help">${env.dir ? '导出到 figures/ 和 figures.tex，写入前可逐项核对。' : env.base ? '仅打包与基准不同的文件，解压后并入原目录。' : '可下载 ZIP。对比上次完整包后可生成增量包。下载后请自行确认文件已保存。'}</div>
        </div>${last}
        <div class="pp-bar pp-tools">
         <label><input type="checkbox" aria-label="全选" data-all ${shown.length && shown.every((r) => selected.has(r.id)) ? 'checked' : ''}> 已选 ${selected.size}</label>
         ${select('筛选', 'filter', filter, { all: '全部', pending: pending ? '待更新 (' + n + ')' : '待核验', matched: env.dir ? '已同步' : '与基准一致', 未保存: '未保存', 无法导出: '无法导出' })}
         <div class="push"></div>
         ${button('refresh', '', 'undo', '', '重新核对文件状态')}${button('check', '投稿检查', 'scan', 'outline')}${button('tex', 'LaTeX', 'code', 'outline')}
         <span class="pp-badge pp-${stateClass(layout.state)}">${layout.state}</span>
        </div>`
          : ''
      }
      ${list}
      ${rows.length ? '<p class="pp-help">拖动卡片排序。图号仅供预览，正文由 LaTeX 自动编号。点击标题可修改图注、标签和单图导出设置。</p>' : ''}`
    const first = root.querySelector('[data-index="0"] [data-paper="up"]')
    const lastButton = root.querySelector('[data-index="' + (rows.length - 1) + '"] [data-paper="down"]')
    if (first) first.disabled = true
    if (lastButton) lastButton.disabled = true
    drag = undefined
  }
  async function refresh(force = false) {
    current = await snapshot(ctx, paper, { ...env, force })
    selected.forEach((id) => {
      if (!current.rows.some((row) => row.id === id)) selected.delete(id)
    })
    draw()
  }
  async function commit(change) {
    const copy = paperFrom(paper)
    change(copy)
    copy.items = ordered(copy.items)
    validateNames(copy.items, copy.settings)
    const old = project.paper
    try {
      project.paper = copy
      await ctx.save()
    } catch (ex) {
      project.paper = old
      throw ex
    }
    paper = copy
    history = null
    await refresh()
  }
  async function guard(fn) {
    if (loading) return
    loading = true
    root.setAttribute('aria-busy', 'true')
    showError('')
    try {
      await fn()
    } catch (ex) {
      showError(ex.message)
    } finally {
      root.setAttribute('aria-busy', 'false')
      loading = false
    }
  }
  function add() {
    const list = ctx.figures().filter((fig) => !paper.items.some((i) => i.id === fig.id))
    const m = dialog(
      '添加项目图稿',
      list.length
        ? `<label class="pp-choose"><input type="checkbox" data-all> 全选 ${list.length} 张图稿</label>${list.map((fig, i) => `<label class="pp-choose"><input type="checkbox" data-add="${i}"><div><b>${e(fig.title)}</b><br><small>${e(fig.path)}</small></div></label>`).join('')}`
        : '项目中没有其他可加入的图稿，请先在工作台导入或新建。',
      list.length ? '加入清单' : '',
    )
    if (!list.length) return
    const boxes = [...m.d.querySelectorAll('[data-add]')]
    m.q('[data-all]').onchange = (ev) => boxes.forEach((input) => (input.checked = ev.target.checked))
    m.accept(async () => {
      const chosen = boxes.filter((x) => x.checked)
      if (!chosen.length) throw Error('请先选中要加入论文的图稿')
      await commit((p) => chosen.forEach((input) => appendFigure(p.items, list[input.dataset.add])))
      m.close()
    })
  }
  function edit(row) {
    const it = row.item
    const m = dialog(
      '图注与单图设置',
      `<div class="pp-grid">${input('图稿标题', 'title', it.title)}${select('论文分区', 'section', it.section, sectionNames)}
    ${input('导出名（不含扩展名）', 'stem', it.stem)} ${input('LaTeX 标签', 'label', it.label)}</div>
    <label>图注（普通文本）<textarea aria-label="图注" rows="3" name="caption">${e(it.caption)}</textarea></label>
    <h3>单图例外</h3>${targets(it, true)}
    <p>如需在图片内显示图号，可在源图文字中使用 {{figure}}。导出时自动替换为当前清单序号，不改动源稿。</p>`,
      '保存设置',
    )
    m.accept(async () => {
      const next = fields(m.d)
      if (!next.title) throw Error('请填写图稿标题')
      await commit(
        (p) => (p.items = p.items.map((item) => (item.id === it.id ? { id: it.id, ...next } : item))),
      )
      m.close()
    })
  }
  function settingsDialog() {
    const s = paper.settings
    const m = dialog(
      '统一导出设置',
      `${targets(s)}<div class="pp-grid">
      ${input('单栏宽度 mm', 'single', s.single, 'number')}${input('双栏宽度 mm', 'double', s.double, 'number')}</div>
      <h3>投稿检查阈值</h3><div class="pp-grid">${input('最小字号 pt', 'minFont', s.minFont, 'number')}${input('最小线宽 pt', 'minLine', s.minLine, 'number')}${input('最低位图 dpi', 'minDpi', s.minDpi, 'number')}</div>
      <p>按目标会议或期刊的版式调整，设为 0 可关闭对应阈值。</p>
      <label>PDF 嵌入字体（本次会话，静态 TTF）<input type="file" accept=".ttf" data-font></label>
      ${env.font ? `<label class="pp-choose"><input type="checkbox" data-clear> 移除 ${e(env.font.name)}</label>` : ''}`,
      '保存设置',
    )
    m.accept(async () => {
      const next = fields(m.d)
      checkSettings(next)
      const old = env.font
      env.font = m.q('[data-font]').files[0] || (m.q('[data-clear]')?.checked ? null : old)
      try {
        if (env.font) await readFont(env.font)
        await commit((p) => (p.settings = next))
      } catch (error) {
        env.font = old
        throw error
      }
      m.close()
    })
  }
  function latexDialog() {
    const m = dialog(
      'LaTeX 插图片段',
      `<p>将 figures/ 和 figures.tex 放在主文档旁。导言区加载 graphicx，在正文中插入 <code>\\input{figures.tex}</code>。SVG 还需 svg 宏包与相应编译环境。</p><textarea aria-label="LaTeX" spellcheck="false" rows="17" readonly>${e(current.layout.tex)}</textarea>`,
      null,
      714,
      button('copy', '复制', 'copy') + button('saveTex', '另存 .tex', 'download', 'primary'),
    )
    m.q('[data-paper=copy]').onclick = async (ev) => {
      m.q('textarea').select()
      try {
        await navigator.clipboard.writeText(current.layout.tex)
        m.q('[data-paper=copy]').textContent = '已复制'
      } catch {
        m.err('已选中文本，请按 ⌘C 或 Ctrl+C 复制')
      }
    }
    m.q('[data-paper=saveTex]').onclick = () =>
      ctx.download(texPath, new Blob([current.layout.tex], { type: 'application/x-tex' }))
  }
  function locate(m, snap) {
    m.d.addEventListener('click', async (ev) => {
      const target = ev.target.closest('[data-locate]')
      if (!target) return
      try {
        const row = snap.rows[target.dataset.locate]
        if (!row.fig) throw Error('请在工作台重新关联这个图稿')
        m.close()
        await ctx.open(row.id, target.dataset.element || undefined)
      } catch (ex) {
        ctx.toast(ex.message)
      }
    })
  }
  async function check() {
    const snap = await snapshot(ctx, paper, { ...env, check: true })
    const m = dialog(
      '投稿前检查',
      `<p>按实际输出尺寸检查磁盘中的已保存版本。展开图稿后，点击问题可定位。</p>${issueList(snap.rows)}`,
      null,
      722,
    )
    locate(m, snap)
  }
  function run() {
    const pending = env.dir || env.base
    const modes = ['all', ...(pending ? ['pending'] : []), 'selected']
    const initial = selected.size ? 'selected' : pending ? 'pending' : 'all'
    const m = dialog(
      '导出范围',
      `<div class="pp-options">${modes
        .map(
          (
            mode,
          ) => `<label class="pp-choose"><input type="radio" name="mode" value="${mode}" ${mode === initial ? 'checked' : ''}><div><b>${env.dir ? batchModes[mode] : { all: '完整投稿包', pending: '增量更新包', selected: '选中图片 ZIP' }[mode]}</b><br>
    <small>${mode === 'selected' ? selected.size + ' 张已选图片' + (env.dir ? '，配套的 LaTeX 仍按完整清单生成' : '，不含排版文件') : mode === 'pending' ? '对照' + (env.dir ? '目标目录' : '上次完整投稿包') + '，只更新有变化的文件' : '全部图片和 figures.tex'}</small></div></label>`,
        )
        .join('')}</div>`,
      '检查并预览',
      464,
    )
    m.accept(async () => {
      const mode = m.q('input:checked').value
      if (mode === 'selected' && !selected.size) throw Error('请先在论文清单勾选图片')
      m.close()
      await guard(() => prepare(mode))
    })
  }
  async function prepare(mode, retry = null, skip = new Set()) {
    const requested = retry ? history.selection : selected
    const dirty = ctx
      .figures()
      .filter(
        (f) =>
          f.dirty &&
          paper.items.some((it) => it.id === f.id) &&
          (mode !== 'selected' || requested.has(f.id)) &&
          !skip.has(f.id),
      )
    if (dirty.length) {
      const canSkip = env.dir || mode === 'selected'
      const m = dialog(
        '有尚未保存的图稿',
        `<p>保存后再检查。 ${canSkip ? '取消勾选可跳过相应图稿。' : '完整交付需要已保存的文件。也可取消后选择部分图片单独导出。'}</p>
      ${dirty.map((f, i) => `<label class="pp-choose"><input type="checkbox" checked data-save="${i}" ${canSkip ? '' : 'disabled'}>${e(f.path)}</label>`).join('')}`,
        '继续',
      )
      m.accept(async () => {
        for (const box of m.d.querySelectorAll('[data-save]')) {
          const id = dirty[box.dataset.save].id
          if (!box.checked) skip.add(id)
          else await ctx.saveFigure(id)
        }
        if (ctx.figures().some((f) => f.dirty && dirty.some((b) => b.id === f.id) && !skip.has(f.id)))
          throw Error('部分文件尚未保存，请处理冲突或取消')
        m.close()
        await guard(() => prepare(mode, retry, skip))
      })
      return
    }
    current = await snapshot(ctx, paper, { ...env, check: true })
    draw()
    const snap = current
    const plan = planRun(
      snap,
      mode,
      requested,
      skip,
      env.dir ? retry : null,
      retry ? history.generated : undefined,
    )
    const files = plan.jobs
    const errors = files.some((r) => r.issues.some((i) => i.level === 'error'))
    const warnings = files.some((r) => r.issues.some((i) => i.level === 'warn'))
    const target = env.dir
      ? env.dir.path || env.dir.name
      : mode === 'pending'
        ? '增量更新包'
        : mode === 'selected'
          ? '选中图片 ZIP'
          : '完整投稿包'
    const obsolete = plan.obsolete.length
      ? `<p>旧包中以下文件已不再引用，合并后请自行检查并移除：${e(plan.obsolete.join('、'))}</p>`
      : ''
    const m = dialog(
      '核对交付内容',
      `
    <p>${e(target)} · ${files.length} 个待生成文件 · ${plan.skipped.length} 个跳过</p>
    ${
      files.length
        ? '<div class="pp-files">' +
          files
            .map(
              (row) => `<div><span>${row.exists ? '覆盖' : '生成'}</span> <b>${e(row.path)}</b>
        <small>${row.opt ? row.opt[row.opt.columns] + ' mm · ' : ''}${e(row.state)}</small></div>`,
            )
            .join('') +
          '</div>'
        : '<p>没有需要更新的文件。</p>'
    }
    ${plan.skipped.length ? `<details><summary>查看跳过项</summary>${plan.skipped.map((r) => `<div>${e(r.path)} · ${e(r.message)}</div>`).join('')}</details>` : ''}
    ${obsolete}
    ${files.length ? issueList(files.filter((r) => r.item)) : ''}
    ${errors ? '<p class="pp-error">请先解决错误，或选择可用图稿分批导出。</p>' : warnings ? '<label class="pp-choose"><input type="checkbox" data-ack> 已核对警告，继续导出</label>' : ''}
    ${env.dir ? '' : '<p>下载不会自动更新本地目录。增量包请解压覆盖到上次完整包的目录。</p>'}`,
      files.length && !errors ? (env.dir ? '确认写入' : '生成下载包') : null,
      696,
    )
    locate(m, snap)
    if (!files.length || errors) return
    m.accept(async () => {
      if (warnings && !m.q('[data-ack]').checked) throw Error('请先核对警告并勾选确认')
      m.close()
      await guard(() => execute(snap, plan))
    })
  }
  function reportDialog() {
    const m = dialog(
      '导出结果',
      `<p>${e(history.summary)}</p><div class="pp-files">${history.results.map((r) => `<div><span class="${r.status === '失败' ? 'pp-error' : ''}">${r.status}</span><b>${e(r.path)}</b><small>${e(r.message)}</small></div>`).join('')}</div>`,
      null,
      604,
    )
    return m
  }
  async function execute(snap, plan) {
    let stopped = false
    const m = dialog('正在导出', '<p data-status></p><progress value="0"></progress>', null, 432)
    const halt = () => {
      stopped = true
      m.q('[data-status]').textContent = '正在取消，已写入的文件会保留'
    }
    m.d.oncancel = (ev) => {
      ev.preventDefault()
      halt()
    }
    m.d.querySelectorAll('[data-paper=dismiss]').forEach((b) => {
      b.onclick = halt
      if (!b.closest('header')) b.textContent = '取消'
    })
    const progress = m.q('progress')
    const pause = () => new Promise((r) => setTimeout(r, 8))
    try {
      const next = paperFrom(paper)
      const output = await runBatch(snap, plan, next, {
        cancelled: () => stopped,
        onProgress: async (index, size, name) => {
          progress.max = size
          progress.value = index
          if (!stopped)
            m.q('[data-status]').textContent =
              (index + 1 > size ? size : index + 1) + ' / ' + size + '　' + name
          if (!stopped) await pause()
        },
      })
      const results = output.results
      const count = (key) => results.filter((r) => r.status === key).length
      const retry = new Set(results.filter((r) => r.status === '失败').map((r) => r.path))
      if (
        retry.size &&
        results.some((r) => r.path === texPath && r.status === '跳过' && r.message.includes('未生成'))
      )
        retry.add(texPath)
      let summary =
        '成功 ' +
        count('成功') +
        ' · 跳过 ' +
        count('跳过') +
        ' · 失败 ' +
        count('失败') +
        ' · 取消 ' +
        count('取消')
      if (env.dir) {
        if (count('成功')) {
          const old = project.paper
          project.paper = next
          try {
            await ctx.save()
            paper = next
          } catch (ex) {
            project.paper = old
            summary += '。已写入，但清单未保存，请重新核对。' + ex.message
          }
        }
      } else if (output.archive && !stopped) {
        await ctx.download(output.name, output.archive)
        summary += '。已生成 ' + output.name + '，请确认下载。'
      } else summary += '。未生成可下载的 ZIP。'
      history = {
        summary,
        results,
        retry,
        mode: plan.mode,
        selection: new Set(selected),
        generated: output.generated,
      }
      m.close()
      try {
        await refresh()
      } catch (ex) {
        history.summary += '。无法核对目录，请重新授权。' + ex.message
        await switchAfterDisconnect()
      }
      reportDialog()
    } finally {
      if (m.d.open) m.close()
    }
  }
  async function switchAfterDisconnect() {
    Object.assign(env, { dir: null, target: null, base: null })
    history.retry.clear()
    await refresh()
  }
  function pickZip() {
    const chooser = root.querySelector('[data-zip]')
    chooser.value = ''
    chooser.onchange = () =>
      guard(async () => {
        const file = chooser.files[0]
        if (!file) return
        const base = await loadBaseline(await unzip(file))
        await switchOutput({ base, baseName: file.name })
      })
    chooser.click()
  }
  async function switchOutput(next = {}) {
    Object.assign(env, { dir: null, target: null, base: null, baseName: '' }, next)
    history = null
    filter = 'all'
    try {
      await refresh()
    } catch (ex) {
      Object.assign(env, { dir: null, target: null, base: null })
      await refresh()
      throw ex
    }
  }
  async function chooseDirectory(token) {
    const dir = await ctx.pickDirectory(token)
    if (!dir) return
    const target = await digest(dir.path || dir.token)
    await switchOutput({ dir, target })
    prev = dir.token
    await ctx.storage.set(recentTarget(project), prev)
  }
  const move = (from, to) => commit((p) => (p.items = moveFigure(p.items, from, to)))
  root.onclick = (ev) => {
    const button = ev.target.closest('[data-paper]')
    if (!button) return
    const i = +button.closest('[data-index]')?.dataset.index
    const row = current?.rows[i]
    const handlers = {
      add,
      settings: settingsDialog,
      tex: latexDialog,
      check,
      run,
      edit: () => edit(row),
      refresh: () => refresh(true),
      open: () => ctx.open(row.id),
      remove: async () => {
        if (await ctx.confirm('从论文清单移除「' + row.item.title + '」？图稿和此前导出的文件仍保留。'))
          await commit((p) => (p.items = p.items.filter((it) => it.id !== row.id)))
      },
      up: () => i > 0 && move(i, i - 1),
      down: () => i + 1 < current.rows.length && move(i, i + 1),
      choose: () => chooseDirectory(),
      last: () => chooseDirectory(prev),
      base: pickZip,
      full: () => switchOutput(),
      report: reportDialog,
      retry: () => prepare(history.mode, history.retry),
    }
    guard(handlers[button.dataset.paper])
  }
  root.onchange = (ev) => {
    const el = ev.target
    if (el.matches('[data-all],[data-pick]')) {
      for (const box of el.hasAttribute('data-all') ? root.querySelectorAll('[data-pick]') : [el]) {
        const id = current.rows[box.dataset.pick].id
        if (el.checked) selected.add(id)
        else selected.delete(id)
      }
    } else if (el.name === 'filter') filter = el.value
    else return
    draw()
  }
  root.ondragstart = (ev) => {
    const card = ev.target.closest('[data-index]')
    if (!card) return
    drag = Number(card.dataset.index)
    ev.dataTransfer.effectAllowed = 'move'
    ev.dataTransfer.setData('text/plain', String(drag))
  }
  const cleanDrop = () => root.querySelectorAll('.pp-over').forEach((el) => el.classList.remove('pp-over'))
  root.ondragover = (ev) => {
    if (drag === undefined) return
    ev.preventDefault()
    cleanDrop()
    ev.target.closest('[data-index],.pp-drop')?.classList.add('pp-over')
  }
  root.ondragend = () => {
    drag = undefined
    cleanDrop()
  }
  root.ondrop = (ev) => {
    if (drag === undefined) return
    ev.preventDefault()
    const from = drag
    const group = ev.target.closest('[data-part]')?.dataset.part
    const to = ev.target.closest('[data-index]')?.dataset.index
    drag = undefined
    cleanDrop()
    if (to !== undefined) guard(() => move(from, Number(to)))
    else if (group)
      guard(() =>
        commit((p) => {
          p.items[from].section = group
        }),
      )
  }
  await refresh()
}
