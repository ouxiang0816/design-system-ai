// W12：多形态模板整理成一个结构，每个组合渲染出的 DOM 不变。
import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import path from "node:path"
import { loadSource } from "../src/core/io.ts"
import { combos } from "../src/core/combos.ts"
import type { Component } from "../src/core/types.ts"
import { canonical, parseHtml, unifyComponent } from "../src/migrate/unify.ts"

const FIXTURE = path.join(import.meta.dir, "fixtures/gts/source")
const GTS = process.env.DS_GTS_FULL_SOURCE ?? "" // GTS 全量迁移的 source，没设置时跳过

test("机器推出的形态段合成一个结构：可选部分、类名和文字变量", () => {
  const base = loadSource(FIXTURE).components.find((x) => x.data.id === "button")!.data
  const shaped: Component = {
    ...base,
    template: `{{#shape1}}<button class="btn {{cls1}}">{{text2}}</button>{{/shape1}}{{#shape2}}<button class="btn {{cls3}}" style="opacity:.8"><span class="spin"></span>{{text4}}</button>{{/shape2}}`,
    propData: Object.fromEntries([["variant", Object.fromEntries(base.props[0].values.map((v) => [v.value, { cls1: v.value, cls3: `${v.value} disabled`, text2: v.label, text4: `${v.label}中` }]))]]),
    stateData: Object.fromEntries(base.states.values.map((s) => [s.value, { shape1: s.value !== "loading", shape2: s.value === "loading" }])),
    overrides: undefined, data: undefined,
  }
  const r = unifyComponent(shaped)
  expect(r.ok).toBe(true)
  expect(r.after).toBe(0)
  expect(r.component.template).not.toContain("shape")
  expect(r.component.template).toMatch(/^<button class="btn \{\{\w+\}\}"\{\{#\w+\}\} style="\{\{\w+\}\}"\{\{\/\w+\}\}>\{\{#\w+\}\}<span class="spin"><\/span>\{\{\/\w+\}\}\{\{\w+\}\}<\/button>$/)
  const a = combos(shaped), b = combos(r.component)
  a.forEach((x, i) => expect(canonical(parseHtml(b[i].html))).toBe(canonical(parseHtml(x.html))))
})

test("属性顺序、空 class 不影响比较", () => {
  expect(canonical(parseHtml(`<a class="" style="x" href="#">t</a>`))).toBe(canonical(parseHtml(`<a href="#" style="x">t</a>`)))
  expect(canonical(parseHtml(`<a class="a  b">t</a>`))).not.toBe(canonical(parseHtml(`<a class="a">t</a>`)))
})

describe.skipIf(!GTS || !existsSync(GTS))("GTS 全量", () => {
  test("31 个多形态组件全部整理成一个结构，组合渲染不变", () => {
    const shaped = loadSource(GTS).components.filter((x) => /\{\{#shape\d+\}\}/.test(x.data.template))
    expect(shaped.length).toBe(31)
    const bad = shaped.map((x) => unifyComponent(x.data)).filter((r) => !r.ok || r.after > 0)
    expect(bad.map((r) => r.component.id)).toEqual([])
  }, 60000)
})
