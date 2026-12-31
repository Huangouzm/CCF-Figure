import { zip } from './archive.js'
import { createPDF, pdfTypesetter, exportPDF, readFont } from './export-pdf.js'
import { exportPNG } from './export.js'
import {
  checkSettings,
  directoryStatus,
  digest,
  imagePath,
  inspect,
  latex,
  ledger,
  ledgerText,
  matching,
  options,
  ordered,
  picture,
  remember,
  report,
  validateNames,
} from './paper-model.js'

export const texPath = 'figures.tex'
const texType = 'application/x-tex;charset=utf-8'
async function imageSize(src) {
  const image = new Image()
  image.src = src
  await image.decode()
  return [image.naturalWidth, image.naturalHeight]
}

async function renderBlob(entry, font) {
  if (entry.path === texPath) return new Blob([entry.tex], { type: texType })
  const { svg, size, opt } = entry.pic
  if (opt.format === 'png') return exportPNG(svg, size, opt.dpi)
  if (opt.format === 'pdf') return exportPDF(svg, size, font)
  return new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
}

export async function snapshot(
  ctx,
  paper,
  { dir, target, base, font, check = false, force = false, measure } = {},
) {
  const config = paper.settings,
    items = ordered(paper.items)
  checkSettings(config)
  validateNames(items, config)
  const docs = new Map(ctx.figures().map((f) => [f.id, f]))
  const files = new Map((dir ? await dir.scan() : []).map((f) => [f.path, f]))
  const fontId = font ? await digest(new Uint8Array(await font.arrayBuffer())) : ''
  const makeRuns =
    check && items.some((i) => options(config, i).format === 'pdf')
      ? pdfTypesetter(createPDF({ width: 340, height: 260 }), await readFont(font))
      : null
  function annotate(entry) {
    entry.exists = files.has(entry.path)
    entry.expected = files.get(entry.path)?.stamp ?? null
    entry.state = dir
      ? directoryStatus(paper.outputs, target, entry, files)
      : !base
        ? '未核验'
        : base.get(entry.path)?.digest === entry.digest
          ? '与基准一致'
          : '待更新'
    return entry
  }
  const rows = []
  let firstFamily
  for (let i = 0; i < items.length; i++) {
    const item = items[i],
      fig = docs.get(item.id),
      opt = options(config, item)
    const row = { id: item.id, path: imagePath(item, opt), item, fig, opt, index: i, issues: [] }
    rows.push(row)
    try {
      if (!fig) throw Error('找不到图稿，请在工作台重新关联')
      row.pic = await picture(await ctx.read(item.id, check || force), i + 1, opt, fontId)
      row.digest = row.pic.digest
      annotate(row)
      if (fig.dirty) row.state = '未保存'
      if (check) {
        const result = await inspect(row.pic, measure, imageSize, makeRuns)
        row.issues = result.issues
        firstFamily ||= result.family
        if (result.family && firstFamily !== result.family)
          row.issues.push(
            report('跨图字体', '首个可见标签的字体与前图不同，请核对 ' + result.family, '', 'note'),
          )
        if (!item.caption.trim()) row.issues.push(report('图注', '未填写图注', '', 'note'))
      }
    } catch (e) {
      row.state = '无法导出'
      row.issues = [report('图稿', e.message, '', 'error')]
    }
  }
  const tex = latex(items, config)
  const layout = annotate({ path: texPath, id: null, tex, digest: await digest(tex), issues: [] })
  return { rows, layout, dir, target, base, font }
}

// A package is only issued with its complete set of promised files.
// Directory output commits each successful file independently.
export function planRun(
  snap,
  mode,
  selected = new Set(),
  skip = new Set(),
  retry = null,
  cached = new Map(),
) {
  const chosen = snap.rows.filter((row) => mode !== 'selected' || selected.has(row.id))
  const jobs = [],
    skipped = [],
    reused = []
  if (mode === 'pending' && !snap.dir && !snap.base) throw Error('请先选择上次完整包或改为生成完整投稿包')
  if (!chosen.length) throw Error('请选择需要导出的图稿')
  const partial = mode === 'selected' && !snap.dir
  const layout = partial ? null : snap.layout
  for (const row of [...chosen, ...(layout ? [layout] : [])]) {
    if (skip.has(row.id)) skipped.push({ path: row.path, status: '跳过', message: '尚未保存' })
    else if (!snap.dir && cached.get(row.path)?.digest === row.digest && row.digest) {
      reused.push(cached.get(row.path))
      skipped.push({ path: row.path, status: '跳过', message: '沿用本批次已生成文件' })
    } else if (
      retry
        ? !retry.has(row.path)
        : (mode === 'pending' || (mode === 'selected' && row === layout)) && matching(row.state)
    )
      skipped.push({ path: row.path, status: '跳过', message: row.state })
    else jobs.push(row)
  }
  const obsolete =
    snap.base && mode === 'pending'
      ? [...snap.base.keys()].filter((p) => ![...chosen, snap.layout].some((row) => row.path === p))
      : []
  return { jobs, skipped, partial, mode, obsolete, reused }
}

export async function runBatch(
  snap,
  plan,
  paper,
  { onProgress = () => {}, cancelled = () => false, render = renderBlob } = {},
) {
  const { dir, target, base, font } = snap
  const files = Object.create(null)
  const results = [...plan.skipped]
  const generated = new Map(plan.reused.map((r) => [r.path, r]))
  for (const row of plan.reused) files[row.path] = row.bytes
  let failed = false
  for (const [index, entry] of plan.jobs.entries()) {
    const { path } = entry
    await onProgress(index, plan.jobs.length, path)
    try {
      if (cancelled()) {
        results.push({ path, status: '取消', message: '未写入' })
        continue
      }
      if (entry.issues.some((i) => i.level === 'error') || entry.fig?.dirty)
        throw Error('请先解决图稿错误并保存')
      if (path === texPath) {
        const broken = snap.rows.some(
          (r) => !r.exists && !results.some((t) => t.path === r.path && t.status === '成功'),
        )
        if (failed || (dir && broken)) {
          results.push({ path, status: '跳过', message: '部分插图未生成，保留已有排版文件' })
          continue
        }
      }
      const blob = await render(entry, font)
      if (cancelled()) {
        results.push({ path, status: '取消', message: '未写入' })
        continue
      }
      if (dir) {
        const out = await dir.write(path, blob, entry.expected)
        if (!out?.stamp) throw Error('未收到写入凭据，请重新核对目标目录')
        remember(paper.outputs, target, entry, out.stamp)
      } else {
        const bytes = new Uint8Array(await blob.arrayBuffer())
        files[path] = bytes
        generated.set(path, { path, digest: entry.digest, bytes, checksum: await digest(bytes) })
      }
      results.push({ path, status: '成功', message: dir ? '已写入' : '已生成' })
    } catch (e) {
      failed = true
      results.push({ path, status: '失败', message: e.message })
    }
  }
  await onProgress(plan.jobs.length, plan.jobs.length, '')
  if (dir || failed || cancelled() || !Object.keys(files).length) return { results, generated }
  const delta = plan.mode === 'pending'
  if (!plan.partial) {
    const current = [...snap.rows, snap.layout].map(
      (row) => generated.get(row.path) || (delta && matching(row.state) ? base.get(row.path) : null),
    )
    if (current.some((e) => !e)) return { results }
    files[ledger] = ledgerText(current)
  }
  const archive = await zip(files)
  return {
    results,
    archive,
    name: plan.partial ? 'selected-figures.zip' : delta ? 'figures-update.zip' : 'submission.zip',
  }
}
