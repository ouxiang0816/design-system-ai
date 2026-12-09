"""阶段7（预览格，三种配方通用）：在 转化报告.md 末尾追加「组件预览格」一节。在各配方的 s8_report_* 之后运行。
网站上不显示没有内容的组合和取值，原因都写在这里。
用法：python3 -I s8_preview.py <工作目录>"""
import sys, json, pathlib, collections
W = pathlib.Path(sys.argv[1]); D = W / "data/components"; rp = W / "转化报告.md"
plan = json.load(open(W / "_trace/plan.json")); C = json.load(open(W / "_trace/check.json")).get("预览格", {})
rows, why = [], collections.defaultdict(list)
for sp in sorted(D.rglob("spec.json")):
    s = json.load(open(sp)); m = (s.get("preview") or {}).get("matrix")
    if not m: continue
    P = json.load(open(sp.parent / m))
    st = P["states"]; sl = "、".join(o["label"] for o in (st.get("options") or st.get("items"))) if st else "默认"
    vl = "；".join(f"{a['label']}：{'、'.join(o['label'] for o in a['options'])}" for a in P["variants"]) or "默认"
    rows.append(f"| {s['title']} {s['name']} | {vl} | {sl} | {'、'.join(u['label'] for u in P['usages']) or '—'} | {len(P['combos'])} | {len(P['omitted'])} |")
    for k, o in P["omitted"].items(): why[o["why"]].append(f"{s['title']}（{k}）")
L = ["", "## 组件预览格", "",
     f"每个组件的预览格：上方预览，下方依次是变体、状态两行控件；没有变体或状态时显示「默认」。预览片段的来源：{(plan.get('preview') or {}).get('method') or '见 plan.preview'}。",
     "网站上只出现源规范定义过、且有外观的组合；去掉的组合不显示，原因列在下面。", "",
     f"共 {C.get('组件数', len(rows))} 个组件，{C.get('组合数', '')} 个组合，去掉 {C.get('去掉的组合', '')} 个。校验：缺文件 {len(C.get('缺文件', []))}，缺默认组合 {len(C.get('缺默认组合', []))}，无出处 {len(C.get('无出处', []))}，取值无组合 {len(C.get('取值无组合', []))}，出处问题 {len(C.get('出处问题', []))}。", "",
     "| 组件 | 变体 | 状态 | 用法示例 | 组合 | 去掉 |", "|---|---|---|---|---|---|"] + rows + ["", "去掉的原因：", ""]
for w, xs in sorted(why.items(), key=lambda x: -len(x[1])):
    L.append(f"- **{w}**（{len(xs)} 个）：{'、'.join(xs[:12])}{' 等' if len(xs) > 12 else ''}")
_np = [r for r in C.get("未配置预览格", []) if not (json.load(open(D / r / "spec.json")).get("preview") or {}).get("file")]
_whole = [r for r in C.get("未配置预览格", []) if r not in _np]
if _whole: L += ["", f"- 没有配置预览格、按原来的整张预览显示的组件：{'、'.join(_whole)}"]
if _np: L += ["", f"- 没有预览、网站上不显示的组件：{'、'.join(_np)}（原因见上文「本次没做」）"]
t = rp.read_text().split("\n## 组件预览格")[0].rstrip("\n") + "\n"
rp.write_text(t + "\n".join(L) + "\n"); print(len(rows), "个组件写入报告")
