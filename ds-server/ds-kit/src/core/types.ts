// Types for the standard formats (see schema/*.schema.json — the schema files are authoritative).

export type Level = "error" | "warning"
export type Issue = { code: string; level: Level; file: string; path: string; message: string; hint?: string }
export type Result = { ok: boolean; errors: Issue[]; warnings: Issue[] }

export type Declaration = { prop: string; value: string }
export type StyleRule = { selector: string; part?: string; declarations: Declaration[] }

export type System = {
  $schema: "octo-design-system/1"
  id: string
  name: string
  prefix: string
  domain: string
  texts: { summary: string; intro?: string; skillDescription?: string; askExamples?: string[]; makeExamples?: string[]; specialExamples?: string[] }
  themes: string[]
  styleMode: "rules" | "vendored"
  domainRules?: DomainRule[]
  workflows?: { id: string; skill: string; when: string; note?: string }[]
  /** 本设计系统专属的意图规则（追加在通用规则里，「专项任务」之前）：写进 SKILL.md 和平台注入的说明 */
  intents?: { id?: string; when: string; examples?: string[]; action: string }[]
  assets?: { fonts?: string[]; icons?: string; vendoredCss?: string[] }
  provenance?: Record<string, string>
}
export type DomainRule = {
  id: string
  text: string
  scope: "agent" | "paradigm" | "both"
  level?: Level
  check?: { kind: "forbidClass"; classes: string[] } | { kind: "forbidValue"; pattern: string; props?: string[] }
}

export type TokenValue = string | { fontSize: string; lineHeight: string; fontWeight?: string; fontFamily?: string }
export type Token = {
  uid: string
  $type: "color" | "dimension" | "fontFamily" | "fontWeight" | "number" | "shadow" | "typography" | "duration" | "other"
  $value: TokenValue
  group: string
  tier: "primitive" | "semantic" | "component"
  description?: string
  modes?: Record<string, TokenValue>
  meta?: Record<string, unknown>
}
export type Tokens = {
  $schema: "octo-tokens/2"
  groups: { id: string; label: string; category: string; heading?: string; order: number }[]
  tokens: Record<string, Token>
  /** W11: old name -> new name, kept until `until` (exclusive) */
  aliases?: Record<string, { to: string; until: string; at?: string }>
}

export type Option = { value: string; label: string }
export type When = Record<string, string>
export type Component = {
  $schema: "octo-component/1"
  uid: string
  id: string
  name: string
  enName: string
  category: string
  status: "draft" | "stable" | "deprecated"
  props: { key: string; label: string; values: Option[]; default: string }[]
  states: { key: string; label: string; default: string; values: (Option & { interaction?: "hover" | "active" | "focus" })[] }
  slots?: { key: string; label: string; type: "text" | "icon" | "list" | "html"; default?: unknown }[]
  template: string
  data?: Record<string, unknown>
  propData: Record<string, Record<string, Record<string, unknown>>>
  stateData: Record<string, Record<string, unknown>>
  overrides?: { when: When; data: Record<string, unknown>; why: string }[]
  exclude?: { when: When; why: string }[]
  /** paradigm waivers: listed PARADIGM_* issues become warnings; each needs a reason */
  waivers?: { code: string; why: string }[]
  collection?: { name: string; items: { text: string }[]; selectedIndex: number; stateTarget: number; selectOn?: string[] }
  styles: { mode: "rules" | "vendored"; rules: StyleRule[]; overrides?: { selector: string; prop: string; value: string; why: string }[] }
  docs: { summary: string; parts?: string[]; use: string[]; dont?: string[]; examples?: unknown[] }
  design?: { pixso?: Pixso | null }
  /** W14: stage width for previews and the render check (default 600) */
  preview?: { width?: number }
  /** W11: renamed classes, old -> new, kept until `until` (exclusive) */
  aliases?: { from: string; to: string; until: string; at?: string }[]
  meta?: Record<string, unknown>
}
export type Pixso = {
  url?: string
  fileKey: string
  nodeId: string
  componentKey?: string
  designName?: string
  library?: string
  nodeType?: string
  variants?: { id: string; name: string; key?: string }[]
  variantMap?: Record<string, { pixsoProp: string; values: Record<string, string> }>
  linkedAt?: string
  /** recognition class: an element carrying it IS this component; the renderer tags every such element */
  identityClass?: string
}

export type PatternNode =
  | { region: string; tag?: string; class?: string; children?: PatternNode[] }
  | { component: string; props?: Record<string, string>; state?: string; slots?: Record<string, unknown> }
  | { text: string; tag?: string; class?: string }
  | { repeat: number; node: PatternNode; vary?: Record<string, unknown>[] }
  | { html: string }
export type Pattern = {
  $schema: "octo-pattern/1"
  uid: string
  id: string
  name: string
  category: string
  status: "draft" | "stable" | "deprecated"
  layout: PatternNode
  contentArea: string
  styles?: { rules: StyleRule[] }
  docs: { summary: string; useWhen?: string[]; structure?: string[]; rules?: string[] }
  preview?: { width?: number; height?: number }
  meta?: Record<string, unknown>
}

export type IndexFile = { $schema: "octo-index/1"; categories: { id: string; label: string; order: number; items: string[] }[] }
export type Guides = { $schema: "octo-guides/1"; docs: { id: string; file: string; title: string; targets: string[] }[] }
/** CSS @keyframes in shared styles (e.g. a loading spinner's rotation); `at` is from / to / 50% … */
export type Keyframes = { name: string; frames: { at: string; declarations: Declaration[] }[] }
export type Styles = { $schema: "octo-styles/1"; rules: StyleRule[]; keyframes?: Keyframes[] }

/** A design system source loaded from disk. Paths are relative to the source dir. */
export type Source = {
  dir: string
  system?: System
  tokens?: Tokens
  styles?: Styles
  guides?: Guides
  guideFiles: Record<string, string>
  componentIndex?: IndexFile
  patternIndex?: IndexFile
  components: { file: string; data: Component }[]
  patterns: { file: string; data: Pattern }[]
  vendoredClasses: Set<string>
  /** W14: compiled stylesheets of a vendored (e.g. Tailwind) source library, concatenated; empty when none */
  vendoredCss: string
  parseErrors: Issue[]
}
