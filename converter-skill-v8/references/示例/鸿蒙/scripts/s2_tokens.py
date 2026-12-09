"""阶段2：提取 Token → data/token.json、token.css；出处写入 _trace/sources.json。
分组 = 源规范章节；值由脚本从源 CSS 解析；5 大类放不下的进 other。
用法：python3 -I s2_tokens.py <工作目录> <plan.json>"""
import sys, json, re, pathlib
work = pathlib.Path(sys.argv[1]); plan = json.load(open(sys.argv[2]))
inv = json.load(open(work / "_trace/inventory.json")); ROOT = work / inv["root"]
OUT = work / "data"; OUT.mkdir(exist_ok=True)
SRCS = {}
def cite(file, line):
    sid = f"t{len(SRCS) + 1}"
    SRCS[sid] = {"file": file, "line": line, "quote": (ROOT / file).read_text().splitlines()[line - 1].strip()}
    return [sid]

# ---- 源 CSS：所有变量定义（含所在文件、行号）----
VARS, ORIGIN = {}, {}
for f in plan["tokenCss"]:
    for i, l in enumerate((ROOT / f).read_text().splitlines(), 1):
        m = re.match(r"\s*(--[\w-]+)\s*:\s*([^;]+);", l)
        if m: VARS[m.group(1)] = m.group(2).strip(); ORIGIN[m.group(1)] = (f, i)
def resolve(n, d=0):
    v = VARS.get(n)
    if v is None or d > 12: return None
    m = re.fullmatch(r"var\((--[\w-]+)\)", v)
    return resolve(m.group(1), d + 1) if m else v
COLORISH = re.compile(r"^(#|rgb|hsl|transparent)")
(OUT / "token.css").write_text("\n".join(f"/* {f} */\n" + (ROOT / f).read_text() for f in plan["tokenCss"]))

# ---- 源文档章节 ----
def sections(f):
    out, cur = [], None
    for i, l in enumerate((ROOT / f).read_text().splitlines(), 1):
        m = re.match(r"^(#{2,3})\s+(.*)", l)
        if m: cur = {"heading": m.group(2).strip(), "line": i, "lines": []}; out.append(cur)
        elif cur: cur["lines"].append((i, l))
    return out
def tokens_in(sec, f):
    toks, seen, cols = [], {}, None
    for i, l in sec["lines"]:
        if l.startswith("|") and "Token" in l and "`" not in l:
            cols = [c.strip() for c in l.strip().strip("|").split("|")]; continue
        m = re.match(r"^\|\s*`(--[\w-]+)`\s*\|(.*)\|\s*$", l)
        if m and cols:
            c = dict(zip(cols, [m.group(1)] + [x.strip().strip("`") for x in m.group(2).split("|")]))
            t = {"token": m.group(1), "ref": c.get("Reference") or None, "desc": c.get("Usage") or c.get("Typical use") or "", "src": cite(f, i)}
            seen[t["token"]] = t; toks.append(t); continue
        m = re.match(r"^\s*(--[\w-]+)\s*:\s*([^;]+);", l)
        if m and m.group(1) not in seen:
            r = re.fullmatch(r"var\((--[\w-]+)\)", m.group(2).strip())
            t = {"token": m.group(1), "ref": r.group(1) if r else None, "desc": "", "src": cite(f, i)}
            seen[t["token"]] = t; toks.append(t)
    for t in toks: t["name"] = t["token"][2:]; t["value"] = resolve(t["token"])
    return [{k: t[k] for k in ("name", "token", "value", "ref", "desc", "src")} for t in toks]
ZH = plan["labelsZh"]
def tab_of(h, word):
    w = [x for x in h.split() if x not in ("Tokens", "Scale", word)]
    if len(w) > 1 and w[0] == "Semantic": w = w[1:]
    en = " ".join(w) or h
    return ZH.get(en, en)
slug = lambda h: re.sub(r"[^a-z0-9]+", "-", h.lower()).strip("-")
F = plan["foundations"]
T = {"format": "octo-tokens/1", "name": plan["name"], "themes": ["light"], "remBase": 16}
used = set()

# 颜色：基础色阶按源规范 Core families；语义色按 colors.md 章节；非颜色值移入 other
C = {"title": "颜色", "groups": []}
fam_line = next(i for i, l in enumerate((ROOT / F["color"]).read_text().splitlines(), 1) if "Core families" in l)
pal = {f: [] for f, _ in plan["colorFamilies"]}
nonc = []
sem = []
for s in sections(F["color"]):
    if s["heading"] not in plan["colorSections"]: continue
    keep = []
    for t in tokens_in(s, F["color"]):
        used.add(t["token"])
        (keep if t["value"] and COLORISH.match(t["value"]) else nonc).append(t)
    if keep: sem.append({"id": slug(s["heading"]), "label": f'{ZH.get(s["heading"], s["heading"])} {s["heading"]}', "kind": "semantic", "heading": s["heading"], "tokens": keep, "src": cite(F["color"], s["line"])})
rest = []
for k in VARS:
    if not k.startswith("--color-") or k in used: continue
    v = resolve(k)
    if not (v and COLORISH.match(v)): continue
    t = {"name": k[2:], "token": k, "value": v, "ref": None, "desc": "", "src": cite(*ORIGIN[k])}
    fam = next((f for f, p in plan["colorFamilies"] if k.startswith(p)), None)
    (pal[fam] if fam else rest).append(t); used.add(k)
C["groups"] = [{"id": slug(f), "label": f"{ZH.get(f, f)} {f}", "kind": "palette", "heading": "Core families", "tokens": v, "src": cite(F["color"], fam_line)} for f, v in pal.items() if v] + sem
if rest: C["groups"].append({"id": "other", "label": "其他", "kind": "semantic", "heading": None, "tokens": rest})
T["color"] = C

# 间距 / 圆角：页签 = 源章节
for cat, word, title in (("spacing", "Spacing", "间距"), ("radius", "Radius", "圆角")):
    gs = []
    for s in sections(F[cat]):
        toks = tokens_in(s, F[cat])
        if toks:
            used.update(t["token"] for t in toks)
            gs.append({"id": slug(s["heading"]), "label": tab_of(s["heading"], word), "tab": tab_of(s["heading"], word), "heading": s["heading"], "tokens": toks, "src": cite(F[cat], s["line"])})
    T[cat] = {"title": title, "groups": gs}

# 字体
ty = {"title": "字体", "families": [], "groups": []}
for s in sections(F["typography"]):
    h = s["heading"]
    if h == "Font Family Tokens":
        for t in tokens_in(s, F["typography"]):
            used.add(t["token"])
            ty["families"].append({"name": t["name"], "token": t["token"], "stack": t["value"], "ref": t["ref"], "src": t["src"]})
    elif h == "Semantic Type Styles":
        rows = []
        for i, l in s["lines"]:
            m = re.match(r"^\|\s*`([\w-]+)`\s*\|(.*)\|\s*$", l)
            if not m: continue
            c = [x.strip() for x in m.group(2).split("|")]; n = m.group(1)
            refs = {"fontSize": f"--type-{n}-size", "lineHeight": f"--type-{n}-leading", "fontWeight": f"--type-{n}-weight"}
            used.update(refs.values())
            rows.append({"name": n, "token": n, "category": c[3], "fontFamily": "--font-sans", "fontSize": resolve(refs["fontSize"]),
                         "lineHeight": resolve(refs["lineHeight"]), "fontWeight": resolve(refs["fontWeight"]), "letterSpacing": resolve("--letter-spacing-normal"),
                         "refs": refs, "desc": c[4], "src": cite(F["typography"], i)})
        ty["groups"].append({"id": slug(h), "label": "样式", "tab": "样式", "heading": h, "tokens": rows, "src": cite(F["typography"], s["line"])})
    else:
        toks = tokens_in(s, F["typography"])
        if toks:
            used.update(t["token"] for t in toks)
            ty["groups"].append({"id": slug(h), "label": tab_of(h, "Type"), "tab": tab_of(h, "Type"), "heading": h, "tokens": toks, "src": cite(F["typography"], s["line"])})
T["typography"] = ty

# 阴影：用途取 Projection Usage Policy 原文
sh = sections(F["shadow"])
pol = [(i, l) for s in sh if s["heading"] == "Projection Usage Policy" for i, l in s["lines"]]
stoks = tokens_in(sh[0], F["shadow"]); used.update(t["token"] for t in stoks)
for t in stoks:
    hits = [(i, m.group(1)) for i, l in pol for m in [re.match(r"^([A-Za-z][\w -]+):\s*" + re.escape(t["name"]) + r"\s*$", l)] if m]
    if hits: t["desc"] = "、".join(x for _, x in hits); t["src"] += cite(F["shadow"], hits[0][0])
    for i, l in pol:
        m = re.search(re.escape(t["name"]) + r"\s*(保留为[^。]*)", l)
        if m: t["desc"] = m.group(1); t["src"] += cite(F["shadow"], i)
T["shadow"] = {"title": "阴影", "groups": [{"id": "shadows", "label": "阴影", "tab": None, "heading": sh[0]["heading"], "tokens": stoks}]}

# other：5 大类放不下的，按源 CSS 文件分组（网站不展示）
oth = {}
for k in VARS:
    if k in used: continue
    f, i = ORIGIN[k]; gid = re.sub(r"^tokens\.|\.css$", "", pathlib.Path(f).name)
    oth.setdefault(gid, []).append({"name": k[2:], "token": k, "value": resolve(k), "ref": (re.fullmatch(r"var\((--[\w-]+)\)", VARS[k]) or [None, None])[1], "desc": "", "src": cite(f, i)})
for t in nonc: oth.setdefault("colors-non-color", []).append(t)
T["other"] = {"groups": [{"id": k, "label": k, "tokens": v} for k, v in oth.items()]}
json.dump(T, open(OUT / "token.json", "w"), ensure_ascii=False, indent=1)
json.dump(SRCS, open(work / "_trace/sources.tokens.json", "w"), ensure_ascii=False, indent=0)
cnt = lambda c: sum(len(g["tokens"]) for g in T[c]["groups"])
print({c: cnt(c) for c in ("color", "typography", "spacing", "radius", "shadow", "other")}, "源CSS变量", len(VARS))
