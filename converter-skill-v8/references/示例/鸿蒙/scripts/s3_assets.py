"""阶段3–4：组件 / Pattern → data/<components|patterns>/<分组>/<英文名>/{中文-English.html, spec.json}
本次试跑：spec.json 与预览沿用 v2 鸿蒙试跑里模型逐个读源文档写出的结果（字段一致），
只按 v3 结构重排、改文件名、把预览补成可独立打开的 html；出处 id 一并带入 _trace。
用法：python3 -I s3_assets.py <工作目录> <v2标准模型目录>"""
import sys, json, re, pathlib, shutil
work, v2 = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
plan = json.load(open(work / "_trace/plan.json")); OUT = work / "data"
# 组件预览样式表：源 bundle.css 按「/* 源文件 */」分段，去掉 plan.demoCss 列出的展示页外壳样式（不是组件规范）
import fnmatch
DEMO = [g for x in plan.get("demoCss", []) for g in x["files"]]
parts = re.split(r"(?m)^(/\* (\S+\.css) \*/\n)", (v2 / "runtime/bundle.css").read_text())
css = parts[0] + "".join(parts[i] + parts[i + 2] for i in range(1, len(parts), 3) if not any(fnmatch.fnmatch(parts[i + 1], g) for g in DEMO))
(OUT / "preview.css").write_text(css)
v2src = json.load(open(v2 / "sources.json")); used = {}
RESP = """<style id="v3-responsive">html,body{margin:0;overflow:hidden!important;background:#fff!important}
.pv-gallery{padding:16px 20px!important}.tui-runtime-card__preview{display:block!important;padding:0!important;min-height:0!important}
.tui-runtime-structural-grid{display:flex!important;flex-wrap:wrap;align-items:flex-start;gap:20px 28px!important}.tui-runtime-structural-cell{flex:0 0 auto;max-width:100%}.tui-runtime-structural-cell:has([class*="__track"]){flex:1 1 280px}
.pv-pattern{padding:16px 20px!important}.pv-cap{display:none!important}</style>"""
ZOOM = """<script>(function(){function z(){var w=document.querySelector('.pv-pattern>div');if(!w)return;w.style.zoom=Math.min(1,(document.documentElement.clientWidth-40)/1600)}z();addEventListener('resize',z);addEventListener('load',z)})();</script>"""
safe = lambda s: re.sub(r'[\\/:*?"<>|：\s]+', "", s)
def drop(frag, cls, keep=False):
    """去掉 class 含 cls 的整个元素（按同名标签配对找结束位置）；keep=True 时只去掉这层外框，保留里面的内容"""
    while (m := re.search(r'<(\w+)[^>]*\bclass="[^"]*\b' + re.escape(cls) + r'\b[^"]*"[^>]*>', frag)):
        tag, i, depth = m.group(1), m.end(), 1
        for t in re.finditer(r"<(/?)" + tag + r"\b[^>]*>", frag[i:]):
            depth += -1 if t.group(1) else 1
            if depth == 0:
                frag = frag[:m.start()] + (frag[i:i + t.start()] if keep else "") + frag[i + t.end():]; break
        else: break
    return frag
# Pattern 预览来自源展示页 pattern-baseline.js：外面套着展示页的取景框（renderer-sample，gallery.css 注明「只是 gallery 的取景框」），
# 区域里塞了示意内容（任务列表、详情卡片和灰条）。源规范写明「页面内容由调用方提供，Pattern 只提供区域和滚动边界」，
# 所以去掉取景框和示意内容，只留 Pattern 自己的区域
UNWRAP = ["pattern-runtime-renderer-sample", "pattern-runtime-preview-primary-items"]   # 后者是一级导航底部槽位外的排版框，里面的导航项是真组件，保留
FILLER = ["pattern-runtime-preview-content", "pattern-runtime-preview-list"]
def wrap(frag, depth):
    up = "../" * depth
    frag = re.sub(r"^<!--.*?-->\s*", "", frag, flags=re.S)
    for c in FILLER: frag = drop(frag, c)
    for c in UNWRAP: frag = drop(frag, c, keep=True)
    return f'<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="{up}token.css"><link rel="stylesheet" href="{up}preview.css">{RESP}</head><body>{frag}{ZOOM}</body></html>'
def collect(o):
    if isinstance(o, dict):
        for k, v in o.items():
            if k == "src" and isinstance(v, list):
                for s in v:
                    if s in v2src: used[s] = v2src[s]
            else: collect(v)
    elif isinstance(o, list):
        for x in o: collect(x)
idx = {"components": [], "patterns": []}
for kind, sub in (("components", "components"), ("patterns", "patterns")):
    for d in sorted((v2 / ("components" if kind == "components" else "patterns")).iterdir()):
        if not (d / "spec.json").exists(): continue
        spec = json.load(open(d / "spec.json"))
        if kind == "patterns":
            spec["group"] = None   # 源规范未给 Pattern 分组：不补占位分组，目录直接是 patterns/<英文名>/
            zh = plan["patternShortNames"][spec["name"]]
        else:
            zh = spec["title"]
        fname = f'{safe(zh)}-{spec["name"]}.html'
        dst = (OUT / sub / spec["group"] / spec["name"]) if spec["group"] else (OUT / sub / spec["name"]); dst.mkdir(parents=True, exist_ok=True)
        has = (d / "preview.html").exists()
        if has: (dst / fname).write_text(wrap((d / "preview.html").read_text(), len(dst.relative_to(OUT).parts)))
        spec["preview"] = dict(spec.get("preview") or {}, file=fname if has else None, method=(spec.get("preview") or {}).get("method", "source-skill") if has else "none")
        json.dump(spec, open(dst / "spec.json", "w"), ensure_ascii=False, indent=1)
        collect(spec)
        idx[kind].append({"name": spec["name"], "title": spec["title"], "zh": zh, "group": spec["group"], "path": str((dst / (fname if has else "spec.json")).relative_to(OUT)) if has else None, "dir": str(dst.relative_to(OUT))})
json.dump(used, open(work / "_trace/sources.assets.json", "w"), ensure_ascii=False, indent=0)
order = {g: i for i, g in enumerate(plan["componentGroups"])}
print({k: len(v) for k, v in idx.items()}, "无预览:", [x["name"] for v in idx.values() for x in v if not x["path"]], "出处条目:", len(used))
