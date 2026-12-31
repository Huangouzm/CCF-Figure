import { esc, btn, field, choice, color, num } from './ui.js'
export const row = (...args) => `<div class="row">${args.join('')}</div>`
export const section = (name, body) => `<section><h3>${name}</h3>${body}</section>`
const flags = (key, label, on) =>
  `<label class="row"><input type="checkbox" data-field="${key}" ${on ? 'checked' : ''}>${label}</label>`
const multi = (key, v, rows = 2, label = '') =>
  `<textarea data-field="${key}" aria-label="${esc(label || key)}" rows="${rows}">${esc(v)}</textarea>`
const alignTools = {
  left: '左对齐',
  center: '水平居中',
  rightAlign: '右对齐',
  spaceX: '水平等距',
  top: '顶对齐',
  middle: '垂直居中',
  bottom: '底对齐',
  spaceY: '垂直等距',
}
const anchorOptions = [
  ['auto', '自动'],
  ['left', '左'],
  ['right', '右'],
  ['top', '上'],
  ['bottom', '下'],
  ['center', '中心'],
]
export function extent(entries) {
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const { bounds: b } of entries) {
    x = Math.min(x, b.x)
    y = Math.min(y, b.y)
    right = Math.max(right, b.x + b.w)
    bottom = Math.max(bottom, b.y + b.h)
  }
  return { x, y, w: right - x, h: bottom - y }
}
export function inspector(doc, map, list, names) {
  const r = list[0],
    c = doc.canvas
  const button = (k, t, i = k) => btn(k, t, i, t, 'outline wide')
  if (!r)
    return (
      section(
        '画板设置',
        field('名称', 'name', doc.name || '未命名图稿', 'text') +
          row(field('宽', 'width', c.width), field('高', 'height', c.height)) +
          color('背景', 'background', c.background || '#ffffff'),
      ) +
      section(
        '视图',
        row(
          btn('ruler', '切换标尺', 'ruler', '标尺', 'outline wide'),
          btn('guides', '管理辅助线', 'scan', '辅助线', 'outline wide'),
        ) + button('compare', '参考图对照'),
      ) +
      section(
        '图稿',
        `<div class="row muted">SFig 1.0 <div class="push"></div>${map.size} 个图元</div>` +
          button('theme', '全局主题', 'palette') +
          button('library', '我的组件', 'component') +
          button('source', '粘贴或修改 JSON', 'code') +
          button('draft', '恢复本地草稿'),
      )
    )
  const { node: n, style: s } = r,
    many = list.length > 1,
    kind = n.type,
    box = extent(list)
  const group = kind === 'group',
    edge = kind === 'arrow'
  const tools = `<div class="row wrap actions">${Object.entries({
    up: '上移一层 ]',
    below: '下移一层 [',
    front: '置顶',
    back: '置底',
    copy: '复制',
    delete: '删除',
  })
    .map(([k, v]) => btn('op:' + k, v, k))
    .join('')}</div>`
  const heading = `<div class="row">${many ? '批量编辑' : esc(names[kind]) + ' <small class="ellipsis" title="' + n.id + '">' + n.id + '</small>'}<div class="push"></div>${btn('lock:' + n.id, n.locked ? '解锁' : '锁定', n.locked ? 'lock' : 'unlock')}${btn('hide:' + n.id, n.hidden ? '显示' : '隐藏', n.hidden ? 'hide' : 'show')}</div>`
  if (r.locked && !many) return section(heading, '<p class="muted">已锁定，请先在图层中解锁。</p>')
  let html = section(
    heading,
    (many ? '' : field('名称', 'name', n.name || '', 'text')) +
      (!many && edge
        ? ''
        : row(field('X', 'x', many ? box.x : n.x || 0), field('Y', 'y', many ? box.y : n.y || 0)) +
          row(field('宽', 'w', many ? box.w : r.w), field('高', 'h', many ? box.h : r.h)) +
          row(
            field(many ? '转动 °' : '角度 °', 'rotation', many ? 0 : n.rotation || 0),
            field('不透明度', 'style.opacity', s.opacity, 'number', 'min="0" max="1"'),
          )),
  )
  if (many) {
    html += section(
      '对齐和分布',
      `<div class="aligns">${Object.entries(alignTools)
        .map(([k, v]) => btn('op:' + k, v, k, '', '', k.startsWith('space') && list.length < 3))
        .join('')}</div>` + button('op:group', '编组', 'group'),
    )
  } else if (group) {
    html += section('分组', button('op:ungroup', '解组', 'ungroup'))
  }
  if (!many && edge) {
    const options = [...map]
      .filter(([, e]) => e.node.type !== 'arrow')
      .map(([id, e]) => [id, (e.node.name || e.node.text || id).slice(0, 24) + ' · ' + id])
    html += section(
      '绑定连线',
      choice('起点', 'from', n.from, options) +
        choice('终点', 'to', n.to, options) +
        row(
          choice('起锚', 'fromAnchor', n.fromAnchor || 'auto', anchorOptions),
          choice('末锚', 'toAnchor', n.toAnchor || 'auto', anchorOptions),
        ) +
        flags('head', '显示终点箭头', n.head !== false) +
        button('bend', '添加折点', 'plus') +
        '<small>拖动橙色节点，或输入折点坐标</small>' +
        multi('points', JSON.stringify(n.points || [])),
    )
  }
  if (!many && n.points && !edge) html += section('顶点坐标', multi('points', JSON.stringify(n.points), 3))
  if (!many && kind === 'path')
    html += section('贝塞尔路径', multi('d', n.d, 4) + '<small>可直接修改路径命令和控制点。</small>')
  if (many || typeof n.text === 'string' || group) {
    html += section(
      '文字',
      (!many && !group ? multi('text', n.text, 2, '文字') : '') +
        field('字体', 'style.fontFamily', s.fontFamily, 'text', 'list="fonts"') +
        row(
          field('字号', 'style.fontSize', s.fontSize),
          choice('字重', 'style.fontWeight', String(s.fontWeight), [
            '300',
            '400',
            '500',
            '600',
            '700',
            '800',
            '900',
            'normal',
            'bold',
          ]),
        ) +
        row(
          choice('对齐', 'style.align', s.align, [
            ['left', '左'],
            ['center', '中'],
            ['right', '右'],
          ]),
        ) +
        color('字色', 'style.color', s.color),
    )
  }
  const body =
    (many || (!edge && kind !== 'text' && kind !== 'image') ? color('填充', 'style.fill', s.fill) : '') +
    (many || !['text', 'image'].includes(kind)
      ? color('描边', 'style.stroke', s.stroke) +
        row(field('线宽', 'style.strokeWidth', s.strokeWidth), field('圆角', 'style.radius', s.radius)) +
        field('虚线', 'style.dash', s.dash?.join(',') || '', 'text', 'placeholder="如 6,4"')
      : '') +
    flags('style.shadow', '阴影', s.shadow) +
    (many || !['arrow', 'text', 'image'].includes(kind)
      ? flags('gradient', '线性渐变', s.gradient) +
        (s.gradient
          ? color('起色', 'gradient.from', s.gradient.from) +
            color('末色', 'gradient.to', s.gradient.to) +
            field('角度', 'gradient.angle', s.gradient.angle || 0)
          : '')
      : '') +
    choice('样式', 'styleRef', n.styleRef || '', [['', '继承'], ...Object.keys(doc.styles || {})]) +
    row(
      btn('makeStyle', '保存为命名样式', 'palette', '保存样式', 'outline wide'),
      btn('resetStyle', '清除局部覆盖', 'undo', '重置', 'outline wide'),
    )
  return html + section('外观', body) + section('图层操作', tools + button('bookmark', '存入我的组件'))
}
