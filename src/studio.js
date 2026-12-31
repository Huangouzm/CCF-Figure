import { esc, toast, download, $ } from './ui.js'
import { render, parse } from './engine/index.js'
import {
  uid,
  safeName,
  storage,
  bridge,
  virtual,
  supported,
  pickDirectory,
  manifest,
  parent,
  basename,
  join,
} from './workfiles.js'
import { Project, unpackBackup } from './project.js'
import {
  ask,
  confirm,
  prompt,
  button as b,
  glyph,
  htmlPic,
  popup,
  act,
  warn,
  readFiles,
  choices,
} from './studio-ui.js'
import { tabs } from './tabs.js'
import { extensions } from './addons.js'
import { bundled, collection, importLibrary } from './collections.js'
import { gallery, copyInto } from './gallery.js'
import { space } from './space.js'

const extraSections = extensions.sections || []
const nav = [
  ['home', 'House', '首页'],
  ['space', 'FolderClosed', '我的项目'],
  ['gallery', 'LayoutGrid', '典型图库'],
  ['personal', 'Images', '个人模板库'],
  ['favorites', 'Star', '我的收藏'],
  ...extraSections,
  ['trash', 'Trash2', '回收站'],
  ['settings', 'Settings2', '设置'],
]
const title = (label, action = '') =>
  '<div class="ws-heading"><h1>' + esc(label) + '</h1><div class="push"></div>' + action + '</div>'
export function studio(view) {
  const desk = document.createElement('div')
  desk.id = 'desk'
  desk.innerHTML =
    '<nav id="ws-nav"></nav><div id="ws-main"><div id="ws-top"></div><div id="ws-page"></div></div>'
  document.body.append(desk)
  const main = $('#ws-page')
  let section = 'home',
    session,
    project,
    observer,
    epoch = 0
  const data = { recent: [], stars: [], packs: [], last: [], settings: { restore: true, list: false } }
  const api = {
    view,
    settings: data.settings,
    projects: new Map(),
    select: (p) => {
      project = p
    },
    touch,
    context,
    saveToProject,
    navigate,
    refresh: () => navigate(section, true),
    pick,
    get project() {
      return project
    },
    get data() {
      return data
    },
    store,
    builtins: bundled(view.samples),
    get session() {
      return session
    },
    setFolder: (dir) => {
      api.dir = dir
      api.selected.clear()
    },
    selected: new Set(),
    dir: '',
    sort: 'recent',
    query: '',
    filters: [],
    page: '',
    title,
    attach,
    reopen,
    createProject,
    chooseProject,
    thumbs,
    addPack,
  }
  const editor = (api.tabs = tabs(view, api))
  const positions = {}
  async function store() {
    await storage.set('workbench', { ...data, packs: data.packs.map((x) => x.id) })
  }
  async function demoProject() {
    const { content, project: sample } = await unpackBackup(
      new Blob([Uint8Array.from(atob(DEMO_BACKUP), (c) => c.charCodeAt(0))]),
    )
    sample.id = uid()
    let name = sample.name
    for (let n = 2; data.recent.some((x) => x.name === name); n++) name = sample.name + ' ' + n
    sample.name = name
    const folder = virtual(name)
    for (const x of content) await folder.write(x.path, x.path === manifest ? JSON.stringify(sample) : x.text)
    if (await attach(folder)) {
      await navigate('space')
      toast('已创建本机示例副本 · 6 张图稿与 5 个论文条目')
    }
  }
  async function addPack(pack) {
    await storage.set('pack:' + pack.id, pack)
    data.packs.unshift(pack)
    await store()
    api.page = pack.id
    api.selected.clear()
    api.query = ''
    api.filters = []
    await navigate('personal', true)
  }
  function touch(p, id) {
    data.last = [
      { token: p.folder.token, id, title: p.row(id).title, project: p.record.name, time: Date.now() },
      ...data.last.filter((x) => x.id !== id || x.token !== p.folder.token),
    ].slice(0, 20)
    store().catch(warn)
  }
  function context(p) {
    function asset(path) {
      if (!/^\.ccf\/resources\/[\w-]+\.json$/.test(path)) throw Error('资源路径不合法')
      return path
    }
    return {
      get project() {
        return p.record
      },
      save: () => p.save(),
      figures: () =>
        p.rows().map((f) => {
          const t = editor.find(p, f.id)
          return { ...f, dirty: !!t && editor.dirty(t) }
        }),
      read: (id, force) => p.read(id, force),
      async write(id, doc, stamp) {
        const t = editor.find(p, id)
        if (t && editor.dirty(t)) throw Error('图稿有未保存修改')
        const result = await p.write(id, doc, stamp)
        editor.update(p, id, doc, result.stamp)
        return result
      },
      saveFigure: async (id) => {
        const t = editor.find(p, id)
        return !t || (await editor.save(t))
      },
      create: (doc, name) => p.create(doc, name),
      open: (id, node) => editor.open(p, id, node),
      preview: render,
      toast,
      confirm,
      prompt,
      refresh: api.refresh,
      navigate,
      current: () => editor.current(p),
      commit: view.commit,
      pin: editor.pin,
      storage,
      file: {
        read: async (path) => (await p.folder.read(asset(path))).text,
        write: async (path, text) => {
          await p.enable()
          return p.folder.write(asset(path), text, null)
        },
        remove: async (path) => {
          const f = await p.folder.read(asset(path))
          await p.folder.move(path, '.ccf/trash/' + uid() + '.json', f.stamp)
        },
      },
      pickDirectory,
      directorySupported: supported,
      download,
    }
  }
  async function attach(folder, replacing) {
    if (!folder) return
    let p = api.projects.get(folder.token)
    if (replacing && p && p.record.id !== replacing.id) throw Error('项目标识不一致，未重新定位')
    if (!p) {
      p = new Project(folder, confirm)
      const prior = data.recent.find((x) => x.token === folder.token)
      if (prior) p.record = await storage.get('index:' + prior.token)
      await p.load()
      const duplicate = data.recent.find((x) => x.id === p.record.id && x.token !== folder.token)
      if (duplicate && duplicate !== replacing) {
        const answer = await ask(
          '发现相同项目',
          '<p>已关联「' +
            esc(duplicate.path || duplicate.name) +
            '」，现在打开的是「' +
            esc(folder.path || folder.name) +
            '」。独立项目将保存新的项目标识。迁移沿用已有记录，旧目录文件保持原样。</p>',
          ['创建独立项目', '迁移到这里'],
        )
        if (!answer) return
        if (!answer.index) {
          p.record.id = uid()
          p.record.name = folder.name
          if (p.record.paper) p.record.paper.outputs = []
          await p.save()
        } else {
          if (editor.list.some((t) => t.project?.folder.token === duplicate.token))
            throw Error('请先保存并关闭原项目的标签')
          replacing = duplicate
          data.last.filter((x) => x.token === duplicate.token).forEach((x) => (x.token = folder.token))
        }
      } else if (replacing && p.record.id !== replacing.id) {
        throw Error('目录的项目标识不一致，请选择原项目或作为新目录打开')
      }
      if (replacing && replacing.token !== folder.token) {
        if (editor.list.some((t) => t.project?.folder.token === replacing.token))
          throw Error('请先保存并关闭原项目的标签')
        data.last.filter((x) => x.token === replacing.token).forEach((x) => (x.token = folder.token))
      }
      api.projects.set(folder.token, p)
    }
    const previous = data.recent.find((x) => x.token === folder.token) || replacing
    const info = {
      token: folder.token,
      name: p.record.name,
      id: p.record.id,
      path: folder.path,
      virtual: !!folder.virtual,
      pinned: previous?.pinned || false,
    }
    data.recent = [info, ...data.recent.filter((v) => v.token !== folder.token && v !== replacing)]
    if (replacing && replacing.token !== folder.token) api.projects.delete(replacing.token)
    if (project !== p) api.setFolder('')
    project = p
    await storage.set('index:' + folder.token, p.record)
    await store()
    return p
  }
  async function reopen(entry) {
    if (!entry) return
    try {
      const cached = api.projects.get(entry.token)
      const f =
        cached?.folder ||
        (entry.virtual ? virtual(entry.name, entry.token) : await pickDirectory(entry.token))
      if (cached) await rescan(cached)
      return await attach(f)
    } catch (e) {
      const r = await ask(
        '项目暂不可用',
        '<p>' +
          esc(entry.name) +
          ' · ' +
          esc(e.message || e) +
          '</p><p>已保留关联与历史。请连接磁盘或重新授权。</p>',
        ['重新定位'],
      )
      if (r) return attach(await pickDirectory(), entry)
    }
  }
  async function rescan(p) {
    const before = p.record
    if (!p.stamp) await storage.set('index:' + p.folder.token, before)
    await p.load()
    for (const t of editor.list.filter((t) => t.project === p)) {
      const e = p.linked.get(t.id)
      if (e && e.stamp === t.stamp) t.path = e.path
      else if (e && before.figures.find((f) => f.id === t.id)?.fileId === e.id && !editor.dirty(t)) {
        editor.update(p, t.id, await p.read(t.id, true), e.stamp)
      }
    }
    if (!p.stamp) await storage.set('index:' + p.folder.token, p.record)
  }
  api.rescan = rescan
  async function pick() {
    if (!supported) return importCopies()
    const folder = await pickDirectory()
    if (folder && (await attach(folder))) await navigate('space')
  }
  async function createProject(local = false) {
    let folder
    if (local || !supported) {
      const n = await prompt('创建本机项目副本 · 仅存当前浏览器', '新建项目')
      if (n) folder = virtual(n)
    } else if (bridge) folder = await pickDirectory(null, true)
    else {
      const n = await prompt('新项目名称 · 下一步选择上级文件夹', '新建项目')
      if (!n) return
      const root = await pickDirectory()
      if (!root) return
      const child = safeName(n)
      if ((await root.scan()).some((e) => e.path === child)) throw Error('已存在同名文件夹，请换一个项目名')
      const h = await storage.get('dir:' + root.token)
      const sub = await h.getDirectoryHandle(child, { create: true })
      const token = uid()
      await storage.set('dir:' + token, sub)
      await storage.set('handles', [token, ...((await storage.get('handles')) || [])])
      folder = await pickDirectory(token)
    }
    if (!folder) return
    const p = await attach(folder)
    if (p) {
      p.allowed = true
      await p.save()
    }
    return p
  }
  async function chooseProject() {
    const opts = [
      ['new', '新建项目'],
      ['pick', '选择已有文件夹'],
      ['local', '新建本机项目副本'],
      ...data.recent.map((x, i) => [
        'r' + i,
        x.name + ' · ' + (x.path || (x.virtual && '本机副本') || '已授权目录'),
      ]),
    ]
    const choice = await ask(
      '选择目标项目',
      '<select aria-label="目标项目">' +
        choices(
          opts,
          project
            ? 'r' + data.recent.findIndex((x) => x.token === project.folder.token)
            : supported
              ? 'new'
              : 'local',
        ) +
        '</select>',
      ['继续'],
    )
    if (!choice) return
    const k = choice.d.querySelector('select').value
    if (k === 'pick') return supported ? attach(await pickDirectory()) : importCopies()
    if (k === 'local' || k === 'new') return createProject(k === 'local')
    return reopen(data.recent[+k.slice(1)])
  }
  async function saveToProject(doc) {
    const p = await chooseProject()
    if (p) await copyInto(api, collection('当前图稿', [{ title: doc.name || '未命名图稿', doc }]), p, true)
  }
  async function importCopies() {
    const files = await readFiles('.sfig,.json', true)
    if (!files.length) return
    const docs = []
    for (const f of files) docs.push({ title: f.name, doc: parse(await f.text()) })
    const p = project || (await createProject(true))
    if (p) await copyInto(api, collection('已选文件', docs), p)
    return p
  }
  function thumbs(container, items) {
    const scope = epoch
    observer?.disconnect()
    observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue
          const box = e.target
          observer.unobserve(box)
          const f = items[+box.dataset.pic]
          Promise.resolve()
            .then(() => f.doc || f.get())
            .then((doc) => {
              if (scope === epoch && box.isConnected) box.innerHTML = htmlPic(doc)
            })
            .catch((err) => {
              box.textContent = '无法预览 · ' + (err.message || err)
              box.classList.add('unreadable')
            })
        }
      },
      { root: main, rootMargin: '200px' },
    )
    container.querySelectorAll('[data-pic]').forEach((el) => observer.observe(el))
  }
  function home() {
    const resume = editor.active
      ? b('resume', 'ArrowRight', '返回编辑器', 'outline')
      : session?.entries?.length
        ? b('restore', 'History', '恢复上次会话', 'outline')
        : ''
    const quick = [
      [
        'folder',
        'FolderOpen',
        supported ? '打开文件夹' : '导入多张图稿',
        supported ? '连接已有论文目录' : '在本机编辑独立副本',
      ],
      ['create', 'FolderPlus', '新建项目', '管理一篇论文的配图'],
      ['gallery', 'LayoutGrid', '浏览典型图库', '从可编辑图集开始'],
    ]
    const rows = data.recent
      .filter((x) => x.pinned)
      .concat(data.recent.filter((x) => !x.pinned))
      .slice(0, 4)
    const picks = view.samples.slice(0, 6)
    main.innerHTML =
      title(
        '工作台',
        resume +
          b('demo', 'BookOpen', '体验 Fusion 项目', 'outline') +
          b('blank', 'Plus', '新建图稿', 'primary'),
      ) +
      '<div class="ws-quick">' +
      quick
        .map(
          ([k, ic, label, sub]) =>
            '<button data-go="' +
            k +
            '"><i>' +
            glyph(ic, 23) +
            '</i><div><strong>' +
            label +
            '</strong><small>' +
            sub +
            '</small></div>' +
            glyph('ChevronRight', 16) +
            '</button>',
        )
        .join('') +
      '</div>' +
      (rows.length
        ? '<div class="ws-heading"><h2>最近项目</h2>' +
          b('space', 'ChevronRight', '', '', '全部项目') +
          '</div><div class="ws-recent">' +
          rows
            .map((x) =>
              b(
                'recent:' + data.recent.indexOf(x),
                x.pinned ? 'Pin' : 'FolderClosed',
                x.name,
                'outline',
                x.path || x.name,
              ),
            )
            .join('') +
          '</div>'
        : '') +
      (data.last.length
        ? '<div class="ws-heading"><h2>最近编辑</h2></div><div class="ws-recent">' +
          data.last
            .slice(0, 5)
            .map((f, i) => b('last:' + i, 'Clock3', f.title, 'outline', f.project))
            .join('') +
          '</div>'
        : '') +
      '<div class="ws-heading"><h2>从示例开始</h2><small>可编辑副本 · 示意数据</small><div class="push"></div>' +
      b('gallery', 'ArrowRight', '查看图集', 'ws-link') +
      '</div><div class="ws-grid">' +
      picks
        .map(
          (f, i) =>
            '<article class="ws-card" data-go="example:' +
            i +
            '" tabindex="0"><div class="ws-thumb" data-pic="' +
            i +
            '"></div><div class="ws-caption"><div><strong>' +
            esc(f.doc.name) +
            '</strong><small>' +
            f.doc.canvas.width +
            ' × ' +
            f.doc.canvas.height +
            '</small></div>' +
            glyph('ArrowUpRight') +
            '</div></article>',
        )
        .join('') +
      '</div>'
    thumbs(main, picks)
  }
  function settings() {
    main.innerHTML =
      title('设置') +
      '<div class="ws-form"><h2>工作台偏好</h2><label>保存上次会话与各标签草稿 <input id="save-session" type="checkbox" ' +
      (api.settings.restore ? 'checked' : '') +
      '></label><label>默认使用列表 <input id="list-default" type="checkbox" ' +
      (api.settings.list ? 'checked' : '') +
      '></label><label>默认图稿格式 <select id="default-format">' +
      choices(
        ['PDF', 'SVG', 'PNG'].map((x) => [x.toLowerCase(), x]),
        api.settings.format || 'svg',
      ) +
      '</select></label><label>启动时打开项目 <select id="default-folder">' +
      choices([['', '显示首页'], ...data.recent.map((x) => [x.token, x.name])], api.settings.folder || '') +
      '</select></label><p>浏览器副本与自动草稿保存在当前设备。清除网站数据前请导出备份。项目内的历史版本和主题随项目文件夹迁移。</p>' +
      b('prefs', 'Check', '保存偏好', 'primary') +
      '</div>'
  }
  async function navigate(next = section, keep = false) {
    positions[section] = main.scrollTop
    if (section !== next && !keep) {
      api.selected.clear()
      api.query = ''
      api.filters = []
      api.page = ''
    }
    const where = (section = next)
    document.body.classList.add('in-desk')
    editor.remember()
    const count = ++epoch
    document.title = '工作台 · CCF-Figure'
    // Keep all routes available to project actions and breadcrumbs. Only the
    // extended workbench tests opt into the extra sidebar group for now.
    const sidebar =
      globalThis.ccfShowExtensionNav === true ? nav : nav.filter((item) => !extraSections.includes(item))
    $('#ws-nav').innerHTML =
      '<div class="brand row">' +
      view.mark +
      '<span>CCF-Figure</span></div>' +
      sidebar
        .map(
          ([key, ic, label]) =>
            (key === extraSections[0]?.[0] ? '<hr>' : '') +
            (key === 'trash' ? '<div class="push"></div>' : '') +
            b('nav:' + key, ic, label, section === key ? 'is-current' : ''),
        )
        .join('') +
      '<hr><small>' +
      glyph('LockKeyhole', 13) +
      ' 本地运行</small>'
    $('#ws-top').innerHTML =
      (project || section !== 'space'
        ? b('nav:space', 'FolderClosed', project?.record.name || '我的项目', 'ws-title') +
          glyph('ChevronRight', 14)
        : '') +
      '<strong>' +
      esc(nav.find((v) => v[0] === section)?.[2] || '我的收藏') +
      '</strong><div class="push"></div>' +
      (editor.active ? b('resume', 'PanelsTopLeft', '编辑器 (' + editor.list.length + ')', 'ws-link') : '') +
      b('open', 'FileText', '打开图稿', 'outline') +
      b('import', 'FolderInput', '导入副本', 'outline')
    main.oninput =
      main.onchange =
      main.oncontextmenu =
      main.ondragstart =
      main.ondragover =
      main.ondrop =
        null
    main.innerHTML = ''
    api.action = null
    const host = document.createElement('div')
    main.append(host)
    if (where === 'home') home()
    else if (where === 'settings') settings()
    else if (['gallery', 'personal', 'favorites'].includes(where)) gallery(main, api, where)
    else if (where === 'space' || where === 'trash') space(main, api, where)
    else if (project) {
      await extensions.render(host, context(project), where)
    } else
      main.innerHTML =
        '<div class="ws-empty">' +
        glyph('FolderOpen', 35) +
        '<h2>先选择一个项目</h2><p>项目主题、版本与论文清单会随图稿一起保存。</p>' +
        b('choose', 'FolderOpen', '选择项目', 'primary') +
        '</div>'
    if (epoch === count) main.scrollTop = positions[where] || 0
  }
  desk.onclick = act(async (e) => {
    const node = e.target.closest('[data-go]')
    if (!node || node.closest('dialog,.ws-popup')) return
    const [k, arg] = node.dataset.go.split(':')
    if (k === 'nav') return navigate(arg)
    if (k === 'gallery' || k === 'space') return navigate(k)
    if (k === 'resume') return editor.activate(editor.active)
    if (k === 'restore') {
      if (project == null && session?.entries?.length) {
        const last = data.recent.find((x) => x.token === session.entries[session.index]?.token)
        if (last) await reopen(last)
      }
      return editor.restore()
    }
    if (k === 'demo') return demoProject()
    if (k === 'blank') return editor.add(view.blank(), { saved: null })
    if (k === 'open') return $('#openFile').click()
    if (k === 'folder') return pick()
    if (k === 'example') return editor.add(view.samples[arg].doc)
    if (k === 'import') return importCopies()
    if (k === 'choose') {
      if (await chooseProject()) await navigate(section)
      return
    }
    if (k === 'create') {
      if (await createProject()) await navigate('space')
      return
    }
    if (k === 'local') {
      if (await createProject(true)) await navigate('space')
      return
    }
    if (k === 'recent') {
      if (await reopen(data.recent[arg])) await navigate('space')
      return
    }
    if (k === 'last') {
      const x = data.last[arg],
        p = await reopen(data.recent.find((v) => v.token === x.token))
      if (p) await editor.open(p, x.id)
      return
    }
    if (k === 'prefs') {
      Object.assign(api.settings, {
        restore: $('#save-session').checked,
        list: $('#list-default').checked,
        folder: $('#default-folder').value,
        format: $('#default-format').value,
      })
      if (!api.settings.restore) {
        await storage.set('tabs', undefined)
        session = null
      }
      localStorage.setItem('ccf.format', api.settings.format)
      await store()
      toast('偏好已保存')
      return
    }
    if (k === 'star') {
      const at = data.stars.indexOf(arg)
      if (at < 0) data.stars.push(arg)
      else data.stars.splice(at, 1)
      await store()
      return api.refresh()
    }
    if (k === 'refresh') {
      try {
        await rescan(project)
      } catch (err) {
        const entry = data.recent.find((x) => x.token === project.folder.token)
        if (!entry || entry.virtual) throw err
        if (
          await ask(
            '项目离线或访问失败',
            '<p>' +
              esc(err.message || err) +
              '</p><p>图稿和历史记录仍然保留。请连接原磁盘或重新选择目录。</p>',
            ['重新定位'],
          )
        )
          await attach(await pickDirectory(), entry)
      }
      return api.refresh()
    }
    if (api.action) return api.action(k, arg, node, e)
  })
  desk.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('article[data-go]')) e.target.click()
  })
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]') || !document.body.classList.contains('in-desk')) return
    if (e.metaKey || e.ctrlKey) {
      if (e.key === 'o') {
        e.preventDefault()
        $('#openFile').click()
      }
      if (e.key === 'n') {
        e.preventDefault()
        editor.add(view.blank(), { saved: null })
      }
    }
  })
  async function start() {
    try {
      const saved = await storage.get('workbench')
      session = await storage.get('tabs')
      if (saved) {
        Object.assign(api.settings, saved.settings)
        const packs = (await Promise.all(saved.packs.map((id) => storage.get('pack:' + id)))).filter(Boolean)
        Object.assign(data, { ...saved, settings: api.settings, packs })
      }
      if (!document.body.classList.contains('in-desk')) return
      if (api.settings.folder && (await reopen(data.recent.find((x) => x.token === api.settings.folder))))
        return navigate('space')
    } catch (e) {
      warn(e)
    }
    await navigate('home')
  }
  start().catch(warn)
  return api
}
