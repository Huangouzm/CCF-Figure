// Single source of truth for the public schema and the offline validator.
const ref = (name) => ({ $ref: '#/definitions/' + name })
const obj = (properties, required = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
const num = (minimum, maximum) => ({ type: 'number', minimum, maximum })
const list = (items, minItems = 0, maxItems = 20000) => ({ type: 'array', items, minItems, maxItems })
const str = (maxLength, pattern) => ({ type: 'string', maxLength, ...(pattern ? { pattern } : {}) })
const choice = (...values) => ({ enum: values })
const flag = { type: 'boolean' }
const identifier = str(128, '^[A-Za-z_][A-Za-z0-9_.:-]{0,127}$')
const coordinate = num(-1000000, 1000000)
const size = num(0.001, 100000)
const color = str(
  16,
  '^(?:#[0-9A-Fa-f]{3,4}|#[0-9A-Fa-f]{6}(?:[0-9A-Fa-f]{2})?|none|transparent|black|white)$',
)
const anchor = choice('auto', 'left', 'right', 'top', 'bottom', 'center')
const style = obj({
  fill: color,
  color,
  stroke: color,
  strokeWidth: num(0, 1024),
  radius: num(0, 100000),
  opacity: num(0, 1),
  dash: list(num(0.001, 10000), 0, 64),
  fontFamily: str(256, "^[A-Za-z0-9_ ,.'\\u00A0-\\uD7FF\\uF900-\\uFFEF-]+$"),
  fontSize: num(1, 2048),
  align: choice('left', 'center', 'right'),
  fontWeight: choice('normal', 'bold', 100, 200, 300, 400, 500, 600, 700, 800, 900),
  gradient: obj({ from: color, to: color, angle: coordinate }, ['from', 'to']),
  shadow: flag,
})
// Unknown meta keys remain round-trippable, only the component envelope is reserved.
const metadata = {
  type: 'object',
  properties: {
    component: {
      type: 'object',
      required: ['kind', 'params'],
      properties: {
        kind: { ...identifier, description: '公式 formula 及科研组件类型，扩展时保留可编辑的 children' },
        params: {
          type: 'object',
          description: '组件参数。输入表格 data 保留 CSV 或 TSV 文本，demo 表示示意数据。',
        },
      },
    },
  },
}
const position = { x: coordinate, y: coordinate }
const box = { ...position, w: size, h: size }
function node(type, props, required = []) {
  return obj(
    {
      id: ref('identifier'),
      type: { const: type },
      name: str(1024),
      ...props,
      style: ref('style'),
      styleRef: ref('identifier'),
      hidden: flag,
      locked: flag,
      meta: metadata,
    },
    ['id', 'type', ...required],
  )
}
const rotatedBox = { ...box, rotation: coordinate }
const points = list(ref('point'), 2)
const kinds = {
  rect: node('rect', rotatedBox),
  ellipse: node('ellipse', rotatedBox),
  block: node('block', { ...rotatedBox, text: str(65536) }, ['text']),
  text: node('text', { ...rotatedBox, text: str(65536) }, ['text']),
  group: node('group', { ...rotatedBox, children: list(ref('element'), 1) }, ['children']),
  polyline: node('polyline', { ...rotatedBox, points }, ['points']),
  polygon: node('polygon', { ...rotatedBox, points: list(ref('point'), 3) }, ['points']),
  arrow: node(
    'arrow',
    {
      from: ref('identifier'),
      to: ref('identifier'),
      fromAnchor: anchor,
      toAnchor: anchor,
      head: flag,
      points: list(ref('point')),
    },
    ['from', 'to'],
  ),
  path: node(
    'path',
    {
      ...rotatedBox,
      viewWidth: size,
      viewHeight: size,
      d: str(500000, '^[Mm][MmLlHhVvCcSsQqTtAaZzEe0-9,.+ \\t\\n\\r-]+$'),
    },
    ['d', 'w', 'h'],
  ),
  image: node(
    'image',
    { ...rotatedBox, src: str(24000000, '^data:image/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$') },
    ['w', 'h', 'src'],
  ),
}
export const schema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: 'CCF-Figure SFig 1.0',
  ...obj(
    {
      version: { const: '1.0' },
      name: str(1024),
      canvas: obj({ width: num(1, 100000), height: num(1, 100000), background: color }, ['width', 'height']),
      styles: { type: 'object', propertyNames: ref('identifier'), additionalProperties: ref('style') },
      theme: ref('style'),
      elements: list(ref('element')),
      meta: metadata,
    },
    ['version', 'canvas', 'elements'],
  ),
  definitions: {
    style,
    identifier,
    point: list(coordinate, 2, 2),
    element: { oneOf: Object.keys(kinds).map((name) => ref(name)) },
    ...kinds,
  },
}

export const patchSchema = {
  $schema: schema.$schema,
  title: 'SFig selected changes 1.0',
  ...obj(
    {
      version: { const: '1.0' },
      changes: list(
        obj(
          {
            id: ref('identifier'),
            set: {
              ...obj({
                name: str(1024),
                text: str(65536),
                style: ref('style'),
                ...rotatedBox,
                points: list(ref('point')),
                fromAnchor: anchor,
                toAnchor: anchor,
                head: flag,
                d: kinds.path.properties.d,
              }),
              minProperties: 1,
            },
          },
          ['id', 'set'],
        ),
        1,
      ),
    },
    ['version', 'changes'],
  ),
  definitions: { identifier, style, point: schema.definitions.point },
}
