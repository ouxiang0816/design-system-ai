// src/local-engine.ts
import { cpSync as cpSync2, existsSync as existsSync3, mkdirSync as mkdirSync2, readFileSync as readFileSync3, rmSync as rmSync2, writeFileSync as writeFileSync3 } from "node:fs";
import http from "node:http";
import { dirname as dirname2, join as join3, resolve as resolve2, sep as sep2 } from "node:path";
import { fileURLToPath } from "node:url";

// src/design-system-store.ts
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
var changeView = (c) => ({ rev: c.rev, at: Date.parse(c.at), by: c.by, kind: c.kind, target: c.target?.id ?? c.target?.type ?? "", type: c.target?.type ?? "", summary: c.summary ?? "" });
function diffPaths(a, b, max = 30, base = "") {
  const out = [];
  const walk = (x, y, p) => {
    if (out.length >= max || JSON.stringify(x) === JSON.stringify(y)) return;
    if (x && y && typeof x === "object" && typeof y === "object" && Array.isArray(x) === Array.isArray(y)) {
      for (const k of [.../* @__PURE__ */ new Set([...Object.keys(x), ...Object.keys(y)])])
        walk(x[k], y[k], p ? `${p}.${k}` : k);
      return;
    }
    const clip = (v) => v === void 0 ? void 0 : typeof v === "string" ? v.length > 300 ? v.slice(0, 300) + "\u2026" : v : JSON.stringify(v).length > 300 ? JSON.stringify(v).slice(0, 300) + "\u2026" : v;
    out.push({ path: p || "\uFF08\u6574\u4F53\uFF09", before: clip(x), after: clip(y) });
  };
  walk(a, b, base);
  return out;
}
var DsHttpError = class extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
};
var PIXSO_FIELDS = ["url", "fileKey", "nodeId", "componentKey", "designName", "library", "nodeType", "width", "height", "variantCount", "variants", "previewUrl", "readAt"];
var pickPixso = (m) => Object.fromEntries(PIXSO_FIELDS.filter((k) => m[k] !== void 0).map((k) => [k, m[k]]));
var same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function run(command, args) {
  return new Promise(
    (done, fail) => execFile(
      command,
      args,
      { maxBuffer: 16 * 1024 * 1024, timeout: 3e5 },
      (error, stdout, stderr) => error ? fail(new Error(`${stderr || stdout || error.message}`.trim().slice(-2e3))) : done(stdout)
    )
  );
}
var fileHash = (p) => existsSync(p) ? createHash("sha256").update(readFileSync(p)).digest("hex").slice(0, 16) : "";
async function loadKit(kitHome) {
  return await import(
    /* @vite-ignore */
    pathToFileURL(join(kitHome, "ds-kit-lib.mjs")).href
  );
}
var DesignSystemStore = class {
  constructor(kit, configDir, resourcesKit, log, render, opts = {}) {
    this.kit = kit;
    this.configDir = configDir;
    this.resourcesKit = resourcesKit;
    this.log = log;
    this.opts = opts;
    this.store = new kit.Store(join(configDir, "ds-store"), "octo", opts.by ?? "octo-desktop", { render });
  }
  store;
  kitHome = () => join(this.configDir, "ds-kit");
  legacyWork = (id) => join(this.configDir, "ds-workspace", id, "work");
  legacyMeta = (id) => {
    try {
      return JSON.parse(readFileSync(join(this.configDir, "ds-workspace", id, "workspace.json"), "utf8"));
    } catch {
      return {};
    }
  };
  /** Same rule as the toolkit (ds-kit/permissions.json; missing = current user is a super admin). */
  /** Same rule as the toolkit (permissions.json + the back office's per-system admins). */
  canManage(id) {
    return this.opts.canManage ? this.opts.canManage(id) : this.kit.canManage(this.store.root, id);
  }
  needManage(id) {
    if (!this.canManage(id)) throw new DsHttpError("\u53EA\u6709\u8BBE\u8BA1\u7CFB\u7EDF\u7BA1\u7406\u5458\u80FD\u7F16\u8F91\u3001\u786E\u8BA4\u548C\u53D1\u5E03", 403);
  }
  ids() {
    return Object.keys(this.store.registry().systems);
  }
  has(id) {
    return /^[a-z][a-z0-9-]*$/.test(id) && !!this.store.registry().systems[id];
  }
  need(id) {
    if (!this.has(id)) throw new DsHttpError("\u627E\u4E0D\u5230\u8FD9\u4E2A\u8BBE\u8BA1\u7CFB\u7EDF", 404);
  }
  components(id) {
    return this.kit.loadSource(this.store.sourceDir(id)).components.map((c) => c.data);
  }
  /** Draft links keyed like the site (`<分类>/<组件 id>`, the folder of its spec.json). */
  draftMappings(id) {
    return Object.fromEntries(this.components(id).filter((c) => c.design?.pixso).map((c) => [`${c.category}/${c.id}`, pickPixso(c.design.pixso)]));
  }
  releaseMappings(id, rid) {
    const dir = join(this.store.root, id, "releases", rid);
    try {
      const raw = JSON.parse(readFileSync(join(dir, "agent", "mappings.json"), "utf8"));
      const index = JSON.parse(readFileSync(join(dir, "site", "components", "index.json"), "utf8"));
      const catOf = new Map(index.items.map((p) => {
        const [cat, cid] = p.split("/");
        return [cid, cat];
      }));
      return Object.fromEntries(Object.entries(raw).map(([cid, m]) => [`${catOf.get(cid) ?? ""}/${cid}`, pickPixso(m)]));
    } catch {
      return {};
    }
  }
  async state(id) {
    this.need(id);
    const reg = this.store.registry().systems[id];
    const cur = this.store.pointer(id)?.current;
    const meta = this.legacyMeta(id);
    return {
      id,
      name: reg.name,
      author: meta.author,
      revision: this.store.draft(id).revision,
      version: cur ? this.store.release(id, cur).version : void 0,
      nextVersion: this.store.nextVersion(id),
      releases: this.store.releaseIds(id).map((rid) => {
        const r = this.store.release(id, rid);
        return { releaseId: rid, current: rid === cur, version: r.version, note: r.note, at: Date.parse(r.publishedAt), by: r.publishedBy, mappings: Object.keys(this.releaseMappings(id, rid)).length, changes: (r.changes ?? []).map(changeView) };
      }),
      changes: this.store.changesSince(id).map(changeView),
      // 草稿与当前版本的内容不同（包括回滚到旧版本之后）
      unpublished: this.store.listSystems().find((x) => x.id === id)?.unpublished ?? false,
      mappings: this.draftMappings(id),
      publishedMappings: cur ? this.releaseMappings(id, cur) : {},
      canManage: this.canManage(id),
      pending: this.canManage(id) ? this.pendingView(id) : []
    };
  }
  /** Pending proposals with what they would change (field paths, before / after). */
  pendingView(id) {
    return this.store.pendingList(id).map((p) => {
      let before;
      try {
        before = p.kind === "token" ? this.store.getSource(id, "tokens").content.tokens[p.key] : this.store.getSource(id, p.kind, p.key).content;
      } catch {
        before = void 0;
      }
      const c = p.content;
      const name = p.kind === "component" || p.kind === "pattern" ? [c?.name, c?.enName].filter(Boolean).join(" ") || p.key : p.key;
      return { id: p.id, by: p.by, at: p.at, kind: p.kind, key: p.key, name, summary: p.summary, isNew: before === void 0, changes: typeof p.content === "string" || typeof before === "string" ? [{ path: "\u6587\u672C", before, after: p.content }] : diffPaths(before, p.content) };
    });
  }
  // ---------------------------------------------------------------- W10 form editing
  /**
   * 组件实际用到的样式（只读展示）：组件自己的规则 + 公共样式里、选择器的类名在它某个组合里都出现的规则。
   * 每条声明给出引用的 Token 和最终值；公共规则另列出还有哪些组件也用到。
   */
  componentStyles(src, resolve3) {
    const base = (src.styles?.rules ?? []).filter((r) => r.declarations.length);
    const clsOf = (sel) => [...new Set([...sel.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1]))];
    const comps = src.components.map((x) => x.data);
    const classes = new Map(comps.map((c) => [c.id, (() => {
      try {
        return this.kit.renderCombos(c, { attrs: false }).map((x) => new Set([...x.html.matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/))));
      } catch {
        return [];
      }
    })()]));
    const usesRule = (cid, r) => {
      const sels = r.selector.split(",").map(clsOf).filter((x) => x.length);
      return sels.length > 0 && (classes.get(cid) ?? []).some((have) => sels.some((cl) => cl.every((k) => have.has(k))));
    };
    const decls = (r) => r.declarations.map((d) => {
      const tok = /^var\(--([\w-]+)\)$/.exec(d.value.trim())?.[1];
      let resolved = d.value;
      try {
        resolved = d.value.replace(/var\(--([\w-]+)\)/g, (_m, n) => resolve3(n) || `var(--${n})`);
      } catch {
      }
      return { prop: d.prop, value: d.value, token: tok ?? null, tokens: [...new Set([...d.value.matchAll(/var\(--([\w-]+)\)/g)].map((m) => m[1]))], resolved };
    });
    const usersOf = new Map(base.map((r) => [r, comps.filter((c) => usesRule(c.id, r)).map((c) => c.name)]));
    return new Map(comps.map((c) => [c.id, {
      own: (c.styles?.rules ?? []).filter((r) => r.declarations.length).map((r) => ({ selector: r.selector, declarations: decls(r) })),
      // 越专属这个组件的越靠前（.btn.primary 在 svg.i 这类通用规则前面）
      shared: base.filter((r) => usesRule(c.id, r)).map((r) => ({ selector: r.selector, declarations: decls(r), alsoUsedBy: usersOf.get(r).filter((n) => n !== c.name) })).sort((a, b) => a.alsoUsedBy.length - b.alsoUsedBy.length)
    }]));
  }
  /** Draft data for the site's forms: tokens (value, reference, resolved, usage) and components (style declarations, docs, Pixso). */
  draftData(id) {
    this.need(id);
    const src = this.kit.loadSource(this.store.sourceDir(id));
    const usage = /* @__PURE__ */ new Map();
    const use = (n) => usage.get(n) ?? (usage.set(n, { components: /* @__PURE__ */ new Set(), tokens: /* @__PURE__ */ new Set() }), usage.get(n));
    for (const c of src.components) for (const r of c.data.styles.rules) for (const d of r.declarations) for (const m of d.value.matchAll(/var\(--([\w-]+)\)/g)) use(m[1]).components.add(c.data.id);
    for (const [n, t] of Object.entries(src.tokens.tokens)) for (const m of JSON.stringify(t.$value).matchAll(/\{([a-z][a-z0-9-]*)\}/g)) use(m[1]).tokens.add(n);
    const show = (v) => typeof v === "string" ? v : JSON.stringify(v);
    const styles = this.componentStyles(src, (n) => show(this.kit.resolveToken(src.tokens.tokens, n)));
    return {
      revision: this.store.draft(id).revision,
      aliases: src.tokens.aliases ?? {},
      groups: [...src.tokens.groups].sort((a, b) => a.order - b.order),
      tokens: Object.fromEntries(Object.entries(src.tokens.tokens).map(([n, t]) => {
        const ref = typeof t.$value === "string" ? /^\{([a-z][a-z0-9-]*)\}$/.exec(t.$value)?.[1] : void 0;
        const u = usage.get(n);
        return [n, { type: t.$type, value: show(t.$value), ref: ref ?? null, resolved: show(this.kit.resolveToken(src.tokens.tokens, n)), description: t.description ?? "", group: t.group, tier: t.tier, usedBy: { components: u?.components.size ?? 0, tokens: u?.tokens.size ?? 0 } }];
      })),
      components: Object.fromEntries(src.components.map(({ data: c }) => [`${c.category}/${c.id}`, {
        id: c.id,
        name: c.name,
        enName: c.enName,
        declarations: c.styles.rules.flatMap((r, ri) => r.declarations.map((d, di) => ({ ri, di, selector: r.selector, prop: d.prop, value: d.value, token: /^var\(--([\w-]+)\)$/.exec(d.value)?.[1] ?? null }))),
        docs: { summary: c.docs.summary, use: c.docs.use, dont: c.docs.dont ?? [] },
        status: c.status ?? "stable",
        rootClass: /^\.([A-Za-z_][\w-]*)/.exec(c.styles.rules[0]?.selector.trim() ?? "")?.[1] ?? null,
        styles: styles.get(c.id) ?? { own: [], shared: [] },
        aliases: c.aliases ?? [],
        deprecationPublished: c.status === "deprecated" && this.store.deprecationPublished(id, c.id)
      }]))
    };
  }
  /**
   * Save the site's form edits as one batch: token edits, component style values and docs, Pixso links.
   * tokens: { name: { value?: string; ref?: string; description?: string } }; components: { key: { decls?: [{ ri, di, value }], docs?: {...} } }
   */
  async saveEdits(id, input) {
    this.need(id);
    this.needManage(id);
    const rev = this.store.draft(id).revision;
    if (input.expectedRevision !== rev) throw new DsHttpError("\u8BBE\u8BA1\u7CFB\u7EDF\u5DF2\u5728\u522B\u5904\u4FEE\u6539\uFF0C\u8BF7\u5237\u65B0\u540E\u518D\u7F16\u8F91", 409);
    const edits = [];
    const tokenNames = Object.keys(input.tokens ?? {});
    if (tokenNames.length) {
      const doc = this.store.getSource(id, "tokens").content;
      for (const n of tokenNames) {
        const e = input.tokens[n];
        if (!doc.tokens[n]) throw new DsHttpError(`\u6CA1\u6709 Token ${n}`, 404);
        if (e.ref) doc.tokens[n].$value = `{${e.ref}}`;
        else if (e.value !== void 0) {
          const v = e.value.trim();
          if (/^[[{]/.test(v)) {
            try {
              doc.tokens[n].$value = JSON.parse(v);
            } catch {
              throw new DsHttpError(`Token ${n} \u7684\u503C\u4E0D\u662F\u6709\u6548\u7684 JSON`, 400);
            }
          } else doc.tokens[n].$value = v;
        }
        if (e.description !== void 0) doc.tokens[n].description = e.description;
      }
      edits.push({ kind: "tokens", content: doc, summary: `\u4FEE\u6539 Token\uFF1A${tokenNames.join("\u3001")}` });
    }
    const byKey = new Map(this.components(id).map((c) => [`${c.category}/${c.id}`, c]));
    const before = this.draftMappings(id);
    const keys = /* @__PURE__ */ new Set([...Object.keys(input.components ?? {}), ...[.../* @__PURE__ */ new Set([...Object.keys(before), ...Object.keys(input.mappings ?? before)])].filter((k) => input.mappings && !same(before[k], input.mappings[k]))]);
    for (const key of [...keys].sort()) {
      const comp = byKey.get(key);
      if (!comp) throw new DsHttpError(`\u6CA1\u6709\u7EC4\u4EF6 ${key}`, 404);
      const content = structuredClone(comp);
      const what = [];
      const e = input.components?.[key];
      for (const d of e?.decls ?? []) {
        const decl = content.styles.rules[d.ri]?.declarations[d.di];
        if (!decl) throw new DsHttpError(`${comp.name}\uFF1A\u6837\u5F0F\u53C2\u6570\u4F4D\u7F6E\u4E0D\u5B58\u5728`, 400);
        decl.value = d.value;
      }
      if (e?.decls?.length) what.push(`${e.decls.length} \u5904\u6837\u5F0F`);
      if (e?.docs) {
        content.docs = { ...content.docs, ...e.docs };
        what.push("\u6587\u6848");
      }
      if (input.mappings && !same(before[key], input.mappings[key])) {
        const next = input.mappings[key];
        const keepIdentity = comp.design?.pixso?.identityClass;
        if (next) content.design = { ...content.design ?? {}, pixso: { ...pickPixso(next), ...keepIdentity ? { identityClass: keepIdentity } : {}, linkedAt: (/* @__PURE__ */ new Date()).toISOString() } };
        else if (content.design) {
          const { pixso: _drop, ...rest } = content.design;
          content.design = rest;
        }
        what.push(next ? "Pixso \u5173\u8054" : "\u89E3\u9664 Pixso \u5173\u8054");
      }
      edits.push({ kind: "component", key: comp.id, content, summary: `\u4FEE\u6539\u7EC4\u4EF6 ${comp.name} ${comp.enName}\uFF1A${what.join("\u3001")}` });
    }
    if (!edits.length) return this.state(id);
    const r = await this.store.putBatch(id, edits, rev).catch((err) => {
      if (err.code === "REVISION_CONFLICT") throw new DsHttpError(err.message, 409);
      throw err;
    });
    if (!r.written) throw new DsHttpError(`\u6CA1\u6709\u4FDD\u5B58\uFF0C\u4EE5\u4E0B\u95EE\u9898\u9700\u8981\u5148\u6539\uFF1A${r.errors.slice(0, 5).map((x) => x.message).join("\uFF1B")}`, 422);
    await this.store.preview(id).catch((err) => this.log.warn("[dsm] \u8BD5\u6784\u5EFA\u5931\u8D25", id, err.message));
    return this.state(id);
  }
  /** W11 rename / deprecate / delete: structural changes, written right away (one revision each), then the preview is rebuilt. */
  async structural(id, input) {
    this.need(id);
    this.needManage(id);
    const rev = input.expectedRevision;
    const need = (v, what) => {
      if (!v?.trim()) throw new DsHttpError(`\u7F3A\u5C11${what}`, 400);
      return v.trim();
    };
    const run2 = () => {
      if (input.op === "rename-token") return this.store.renameToken(id, need(input.from, "\u65E7\u540D"), need(input.to, "\u65B0\u540D"), rev);
      if (input.op === "rename-class") return this.store.renameComponentClass(id, need(input.component, "\u7EC4\u4EF6"), need(input.from, "\u65E7\u7C7B\u540D"), need(input.to, "\u65B0\u7C7B\u540D"), rev);
      if (input.op === "status") return this.store.setComponentStatus(id, need(input.component, "\u7EC4\u4EF6"), input.status === "stable" ? "stable" : "deprecated", rev);
      if (input.op === "delete") return this.store.deleteComponent(id, need(input.component, "\u7EC4\u4EF6"), rev);
      throw new DsHttpError("\u4E0D\u652F\u6301\u7684\u64CD\u4F5C", 400);
    };
    const r = await run2().catch((err) => {
      if (err.code === "REVISION_CONFLICT") throw new DsHttpError("\u8BBE\u8BA1\u7CFB\u7EDF\u5DF2\u5728\u522B\u5904\u4FEE\u6539\uFF0C\u8BF7\u5237\u65B0\u540E\u518D\u6539", 409);
      if (err.code === "NOT_FOUND") throw new DsHttpError(err.message, 404);
      if (err.code && ["ID_DUPLICATE", "ID_FORMAT", "DELETE_NEEDS_DEPRECATE", "DELETE_IN_USE"].includes(err.code)) throw new DsHttpError(err.message, err.code === "ID_FORMAT" ? 400 : 409);
      throw err;
    });
    if (!r.written && r.errors?.length) throw new DsHttpError(`\u6CA1\u6709\u4FDD\u5B58\uFF0C\u4EE5\u4E0B\u95EE\u9898\u9700\u8981\u5148\u6539\uFF1A${r.errors.slice(0, 5).map((x) => x.message).join("\uFF1B")}`, 422);
    await this.store.preview(id).catch((err) => this.log.warn("[dsm] \u8BD5\u6784\u5EFA\u5931\u8D25", id, err.message));
    return this.state(id);
  }
  async rollback(id, releaseId) {
    this.need(id);
    this.needManage(id);
    await this.store.rollback(id, releaseId);
    await this.syncSkill(id);
    return this.state(id);
  }
  /**
   * 待确认修改的设计师视图：改前 / 改后的预览页（不带切换条，由网站统一切换）、逐个组合对比出的「新增 / 外观变化 / 不变」、
   * 用大白话写的改动清单、说明文字前后、技术细节（逐字段）。
   */
  pendingPreview(id, pid) {
    this.need(id);
    this.needManage(id);
    const p = this.store.pendingList(id).find((x) => x.id === pid);
    if (!p) throw new DsHttpError("\u8FD9\u6761\u5F85\u786E\u8BA4\u7684\u4FEE\u6539\u5DF2\u7ECF\u4E0D\u5728\u4E86\uFF0C\u5237\u65B0\u540E\u518D\u770B", 404);
    const src = this.kit.loadSource(this.store.sourceDir(id));
    const view = this.pendingView(id).find((x) => x.id === pid);
    const head = { id: p.id, kind: p.kind, key: p.key, summary: p.summary, by: p.by, at: Date.parse(p.at), isNew: view.isNew, changes: view.changes, method: /agent/i.test(p.by) ? "Agent \u7F16\u8F91\uFF08\u7BA1\u7406\u4F1A\u8BDD\uFF09" : p.by };
    const show = (v) => v === void 0 ? "" : typeof v === "string" ? v : JSON.stringify(v);
    if (p.kind === "component") {
      const before2 = src.components.find((c) => c.data.id === p.key)?.data;
      const after = p.content;
      const srcAfter = { ...src, components: before2 ? src.components.map((c) => c.data.id === p.key ? { ...c, data: after } : c) : [...src.components, { file: "", data: after }] };
      const html = (c) => new Map(c ? this.kit.renderCombos(c, { attrs: false }).map((x) => [x.key, x]) : []);
      const a = html(before2), b = html(after);
      const combos = [...b.values()].map((x) => ({ key: x.key, labels: x.labels, status: !a.has(x.key) ? "new" : a.get(x.key).html === x.html ? "same" : "changed" }));
      const removed = [...a.values()].filter((x) => !b.has(x.key)).map((x) => ({ key: x.key, labels: x.labels }));
      const count = (k) => combos.filter((c) => c.status === k).length;
      const notes = [];
      if (!before2) notes.push(`\u65B0\u589E\u7EC4\u4EF6\u300C${after.name} ${after.enName}\u300D`);
      else {
        if (before2.name !== after.name || before2.enName !== after.enName) notes.push(`\u540D\u79F0\uFF1A${before2.name} ${before2.enName} \u2192 ${after.name} ${after.enName}`);
        for (const ax of after.props) {
          const old = before2.props.find((x) => x.key === ax.key);
          if (!old) {
            notes.push(`\u65B0\u589E\u7EF4\u5EA6\u300C${ax.label}\u300D\uFF1A${ax.values.map((v2) => v2.label).join("\u3001")}`);
            continue;
          }
          const add = ax.values.filter((v2) => !old.values.some((o) => o.value === v2.value));
          const del = old.values.filter((v2) => !ax.values.some((o) => o.value === v2.value));
          if (add.length) notes.push(`${ax.label}\u65B0\u589E\uFF1A${add.map((v2) => v2.label).join("\u3001")}`);
          if (del.length) notes.push(`${ax.label}\u5220\u9664\uFF1A${del.map((v2) => v2.label).join("\u3001")}`);
        }
        for (const ax of before2.props) if (!after.props.some((x) => x.key === ax.key)) notes.push(`\u5220\u9664\u7EF4\u5EA6\u300C${ax.label}\u300D`);
        const sAdd = after.states.values.filter((v2) => !before2.states.values.some((o) => o.value === v2.value));
        const sDel = before2.states.values.filter((v2) => !after.states.values.some((o) => o.value === v2.value));
        if (sAdd.length) notes.push(`${after.states.label}\u65B0\u589E\uFF1A${sAdd.map((v2) => v2.label).join("\u3001")}`);
        if (sDel.length) notes.push(`${before2.states.label}\u5220\u9664\uFF1A${sDel.map((v2) => v2.label).join("\u3001")}`);
        const decl = (c) => (c.styles?.rules ?? []).flatMap((r) => r.declarations.map((d) => `${r.selector}|${d.prop}|${d.value}`));
        const da = new Set(decl(before2)), db = new Set(decl(after));
        const styleDiff = [...db].filter((x) => !da.has(x)).length + [...da].filter((x) => !db.has(x)).length;
        if (styleDiff) notes.push(`\u6837\u5F0F\u53C2\u6570\u6709 ${styleDiff} \u5904\u8C03\u6574`);
        if (before2.template !== after.template) notes.push("\u7EC4\u4EF6\u7ED3\u6784\uFF08\u6A21\u677F\uFF09\u6709\u8C03\u6574");
        const docField = { summary: "\u7B80\u4ECB", use: "\u9002\u7528\u573A\u666F", dont: "\u7981\u6B62\u7528\u6CD5" };
        const docsChanged = Object.keys(docField).filter((k) => JSON.stringify(before2.docs?.[k] ?? "") !== JSON.stringify(after.docs?.[k] ?? "")).map((k) => docField[k]);
        if (docsChanged.length) notes.push(`\u7528\u6CD5\u8BF4\u660E\u4FEE\u6539\uFF1A${docsChanged.join("\u3001")}`);
        if (JSON.stringify(before2.design?.pixso ?? null) !== JSON.stringify(after.design?.pixso ?? null)) notes.push(after.design?.pixso ? "Pixso \u8BBE\u8BA1\u7EC4\u4EF6\u5173\u8054\u6709\u53D8\u5316" : "\u89E3\u9664 Pixso \u8BBE\u8BA1\u7EC4\u4EF6\u5173\u8054");
        if (before2.status !== after.status) notes.push(after.status === "deprecated" ? "\u505C\u7528\u7EC4\u4EF6" : "\u6062\u590D\u4F7F\u7528");
      }
      if (count("new")) notes.push(`\u65B0\u589E ${count("new")} \u4E2A\u7EC4\u5408`);
      if (removed.length) notes.push(`\u5220\u9664 ${removed.length} \u4E2A\u7EC4\u5408`);
      const axes = [...after.props.map((x) => ({ key: x.key, label: x.label, values: x.values })), { key: after.states.key, label: after.states.label, values: after.states.values }];
      const first = combos.find((c) => c.status !== "same") ?? combos[0];
      const parts = [];
      if (!before2) parts.push(`\u65B0\u589E\u7EC4\u4EF6\u300C${after.name}\u300D\uFF0C\u5171 ${b.size} \u4E2A\u7EC4\u5408`);
      else {
        const quote = (xs) => xs.map((v2) => `\u300C${v2.label}\u300D`).join("");
        for (const ax of after.props) {
          const old = before2.props.find((x) => x.key === ax.key);
          const add = old ? ax.values.filter((v2) => !old.values.some((o) => o.value === v2.value)) : ax.values;
          const del = old ? old.values.filter((v2) => !ax.values.some((o) => o.value === v2.value)) : [];
          if (add.length) parts.push(`\u65B0\u589E${ax.label}${quote(add)}`);
          if (del.length) parts.push(`\u5220\u9664${ax.label}${quote(del)}`);
        }
        const sAdd = after.states.values.filter((v2) => !before2.states.values.some((o) => o.value === v2.value));
        if (sAdd.length) parts.push(`\u65B0\u589E${after.states.label}${quote(sAdd)}`);
        if (count("new") && parts.length) parts[parts.length - 1] += `\uFF08${count("new")} \u4E2A\u7EC4\u5408\uFF09`;
        else if (count("new")) parts.push(`\u65B0\u589E ${count("new")} \u4E2A\u7EC4\u5408`);
        if (notes.some((n) => n.startsWith("\u7528\u6CD5\u8BF4\u660E"))) parts.push("\u66F4\u65B0\u7528\u6CD5\u8BF4\u660E");
        if (notes.some((n) => n.startsWith("Pixso") || n.startsWith("\u89E3\u9664 Pixso"))) parts.push("\u66F4\u65B0 Pixso \u5173\u8054");
        if (!parts.length && notes.some((n) => n.startsWith("\u6837\u5F0F") || n.startsWith("\u7EC4\u4EF6\u7ED3\u6784"))) parts.push("\u8C03\u6574\u6837\u5F0F");
      }
      const v = { total: a.size, changed: count("changed"), removed: removed.length };
      const tail = !a.size ? "" : v.changed || v.removed ? `${v.changed ? `${v.changed} \u4E2A\u73B0\u6709\u7EC4\u5408\u5916\u89C2\u53D8\u5316` : ""}${v.changed && v.removed ? "\uFF0C" : ""}${v.removed ? `\u5220\u9664 ${v.removed} \u4E2A\u7EC4\u5408` : ""}` : `\u73B0\u6709 ${a.size} \u4E2A\u7EC4\u5408\u5916\u89C2\u4E0D\u53D8`;
      const headline = [parts.join("\uFF0C"), tail].filter(Boolean).join("\uFF1B");
      const keysOf = (st) => combos.filter((c) => c.status === st).map((c) => c.key);
      const added = keysOf("new"), changed = keysOf("changed");
      return {
        ...head,
        name: after.name,
        enName: after.enName,
        category: after.category,
        headline,
        verdict: { total: a.size, same: count("same"), changed: count("changed"), added: count("new"), removed: removed.length },
        notes,
        combos,
        removed,
        gallery: {
          added: added.length ? this.kit.componentGalleryHtml(after, srcAfter, added) : null,
          changedBefore: changed.length && before2 ? this.kit.componentGalleryHtml(before2, src, changed) : null,
          changedAfter: changed.length ? this.kit.componentGalleryHtml(after, srcAfter, changed) : null,
          removed: removed.length && before2 ? this.kit.componentGalleryHtml(before2, src, removed.map((x) => x.key)) : null,
          // 外观没有变化（只改了说明、关联等）时，展示组件默认的样子
          plain: !added.length && !changed.length && !removed.length ? this.kit.componentGalleryHtml(after, srcAfter, [first?.key ?? ""]) : null
        },
        docs: { before: before2?.docs ?? null, after: after.docs ?? null },
        json: JSON.stringify(after, null, 2)
      };
    }
    if (p.kind === "token") {
      const tokens = src.tokens.tokens;
      const before2 = tokens[p.key];
      const afterTokens = structuredClone(tokens);
      if (p.content === null) delete afterTokens[p.key];
      else afterTokens[p.key] = p.content;
      const srcAfter = { ...src, tokens: { ...src.tokens, tokens: afterTokens } };
      const resolved = (t, n) => {
        try {
          return show(this.kit.resolveToken(t, n));
        } catch {
          return "";
        }
      };
      const names = /* @__PURE__ */ new Set([p.key]);
      for (let grew = true; grew; ) {
        grew = false;
        for (const [n, t] of Object.entries(afterTokens)) if (!names.has(n) && [...JSON.stringify(t.$value).matchAll(/\{([a-z][a-z0-9-]*)\}/g)].some((m) => names.has(m[1]))) {
          names.add(n);
          grew = true;
        }
      }
      const refs = (v) => [...v.matchAll(/var\(--([\w-]+)\)/g)].some((m) => names.has(m[1]));
      const baseRules = (src.styles?.rules ?? []).filter((r) => r.declarations.some((d) => refs(d.value)));
      const clsOf = (sel) => [...new Set([...sel.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1]))];
      const scored = src.components.map((x) => {
        const c = x.data;
        const rules = [...baseRules, ...(c.styles?.rules ?? []).filter((r) => r.declarations.some((d) => refs(d.value)))].map((r) => r.selector.split(",").map(clsOf));
        let best = { key: "", score: 0 };
        for (const combo of this.kit.renderCombos(c, { attrs: false })) {
          const have = new Set([...combo.html.matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/)));
          const score = rules.filter((sels) => sels.some((cl) => cl.length > 0 && cl.every((k) => have.has(k)))).length + (refs(combo.html) ? 1 : 0);
          if (score > best.score) best = { key: combo.key, score };
        }
        return { c, ...best };
      }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
      const used = scored.map((x) => x.c);
      const notes = [p.content === null ? `\u5220\u9664 Token ${p.key}` : before2 ? `${p.key}\uFF1A${resolved(tokens, p.key)} \u2192 ${resolved(afterTokens, p.key)}` : `\u65B0\u589E Token ${p.key}\uFF1A${resolved(afterTokens, p.key)}`];
      if (before2 && p.content && (before2.description ?? "") !== (p.content.description ?? "")) notes.push("\u8BF4\u660E\u6587\u5B57\u6709\u4FEE\u6539");
      notes.push(used.length ? `\u5F71\u54CD ${used.length} \u4E2A\u7EC4\u4EF6\uFF1A${used.slice(0, 8).map((c) => c.name).join("\u3001")}${used.length > 8 ? " \u7B49" : ""}` : "\u76EE\u524D\u6CA1\u6709\u7EC4\u4EF6\u7528\u5230\u5B83");
      const groupLabel = src.tokens.groups?.find((g) => g.id === (p.content?.group ?? before2?.group))?.label;
      return {
        ...head,
        name: p.key,
        category: groupLabel ?? "",
        headline: `${notes[0]}\uFF1B${used.length ? `\u5F71\u54CD ${used.length} \u4E2A\u7EC4\u4EF6` : "\u76EE\u524D\u6CA1\u6709\u7EC4\u4EF6\u7528\u5230\u5B83"}`,
        json: JSON.stringify(p.content, null, 2),
        token: { type: p.content?.$type ?? before2?.$type ?? "", before: before2 ? { value: show(before2.$value), resolved: resolved(tokens, p.key) } : null, after: p.content === null ? null : { value: show(p.content.$value), resolved: resolved(afterTokens, p.key) }, description: p.content?.description ?? before2?.description ?? "" },
        notes,
        affected: scored.slice(0, 6).map(({ c, key }) => ({ id: c.id, name: c.name, enName: c.enName, show: key, before: this.kit.componentPreviewHtml(c, src, { bare: true }), after: this.kit.componentPreviewHtml(c, srcAfter, { bare: true }) })),
        affectedTotal: used.length
      };
    }
    if (p.kind === "pattern") {
      const before2 = src.patterns?.find((x) => x.data.id === p.key)?.data;
      const srcAfter = { ...src, patterns: before2 ? src.patterns.map((x) => x.data.id === p.key ? { ...x, data: p.content } : x) : [...src.patterns ?? [], { data: p.content }] };
      return { ...head, name: p.content.name ?? p.key, headline: before2 ? "\u9875\u9762\u9AA8\u67B6\u6709\u8C03\u6574" : "\u65B0\u589E\u9875\u9762\u9AA8\u67B6", json: JSON.stringify(p.content, null, 2), notes: [before2 ? "\u9875\u9762\u9AA8\u67B6\u6709\u8C03\u6574" : "\u65B0\u589E\u9875\u9762\u9AA8\u67B6"], before: before2 ? this.kit.patternPreviewHtml(before2, src) : null, after: this.kit.patternPreviewHtml(p.content, srcAfter) };
    }
    let before = "";
    try {
      before = show(this.store.getSource(id, "guide", p.key).content);
    } catch {
    }
    return { ...head, name: p.key, headline: before ? "\u89C4\u8303\u6587\u5B57\u6709\u4FEE\u6539" : "\u65B0\u589E\u89C4\u8303\u6587\u5B57", json: show(p.content), notes: [before ? "\u89C4\u8303\u6587\u5B57\u6709\u4FEE\u6539" : "\u65B0\u589E\u89C4\u8303\u6587\u5B57"], text: { before, after: show(p.content) } };
  }
  async acceptPending(id, pid) {
    this.need(id);
    this.needManage(id);
    const r = await this.store.acceptPending(id, pid).catch((e) => {
      if (e.code === "REVISION_CONFLICT") throw new DsHttpError(e.message, 409);
      throw e;
    });
    if (!r.written) throw new DsHttpError(`\u6CA1\u6709\u5199\u5165\uFF1A${r.errors.map((e) => e.message).join("\uFF1B")}`, 422);
    await this.store.preview(id).catch((e) => this.log.warn("[dsm] \u8BD5\u6784\u5EFA\u5931\u8D25", id, e.message));
    return this.state(id);
  }
  async rejectPending(id, pid) {
    this.need(id);
    this.needManage(id);
    await this.store.rejectPending(id, pid);
    return this.state(id);
  }
  /** Write changed Pixso links into the components (one validated write each), then rebuild the draft preview. */
  async saveDraft(id, input) {
    this.need(id);
    this.needManage(id);
    let rev = this.store.draft(id).revision;
    if (input.expectedRevision !== rev) throw new DsHttpError("\u8BBE\u8BA1\u7CFB\u7EDF\u5DF2\u5728\u522B\u5904\u4FEE\u6539\uFF0C\u8BF7\u5237\u65B0\u540E\u518D\u7F16\u8F91", 409);
    const before = this.draftMappings(id);
    const byKey = new Map(this.components(id).map((c) => [`${c.category}/${c.id}`, c]));
    for (const key of [.../* @__PURE__ */ new Set([...Object.keys(before), ...Object.keys(input.mappings)])].sort()) {
      const next = input.mappings[key];
      if (same(before[key], next)) continue;
      const comp = byKey.get(key);
      if (!comp) throw new DsHttpError(`\u6CA1\u6709\u7EC4\u4EF6 ${key}`, 404);
      const content = structuredClone(comp);
      const keepIdentity = comp.design?.pixso?.identityClass;
      if (next) content.design = { ...content.design ?? {}, pixso: { ...pickPixso(next), ...keepIdentity ? { identityClass: keepIdentity } : {}, linkedAt: (/* @__PURE__ */ new Date()).toISOString() } };
      else if (content.design) {
        const { pixso: _drop, ...rest } = content.design;
        content.design = rest;
      }
      const r = await this.store.putSource(id, "component", comp.id, content, rev, `${next ? before[key] ? "\u66F4\u6362" : "\u65B0\u589E" : "\u89E3\u9664"} Pixso \u5173\u8054\uFF1A${comp.name} ${comp.enName}`);
      if (!r.written) throw new DsHttpError(`\u300C${comp.name}\u300D\u6CA1\u6709\u4FDD\u5B58\uFF1A${r.errors.map((e) => e.message).join("\uFF1B")}`, 422);
      rev = r.revision;
    }
    await this.store.preview(id).catch((e) => this.log.warn("[dsm] \u8BD5\u6784\u5EFA\u5931\u8D25", id, e.message));
    return this.state(id);
  }
  async publish(id, input) {
    this.need(id);
    this.needManage(id);
    if (input.expectedRevision !== this.store.draft(id).revision) throw new DsHttpError("\u8349\u7A3F\u5DF2\u5728\u522B\u5904\u4FEE\u6539\uFF0C\u8BF7\u5237\u65B0\u540E\u518D\u53D1\u5E03", 409);
    const steps = [];
    try {
      const r = await this.store.publish(id, { note: input.note?.trim().slice(0, 200) || "\u7BA1\u7406\u5458\u53D1\u5E03", allowUnchanged: true });
      const m = this.store.release(id, r.releaseId);
      steps.push(`\u2713 \u5DF2\u4ECE\u8349\u7A3F\u6784\u5EFA Agent \u5305\u548C\u8BE6\u60C5\u9875\u6570\u636E\uFF08${m.stats?.components ?? "?"} \u4E2A\u7EC4\u4EF6\uFF0C${m.stats?.pixsoLinked ?? 0} \u4E2A\u5E26 Pixso \u5173\u8054\uFF09`);
      steps.push("\u2713 Agent \u5305\u81EA\u68C0\u901A\u8FC7\uFF08\u7EC4\u4EF6\u7247\u6BB5\u3001\u9875\u9762\u9AA8\u67B6\uFF09");
      const dir = await this.syncSkill(id);
      if (dir) steps.push(`\u2713 \u5DF2\u5B89\u88C5\u5230 Octo\uFF1A${dir}`);
      steps.push(`\u2713 \u5DF2\u53D1\u5E03 V${String(r.version).replace(/^(\d+\.\d+)\.0$/, "$1")}\u3002\u6240\u6709\u9009\u62E9\u8BE5\u8BBE\u8BA1\u7CFB\u7EDF\u7684 Make \u4F1A\u8BDD\uFF08\u5305\u62EC\u8FDB\u884C\u4E2D\u7684\uFF09\u4E0B\u4E00\u6B21\u751F\u6210\u9875\u9762\u8D77\u4F7F\u7528\u65B0\u7248\u672C\u3002`);
      return { steps, state: await this.state(id) };
    } catch (error) {
      const e = error;
      const why = e.code === "PUBLISH_UNCHANGED" ? "\u8349\u7A3F\u548C\u5F53\u524D\u7248\u672C\u5B8C\u5168\u76F8\u540C\uFF0C\u4E0D\u9700\u8981\u53D1\u5E03" : e.code === "PUBLISH_INVALID" ? `\u8349\u7A3F\u8FD8\u6709\u5F85\u4FEE\u590D\u7684\u95EE\u9898\uFF1A${e.message}` : e.code === "LOCKED" ? "\u8BBE\u8BA1\u7CFB\u7EDF\u6B63\u88AB\u5176\u4ED6\u8FDB\u7A0B\u5199\u5165\uFF0C\u8BF7\u7A0D\u540E\u518D\u8BD5" : e.message;
      throw new DsHttpError(`${steps.join("\n")}${steps.length ? "\n" : ""}\u2717 \u53D1\u5E03\u5931\u8D25\uFF1A${why}`, e.code === "PUBLISH_UNCHANGED" ? 409 : e.code?.startsWith("PUBLISH_RENDER_") ? 422 : 500);
    }
  }
  /** Install the current release's Agent package as skill/<skillName>/ (only when it changed). Returns the folder when installed. */
  /** Cover uploaded in the back office (registry cover), or undefined. */
  coverFile(id) {
    const c = this.store.registry().systems[id]?.cover;
    const f = c && /^cover\.(png|jpg|webp)$/.test(c) ? join(this.store.root, id, c) : "";
    return f && existsSync(f) ? f : void 0;
  }
  async syncSkill(id) {
    if (this.opts.installSkills === false) return void 0;
    const reg = this.store.registry().systems[id];
    const cur = this.store.pointer(id)?.current;
    if (!reg || !cur) return void 0;
    const skillDir = join(this.configDir, "skill", reg.skillName);
    if (reg.status === "disabled") {
      if (!existsSync(skillDir)) return void 0;
      const keep = join(this.kitHome(), "replaced");
      await mkdir(keep, { recursive: true });
      await rename(skillDir, join(keep, `${reg.skillName}-disabled-${Date.now()}`));
      this.log.log("[dsm] \u5DF2\u505C\u7528\uFF0C\u5378\u4E0B", reg.skillName);
      return skillDir;
    }
    const marker = join(skillDir, ".ds-release");
    const want = `${id}/${cur}`;
    if (existsSync(marker) && readFileSync(marker, "utf8").trim() === want) return void 0;
    const staged = `${skillDir}.publishing`;
    await rm(staged, { recursive: true, force: true });
    await cp(join(this.store.root, id, "releases", cur, "agent"), staged, { recursive: true });
    await writeFile(join(staged, ".ds-release"), want + "\n");
    if (existsSync(skillDir)) {
      const keep = join(this.kitHome(), "replaced");
      await mkdir(keep, { recursive: true });
      await rename(skillDir, join(keep, `${reg.skillName}-${Date.now()}`));
    }
    await rename(staged, skillDir);
    this.log.log("[dsm] \u5DF2\u5B89\u88C5", reg.skillName, want);
    return skillDir;
  }
  async syncSkills() {
    const done = [];
    for (const s of this.store.listSystems()) {
      try {
        if (await this.syncSkill(s.id)) done.push(s.id);
      } catch (e) {
        this.log.warn("[dsm] \u5B89\u88C5 Agent \u5305\u5931\u8D25", s.id, e.message);
      }
    }
    return done;
  }
  // ---------------------------------------------------------------- website (v6 shell + draft preview data)
  /** Folder whose data/… the site reads: the draft preview (built on demand). */
  async siteData(id) {
    this.need(id);
    const dir = join(this.store.root, id, "preview", "site");
    const mark = join(this.store.root, id, "preview", ".kit");
    const kit = fileHash(join(this.kitHome(), "ds-kit-lib.mjs"));
    if (!existsSync(join(dir, "token.json")) || (existsSync(mark) ? readFileSync(mark, "utf8") : "") !== kit) {
      const r = await this.store.preview(id);
      if (r.built) writeFileSync(mark, kit);
      else {
        const why = r.buildError ?? (r.errors ?? []).filter((i) => this.kit.REJECT_CODES?.has(i.code)).slice(0, 3).map((i) => `${i.code} ${i.message}`).join("\uFF1B");
        this.log.warn("[dsm] \u8349\u7A3F\u8BD5\u6784\u5EFA\u5931\u8D25", id, why);
        if (!existsSync(join(dir, "token.json"))) throw new DsHttpError(`\u8BBE\u8BA1\u7CFB\u7EDF\u9884\u89C8\u751F\u6210\u5931\u8D25\uFF1A${why || "\u539F\u56E0\u672A\u77E5"}`, 500);
      }
    }
    return dir;
  }
  /** v6 site shell (index.html with management mode), generated by s7_site.py for this design system. */
  async siteShell(id) {
    this.need(id);
    const assets = ["s7_site.py", "site/site.js", "site/manage.css", "site/extra.css", "site/pixso-match.js"].map((f) => fileHash(join(this.resourcesKit, f))).join("");
    const out = join(this.kitHome(), "site-shell", id, createHash("sha256").update(assets).digest("hex").slice(0, 12), "index.html");
    if (existsSync(out)) return out;
    const src = this.kit.loadSource(this.store.sourceDir(id));
    const legacy = (f) => {
      try {
        return JSON.parse(readFileSync(join(this.legacyWork(id), "_trace", f), "utf8"));
      } catch {
        return {};
      }
    };
    const brand = src.tokens?.tokens["color-brand"]?.$value;
    const resolveColor = (v, n = 0) => typeof v === "string" && v.startsWith("{") && n < 5 ? resolveColor(src.tokens?.tokens[v.slice(1, -1)]?.$value, n + 1) : typeof v === "string" ? v : void 0;
    const work = await mkdtemp(join(tmpdir(), "dsm-shell-"));
    try {
      await mkdir(join(work, "_trace"), { recursive: true });
      await mkdir(join(work, "data"), { recursive: true });
      const plan = legacy("plan.json");
      await writeFile(join(work, "_trace", "plan.json"), JSON.stringify({
        name: src.system?.name ?? id,
        componentGroups: [...src.componentIndex?.categories ?? []].sort((a, b) => a.order - b.order).map((c) => c.label),
        logoColor: plan.logoColor ?? resolveColor(brand) ?? "#0A59F7",
        typeSample: plan.typeSample ?? `${src.system?.name ?? id} Aa 123`
      }));
      await writeFile(join(work, "_trace", "inventory.json"), JSON.stringify({ source: legacy("inventory.json").source ?? {} }));
      await run("python3", ["-I", join(this.resourcesKit, "s7_site.py"), work]);
      await mkdir(join(out, ".."), { recursive: true });
      await cp(join(work, "index.html"), out);
      return out;
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  }
  /** Rows for the 设计系统 page list. */
  list(origin) {
    return this.store.listSystems().filter((s) => s.status !== "disabled").map((s) => {
      const meta = this.legacyMeta(s.id);
      const rel = s.current ? this.store.release(s.id, s.current) : void 0;
      const reg = this.store.registry().systems[s.id];
      return {
        id: s.id,
        name: s.name,
        author: reg?.author || meta.author || "",
        description: reg?.description ?? "",
        cover: meta.cover ?? "cover-blue.jpg",
        // 后台上传的封面优先
        coverUrl: reg?.cover && existsSync(join(this.store.root, s.id, reg.cover)) ? `${origin}/ws/${encodeURIComponent(s.id)}/cover?v=${encodeURIComponent(reg.updatedAt ?? "")}` : void 0,
        managed: true,
        version: rel?.version ?? null,
        // 更新时间：当前发布版本的发布时间（ISO 字符串，Octo 用户看到的内容最后一次变化）；没发布过的是 null
        updatedAt: rel?.publishedAt ?? null,
        dirty: s.unpublished,
        linked: this.components(s.id).filter((c) => c.design?.pixso).length,
        siteUrl: `${origin}/ws/${encodeURIComponent(s.id)}/index.html`,
        canManage: this.canManage(s.id),
        // Make 下拉、@ 用的 Skill 名，和 Skill 包里 SKILL.md 的 name 一致（design-system-<id>）
        skillName: s.skillName,
        // 当前发布版本的 Skill 包下载地址（地址里带版本号，内容不变可长期缓存）；没发布过的是 null（字段始终返回）
        skillZipUrl: s.current ? `${origin}/api/ws/${encodeURIComponent(s.id)}/releases/${s.current}/skill.zip` : null
      };
    });
  }
};

// src/local-draft.ts
import { createHash as createHash2 } from "node:crypto";
import { cpSync, existsSync as existsSync2, lstatSync, mkdirSync, readFileSync as readFileSync2, readdirSync, rmSync, symlinkSync, writeFileSync as writeFileSync2 } from "node:fs";
import { dirname, join as join2, relative, resolve, sep } from "node:path";
var MAX_BYTES = 32 * 1024 * 1024;
function filesHash(files) {
  const h = createHash2("sha256");
  for (const p of Object.keys(files).sort()) h.update(p).update("\0").update(createHash2("sha256").update(files[p]).digest("hex")).update("\n");
  return h.digest("hex");
}
function readFiles(dir) {
  const out = {};
  const walk = (rel) => {
    for (const name of readdirSync(join2(dir, rel))) {
      const r = rel ? `${rel}/${name}` : name;
      const st = lstatSync(join2(dir, r));
      if (st.isDirectory()) walk(r);
      else if (st.isFile()) out[r] = readFileSync2(join2(dir, r));
    }
  };
  if (existsSync2(dir)) walk("");
  return out;
}
var encodeFiles = (files) => Object.fromEntries(Object.entries(files).map(([p, b]) => [p, b.toString("base64")]));

// src/local-engine.ts
var quiet = { log() {
}, warn: (...a) => console.error(...a), error: (...a) => console.error(...a) };
function writeTree(dir, files) {
  rmSync2(dir, { recursive: true, force: true });
  mkdirSync2(dir, { recursive: true });
  const base = resolve2(dir);
  for (const [p, buf] of Object.entries(files)) {
    const abs = resolve2(base, p);
    if (!abs.startsWith(base + sep2)) throw new DsHttpError(`\u6587\u4EF6\u8DEF\u5F84\u4E0D\u5408\u6CD5\uFF1A${p}`);
    mkdirSync2(dirname2(abs), { recursive: true });
    writeFileSync3(abs, buf);
  }
}
var LocalEngine = class {
  constructor(dir, kit, canManage = () => true) {
    this.dir = dir;
    this.canManage = canManage;
    this.meta = JSON.parse(readFileSync3(join3(dir, "meta.json"), "utf8"));
    if (!/^[a-z][a-z0-9-]*$/.test(this.meta.id ?? "")) throw new Error("meta.json \u91CC\u6CA1\u6709\u8BBE\u8BA1\u7CFB\u7EDF id");
    this.ds = new DesignSystemStore(kit, join3(dir, ".local"), join3(dir, "engine"), quiet, void 0, { by: "local", canManage: () => this.canManage(), installSkills: false });
  }
  meta;
  ds;
  /** files/ 和引擎工作区最近一次一致时的摘要 */
  synced = "";
  get id() {
    return this.meta.id;
  }
  sys = () => join3(this.dir, ".local", "ds-store", this.id);
  draftFile = () => join3(this.sys(), "draft.json");
  revision() {
    try {
      return JSON.parse(readFileSync3(this.draftFile(), "utf8")).revision;
    } catch {
      return 0;
    }
  }
  /** files/ 被别处（Agent）改了：整份放进引擎工作区，修订号 +1（网站据此刷新） */
  syncIn() {
    const files = readFiles(join3(this.dir, "files"));
    if (!files["system.json"]) throw new DsHttpError("\u4F1A\u8BDD\u76EE\u5F55\u91CC\u7684\u8349\u7A3F\u7F3A\u5C11 system.json\uFF0C\u8BF7\u91CD\u65B0\u6253\u5F00\u7F16\u8F91", 409);
    let sid;
    try {
      sid = JSON.parse(files["system.json"].toString("utf8")).id;
    } catch {
      throw new DsHttpError("\u8349\u7A3F\u91CC\u7684 system.json \u4E0D\u662F\u5408\u6CD5\u7684 JSON", 422);
    }
    if (sid !== this.id) throw new DsHttpError(`\u8349\u7A3F\u91CC\u7684 id \u662F ${String(sid ?? "\uFF08\u7A7A\uFF09")}\uFF0C\u4E0D\u662F ${this.id}`, 422);
    const hash = filesHash(files);
    if (hash === this.synced && existsSync3(join3(this.sys(), "source", "system.json"))) return false;
    const root = join3(this.dir, ".local", "ds-store");
    mkdirSync2(this.sys(), { recursive: true });
    writeFileSync3(join3(root, "registry.json"), JSON.stringify({ $schema: "octo-ds-registry/1", default: null, systems: { [this.id]: this.meta.registry } }, null, 2) + "\n");
    if (existsSync3(join3(this.sys(), "source")) && filesHash(readFiles(join3(this.sys(), "source"))) === hash) {
      this.synced = hash;
      return false;
    }
    const rev = existsSync3(this.draftFile()) ? this.revision() + 1 : 0;
    writeTree(join3(this.sys(), "source"), files);
    rmSync2(join3(this.sys(), "preview"), { recursive: true, force: true });
    writeFileSync3(this.draftFile(), JSON.stringify({ $schema: "octo-ds-draft/1", revision: rev, baseRelease: this.meta.baseRelease, changes: [], needsFix: {}, pending: [] }, null, 2) + "\n");
    this.synced = hash;
    return true;
  }
  /** 网站表单改了引擎工作区：写回 files/ */
  syncOut() {
    const files = readFiles(join3(this.sys(), "source"));
    const hash = filesHash(files);
    if (hash === this.synced) return;
    const tmp = join3(this.dir, `files.writing-${process.pid}`);
    writeTree(tmp, files);
    rmSync2(join3(this.dir, "files"), { recursive: true, force: true });
    cpSync2(tmp, join3(this.dir, "files"), { recursive: true });
    rmSync2(tmp, { recursive: true, force: true });
    this.synced = hash;
  }
  unpublished() {
    return filesHash(readFiles(join3(this.dir, "files"))) !== this.meta.baseHash;
  }
  sourceFiles() {
    return readFiles(join3(this.dir, "files"));
  }
  /** 发布成功后：草稿就是刚发布的版本 */
  published(releaseId) {
    Object.assign(this.meta, { baseRelease: releaseId, baseHash: filesHash(this.sourceFiles()) });
    writeFileSync3(join3(this.dir, "meta.json"), JSON.stringify(this.meta, null, 2) + "\n");
  }
  state() {
    this.syncIn();
    return this.ds.state(this.id);
  }
  draftData() {
    this.syncIn();
    return this.ds.draftData(this.id);
  }
  async siteData() {
    this.syncIn();
    return this.ds.siteData(this.id);
  }
  async edits(body) {
    this.syncIn();
    try {
      return await this.ds.saveEdits(this.id, body);
    } finally {
      this.syncOut();
    }
  }
  async mappings(body) {
    this.syncIn();
    try {
      return await this.ds.saveDraft(this.id, body);
    } finally {
      this.syncOut();
    }
  }
  async structural(body) {
    this.syncIn();
    try {
      return await this.ds.structural(this.id, body);
    } finally {
      this.syncOut();
    }
  }
  /** 校验 + 生成预览（Agent 改完用） */
  async check() {
    this.syncIn();
    const k = this.ds.kit;
    const v = k.validateSource(join3(this.sys(), "source"));
    let built = false, buildError;
    if (v.ok) {
      try {
        await this.ds.siteData(this.id);
        built = true;
      } catch (e) {
        buildError = e.message;
      }
    }
    return { ok: v.ok && built, errors: v.errors, warnings: v.warnings, built, ...buildError ? { buildError } : {} };
  }
};
var MIME = { ".html": "text/html; charset=utf-8", ".json": "application/json; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2" };
function send(res, status, value) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(value));
}
function sendFile(res, root, rel) {
  const base = resolve2(root), file = resolve2(base, rel);
  if (file !== base && !file.startsWith(base + sep2)) throw new DsHttpError("\u65E0\u6548\u8DEF\u5F84", 400);
  if (!existsSync3(file)) throw new DsHttpError("\u6587\u4EF6\u4E0D\u5B58\u5728", 404);
  res.writeHead(200, { "content-type": MIME[file.slice(file.lastIndexOf(".")).toLowerCase()] ?? "application/octet-stream", "cache-control": "no-store" });
  res.end(readFileSync3(file));
}
var readBody = (req) => new Promise((done, fail) => {
  const c = [];
  req.on("data", (x) => c.push(x));
  req.on("end", () => done(Buffer.concat(c)));
  req.on("error", fail);
});
var json = async (req) => JSON.parse((await readBody(req)).toString("utf8") || "{}");
async function serve(engine, opts) {
  const server = opts.server.replace(/\/+$/, "");
  const id = engine.id;
  const remote = async (path, search, init = {}) => {
    const r = await fetch(`${server}${path}${search}`, { method: init.method ?? "GET", headers: { "content-type": "application/json", ...init.local ? { "x-ds-draft": "local" } : {} }, body: init.body });
    const text = await r.text();
    let j;
    try {
      j = JSON.parse(text);
    } catch {
      j = { error: text.slice(0, 300) || `\u540E\u53F0\u8BF7\u6C42\u5931\u8D25\uFF08${r.status}\uFF09` };
    }
    return { status: r.status, json: j };
  };
  const state = async (search) => {
    const local = await engine.state();
    const r = await remote(`/api/ws/${encodeURIComponent(id)}/state`, search).catch(() => void 0);
    const rs = r && r.status === 200 ? r.json : void 0;
    return {
      ...local,
      ...rs ? { version: rs.version, nextVersion: rs.nextVersion, releases: rs.releases, publishedMappings: rs.publishedMappings, authors: rs.authors, views: rs.views, people: rs.people, manageable: rs.manageable, author: rs.author ?? local.author } : { releases: [] },
      unpublished: engine.unpublished()
    };
  };
  const handle = async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = decodeURIComponent(url.pathname), method = req.method ?? "GET";
    const page = path.match(/^\/ws\/([\w-]+)\/local\/[A-Za-z0-9_-]{0,64}\/?(.*)$/);
    if (page && method === "GET") {
      if (page[1] !== id) throw new DsHttpError("\u4E0D\u662F\u8FD9\u4E2A\u4F1A\u8BDD\u7684\u8BBE\u8BA1\u7CFB\u7EDF", 404);
      if (!page[2] || page[2] === "index.html") return sendFile(res, engine.dir, "edit.html");
      if (page[2].startsWith("data/")) return sendFile(res, await engine.siteData(), page[2].slice(5));
      throw new DsHttpError("\u6587\u4EF6\u4E0D\u5B58\u5728", 404);
    }
    if (path === "/preview.html" || path === "/edit.html") return sendFile(res, engine.dir, path.slice(1));
    if (path === "/fetch-subscribe.js" && method === "GET") {
      const r = await fetch(`${server}/fetch-subscribe.js`);
      if (!r.ok) throw new DsHttpError(`\u540E\u53F0\u6CA1\u6709 fetch-subscribe.js\uFF08${r.status}\uFF09`, r.status === 404 ? 404 : 502);
      res.writeHead(200, { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
      return res.end(Buffer.from(await r.arrayBuffer()));
    }
    const api = path.match(/^\/api\/ws\/([\w-]+)\/(state|draft|edits|structure|publish)$/);
    if (api && api[1] === id) {
      const op = api[2];
      if (op === "state" && method === "GET") return send(res, 200, await state(url.search));
      if (op === "state" && method === "PUT") {
        await engine.mappings(await json(req));
        return send(res, 200, await state(url.search));
      }
      if (op === "draft" && method === "GET") return send(res, 200, { ...await engine.draftData(), ...await state(url.search) });
      if (op === "edits" && method === "PUT") {
        await engine.edits(await json(req));
        return send(res, 200, await state(url.search));
      }
      if (op === "structure" && method === "POST") {
        await engine.structural(await json(req));
        return send(res, 200, await state(url.search));
      }
      if (op === "publish" && method === "POST") {
        const b = await json(req);
        const r = await remote(`/api/ws/${encodeURIComponent(id)}/local-draft/publish`, url.search, { method: "POST", body: JSON.stringify({ files: encodeFiles(engine.sourceFiles()), baseRelease: engine.meta.baseRelease, note: String(b.note ?? "") }) });
        if (r.status !== 200) return send(res, r.status, r.json);
        const st = r.json.state;
        engine.published(st?.releases?.find((x) => x.current)?.releaseId ?? engine.meta.baseRelease);
        return send(res, 200, { ...r.json, state: await state(url.search), localDraftReset: true });
      }
    }
    if (path.startsWith("/api/")) {
      const r = await remote(path, url.search, { method, body: method === "GET" || method === "HEAD" ? void 0 : await readBody(req), local: req.headers["x-ds-draft"] === "local" });
      return send(res, r.status, r.json);
    }
    throw new DsHttpError("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
  };
  const srv = http.createServer(
    (req, res) => handle(req, res).catch((e) => {
      const status = e instanceof DsHttpError ? e.status : typeof e.status === "number" ? e.status : 500;
      if (status >= 500) console.error("[ds-local]", e);
      if (!res.headersSent) send(res, status, { error: e.message });
    })
  );
  await new Promise((done, fail) => {
    srv.once("error", fail);
    srv.listen(opts.port ?? 0, opts.host ?? "127.0.0.1", () => done());
  });
  const port = srv.address().port;
  return { port, close: () => new Promise((done) => srv.close(() => done())) };
}
async function cli(argv, here) {
  const [cmd, ...rest] = argv;
  const arg = (name) => {
    const i = rest.indexOf(`--${name}`);
    return i >= 0 ? rest[i + 1] : void 0;
  };
  const dir = resolve2(arg("dir") ?? join3(here, ".."));
  const kit = await loadKit(here);
  const engine = new LocalEngine(dir, kit);
  if (cmd === "check") {
    const r = await engine.check();
    console.log(JSON.stringify({ ...r, warnings: r.warnings.slice(0, 20), warningCount: r.warnings.length }, null, 2));
    process.exitCode = r.ok ? 0 : 2;
    return;
  }
  if (cmd === "serve") {
    const server = arg("server");
    if (!server || !/^https?:\/\//.test(server)) throw new Error("serve \u9700\u8981 --server <\u540E\u53F0\u5730\u5740>");
    const s = await serve(engine, { server, port: Number(arg("port") ?? 0) });
    console.log(JSON.stringify({ port: s.port }));
    return;
  }
  throw new Error("\u7528\u6CD5\uFF1Ads-local.mjs serve --server <\u540E\u53F0\u5730\u5740> [--port 0] | check");
}
var self = (() => {
  try {
    return fileURLToPath(import.meta.url);
  } catch {
    return "";
  }
})();
if (self && process.argv[1] && resolve2(process.argv[1]) === self) {
  cli(process.argv.slice(2), dirname2(self)).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
export {
  LocalEngine,
  cli,
  serve
};
