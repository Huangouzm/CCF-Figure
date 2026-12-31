import { esc, icon } from './ui.js'
import { parseJSON } from './engine/index.js'
import { uid, paletteOf, writeAsset, readAsset, updateResources, prune } from './resource-core.js'
import {
  action,
  button,
  field,
  check,
  select,
  title,
  val,
  dialog,
  figures,
  chooseFile,
  warn,
} from './resource-view.js'

const entries = (ctx) => ctx.project.resources?.references || []
const validImage = (src) =>
  typeof src === 'string' &&
  /^data:image\/(?:png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/)[a-zA-Z0-9+/=]+$/.test(src)
const img = (src, alt) => `<img class="rs-preview" loading="lazy" src="${esc(src)}" alt="${esc(alt)}">`
async function readImage(ctx, item) {
  const src = parseJSON(await readAsset(ctx, item))
  if (!validImage(src)) throw Error('参考图格式无效，请重新导入 PNG 或 JPEG')
  return src
}
async function upload(file) {
  if (!file || file.size > 16 * 1024 * 1024 || !['image/jpeg', 'image/png'].includes(file.type))
    throw Error('请选择不超过 16 MiB 的 PNG 或 JPEG 图片')
  const src = await new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result)
    r.onerror = () => reject(Error('读取图片失败，请重新选择图片'))
    r.readAsDataURL(file)
  })
  if (!validImage(src)) throw Error('图片签名与格式不匹配')
  const image = new Image()
  image.src = src
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 96
  const g = canvas.getContext('2d')
  g.drawImage(image, 0, 0, 96, 96)
  return { src, palette: paletteOf(g.getImageData(0, 0, 96, 96).data) }
}
function swatches(palette) {
  return (
    '<div class="rs-palette">' +
    (palette || [])
      .filter((c) => /^#[0-9a-f]{6}$/i.test(c))
      .map(
        (c) =>
          `<button type="button" data-color="${c}" aria-label="复制颜色 ${c}" title="${c}" style="background:${c}"></button>`,
      )
      .join('') +
    '</div>'
  )
}
function copyColors(root, ctx) {
  root.querySelectorAll('[data-color]').forEach((b) =>
    action(root, b, ctx, async () => {
      try {
        await navigator.clipboard.writeText(b.dataset.color)
      } catch {
        dialog(ctx, '复制色值', field('color', '色值', b.dataset.color))
        return
      }
      if (root.matches('dialog')) root.querySelector('.rs-error').textContent = '已复制 ' + b.dataset.color
      else ctx.toast('已复制 ' + b.dataset.color)
    }),
  )
}
function refDialog(ctx, item, src, refresh) {
  const choices = figures(ctx)
  if (item.figureId && !choices.some(([id]) => id === item.figureId))
    choices.push([item.figureId, '原图暂不可用'])
  const d = dialog(
    ctx,
    item.id ? '参考图详情' : '加入参考图库',
    `${img(src, item.name)}${swatches(item.palette)}
      <div class="rs-row">${field('name', '论文名或图片标题', item.name, 'text', 'maxlength=160')}${field('link', '来源链接', item.link, 'url', 'maxlength=2048')}</div>
      <div class="rs-row">${field('tags', '标签', item.tags, 'text', 'maxlength=256')}${select('figure', '关联到', [['', '暂不关联'], ...choices], item.figureId)}</div>
      <label class="rs-field"><span>备注</span><textarea maxlength="4096" rows="3" name="note">${esc(item.note)}</textarea></label>
      <p class="rs-note">色板取自缩略图像素，仅供设计参考。图片保存在项目资源目录中，导出论文插图时不会带入。</p>
      ${item.id ? '<div class="rs-row">' + button('ai', '生成提示词', 'ai') + button('remove', '删除参考图', 'delete') + '</div>' : ''}`,
    '保存参考图',
    async (d) => {
      const name = val(d, 'name')
      if (!name) throw Error('请填写图片标题')
      const asset = item.id ? {} : await writeAsset(ctx, src)
      const record = {
        ...item,
        ...asset,
        id: item.id || uid(),
        name,
        link: val(d, 'link'),
        tags: val(d, 'tags'),
        figureId: val(d, 'figure'),
        note: val(d, 'note'),
      }
      const references = [record, ...entries(ctx).filter((x) => x.id !== record.id)]
      try {
        await updateResources(ctx, { references })
      } catch (e) {
        if (!item.id) await prune(ctx, [asset])
        throw e
      }
      await refresh()
    },
    680,
  )
  copyColors(d, ctx)
  action(d, 'remove', ctx, async () => {
    if (!(await ctx.confirm('从项目中删除这张参考图？图稿内容保持不变。'))) return
    await updateResources(ctx, { references: entries(ctx).filter((x) => x.id !== item.id) })
    await prune(ctx, [item])
    d.close()
    await refresh()
  })
  action(d, 'ai', ctx, () => {
    const text = dialog(
      ctx,
      '生成外部 AI 提示词',
      `<p>勾选允许分享的信息。下方的文字可复制到自选模型，需要图片时请自行添加。</p>
      <div class="rs-row">${check('colors', '色板', true)}${check('name', '标题')}${check('tags', '标签')}${check('note', '备注')}${check('link', '链接')}</div>
      <textarea rows="10" aria-label="可编辑提示词"></textarea>`,
      '复制提示词',
      async (dialog) => {
        const area = dialog.querySelector('textarea')
        try {
          await navigator.clipboard.writeText(area.value)
        } catch {
          area.select()
          throw Error('请按 ⌘C 或 Ctrl+C 复制选中的文字')
        }
      },
    )
    const update = () => {
      const parts = [
        '请根据随附的参考图与我提供的方法描述，用可独立编辑的 SFig 1.0 JSON 绘制新的科研示意图。保持分组层级、文字与连线可编辑。不要从图片估读实验数据，示意数据须明确标注。',
      ]
      const fields = [
        ['colors', '配色', (item.palette || []).join(' ')],
        ['name', '标题', val(d, 'name')],
        ['tags', '标签', val(d, 'tags')],
        ['note', '备注', val(d, 'note')],
        ['link', '链接', val(d, 'link')],
      ]
      for (const [key, label, v] of fields)
        if (v && text.querySelector('[name=' + key + ']').checked) parts.push(label + '　' + v)
      text.querySelector('textarea').value =
        parts.join('\n') + '\n请遵守我一并提供的公开格式说明，仅输出合法 JSON。'
    }
    text.onchange = (e) => {
      if (e.target.type === 'checkbox') update()
    }
    update()
  })
}
export async function pinDialog(ctx) {
  const items = entries(ctx)
  if (!items.length) return ctx.navigate('references')
  const cur = ctx.current()
  const linked = items.find((x) => x.figureId === cur?.id)
  const d = dialog(
    ctx,
    '固定参考图',
    select(
      'ref',
      '选择参考图',
      items.map((x) => [x.id, x.name]),
      linked?.id,
    ) + '<div data-preview></div>',
    '固定在画布旁',
    async (d) => {
      await ctx.pin(
        await readImage(
          ctx,
          items.find((x) => x.id === val(d, 'ref')),
        ),
      )
    },
  )
  const draw = async () => {
    const item = items.find((x) => x.id === val(d, 'ref'))
    const src = await readImage(ctx, item)
    if (val(d, 'ref') === item.id) d.querySelector('[data-preview]').innerHTML = img(src, item.name)
  }
  action(d, d.querySelector('select'), ctx, draw, 'change')
  await draw()
}
export async function renderReferences(root, ctx) {
  root.innerHTML =
    title('参考图库', '收集设计灵感，提取配色，对照原图绘制。', button('add', '添加参考图', 'plus', true)) +
    `<div class="rs-row rs-filter">${field('search', '搜索', '', 'search', 'placeholder="论文、备注或标签"')}
      ${select('target', '关联图稿', [['', '全部'], ...figures(ctx)])}</div>
    <div class="rs-drop">${icon('image', 18)} 拖入 PNG 或 JPEG，最大 16 MiB</div>
    <div class="rs-cards"></div>`
  const grid = root.querySelector('.rs-cards')
  let gen = 0
  async function draw() {
    const renderId = ++gen
    const query = val(root, 'search').toLowerCase(),
      target = val(root, 'target')
    const list = entries(ctx).filter(
      (x) =>
        (!target || target === x.figureId) &&
        [x.name, x.tags, x.note, x.link].join(' ').toLowerCase().includes(query),
    )
    grid.innerHTML = list.length ? '' : '<p class="rs-note">当前没有匹配的参考图。</p>'
    for (const item of list) {
      if (renderId !== gen) return
      const card = document.createElement('section')
      card.className = 'rs-card'
      grid.append(card)
      try {
        const src = await readImage(ctx, item)
        const fig = ctx.figures().find((f) => f.id === item.figureId)
        card.innerHTML = `${img(src, item.name)}<h3>${esc(item.name)}</h3><p class="rs-note">${esc(item.tags || '未分类')} · ${esc(fig?.title || (item.figureId ? '图稿暂不可用' : '未关联'))}</p>
          ${swatches(item.palette)}<div class="rs-row">${button('pin', '对照', 'compare', true)}${button('details', '详情', 'more')}</div>`
        copyColors(card, ctx)
        action(card, 'pin', ctx, async () => {
          if (fig) await ctx.open(fig.id)
          else if (ctx.current()?.id) await ctx.open(ctx.current().id)
          else throw Error('请在详情中关联图稿或先打开要对照的图稿')
          await ctx.pin(src)
        })
        action(card, 'details', ctx, () => refDialog(ctx, item, src, draw))
      } catch (e) {
        card.innerHTML = `<h3>${esc(item.name)}</h3><p class="rs-warning">${esc(e.message)}</p>${button('remove', '移除记录', 'delete')}`
        action(card, 'remove', ctx, async () => {
          if (!(await ctx.confirm('移除无效的参考图记录？'))) return
          await updateResources(ctx, { references: entries(ctx).filter((x) => x.id !== item.id) })
          await draw()
        })
      }
    }
  }
  const add = async (file) => {
    const { src, palette } = await upload(file)
    refDialog(ctx, { name: file.name, palette, figureId: ctx.current()?.id }, src, draw)
  }
  action(root, 'add', ctx, () => chooseFile(ctx, 'image/png,image/jpeg', add))
  root.ondragover = (e) => {
    e.preventDefault()
    root.classList.add('rs-drag')
  }
  root.ondragleave = () => root.classList.remove('rs-drag')
  root.ondrop = (e) => {
    e.preventDefault()
    root.classList.remove('rs-drag')
    add(e.dataTransfer.files[0]).catch((e) => warn(ctx, e))
  }
  root.oninput = draw
  await draw()
}
