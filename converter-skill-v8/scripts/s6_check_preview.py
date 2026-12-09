"""阶段5（预览格校验，三种配方通用）：检查每个组件的 preview.json，结果写入 _trace/check.json 的「预览格」。
- 组合都在（打包后组合内嵌在组件的预览 html 里，preview.json 记作「<文件>#<组合>」），默认组合存在；
- 变体、状态、用法示例都有出处（s5_preview 已逐字核对 q，这里看有没有落空）；
- 控件里出现的取值都至少有一个组合；
- s5_preview 记录的出处问题为 0。
用法：python3 -I s6_check_preview.py <工作目录>"""
import sys, json, pathlib, re
W = pathlib.Path(sys.argv[1]); D = W / "data/components"
rep = json.load(open(W / "_trace/preview.report.json")) if (W / "_trace/preview.report.json").exists() else {"components": {}, "bad": []}
R = {"组件数": 0, "组合数": 0, "去掉的组合": 0, "缺文件": [], "缺默认组合": [], "无出处": [], "取值无组合": [], "出处问题": rep["bad"], "未配置预览格": [], "组合未打包进预览 html": []}
for sp in sorted(D.rglob("spec.json")):
    s = json.load(open(sp)); d = sp.parent; rel = str(d.relative_to(D))
    if not (s.get("preview") or {}).get("matrix"):
        R["未配置预览格"].append(rel); continue
    P = json.load(open(d / s["preview"]["matrix"])); R["组件数"] += 1
    R["组合数"] += len(P["combos"]); R["去掉的组合"] += len(P["omitted"])
    R["缺文件"] += [f"{rel}/{f}" for f in list(P["combos"].values()) + [u["file"] for u in P["usages"]] if not (d / f.split("#")[0]).exists()]
    # 打包后的预览 html 里内嵌的组合必须和 preview.json 一一对应
    hf = d / s["preview"]["file"]
    m = re.search(r'<script type="application/json" id="pv-data">(.*?)</script>', hf.read_text(), re.S) if hf.exists() else None
    if not m: R["组合未打包进预览 html"].append(f"{rel}（没有内嵌组合，未运行 s5b_pack？）")
    else:
        E = json.loads(m.group(1))
        R["组合未打包进预览 html"] += [f"{rel}：{k}" for k in P["combos"] if k not in E["combos"]]
        if len(E.get("usages", [])) != len(P["usages"]): R["组合未打包进预览 html"].append(f"{rel}：用法示例数量不一致")
    key = "&".join(f"{k}={str(P['default'][k]).lower() if isinstance(P['default'][k], bool) else P['default'][k]}" for k in P["keys"])
    if key not in P["combos"]: R["缺默认组合"].append(rel)
    axes = P["variants"] + ([P["states"]] if P["states"] and P["states"]["mode"] == "single" else (P["states"] or {}).get("items", [])) + P["usages"]
    R["无出处"] += [f"{rel}：{a['label']}" for a in axes if not a.get("src")]
    for a in P["variants"] + ([P["states"]] if P["states"] and P["states"]["mode"] == "single" else []):
        for o in a["options"]:
            if not any(f"{a['key']}={str(o['value']).lower() if isinstance(o['value'], bool) else o['value']}" in k.split("&") for k in P["combos"]): R["取值无组合"].append(f"{rel}：{a['label']}={o['label']}")
# 视口高度：预览 html 在网站里放进按内容自适应高度的 iframe，height / min-height 用 vh 会和 iframe 互相撑高、无限增高。
# 网站已由 site/vh_guard.js 把这些高度改成 auto（只在 iframe 里），这里列出来，便于在转化报告里说明、核对预览外观。
VH = re.compile(r"(?<![\w-])((?:min-)?height)\s*:\s*[^;{}]{0,40}?\d(?:d|s|l)?vh\b", re.I)  # 先找声明（线性），再往回取选择器，避免大文件回溯
def vh_rules(f):
    s = re.sub(r"<script\b.*?</script>", "", f.read_text(errors="ignore"), flags=re.S | re.I)  # 只看样式，脚本（含 vh_guard 自身）不算
    for m in VH.finditer(s):
        a = s.rfind("{", 0, m.start()); b = max(s.rfind("}", 0, a) + 1, s.rfind(";", 0, a) + 1, s.rfind("*/", 0, a) + 2)
        yield f"{f.relative_to(W)}：{' '.join(s[b:a].replace(chr(92) + 'n', ' ').split())[-60:]} {{{m.group(1)}}}"
R["视口高度（vh，网站已中和）"] = sorted({x for f in [W / "data/preview.css"] + sorted((W / "data").glob("components/**/*.html"))
    + sorted((W / "data").glob("patterns/**/*.html")) if f.exists() for x in vh_rules(f)})
c = json.load(open(W / "_trace/check.json")); c["预览格"] = R
json.dump(c, open(W / "_trace/check.json", "w"), ensure_ascii=False, indent=1)
print(json.dumps({k: (len(v) if isinstance(v, list) else v) for k, v in R.items()}, ensure_ascii=False))
