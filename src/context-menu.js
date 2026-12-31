import { $, esc, icon } from './ui.js'

// Commands share the same transaction and history as the toolbar and shortcuts.
export function installMenu() {
  const menu = document.createElement('div')
  menu.id = 'contextMenu'
  menu.tabIndex = -1
  menu.setAttribute('role', 'menu')
  menu.hidden = true
  document.body.append(menu)
  let execute, viewport
  function close() {
    if (menu.hidden) return
    const focused = menu.contains(document.activeElement)
    menu.hidden = true
    execute = null
    if (focused) $('#work').focus({ preventScroll: true })
  }
  function open(e, title, sections, run) {
    $('#menu').hidden = true
    menu.setAttribute('aria-label', title)
    const command = /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl+'
    menu.innerHTML =
      `<div class="ellipsis context-title">${esc(title)}</div>` +
      sections
        .map((rows) =>
          rows
            .filter(Boolean)
            .map(
              ([key, symbol, label, keys = '', disabled = false]) =>
                `<button type="button" role="menuitem" tabindex="-1" data-context="${esc(key)}" ${disabled ? 'disabled' : ''}>${icon(symbol, 15)}<span class="push">${esc(label)}</span><kbd>${esc(keys.replace('⌘', command))}</kbd></button>`,
            )
            .join(''),
        )
        .filter(Boolean)
        .join('<hr role="separator">')
    menu.hidden = false
    menu.scrollTop = 0
    const at = (coord, size, end) => Math.max(6, Math.min(coord + 2, end - size - 6))
    menu.style.left = at(e.clientX, menu.offsetWidth, innerWidth) + 'px'
    menu.style.top = at(e.clientY, menu.offsetHeight, innerHeight) + 'px'
    menu.focus({ preventScroll: true })
    viewport = [innerWidth, innerHeight]
    execute = run
  }
  menu.onclick = (e) => {
    const b = e.target.closest('button:enabled')
    if (!b) return
    const run = execute
    close()
    run?.(b.dataset.context)
  }
  menu.oncontextmenu = (e) => e.preventDefault()
  document.addEventListener(
    'keydown',
    (e) => {
      if (menu.hidden) return
      const { key } = e
      if (e.ctrlKey || e.metaKey || e.altKey) return close()
      e.stopPropagation()
      if (key === 'Enter' || key === ' ') return
      e.preventDefault()
      if (key === 'Escape' || key === 'Tab') return close()
      const items = [...menu.querySelectorAll('button:enabled')]
      const i = items.indexOf(document.activeElement)
      if (key === 'ArrowDown' || key === 'Home') items[key === 'Home' ? 0 : (i + 1) % items.length]?.focus()
      if (key === 'ArrowUp' || key === 'End')
        items[i <= 0 || key === 'End' ? items.length - 1 : i - 1]?.focus()
    },
    true,
  )
  for (const event of ['pointerdown', 'wheel', 'contextmenu'])
    document.addEventListener(
      event,
      (e) => {
        if (!menu.contains(e.target)) close()
      },
      true,
    )
  window.addEventListener('resize', () => {
    if (viewport && (viewport[0] !== innerWidth || viewport[1] !== innerHeight)) close()
  })
  window.addEventListener('blur', close)
  return { open, close }
}

export function canvasMenu({ copied, grid, history, future, populated, tree }) {
  return [
    tree
      ? [
          ['new', 'new', '新建空白图稿'],
          ['examples', 'blocks', '示例图库…'],
        ]
      : [
          ['insert:block', 'block', '插入模块'],
          ['insert:text', 'text', '插入文字'],
          ['insert:rect', 'rect', '插入矩形'],
          ['insert:ellipse', 'ellipse', '插入椭圆'],
          ['science', 'blocks', '科研组件…'],
        ],
    [
      tree ? ['op:paste', 'paste', '粘贴', '⌘V', !copied] : ['pasteHere', 'paste', '粘贴到此处', '', !copied],
      ['all', 'pick', '全选', '⌘A', !populated],
    ],
    [
      ['undo', 'undo', '撤销', '⌘Z', !history],
      ['redo', 'redo', '重做', '⇧⌘Z', !future],
    ],
    [
      ['grid', 'grid', grid ? '隐藏网格' : '显示网格'],
      ['fit', 'fit', '适应画布', 'F'],
      ['export', 'export', '导出插图…'],
    ],
  ]
}

export function objectMenu(entries, { canEdit, lockedChild, copied, tree, leaf, textId }) {
  const single = entries.length === 1
  const { node, parent } = entries[0]
  const locked = entries.some((r) => r.locked || lockedChild(r.node))
  const hide = !entries.every((r) => r.node.hidden)
  const lock = !entries.every((r) => r.node.locked)
  const visible = entries.some((r) => !r.hidden)
  const arrowOnly = entries.every((r) => r.node.type === 'arrow')
  const sameParent = entries.every((r) => r.parent === parent)
  return [
    [
      single && canEdit(node) && ['editScience', 'tune', '编辑参数与数据…', '', locked],
      textId && ['editText', 'text', '编辑文字…', '', locked],
      single && leaf && leaf !== node.id && ['enter', 'pick', '选中组内图元'],
      single &&
        node.type === 'arrow' && [
          'toggleHead',
          'arrow',
          node.head === false ? '显示终点箭头' : '隐藏终点箭头',
          '',
          locked,
        ],
      single && parent && ['parent', 'tree', '选中父组'],
      single && ['rename', 'free', '重命名图层…', '', locked],
    ],
    [
      ['op:copy', 'copy', '复制', '⌘C', arrowOnly],
      ['op:cut', 'cut', '剪切', '⌘X', arrowOnly || locked],
      tree ? ['op:paste', 'paste', '粘贴', '⌘V', !copied] : ['pasteHere', 'paste', '粘贴到此处', '', !copied],
      ['op:duplicate', 'duplicate', '复制副本', '⌘D', arrowOnly],
    ],
    [
      !single && ['op:group', 'group', '编组', '⌘G', locked || !sameParent],
      entries.every((r) => r.node.type === 'group') && ['op:ungroup', 'ungroup', '解组', '⇧⌘G', locked],
      ['op:front', 'front', '置于顶层', '', locked],
      ['op:back', 'back', '置于底层', '', locked],
      [
        'toggleLock',
        lock ? 'lock' : 'unlock',
        lock ? '锁定' : '解锁',
        '',
        entries.some((r) => r.locked && !r.node.locked),
      ],
      ['toggleHide', hide ? 'hide' : 'show', hide ? '隐藏' : '显示'],
    ],
    [
      ['bookmark', 'bookmark', '存入我的组件…', '', arrowOnly],
      ['ai', 'ai', 'AI 协作…', '', !visible || locked],
      ['exportSelected', 'export', '导出选区…', '', !visible],
    ],
    [['op:delete', 'delete', '删除', '⌫', locked]],
  ]
}
