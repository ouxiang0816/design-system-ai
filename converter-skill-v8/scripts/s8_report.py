"""阶段7：通用转化报告 + manifest。数量取自 data/，校验取自 _trace/check.json，源规范问题、没做的、说明取自 plan 的 sourceIssues / notDone / notes。
notes 里以「推定 · 」开头的条目缩进成上一条的子项（用于逐条列出示意预览里推定的数值）。之后再运行 s8_preview.py 追加「组件预览格」一节。
用法：python3 -I s8_report.py <工作目录>"""
import sys, json, pathlib, datetime
W = pathlib.Path(sys.argv[1]); TR = W / "_trace"; ENG = W / "data"
C = json.load(open(TR / "check.json")); T = json.load(open(ENG / "token.json")); plan = json.load(open(TR / "plan.json"))
cnt = lambda c: sum(len(g["tokens"]) for g in T[c]["groups"])
def grp(c):
    gs = T[c]["groups"]
    if not gs: return "源规范没有"
    pal = [g for g in gs if g.get("kind") == "palette"]
    if pal and len(gs) > 8:   # 基础色阶分组多时合并成一项，语义色逐组列出
        rest = [g for g in gs if g.get("kind") != "palette"]
        return f'基础色阶 {len(pal)} 组 {sum(len(g["tokens"]) for g in pal)} 个；语义色 {sum(len(g["tokens"]) for g in rest)} 个：' + "、".join(f'{g["label"]} {len(g["tokens"])}' for g in rest)
    return "、".join(f'{g["label"]} {len(g["tokens"])}' for g in gs)
specs = [(p, json.load(open(p))) for p in sorted(ENG.rglob("spec.json"))]
comps = [s for p, s in specs if "/components/" in str(p)]; pats = [s for p, s in specs if "/patterns/" in str(p)]
nopv = lambda L: [s["title"] + " " + s["name"] for s in L if not (s.get("preview") or {}).get("file")]
def kinds(L, order=()):
    gs = [g for g in order if any(s.get("group") == g for s in L)]
    for s in L:
        if s.get("group") and s["group"] not in gs: gs.append(s["group"])
    return f"{len(gs)} 个分类（{'、'.join(gs)}）" if gs else "源规范没有给分类"
man = {"name": plan["name"], "source": json.load(open(TR / "inventory.json"))["source"], "converted": datetime.date.today().isoformat(),
       "tokenSource": plan.get("note", ""), "groupOrder": plan.get("componentGroups", []), "themes": ["light"],
       "sections": {"概览": "有", "颜色": "有" if cnt("color") else "源规范没有", "字体": "有", "间距": "有" if cnt("spacing") else "源规范没有",
                    "圆角": "有" if cnt("radius") else "源规范没有", "阴影": "有" if cnt("shadow") else "源规范没有",
                    "组件": "有" if comps else "源规范没有", "Pattern": "有" if pats else "源规范没有"},
       "unclear": plan.get("sourceIssues", []), "notDone": plan.get("notDone", [])}
json.dump(man, open(TR / "manifest.json", "w"), ensure_ascii=False, indent=1)
howf = lambda v: "、".join(dict.fromkeys(x.split(" · ")[0] for x in v)) if isinstance(v, list) else v   # 报告只写扫的哪个文件，正则在 plan 里
tc, gr, rf, vc, st = C["Token覆盖"], C["分组有据"], C["引用可解析"], C["值一致"], C["结构完整"]
r = C.get("预览渲染", {"total": 0, "blank": [], "overflowX": [], "overflowY": []}); rd = C.get("说明可读", {})
al = [t["name"] for g in T["shadow"]["groups"] for t in g["tokens"] if t.get("ref")]
L = [f"# {plan['name']} · 转化报告", "", f"源规范：`{man['source']}`　转化日期：{man['converted']}", "",
 "## 结果", "", "| 项目 | 数量 |", "|---|---|",
 f"| 颜色 | {cnt('color')}（{grp('color')}）|",
 f"| 字体 | 字体家族 {len(T['typography']['families'])} 个；{grp('typography')} |",
 f"| 间距 | {cnt('spacing')}（{grp('spacing')}）|", f"| 圆角 | {cnt('radius')}（{grp('radius')}）|",
 f"| 阴影 | {cnt('shadow')}" + (f"（其中 {len(al)} 个是别名：{' / '.join(al)}）|" if al else " |"),
 f"| other（网站不展示）| {cnt('other')}" + (f"（{grp('other')}）|" if cnt("other") else " |"),
 f"| 组件 | {len(comps)}，{kinds(comps, plan.get('componentGroups') or [])}" + (f"；没有预览：{'、'.join(nopv(comps))}" if nopv(comps) else "") + " |",
 f"| Pattern | {len(pats)}" + (f"，{kinds(pats, plan.get('patternGroups') or [])}" if pats else "（源规范没有页面模式）") + (f"；没有预览：{'、'.join(nopv(pats))}" if nopv(pats) else "") + " |", "",
 "## 校验", "", "| 检查 | 结果 |", "|---|---|",
 f"| 出处真实 | {C['出处真实']['total']} 条出处，{C['出处真实']['fail']} 条在源文件对应行找不到原文 |",
 f"| Token 覆盖 | 独立扫描 {howf(tc['清单来源']) or '（未声明）'}，共 {tc['源Token名']} 个名称，收录 {tc['已收录']} 个，遗漏 {len(tc['遗漏'])}，重复收录 {len(tc['重复收录'])} |",
 f"| 分组有据 | 不在源文档中的分组 {len(gr['不在源文档中的分组'])} 个 |",
 f"| 引用可解析 | 引用断链 {len(rf['token.ref 断链'])}；spec.json 引用找不到的 Token {rf['spec 断链条目数']}；预览引用未定义 Token {len(rf['预览引用了未定义的 Token'])} |",
 f"| 值一致 | 与出处行逐个对照，不一致 {len(vc['不一致'])} 个" + (f"；没有取值、未核对 {len(vc['没有取值、未核对'])} 个" if vc.get("没有取值、未核对") else "") + " |",
 f"| 结构完整 | 按 {howf(st['清单来源'])}，源规范列出 {st['组件索引条目']} 个（按英文名去重），转化组件 {len(comps)} 个" + (f"、Pattern {len(pats)} 个" if pats else "") + f"，未转化 {len(st['索引里有、未转化'])} |",
 f"| 说明可读 | 夹带开发核对信息 {len(rd.get('说明夹带开发信息', {})) + len(rd.get('预览夹带开发信息', {}))} 处 |",
 f"| 预览渲染 | {r['total']} 个预览，空白 {len(r['blank'])}，横向溢出 {len(r['overflowX'])}，竖向溢出 {len(r.get('overflowY', []))} |", "",
 "## 源规范本身的问题（不做修正，原样记录）", ""] + [f"- **{u['what']}**：{u['why']}" for u in man["unclear"]] + \
 [f"- **源包引用了未定义的变量 `--{n}`**：{why}" for n, why in rf.get("源包自己未定义的变量", {}).items()]
if tc["清单排除"] or tc["源中不存在"]:
    L += ["", "## Token 清单的说明", ""] + [f"- {'、'.join(f'`{n}`' for n in ns)} 不算 Token：{why}" for why, ns in {w: [n for n, x in tc["清单排除"].items() if x == w] for w in dict.fromkeys(tc["清单排除"].values())}.items()]
    if tc["源中不存在"]: L += [f"- token.json 里有、源扫描清单里没有的名称（多为样式引用的变量或源文档另行定义的 Token，请人看一眼）：{'、'.join(f'`{n}`' for n in tc['源中不存在'][:40])}{' 等' if len(tc['源中不存在']) > 40 else ''}"]
if st["源文档缺少的小节"]:
    L += ["", "## 组件文档缺少的小节（如实留空）", ""] + [f"- {k}：{'、'.join(v)}" for k, v in st["源文档缺少的小节"].items()]
L += ["", "## 本次没做", ""] + [f"- {x}" for x in man["notDone"]] + ["", "## 说明", ""] + [("  - " + x[5:]) if x.startswith("推定 · ") else f"- {x}" for x in plan.get("notes", [])]
(W / "转化报告.md").write_text("\n".join(L) + "\n")
print("\n".join(L[:32]))
