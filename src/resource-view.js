import { esc, icon } from './ui.js'
import { render } from './engine/index.js'

export const button = (action, label, symbol, primary = false) =>
  `<button type="button" data-res="${esc(action)}" class="${primary ? 'primary' : 'outline'}">${symbol ? icon(symbol, 15) : ''}${esc(label)}</button>`
export const field = (name, label, value = '', type = 'text', attrs = '') =>
  `<label class="rs-field"><span>${esc(label)}</span><input name="${esc(name)}" type="${type}" value="${esc(value)}" ${attrs}></label>`
export const select = (name, label, options, value) =>
  `<label class="rs-field"><span>${esc(label)}</span><select name="${esc(name)}">${options.map(([k, text]) => `<option value="${esc(k)}" ${k === value ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select></label>`
export const check = (name, label, checked = false) =>
  `<label class="rs-check"><input type="checkbox" name="${esc(name)}" ${checked ? 'checked' : ''}> ${esc(label)}</label>`
export const val = (host, key) => host.querySelector('[name="' + key + '"]').value.trim()
export const title = (name, desc, buttons = '') =>
  `<div class="rs-head"><div><h1>${esc(name)}</h1><p>${esc(desc)}</p></div><div class="rs-row">${buttons}</div></div>`
export const preview = (doc, alt = '图稿预览') => {
  // Isolate gradient and filter identifiers between previews.
  const uri = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(render(doc))
  return `<img class="rs-preview" alt="${esc(alt)}" src="${uri}" loading="lazy">`
}
export const strDate = (t) => new Date(t).toLocaleString('zh-CN', { hour12: false })
export const figures = (ctx) => ctx.figures().map((f) => [f.id, f.path])
export const warn = (ctx, e) => {
  const surface = Array.from(document.querySelectorAll('dialog.rs[open]')).at(-1)
  if (surface) surface.querySelector('.rs-error').textContent = e.message || String(e)
  else ctx.toast(e.message || String(e))
}
export function action(host, key, ctx, fn, event = 'click') {
  const el = typeof key === 'string' ? host.querySelector('[data-res="' + key + '"]') : key
  if (!el) return
  el.addEventListener(event, async (e) => {
    const busy = el.tagName === 'BUTTON'
    if (busy) el.disabled = true
    try {
      await fn(el, e)
    } catch (error) {
      warn(ctx, error)
    } finally {
      if (busy) el.disabled = false
    }
  })
}
export function dialog(ctx, name, html, ok, fn, width = 560) {
  const d = document.createElement('dialog')
  d.className = 'rs'
  d.style.width = width + 'px'
  d.innerHTML = `<header><h2>${esc(name)}</h2><button aria-label="关闭" data-close>${icon('close')}</button></header><div class="body">${html}</div>
    <div class="rs-error" role="alert"></div><footer><div class="push"></div><button data-close>${ok ? '取消' : '关闭'}</button>${ok ? button('accept', ok, null, true) : ''}</footer>`
  d.querySelectorAll('[data-close]').forEach((el) => (el.onclick = () => d.close()))
  d.addEventListener('close', () => d.remove(), { once: true })
  d.addEventListener('keydown', (e) => e.stopPropagation())
  d.addEventListener('cancel', (e) => {
    if (d.dataset.busy) e.preventDefault()
  })
  if (ok)
    action(d, 'accept', ctx, async () => {
      d.dataset.busy = '1'
      d.querySelectorAll('[data-close]').forEach((el) => (el.disabled = true))
      d.querySelector('.rs-error').textContent = ''
      try {
        if ((await fn(d)) !== false) d.close()
      } finally {
        d.querySelectorAll('[data-close]').forEach((el) => (el.disabled = false))
        delete d.dataset.busy
      }
    })
  document.body.append(d)
  d.showModal()
  return d
}
export const chooseFile = (ctx, accept, fn) => {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = accept
  input.onchange = () => {
    if (input.files[0]) Promise.resolve(fn(input.files[0])).catch((e) => warn(ctx, e))
  }
  input.click()
}
