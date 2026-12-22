// octo-tpl/1: a Mustache subset with no executable code.
//   {{x}} escaped · {{{x}}} raw · {{#x}}..{{/x}} section (array = loop, truthy = once) · {{^x}}..{{/x}} inverted · {{.}} current item
//   dotted names: {{slot.label}} looks up slot then label.

type Node =
  | { text: string }
  | { name: string; raw: boolean }
  | { section: string; inverted: boolean; children: Node[] }

export class TemplateError extends Error {}

const TAG = /\{\{(\{)?\s*([#^/]?)\s*([\w.-]+)\s*\}?\}\}/g

export function parse(tpl: string): Node[] {
  const root: { children: Node[] } = { children: [] }
  const stack: { section?: string; children: Node[] }[] = [root]
  let last = 0
  TAG.lastIndex = 0
  for (let m = TAG.exec(tpl); m; m = TAG.exec(tpl)) {
    const top = stack[stack.length - 1]
    if (m.index > last) top.children.push({ text: tpl.slice(last, m.index) })
    last = TAG.lastIndex
    const [, raw, kind, name] = m
    if (kind === "#" || kind === "^") {
      const node = { section: name, inverted: kind === "^", children: [] as Node[] }
      top.children.push(node)
      stack.push(node)
      continue
    }
    if (kind === "/") {
      const open = stack.pop()
      if (!open || open.section !== name) throw new TemplateError(`标签不配对：{{/${name}}}`)
      continue
    }
    top.children.push({ name, raw: !!raw })
  }
  if (last < tpl.length) stack[stack.length - 1].children.push({ text: tpl.slice(last) })
  if (stack.length !== 1) throw new TemplateError(`区块没有关闭：{{#${stack[stack.length - 1].section}}}`)
  return root.children
}

export const escapeHtml = (s: unknown) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

function lookup(ctx: unknown[], name: string): unknown {
  if (name === ".") return ctx[ctx.length - 1]
  const [head, ...rest] = name.split(".")
  for (let i = ctx.length - 1; i >= 0; i--) {
    const c = ctx[i]
    if (c && typeof c === "object" && head in (c as object)) {
      return rest.reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined), (c as Record<string, unknown>)[head])
    }
  }
  return undefined
}

const isEmpty = (v: unknown) => v === undefined || v === null || v === false || v === "" || (Array.isArray(v) && v.length === 0)

function renderNodes(nodes: Node[], ctx: unknown[]): string {
  return nodes
    .map((n) => {
      if ("text" in n) return n.text
      if ("section" in n) {
        const v = lookup(ctx, n.section)
        if (n.inverted) return isEmpty(v) ? renderNodes(n.children, ctx) : ""
        if (isEmpty(v)) return ""
        if (Array.isArray(v)) return v.map((item) => renderNodes(n.children, [...ctx, item])).join("")
        return renderNodes(n.children, typeof v === "object" ? [...ctx, v] : ctx)
      }
      const v = lookup(ctx, n.name)
      if (v === undefined || v === null) return ""
      return n.raw ? String(v) : escapeHtml(v)
    })
    .join("")
}

export const render = (tpl: string, data: Record<string, unknown>) => renderNodes(parse(tpl), [data])

/** Top-level element count of an HTML fragment (ignores whitespace text). */
export function topLevelElements(html: string): number {
  const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"])
  let depth = 0
  let count = 0
  const re = /<\/?([a-zA-Z][\w-]*)([^>]*?)(\/?)>|([^<]+)/g
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (m[4] !== undefined) {
      if (depth === 0 && m[4].trim()) count++
      continue
    }
    const closing = m[0].startsWith("</")
    const tag = m[1].toLowerCase()
    if (closing) { if (!VOID.has(tag)) depth--; continue }
    if (depth === 0) count++
    if (!(m[3] === "/" || VOID.has(tag))) depth++
  }
  return count
}

/** 把一段 HTML 按最外层元素拆开（元素之间的空白丢掉；最外层出现文字就不是纯元素列表，返回空） */
export function splitTopLevel(html: string): string[] {
  const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"])
  const out: string[] = []
  let depth = 0, start = -1
  const re = /<\/?([a-zA-Z][\w-]*)([^>]*?)(\/?)>|([^<]+)/g
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (m[4] !== undefined) { if (depth === 0 && m[4].trim()) return []; continue }
    const closing = m[0].startsWith("</"), tag = m[1].toLowerCase(), selfClosing = m[3] === "/" || VOID.has(tag)
    if (closing) { depth--; if (depth === 0) out.push(html.slice(start, m.index + m[0].length)); continue }
    if (depth === 0) start = m.index
    if (selfClosing) { if (depth === 0) out.push(m[0]); continue }
    depth++
  }
  return depth === 0 ? out : []
}
