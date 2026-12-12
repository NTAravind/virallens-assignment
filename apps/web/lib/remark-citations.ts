/**
 * A remark plugin that turns the `[n]` markers the model writes into custom
 * `citation` elements, so the answer can render them as inline citations
 * that open the source they point at.
 *
 * The plugin is deliberately small: it walks the mdast tree and splits text
 * nodes on `/\[(\d{1,2})\]/`. Nothing else about the markdown changes.
 */

type MdastNode = {
  type: string
  value?: string
  children?: MdastNode[]
  data?: {
    hName?: string
    hProperties?: Record<string, unknown>
  }
}

const MARKER = /\[(\d{1,2})\]/g

function isTextNode(node: MdastNode): boolean {
  return node.type === 'text' && typeof node.value === 'string'
}

function citationNode(marker: string): MdastNode {
  return {
    type: 'citation',
    value: marker,
    data: {
      hName: 'citation',
      hProperties: { marker },
    },
  }
}

function splitText(node: MdastNode): MdastNode[] | null {
  const value = node.value ?? ''
  MARKER.lastIndex = 0
  if (!MARKER.test(value)) return null

  const parts: MdastNode[] = []
  let lastIndex = 0
  MARKER.lastIndex = 0
  let match = MARKER.exec(value)
  while (match) {
    if (match.index > lastIndex) {
      parts.push({ type: 'text', value: value.slice(lastIndex, match.index) })
    }
    parts.push(citationNode(match[1] ?? '1'))
    lastIndex = match.index + match[0].length
    match = MARKER.exec(value)
  }
  if (lastIndex < value.length) {
    parts.push({ type: 'text', value: value.slice(lastIndex) })
  }
  return parts
}

function walk(node: MdastNode): void {
  if (!node.children) return
  const next: MdastNode[] = []
  for (const child of node.children) {
    if (isTextNode(child)) {
      const parts = splitText(child)
      if (parts) {
        next.push(...parts)
        continue
      }
    }
    walk(child)
    next.push(child)
  }
  node.children = next
}

/** The remark plugin (pass it to `remarkPlugins`). */
export function remarkCitations() {
  return (tree: MdastNode) => {
    walk(tree)
  }
}
