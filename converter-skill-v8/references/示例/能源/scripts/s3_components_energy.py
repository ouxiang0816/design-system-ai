"""阶段3（能源规范专用）：组件 / 区块 / 页面 → data/components、data/patterns。
spec.json：名称、分组取自 Storybook 标题（「分组/中文名」）；说明内容（是什么、何时用、属性、状态、尺寸规格、Token 绑定、设计缺口）
取自模型逐份读源文档后写的 _trace/specs.src/<id>.json，每条带 q（源文原句片段），本脚本把 q 定位到源文件行号写成出处；
用到的 Token 取自 tokens.manifest.ts 的 consumedBy；预览取自源包 storybook-static 渲染的 story（先跑 capture_stories.js）。
用法：python3 -I s3_components_energy.py <工作目录>"""
import sys, json, re, pathlib, shutil, base64
work = pathlib.Path(sys.argv[1]); TR = work / "_trace"
plan = json.load(open(TR / "plan.json")); inv = json.load(open(TR / "inventory.json")); ROOT = work / inv["root"]
OUT = work / "data"; SB = ROOT / plan["storybook"]; CAP = TR / "captured"
SRCS = {}
def lines(f): return (ROOT / f).read_text().splitlines()
def cite(f, line):
    sid = f"c{len(SRCS) + 1}"
    SRCS[sid] = {"file": f, "line": line, "quote": lines(f)[line - 1].strip()}
    return [sid]
def line_of(f, pat, start=1):
    for i, l in enumerate(lines(f), 1):
        if i >= start and pat in l: return i
    return None
PK = plan["packageRoot"]; pk = lambda p: PK + p   # 注册表里的路径相对源包根目录
pascal = lambda s: "".join(w[:1].upper() + w[1:] for w in re.split(r"[-_\s]+", s))
safe = lambda s: re.sub(r'[\\/:*?"<>|：\s]+', "", s)

# 模型写的说明：_trace/specs.src/<id>.json。每条 {t, q[, f]}：t 是写给读者的中文，q 是源文原句片段（可多条），f 是源文件（缺省为该文件的 source）
SPECSRC = TR / "specs.src"
def where(f, q):
    for i, l in enumerate(lines(f), 1):
        if q in l: return i
    raise SystemExit(f"出处找不到：{f} 里没有「{q}」")
def ground(item, base):
    f = item.get("f", base); qs = item["q"] if isinstance(item["q"], list) else [item["q"]]
    out = {k: v for k, v in item.items() if k not in ("q", "f")}
    out["src"] = sum((cite(f, where(f, q)) for q in qs), [])
    return out
def norm(t):   # @dp-text-x → dp-text-x；@dp-x / --dpdesign-x → dpdesign-x
    t = t.strip()
    if t.startswith("@dp-text-"): return t[1:]
    if t.startswith("@dp-"): return "dpdesign-" + t[4:]
    return t[2:] if t.startswith("--") else t
SECTIONS = [("summary", "是什么"), ("use", "何时使用"), ("props", "属性"), ("parts", "组成"), ("states", "状态"), ("visual", "尺寸规格"), ("bindings", "Token 绑定"), ("gaps", "设计缺口")]
def described(id, kind):
    p = SPECSRC / f"{id}.json"
    if not p.exists(): raise SystemExit(f"缺少模型写的说明：{p}")
    d = json.load(open(p, encoding="utf-8")); base = d["source"]; out = {}
    for k, _ in SECTIONS:
        if k not in d: continue
        v = d[k]
        out[k] = ground(v, base) if isinstance(v, dict) else [ground(x, base) for x in v]
    for b in out.get("bindings", []): b["tokens"] = [norm(t) for t in b["tokens"]]
    want = [k for k, _ in SECTIONS if k != "parts"] if kind == "component" else ["summary", "use", "parts", "visual", "gaps"]
    miss = [zh for k, zh in SECTIONS if k in want and not out.get(k)]
    return out, miss

# Storybook：story id → 标题（分组/中文名）
SBI = json.load(open(TR / "storybook-index.json"))["entries"]
CAPI = json.load(open(CAP / "index.json"))
# 用到的 Token：manifest 的 consumedBy
MAN = plan["tokenManifest"]; ML = lines(MAN); USED, var = {}, None
for i, l in enumerate(ML, 1):
    m = re.match(r'\s*variable:\s*"--([\w-]+)"', l)
    if m: var = m.group(1)
    m = re.match(r"\s*consumedBy:\s*\[(.*)\]", l)
    if m:
        for c in re.findall(r'"([\w-]+)"', m.group(1)): USED.setdefault(c, []).append((var, i))

# 预览：样式表 = Storybook 的 iframe 样式 + 画廊排版
css = sorted((SB / "assets").glob("iframe-*.css"))
GALLERY = """
/* ---- v3 预览画廊（以上为源包 storybook-static 的样式，原样复制） ---- */
html,body{margin:0;background:#fff}
.pv-gallery{padding:16px 20px;display:flex;flex-direction:column;gap:24px}
.pv-item>.cap{display:block;margin-bottom:8px;font:12px/18px system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;color:#8a8f99}
.pv-story{max-width:100%}
.pv-story[data-w]{width:var(--pv-w)}
"""
(OUT / "preview.css").write_text("".join(p.read_text() for p in css) + GALLERY)
ZOOM = """<script>(function(){function z(){var W=document.documentElement.clientWidth-40;document.querySelectorAll('.pv-story').forEach(function(s){s.style.zoom=1;var w=s.dataset.w?+s.dataset.w:s.scrollWidth;s.style.zoom=Math.min(1,W/w)})}z();addEventListener('resize',z);addEventListener('load',z)})();</script>"""
def img(m):
    p = SB / "assets" / m.group(1)
    mime = {"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "svg": "image/svg+xml"}[p.suffix[1:].lower()]
    return f'src="data:{mime};base64,{base64.b64encode(p.read_bytes()).decode()}"'
def preview(stories, wide, title):
    items = []
    for sid in stories:
        h = (CAP / f"{sid}.html").read_text()
        h = re.sub(r'src="https?://[^"/]+/assets/([^"]+)"', img, h)
        w = wide or CAPI[sid]["w"]   # 按 Storybook 渲染时的宽度排版，放不下时整体缩放，避免挤压变形
        items.append(f'<div class="pv-item"><span class="cap">{SBI[sid]["name"]}</span><div class="pv-story" data-w="{w}" style="--pv-w:{w}px">{h}</div></div>')
    return (f'<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{title}</title>'
            f'<link rel="stylesheet" href="../../../token.css"><link rel="stylesheet" href="../../../preview.css"></head><body><div class="pv-gallery">{"".join(items)}</div>{ZOOM}</body></html>')
def title_of(stories):
    g, zh = SBI[stories[0]]["title"].split("/", 1); return g, zh
for sub in ("components", "patterns"): shutil.rmtree(OUT / sub, ignore_errors=True)
specs = []
def write(sub, spec, stories, wide):
    g, zh = spec["group"], spec["title"]
    dst = OUT / sub / g / spec["name"]; dst.mkdir(parents=True, exist_ok=True)
    fname = f"{safe(zh)}-{spec['name']}.html"
    (dst / fname).write_text(preview(stories, wide, f"{zh} {spec['name']}"))
    spec["preview"] = {"file": fname, "method": "source-storybook", "stories": stories,
                       "note": "取自源包 storybook-static 渲染出的 story（静态 DOM 快照），样式为源包 Storybook 样式，未重画。"}
    json.dump(spec, open(dst / "spec.json", "w"), ensure_ascii=False, indent=1); specs.append(spec)

# 组件
REG = plan["componentRegistry"]
for c in json.load(open(ROOT / REG))["components"]:
    st = plan["previewStories"][c["id"]]; g, zh = title_of(st)
    il = line_of(REG, f'"id": "{c["id"]}"')
    name = c["name"] if re.fullmatch(r"[A-Za-z]+", c["name"]) else pascal(c["id"])
    sp = pk(c["spec"]); body, miss = described(c["id"], "component")
    spec = {"name": name, "title": zh, "group": g, "source": sp, "src": cite(sp, 1) + cite(REG, il), **body}
    spec["tokens"] = {"used": sorted({v for v, _ in USED.get(c["id"], [])})}
    spec["status"] = {"conversion": c["conversion_status"], "verification": c["verification_status"], "coverage": c["coverage_status"],
                      "src": cite(REG, line_of(REG, '"conversion_status"', il))}
    spec["implementation"] = pk(c["implementation"])
    if miss: spec["notInSource"] = miss
    write("components", spec, st, None)

# 区块
BR = plan["blockRegistry"]
for b in json.load(open(ROOT / BR))["blocks"]:
    st = plan["previewStories"][b["id"]]; g, zh = title_of(st); il = line_of(BR, f'"id": "{b["id"]}"')
    body, miss = described(b["id"], "pattern")
    spec = {"name": b["name"], "title": zh, "group": g, "source": pk(b["spec"]), "src": cite(pk(b["spec"]), 1) + cite(BR, il), **body,
            "components": b.get("dependencies", []), "status": {"coverage": b.get("coverage_status")}, "implementation": pk(b["implementation"])}
    if miss: spec["notInSource"] = miss
    write("patterns", spec, st, 1920)
# 页面（所属页面模式取自 patterns.json）
PR, PT = plan["pageRegistry"], plan["patternRegistry"]
PAT = {p["id"]: p for p in json.load(open(ROOT / PT))["patterns"]}
for p in json.load(open(ROOT / PR))["pages"]:
    st = plan["previewStories"][p["id"]]; g, zh = title_of(st); il = line_of(PR, f'"id": "{p["id"]}"')
    pat = PAT.get(p.get("pattern")); pl = line_of(PT, f'"id": "{p.get("pattern")}"') if pat else None
    body, miss = described(p["id"], "pattern")
    spec = {"name": pascal(p["id"]), "title": zh, "group": g, "source": pk(p["spec"]), "src": cite(pk(p["spec"]), 1) + cite(PR, il), **body,
            "pattern": {"id": pat["id"], "name": pat["name"], "confirmation": pat.get("confirmation"), "src": cite(PT, pl)} if pat else None,
            "blocks": p.get("blocks", []), "components": p.get("components", []),
            "status": {"functional": p.get("functional_status"), "reference": p.get("reference_status")}, "implementation": pk(p["implementation"])}
    if miss: spec["notInSource"] = miss
    write("patterns", spec, st, p.get("design_frame", {}).get("w", 1920))
# 页面模式（patterns.json + 各自的说明文档）：没有自己的 story，预览用它的样例页面
PG = plan.get("pagePatternGroup")
if PG:
    for pat in json.load(open(ROOT / PT))["patterns"]:
        pl = line_of(PT, f'"id": "{pat["id"]}"'); body, miss = described(pat["id"], "pattern")
        st = [x for pg in pat.get("pages", []) for x in plan["previewStories"][pg]]
        spec = {"name": pascal(pat["id"]), "title": pat["name"], "group": PG, "source": json.load(open(SPECSRC / f"{pat['id']}.json"))["source"],
                "src": cite(PT, pl), **body, "confirmation": pat.get("confirmation"), "blocks": pat.get("blocks", []), "pages": pat.get("pages", [])}
        if miss: spec["notInSource"] = miss
        write("patterns", spec, st, 1920)
        spec["preview"]["note"] = "页面模式没有自己的 story，预览用它的样例页面：" + "、".join(pat.get("pages", [])) + "。"
        json.dump(spec, open(OUT / "patterns" / PG / spec["name"] / "spec.json", "w"), ensure_ascii=False, indent=1)
json.dump(SRCS, open(TR / "sources.assets.json", "w"), ensure_ascii=False, indent=0)
print(len([s for s in specs if s["group"] in plan["componentGroups"]]), "components,", len([s for s in specs if s["group"] in plan["patternGroups"]]), "patterns; 出处", len(SRCS),
      "; 缺小节:", {s["title"]: s["notInSource"] for s in specs if s.get("notInSource")})
