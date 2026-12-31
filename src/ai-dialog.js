import { context, preview } from './ai.js'
import { $, esc, btn, modal, toast } from './ui.js'
import { render } from './engine/index.js'
import guide from '../ai/guide.md'
import prompt from '../ai/Prompt.md'
export function aiDialog(doc, ids, apply) {
  const scoped = ids.length > 0
  const help = scoped ? context(doc, ids) : prompt + '\n\n' + guide
  const actions = btn(
    'copy-context',
    '复制给 AI',
    'copy',
    scoped ? '复制选区' : '复制 Prompt 和说明',
    'outline',
  )
  modal(
    scoped ? 'AI 修改选区' : 'AI 生成 SFig',
    `<p>${scoped ? '以下内容只包含可见选区、有效样式和必要的坐标与连接信息。不含图片数据或组件参数。' : '复制说明，自行选择模型并添加任务。完整 JSON 返回后请用「源文件」打开。局部修改请先选择图元。'}</p>
    <textarea id="aiContext" class="code" rows="7" readonly>${esc(help)}</textarea>
    <small>本工具不发送请求。复制前请确认所选材料适合交给你选用的模型。</small>
    ${scoped ? '<h3>粘贴返回的局部 JSON</h3><textarea id="aiReply" class="code" rows="6" placeholder="仅接受 changes 补丁，按当前选区校验"></textarea>' : ''}`,
    scoped ? '预览差异' : null,
    () => {
      const { doc: next, changes } = preview(doc, ids, $('#aiReply').value)
      const repr = (x) => (x === undefined ? '（未设置）' : JSON.stringify(x))
      const lines = changes
        .map(({ id, key, before, after }) => `${id} · ${key}\n− ${repr(before)}\n+ ${repr(after)}`)
        .join('\n\n')
      modal(
        '确认 ' + changes.length + ' 处字段变化',
        `<div class="compare"><div>当前${render(doc)}</div><div>应用后${render(next)}</div></div><pre id="changes">${esc(lines)}</pre><small>取消会丢弃本次建议。确认后一次撤销即可还原。</small>`,
        '确认应用',
        () => apply(next),
        980,
      )
      $('#dialog footer [data-act=cancel]').textContent = '拒绝'
      return false
    },
    730,
    actions,
  )
  $('#dialog [data-act=copy-context]').onclick = async () => {
    const t = $('#aiContext')
    t.select()
    try {
      if (!navigator.clipboard?.writeText) throw Error()
      await navigator.clipboard.writeText(t.value)
      t.after('已复制')
    } catch {
      if (!document.execCommand('copy')) t.after('内容已选中，请按 ⌘ / Ctrl + C')
    }
  }
}
