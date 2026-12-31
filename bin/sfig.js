#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs'
import { parse, render } from '../src/engine/index.js'

const [mode, ...files] = process.argv.slice(2)
if (!['validate', 'render'].includes(mode) || !files.length) {
  console.error('用法：node bin/sfig.js validate|render 文件.sfig [更多文件.sfig ...]')
  process.exitCode = 2
} else {
  for (const file of files) {
    try {
      const doc = parse(new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(file)))
      if (mode === 'render') {
        const dest = file.replace(/\.sfig$/i, '') + '.svg'
        if (dest === file) throw new Error('请提供 .sfig 源文件')
        writeFileSync(dest, render(doc))
        console.log('SVG', dest)
      } else console.log('OK', file)
    } catch (error) {
      process.exitCode = 1
      console.error('ERROR', file, error.message)
    }
  }
}
