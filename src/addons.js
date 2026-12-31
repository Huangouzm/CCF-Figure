import { renderPaper } from './paper.js'
import { renderResources, resourceActions } from './resources.js'
import {
  cloneVersions,
  extractTheme,
  getTheme,
  saveSnapshot,
  themedCopy,
  updateResources,
} from './resource-core.js'
export const extensions = {
  sections: [
    ['themes', 'Palette', '项目主题'],
    ['library', 'Shapes', '资源库'],
    ['references', 'Image', '参考图库'],
    ['versions', 'History', '历史版本'],
    ['paper', 'BookOpenText', '论文视图'],
  ],
  render: (host, ctx, section) =>
    section === 'paper' ? renderPaper(host, ctx) : renderResources(host, ctx, section),
  actions: resourceActions,
  themed: themedCopy,
  snapshot: saveSnapshot,
  clone: cloneVersions,
  extract: (ctx, doc) => updateResources(ctx, { theme: extractTheme(doc, getTheme(ctx.project)) }),
}
