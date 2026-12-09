"""阶段2（列表配方）：Token 不在表格、也没有 CSS，而是写在 md 的小节里时使用（试跑案例：ICT）。支持两种写法，按小节自动识别：
  - JSON 代码块：  "primary": "#0067D1",
  - 列表：        - `inline`: `0.5rem`　/　- `text-sm`: 12px / 1.6　/　- `shadow-card`: 同 `shadow-sm`
名称和值都取自源行，分组 = 源章节（plan.tokenLists 里列出的小节标题），每条带出处行号。
- rem 值按 plan.remBase 指向的源文档原句（如「默认 `1rem = 16px`」）换算成 px 放 value，原写法放 raw；没有 remBase 时不换算。
- 字号写成「12px / 1.6」时 1.6 是行高倍数，行高 = 字号 × 倍数；写成「12px / 20px」时直接取；原写法放 raw。
- 「同 `x`」记为 ref，值取被引用的那条。
- 用途说明（desc）只取「- `名称`：用于…」（全角冒号）这种逐条写给某个 Token 的句子；plan.typeUses 可再点名字号的用途句。
- 一个小节里混有颜色和尺寸时（如 Outline），用 nonColorTo 把尺寸拆进 other。
产出 data/token.json、data/token.css（由 token.json 生成，仅供预览渲染）、_trace/sources.tokens.json、_trace/defined.tokens.json。
用法：python3 -I s2_tokens_list.py <工作目录> <plan.json>"""
import sys, json, re, pathlib
work = pathlib.Path(sys.argv[1]); plan = json.load(open(sys.argv[2], encoding="utf-8"))
inv = json.load(open(work / "_trace/inventory.json")); ROOT = work / inv["root"]
OUT = work / "data"; OUT.mkdir(exist_ok=True)
F = plan["tokenMd"]; LINES = (ROOT / F).read_text().splitlines(); TL = plan["tokenLists"]
SRCS = {}
def cite(line, f=F):
    sid = f"t{len(SRCS) + 1}"
    src = LINES if f == F else (ROOT / f).read_text().splitlines()
    SRCS[sid] = {"file": f, "line": line, "quote": src[line - 1].strip()}
    return [sid]

HEAD = {}
for i, l in enumerate(LINES, 1):
    m = re.match(r"^#{2,4}\s+(.*)", l)
    if m: HEAD.setdefault(m.group(1).strip(), i)
def section(h):
    if h not in HEAD: raise SystemExit(f"{F} 里没有标题「{h}」，检查 plan.tokenLists")
    a = HEAD[h]; lv = len(re.match(r"^#+", LINES[a - 1]).group(0))
    b = next((i for i in range(a + 1, len(LINES) + 1) if re.match(rf"^#{{1,{lv}}}\s", LINES[i - 1])), len(LINES) + 1)
    return range(a + 1, b)

RB = plan.get("remBase"); REM = 16.0
if RB:
    rb_lines = (ROOT / RB["file"]).read_text().splitlines()
    rb_line = next(i for i, l in enumerate(rb_lines, 1) if RB["quote"] in l)
    REM = float(re.search(r"1rem\s*=\s*(\d+)px", rb_lines[rb_line - 1]).group(1))
def px(v):
    m = re.fullmatch(r"([\d.]+)rem", v)
    return (f"{float(m.group(1)) * REM:g}px", v) if (m and RB) else (v, None)

JSONL = re.compile(r'^\s*"([\w-]+)"\s*:\s*"([^"]+)"\s*,?\s*$')
ITEM = re.compile(r"^-\s+`([\w-]+)`\s*:\s*(.+?)\s*$")
USE = re.compile(r"^-\s+`([\w-]+)`\s*：\s*(.+?)\s*$")
def items(h):
    out, use, js = [], {}, []
    for i in section(h):
        l = LINES[i - 1]; m = JSONL.match(l)
        if m: js.append((m.group(1), m.group(2), i)); continue
        l = l.strip(); m = ITEM.match(l)
        if m: out.append((m.group(1), m.group(2).strip(), i)); continue
        m = USE.match(l)
        if m: use[m.group(1)] = (m.group(2).rstrip("。"), i)
    return out, use, js
def tok(name, raw, line, use):
    same = re.fullmatch(r"同\s*`([\w-]+)`", raw)
    t = {"name": name, "token": name, "value": None, "ref": same.group(1) if same else None, "desc": "", "src": cite(line)}
    if not same:
        v = raw.strip("`"); val, r = px(v); t["value"] = val
        if r: t["raw"] = r
    if name in use: t["desc"] = use[name][0]; t["src"] += cite(use[name][1])
    return t
def group(spec, **kw):
    h = spec["heading"]; its, use, js = items(h)
    if js and not its:   # JSON 代码块：逐行读，键 = Token 名，值原样
        toks = [{"name": n, "token": n, "value": v, "ref": None, "desc": "", "src": cite(i)} for n, v, i in js]
        g = {"id": spec["id"], "label": spec["label"]}
        if "kind" in kw: g["kind"] = kw["kind"]
        g.update({"heading": h, "src": cite(HEAD[h]), "tokens": toks})
        g.update({k: v for k, v in kw.items() if k != "kind"})
        return g
    g = {"id": spec["id"], "label": spec["label"], "heading": h, **kw, "src": cite(HEAD[h]), "tokens": [tok(n, v, i, use) for n, v, i in its]}
    by = {t["name"]: t for t in g["tokens"]}
    for t in g["tokens"]:
        if t["ref"]: t["value"] = by[t["ref"]]["value"]
    return g
is_color = lambda v: bool(re.fullmatch(r"#[0-9A-Fa-f]{3,8}|rgba?\(.+\)|hsla?\(.+\)", v or ""))

T = {"format": "octo-tokens/1", "name": plan["name"], "themes": ["light"], "remBase": int(REM),
     "source": {"kind": "markdown", "files": [F], "valueColumn": None}}
colors, other = [], []
for spec in TL.get("color", []):
    g = group(spec, kind="semantic")
    if spec.get("nonColorTo"):
        nc = spec["nonColorTo"]; w = {**g, "id": nc["id"], "label": nc["label"], "tokens": [t for t in g["tokens"] if not is_color(t["value"])]}
        w.pop("kind"); g = {**g, "tokens": [t for t in g["tokens"] if is_color(t["value"])]}; other.append(w)
    colors.append(g)
T["color"] = {"title": "颜色", "groups": colors}
for cat, title in (("spacing", "间距"), ("radius", "圆角"), ("shadow", "阴影")):
    T[cat] = {"title": title, "groups": [group(s, tab=s.get("tab")) for s in TL.get(cat, [])]}

rows_all, tgroups = [], []
for spec in TL.get("typography", []):
    fs, _, _ = items(spec["heading"]); rows = []
    for n, v, i in fs:
        m = re.fullmatch(r"([\d.]+)px\s*/\s*([\d.]+)(px)?", v)
        if not m: raise SystemExit(f"字号写法认不出：{n}: {v}")
        size = float(m.group(1)); lh = float(m.group(2)) if m.group(3) else size * float(m.group(2))
        rows.append({"name": n, "token": n, "category": None, "fontSize": f"{size:g}px", "lineHeight": f"{round(lh, 2):g}px", "fontWeight": None,
                     "raw": v, "refs": {"fontSize": n, "lineHeight": None, "fontWeight": None}, "desc": "", "src": cite(i)})
    tgroups.append((spec, rows)); rows_all += rows
for k, (n, q) in enumerate(plan.get("typeUses", [])):
    i = next(i for i, l in enumerate(LINES, 1) if q in l)
    r = next(r for r in rows_all if r["name"] == n)
    r["desc"] = (r["desc"] + "；" if r["desc"] else "") + plan["typeUseLabels"][k]; r["src"] += cite(i)
fams = []
for fam in ([plan["fontFamily"]] if plan.get("fontFamily") else []):
    fi = next(i for i, l in enumerate(LINES, 1) if fam["quote"] in l)
    fams.append({"name": fam["name"], "token": fam.get("token"), "stack": fam["stack"], "names": [fam["name"]], "raw": fam["name"], "desc": fam.get("desc", ""), "ref": None, "src": cite(fi)})
ty = {"title": "字体", "families": fams,
      "groups": [{"id": s["id"], "kind": "styles", "label": s["label"], "tab": s.get("tab"), "heading": s["heading"], "src": cite(HEAD[s["heading"]]), "tokens": rows} for s, rows in tgroups]}
T["typography"] = ty
T["other"] = {"groups": other + [group(s) for s in TL.get("other", [])]}
json.dump(T, open(OUT / "token.json", "w"), ensure_ascii=False, indent=1)

css = ["/* 由 token.json 生成，仅供组件预览渲染；Token 定义以 token.json / 源规范为准 */", ":root{"]
for c in ("color", "spacing", "radius", "shadow", "other"):
    css += [f"  --{t['token']}: {t['value']};" for g in T[c]["groups"] for t in g["tokens"]]
css += [f"  --{f['token']}: {f['stack']};" for f in fams if f["token"]]
css += [f"  --{r['token']}: {r['fontSize']};" for r in rows_all]
(OUT / "token.css").write_text("\n".join(css + ["}", ""]))
DEF = {t["token"] for c in ("color", "spacing", "radius", "shadow", "other") for g in T[c]["groups"] for t in g["tokens"]} | {r["token"] for r in rows_all} | {f["token"] for f in fams if f["token"]}
json.dump(SRCS, open(work / "_trace/sources.tokens.json", "w"), ensure_ascii=False, indent=0)
json.dump(sorted(DEF), open(work / "_trace/defined.tokens.json", "w"), ensure_ascii=False)
cnt = lambda c: sum(len(g["tokens"]) for g in T[c]["groups"])
print({c: cnt(c) for c in ("color", "typography", "spacing", "radius", "shadow", "other")}, "families", len(fams), "rem", REM)
