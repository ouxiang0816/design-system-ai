"""阶段2（能源规范专用）：Token 在 src/styles/tokens.css（按「======== 章节（N 条）========」注释分节），
中文名称在 src/styles/tokens.manifest.ts（label / section）。值逐字取自 CSS；分组 = CSS 里的章节。
产出 data/token.json、data/token.css（源 CSS 原样）；出处写入 _trace/sources.tokens.json；已定义名写入 _trace/defined.tokens.json。
用法：python3 -I s2_tokens_energy.py <工作目录> <plan.json>"""
import sys, json, re, pathlib
work = pathlib.Path(sys.argv[1]); plan = json.load(open(sys.argv[2]))
inv = json.load(open(work / "_trace/inventory.json")); ROOT = work / inv["root"]
OUT = work / "data"; OUT.mkdir(exist_ok=True)
CSSF, MANF = plan["tokenCss"], plan["tokenManifest"]
CSSL = (ROOT / CSSF).read_text().splitlines(); MANL = (ROOT / MANF).read_text().splitlines()
SRCS = {}
def cite(f, line):
    sid = f"t{len(SRCS) + 1}"
    SRCS[sid] = {"file": f, "line": line, "quote": (CSSL if f == CSSF else MANL)[line - 1].strip()}
    return [sid]

# ---- 源 CSS：章节、变量、字体样式注释 ----
SEC, VARS, order, note = {}, {}, [], None
cur = None
for i, l in enumerate(CSSL, 1):
    m = re.match(r"\s*/\*\s*=+\s*(\S+?)（(\d+) 条）\s*=+\s*\*/", l)
    if m: cur = m.group(1); SEC[cur] = {"line": i, "count": int(m.group(2)), "vars": []}; continue
    m = re.match(r"\s*/\*\s*(@[\w-]+)\s*·\s*([^·]*?)\s*·", l)
    if m: note = (m.group(1), i); continue
    m = re.match(r"\s*(--[\w-]+)\s*:\s*([^;]+);", l)
    if m and cur:
        VARS[m.group(1)] = {"value": m.group(2).strip(), "line": i, "section": cur, "note": note}; SEC[cur]["vars"].append(m.group(1))
# ---- manifest：中文 label ----
LABEL = {}
for i, l in enumerate(MANL, 1):
    m = re.match(r'\s*variable:\s*"(--[\w-]+)"', l)
    if m: v = m.group(1)
    m = re.match(r'\s*label:\s*"([^"]*)"', l)
    if m: LABEL[v] = (m.group(1), i)

def norm(v):
    """rgba(..., 100%) 这类百分比 alpha 换成小数放 value，源写法放 raw。"""
    m = re.fullmatch(r"rgba\(([^,]+),([^,]+),([^,]+),\s*([\d.]+)%\)", v)
    if m: return f"rgba({m.group(1).strip()}, {m.group(2).strip()}, {m.group(3).strip()}, {float(m.group(4)) / 100:g})", v
    return v, None
def tok(var):
    x = VARS[var]; value, raw = norm(x["value"])
    lab, ll = LABEL.get(var, ("", None))
    t = {"name": var[2:], "token": var, "value": value}
    if raw: t["raw"] = raw
    t["ref"] = None
    desc = lab if lab and not lab.startswith("@") else ""   # label 只是 LESS 名时不算用途说明
    t["desc"] = desc; t["src"] = cite(CSSF, x["line"]) + (cite(MANF, ll) if desc else [])
    return t
def group(sec, gid, **kw):
    g = {"id": gid, "label": sec, **kw, "heading": sec, "src": cite(CSSF, SEC[sec]["line"]), "tokens": [tok(v) for v in SEC[sec]["vars"]]}
    return g

T = {"format": "octo-tokens/1", "name": plan["name"], "themes": ["light"], "remBase": 16,
     "source": {"kind": "css", "files": [CSSF, MANF]}}
P = plan["tokenSections"]
T["color"] = {"title": "颜色", "groups": [group(s, gid, kind="semantic") for s, gid in P["color"]]}
T["spacing"] = {"title": "间距", "groups": [group(s, gid, tab=s) for s, gid in P["spacing"]]}
T["radius"] = {"title": "圆角", "groups": [group(s, gid, tab=s) for s, gid in P["radius"]]}
T["shadow"] = {"title": "阴影", "groups": [group(s, gid, tab=None) for s, gid in P["shadow"]]}
# 字体：每级文字样式 5 个变量（font-family / size / weight / line-height / letter-spacing）
fs = P["typography"]; styles, stacks = [], {}
for v in SEC[fs]["vars"]:
    m = re.fullmatch(r"--(.+)-font-size", v)
    if not m: continue
    b = "--" + m.group(1); less, nl = VARS[v]["note"]
    lab, ll = LABEL.get(v, ("", None))
    styles.append({"name": less[1:], "token": less, "category": "",
                   "fontSize": VARS[b + "-font-size"]["value"], "lineHeight": VARS[b + "-line-height"]["value"],
                   "fontWeight": VARS[b + "-font-weight"]["value"], "letterSpacing": VARS[b + "-letter-spacing"]["value"],
                   "refs": {"fontSize": b + "-font-size", "lineHeight": b + "-line-height", "fontWeight": b + "-font-weight", "fontFamily": b + "-font-family", "letterSpacing": b + "-letter-spacing"},
                   "desc": "", "src": cite(CSSF, nl) + cite(CSSF, VARS[v]["line"])})
    stacks.setdefault(VARS[b + "-font-family"]["value"], VARS[b + "-font-family"]["line"])
fams = []
for stack, line in stacks.items():
    names = [x.strip().strip('"') for x in stack.split(",")]
    fams.append({"name": names[0], "token": None, "stack": stack, "names": names, "raw": stack, "desc": "", "ref": None, "src": cite(CSSF, line)})
T["typography"] = {"title": "字体", "families": fams,
                   "groups": [{"id": "styles", "kind": "styles", "label": fs, "tab": fs, "heading": fs, "src": cite(CSSF, SEC[fs]["line"]), "tokens": styles}]}
T["other"] = {"groups": [group(s, gid) for s, gid in P["other"]]}
json.dump(T, open(OUT / "token.json", "w"), ensure_ascii=False, indent=1)
(OUT / "token.css").write_text((ROOT / CSSF).read_text())
json.dump(SRCS, open(work / "_trace/sources.tokens.json", "w"), ensure_ascii=False, indent=0)
json.dump(sorted(v[2:] for v in VARS), open(work / "_trace/defined.tokens.json", "w"), ensure_ascii=False)
cnt = lambda c: sum(len(g["tokens"]) for g in T[c]["groups"])
print({c: cnt(c) for c in ("color", "typography", "spacing", "radius", "shadow", "other")}, "families", len(fams), "CSS变量", len(VARS),
      "章节", {k: (len(v["vars"]), v["count"]) for k, v in SEC.items()})
