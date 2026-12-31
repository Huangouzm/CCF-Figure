import { parse, validate, serialize, parseJSON, render } from './engine/index.js'
import { zip, unzip, relative } from './archive.js'
import { uid } from './workfiles.js'
export const labels = {
  fusion: ['Fusion 多模态框架', '模型架构', '时间序列', '多模态'],
  attention: ['缩放点积注意力', '方法机制', '自然语言处理'],
  branches: ['双分支编码器', '方法机制', '算法流程', '多模态'],
  forecast: ['多变量预测曲线', '数据分析', '可视化对比', '时间序列'],
  ablation: ['消融实验结果', '消融实验', '数据分析'],
  network: ['残差网络结构', '模型架构', '视觉'],
  motivation: ['预测为何需要上下文', '研究动机', '时间序列'],
  minimal: ['最小图稿', '基础图形'],
  transformer: ['Transformer · 编码器与解码器', '模型架构', '编码器', '解码器', '自然语言处理'],
  'transformer-attention': [
    'Transformer · 缩放点积与多头注意力',
    '方法机制',
    '缩放点积注意力',
    '多头注意力',
    '自然语言处理',
  ],
}
export function bundled(samples) {
  const pack = (id, name, tags, keys) => ({
    id,
    name,
    tags,
    items: keys.map((key) => {
      const { doc } = samples.find((s) => s.key === key)
      const [title, ...t] = labels[key]
      return {
        key,
        title,
        tags: t,
        doc,
        source: doc.meta?.paper ? doc.meta.source : '项目教学样例 · 示意数据',
      }
    }),
  })
  return [
    pack(
      'fusion-kit',
      'Fusion · 多模态学习',
      ['时间序列', '多模态'],
      ['fusion', 'attention', 'network', 'forecast', 'ablation', 'motivation'],
    ),
    pack(
      'transformer-2017',
      'Transformer · Attention Is All You Need',
      ['Transformer', '网络结构', '注意力机制'],
      ['transformer', 'transformer-attention'],
    ),
    pack('methods', '神经网络与机制', ['视觉', '方法机制'], ['network', 'branches', 'attention']),
    pack('evaluation', '实验结果与分析', ['数据分析'], ['forecast', 'ablation']),
  ]
}
export const matches = (x, query, tags = []) => {
  const full = [
    x.name,
    x.title,
    ...(x.tags || []),
    x.source,
    x.doc?.name,
    typeof x.doc?.meta?.description === 'string' ? x.doc.meta.description : '',
    x.pack?.name,
    ...(x.pack?.tags || []),
  ]
    .join(' ')
    .toLowerCase()
  return (
    query
      .toLowerCase()
      .trim()
      .split(/\s+/)
      .every((q) => full.includes(q)) && tags.every((t) => full.includes(t.toLowerCase()))
  )
}
export function collection(name, items, tags = []) {
  if (!name || !items.length) throw Error('请至少选择一张图稿')
  return {
    id: uid(),
    name,
    tags,
    items: items.map((x, i) => ({
      key: 'f' + i,
      title: x.title,
      tags: x.tags || [],
      source: x.source || '个人模板',
      doc: validate(x.doc),
    })),
  }
}
// Do not serialize workspace records or legacy absolute paths in extension data.
function exchangeCopy(doc) {
  const copy = structuredClone(doc)
  const clean = (x) => {
    if (!x || typeof x !== 'object') return
    for (const [key, v] of Object.entries(x)) {
      if (
        /^(history|versions|cache|references|private|localpath|absolutepath|draft)$/i.test(key) ||
        (typeof v === 'string' &&
          /^(?:file:\/\/|\/(?:Users|Volumes|private|home|mnt|var|tmp)\/|[A-Z]:[\\/])/i.test(v))
      )
        delete x[key]
      else clean(v)
    }
  }
  function walk(node) {
    clean(node.meta)
    for (const c of node.children || node.elements || []) walk(c)
  }
  walk(copy)
  return validate(copy)
}
export async function packageLibrary(pack) {
  const files = Object.create(null)
  const items = pack.items.map((item, i) => {
    const path = 'figures/' + i + '.sfig'
    const doc = exchangeCopy(item.doc)
    files[path] = serialize(doc)
    files['previews/' + i + '.svg'] = render(doc)
    return { path, title: item.title, tags: item.tags || [], source: item.source }
  })
  files['library.json'] = JSON.stringify({ version: 1, name: pack.name, tags: pack.tags, items }, null, 2)
  return zip(files)
}
export async function importLibrary(blob) {
  const files = await unzip(blob)
  function read(name) {
    if (!files[relative(name)]) throw Error('图集缺少 ' + name)
    return new TextDecoder('utf-8', { fatal: true }).decode(files[name])
  }
  const p = parseJSON(read('library.json'))
  if (p.version !== 1 || typeof p.name !== 'string' || !Array.isArray(p.items))
    throw Error('未知图集版本或缺少清单')
  function tags(list) {
    if (!Array.isArray(list) || !list.every((t) => typeof t === 'string')) throw Error('无效的图集标签')
    return list
  }
  const items = p.items.map((item) => {
    if (
      !/^figures\/[^/]+\.sfig$/.test(item.path) ||
      typeof item.title !== 'string' ||
      typeof item.source !== 'string'
    )
      throw Error('请检查图集路径与来源')
    return { ...item, tags: tags(item.tags), doc: parse(read(item.path)) }
  })
  return collection(p.name, items, tags(p.tags))
}
export function audit(doc) {
  let images = 0,
    components = 0,
    labels = 0
  function walk(nodes) {
    for (const n of nodes) {
      if (n.type === 'image') images++
      if (n.meta?.component) components++
      if (n.text) labels++
      if (n.children) walk(n.children)
    }
  }
  walk(doc.elements)
  return images + ' 张内嵌图片 · ' + components + ' 个组件 · ' + labels + ' 处文字'
}
