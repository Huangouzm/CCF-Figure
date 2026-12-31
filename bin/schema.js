#!/usr/bin/env node
import { writeFileSync, copyFileSync } from 'node:fs'
import { schema, patchSchema } from '../src/engine/schema.js'
writeFileSync(new URL('../schema/sfig.schema.json', import.meta.url), JSON.stringify(schema, null, 2) + '\n')
writeFileSync(
  new URL('../schema/patch.schema.json', import.meta.url),
  JSON.stringify(patchSchema, null, 2) + '\n',
)

for (const file of ['sfig.schema.json', 'patch.schema.json', 'guide.md']) {
  const source = file === 'guide.md' ? 'ai' : 'schema'
  copyFileSync(
    new URL('../' + source + '/' + file, import.meta.url),
    new URL('../ai/ccf-figure/references/' + file, import.meta.url),
  )
}
