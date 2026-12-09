// Pattern renderer: region tree -> HTML. Component nodes go through the component renderer, so association
// attributes are only ever on real component roots (no class-signature tagging).
import type { Component, Pattern, PatternNode } from "./types.ts"
import { escapeHtml } from "./tpl.ts"
import { prefixClasses, renderCombo, tagIdentities, type RenderOptions } from "./render.ts"

export const CONTENT_START = "<!-- ===== 内容区开始：只改这里面的内容 ===== -->"
export const CONTENT_END = "<!-- ===== 内容区结束 ===== -->"

export type PatternRenderOptions = RenderOptions & { components: Map<string, Component>; indent?: boolean }

const cls = (c: string | undefined, prefix?: string, keep?: Set<string>) => (c ? ` class="${escapeHtml(prefix ? c.split(/\s+/).filter(Boolean).map((x) => (keep?.has(x) ? x : `${prefix}-${x}`)).join(" ") : c)}"` : "")

function renderNode(n: PatternNode, p: Pattern, opts: PatternRenderOptions, depth: number): string {
  const pad = opts.indent === false ? "" : "  ".repeat(depth)
  const nl = opts.indent === false ? "" : "\n"
  if ("region" in n) {
    const tag = n.tag ?? "div"
    const inner = (n.children ?? []).map((c) => renderNode(c, p, opts, depth + 1)).join(nl)
    const content =
      n.region === p.contentArea
        ? `${pad}  ${CONTENT_START}${nl}${inner}${inner ? nl : ""}${pad}  ${CONTENT_END}`
        : inner
    return `${pad}<${tag}${cls(n.class, opts.prefix, opts.keep)}>${nl}${content}${content ? nl : ""}${pad}</${tag}>`
  }
  if ("component" in n) {
    const c = opts.components.get(n.component)
    if (!c) throw new Error(`Pattern ${p.id} 引用的组件 ${n.component} 不存在`)
    const when = { ...(n.props ?? {}), ...(n.state ? { [c.states.key]: n.state } : {}) }
    return pad + renderCombo(c, when, { ...opts, slots: n.slots, unframe: true }).html  // a skeleton is a page: no preview frames
  }
  if ("text" in n) {
    const tag = n.tag ?? "div"
    return `${pad}<${tag}${cls(n.class, opts.prefix, opts.keep)}>${escapeHtml(n.text)}</${tag}>`
  }
  if ("repeat" in n) {
    return Array.from({ length: n.repeat }, (_, i) => {
      const v = n.vary?.[i] as { props?: Record<string, string>; slots?: Record<string, unknown>; state?: string } | undefined
      const node: PatternNode =
        v && "component" in n.node
          ? { ...n.node, props: { ...(n.node.props ?? {}), ...(v.props ?? {}) }, slots: { ...(n.node.slots ?? {}), ...(v.slots ?? {}) }, ...(v.state ? { state: v.state } : {}) }
          : n.node
      return renderNode(node, p, opts, depth)
    }).join(nl)
  }
  return pad + prefixClasses(opts.attrs === false ? n.html : tagIdentities(n.html, opts.identities), opts.prefix, opts.keep)
}

/** Render a pattern's layout to an HTML fragment (the body content). */
export const renderPattern = (p: Pattern, opts: PatternRenderOptions) => renderNode(p.layout, p, opts, 0)
