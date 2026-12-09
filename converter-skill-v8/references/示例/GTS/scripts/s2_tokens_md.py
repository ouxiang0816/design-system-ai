"""阶段2（Markdown 版）：源规范只有 md 表格、没有 CSS 时使用。
Token 名和值都取自 plan["tokenMd"] 的表格单元格（颜色取浅色列），分组 = 源章节。
产出 data/token.json、token.css（由 token.json 生成，仅供预览渲染）；出处写入 _trace/sources.tokens.json。
用法：python3 -I s2_tokens_md.py <工作目录> <plan.json>"""
import sys, json, re, pathlib
work = pathlib.Path(sys.argv[1]); plan = json.load(open(sys.argv[2]))
inv = json.load(open(work / "_trace/inventory.json")); ROOT = work / inv["root"]
OUT = work / "data"; OUT.mkdir(exist_ok=True)
F = plan["tokenMd"]; LINES = (ROOT / F).read_text().splitlines()
SRCS = {}
def cite(line):
    sid = f"t{len(SRCS) + 1}"
    SRCS[sid] = {"file": F, "line": line, "quote": LINES[line - 1].strip()}
    return [sid]

# ---- 解析：标题树 + 表格 ----
HEAD, TABLES, stack = {}, [], []
i = 0
while i < len(LINES):
    l = LINES[i]; m = re.match(r"^(#{2,5})\s+(.*)", l)
    if m:
        lv = len(m.group(1)); stack = [s for s in stack if s[0] < lv] + [(lv, m.group(2).strip(), i + 1)]
        HEAD.setdefault(m.group(2).strip(), i + 1)
    if l.startswith("|") and i + 1 < len(LINES) and re.match(r"^\|\s*:?-{3}", LINES[i + 1]):
        split = lambda s: [c.strip().replace("\\|", "|") for c in s.replace("\\|", "\x00").strip().strip("|").split("|")]
        cols = [c.replace("\x00", "|") for c in split(l)]; rows = []
        j = i + 2
        while j < len(LINES) and LINES[j].startswith("|"):
            rows.append((j + 1, [c.replace("\x00", "|") for c in split(LINES[j])])); j += 1
        TABLES.append({"path": [s[1] for s in stack], "heading": stack[-1][1] if stack else None, "line": i + 1, "cols": cols, "rows": rows}); i = j; continue
    i += 1
def tables(heading, subtree=False):
    return [t for t in TABLES if (heading in t["path"] if subtree else t["heading"] == heading)]
bt = lambda s: re.findall(r"`([^`]+)`", s)
plain = lambda s: s.replace("`", "").strip()
def row(cols, cells): return dict(zip(cols, cells))
def color(v):
    v = plain(v); m = re.fullmatch(r"(#[0-9A-Fa-f]{6})\s*/\s*([\d.]+)%", v)
    if m:
        h = m.group(1); r, g, b = (int(h[k:k + 2], 16) for k in (1, 3, 5))
        return f"rgba({r}, {g}, {b}, {float(m.group(2)) / 100:g})", v
    return v, None
def px(v, unit="px"):
    v = plain(v); return f"{v}{unit}" if re.fullmatch(r"-?[\d.]+", v) else v
def tok(name, value, line, desc="", raw=None, **kw):
    t = {"name": name, "token": name, "value": value, "ref": kw.pop("ref", None), "desc": desc, "src": cite(line)}
    if raw is not None: t["raw"] = raw
    t.update({k: v for k, v in kw.items() if v is not None}); return t
label_of = lambda h: re.sub(r"^\d+(\.\d+)*\s+", "", h)
T = {"format": "octo-tokens/1", "name": plan["name"], "themes": ["light"], "remBase": 16, "source": {"kind": "markdown", "file": F, "valueColumn": "浅色列"}}
DEF = set()   # 已收录的源 Token 名

# ---- 颜色 ----
pc = plan["color"]["palette"]; pt = tables(pc["heading"])[0]
fams = {f: [] for f, _ in pc["families"]}
for ln, cells in pt["rows"]:
    c = row(pt["cols"], cells); n = plain(c[pc["nameCol"]]); v, raw = color(c[pc["valueCol"]])
    fam = next((f for f, _ in pc["families"] if n.startswith(f + "-")), None)
    fams[fam].append(tok(n, v, ln, raw=raw)); DEF.add(n)
groups = [{"id": f, "label": f"{zh} {f}", "kind": "palette", "heading": pc["heading"], "tokens": fams[f], "src": cite(HEAD[pc["heading"]])} for f, zh in pc["families"] if fams[f]]
for s in plan["color"]["semantic"]:
    ts = tables(s["heading"], s.get("subtree"))
    if "table" in s: ts = [ts[s["table"]]]
    toks = []
    for t in ts:
        for ln, cells in t["rows"]:
            c = row(t["cols"], cells); n = plain(cells[0]); v, raw = color(c[s["valueCol"]])
            dark = color(c[s["darkCol"]])[0] if s.get("darkCol") else None
            sub = t["heading"] if t["heading"] != s["heading"] else None
            toks.append(tok(n, v, ln, plain(c.get(s.get("descCol"), "")), raw, dark=dark, subgroup=sub)); DEF.add(n)
    lab = s.get("label") or label_of(s["heading"])
    groups.append({"id": re.sub(r"\s+", "-", lab), "label": lab, "kind": "semantic", "heading": s["heading"], "variantOf": s.get("variantOf"), "tokens": toks, "src": cite(HEAD[s["heading"]])})
T["color"] = {"title": "颜色", "groups": [{k: v for k, v in g.items() if v is not None} for g in groups]}

# ---- 间距 / 圆角 ----
for cat, title in (("spacing", "间距"), ("radius", "圆角")):
    gs = []
    for s in plan[cat]:
        t = tables(s["heading"])[0]; toks = []
        for ln, cells in t["rows"]:
            c = row(t["cols"], cells)
            if s.get("usage"):
                ref = plain(c[s["refCol"]])
                toks.append(tok(plain(c[s["nameCol"]]), px(c[s["valueCol"]]), ln, ref=ref, kind="usage") | {"token": None})
            else:
                n = plain(cells[0]); DEF.add(n)
                alt = {"label": s["alt"][1], "value": px(c[s["alt"][0]])} if s.get("alt") else None
                toks.append(tok(n, px(c[s["valueCol"]]), ln, plain(c.get(s.get("descCol"), "")), alt=alt))
        gs.append({"id": re.sub(r"\s+", "-", s["tab"]), "label": s["tab"], "tab": s["tab"], "heading": s["heading"], "tokens": toks, "src": cite(HEAD[s["heading"]])})
    T[cat] = {"title": title, "groups": gs}

# ---- 字体 ----
ty = {"title": "字体", "families": [], "groups": []}
fc = plan["typography"]["families"]; t = tables(fc["heading"])[0]
for ln, cells in t["rows"]:
    c = row(t["cols"], cells); n = plain(cells[0]); raw = plain(c[fc["valueCol"]])
    names = [re.sub(r"（[^）]*）", "", x).strip() for x in raw.split("、")]
    ty["families"].append({"name": n, "token": n, "stack": ", ".join(f'"{x}"' if " " in x else x for x in names), "names": names, "raw": raw,
                           "desc": plain(c[fc["descCol"]]), "ref": None, "src": cite(ln)}); DEF.add(n)
sc = plan["typography"]["styles"]; t = tables(sc["heading"])[0]; rows = []
for ln, cells in t["rows"]:
    c = row(t["cols"], cells); n = plain(cells[0]); lh = plain(c[sc["lhTokenCol"]]); d = plain(c[sc["descCol"]])
    rows.append({"name": n, "token": n, "category": "", "fontSize": px(c[sc["sizeCol"]]), "lineHeight": px(c[sc["lhCol"]]), "fontWeight": None,
                 "refs": {"fontSize": n, "lineHeight": lh}, "desc": "" if d in ("—", "-") else d, "src": cite(ln)}); DEF |= {n, lh}
ty["groups"].append({"id": "styles", "kind": "styles", "label": sc["tab"], "tab": sc["tab"], "heading": sc["heading"], "tokens": rows, "src": cite(HEAD[sc["heading"]])})
wc = plan["typography"]["weights"]; t = tables(wc["heading"])[0]
ws = [tok(plain(cells[0]), plain(row(t["cols"], cells)[wc["valueCol"]]), ln, plain(row(t["cols"], cells)[wc["descCol"]])) for ln, cells in t["rows"]]
DEF |= {w["token"] for w in ws}
ty["groups"].append({"id": "weights", "kind": "weights", "label": wc["tab"], "tab": wc["tab"], "heading": wc["heading"], "tokens": ws, "src": cite(HEAD[wc["heading"]])})
T["typography"] = ty

# ---- 阴影：值按 6.4 给出的 box-shadow 写法拼接；用途取 6.3 原文 ----
sh = plan["shadow"]; t = tables(sh["heading"])[0]; ut = tables(sh["usageHeading"])[0]
use = {plain(cells[0]): (ln, row(ut["cols"], cells)[sh["usageCol"]]) for ln, cells in ut["rows"]}
stoks = []
for ln, cells in t["rows"]:
    c = row(t["cols"], cells); n = plain(cells[0])
    a = lambda k: f'{float(plain(c[sh[k]]).rstrip("%")) / 100:g}'
    geo = " ".join(px(c[sh[k]]) for k in ("x", "y", "blur", "spread"))
    x = tok(n, f"{geo} rgba({sh['rgb']}, {a('alpha')})", ln, level=plain(c[sh["levelCol"]]), dark=f"{geo} rgba({sh['rgb']}, {a('darkAlpha')})")
    if n in use: x["desc"] = plain(use[n][1]); x["src"] += cite(use[n][0])
    stoks.append(x); DEF.add(n)
T["shadow"] = {"title": "阴影", "groups": [{"id": "shadows", "label": "阴影", "tab": None, "heading": sh["heading"], "tokens": stoks, "src": cite(HEAD[sh["heading"]])}]}

# ---- other：5 大类放不下的（网站不展示）----
og = []
for s in plan["other"]:
    t = tables(s["heading"])[s.get("table", 0)]; toks = []
    for ln, cells in t["rows"]:
        c = row(t["cols"], cells); names = bt(cells[0]) or [plain(cells[0])]
        x = tok("、".join(names), plain(c[s["valueCol"]]), ln, plain(c.get(s.get("descCol"), "")),
                dark=plain(c[s["darkCol"]]) if s.get("darkCol") else None, names=names if len(names) > 1 else None, series=True if s.get("series") else None)
        toks.append(x); DEF |= set(names)
    og.append({"id": s["id"], "label": s["label"], "heading": s["heading"], "tokens": toks, "src": cite(HEAD[s["heading"]])})
T["other"] = {"groups": og}
json.dump(T, open(OUT / "token.json", "w"), ensure_ascii=False, indent=1)

# ---- token.css：由 token.json 生成，只用于预览渲染 ----
css = ["/* 由 token.json 生成（浅色列），仅供组件预览渲染；Token 定义以 token.json / 源规范为准 */", ":root{"]
ok = lambda n: n and re.fullmatch(r"-?-?[a-z0-9-]+", n)
for g in T["color"]["groups"]:
    if g.get("variantOf"): continue   # 同名的 accessible 方案不写入，避免覆盖 default
    css += [f"  --{t['token']}: {t['value']};" for t in g["tokens"] if ok(t["token"])]
for cat in ("spacing", "radius"):
    css += [f"  --{t['token']}: {t['value']};" for g in T[cat]["groups"] for t in g["tokens"] if ok(t["token"])]
css += [f"  --{f['token']}: {f['stack']};" for f in ty["families"]]
for r in rows: css += [f"  --{r['refs']['fontSize']}: {r['fontSize']};", f"  --{r['refs']['lineHeight']}: {r['lineHeight']};"]
css += [f"  --{w['token']}: {w['value']};" for w in ws] + [f"  --{x['token']}: {x['value']};" for x in stoks]
css += [f"  --{x['token']}: {x['value']};" for g in og if g["id"].startswith("border") for x in g["tokens"] if ok(x["token"])]
(OUT / "token.css").write_text("\n".join(css + ["}", ""]))
json.dump(SRCS, open(work / "_trace/sources.tokens.json", "w"), ensure_ascii=False, indent=0)
json.dump(sorted(DEF), open(work / "_trace/defined.tokens.json", "w"), ensure_ascii=False)
cnt = lambda c: sum(len(g["tokens"]) for g in T[c]["groups"])
print({c: cnt(c) for c in ("color", "typography", "spacing", "radius", "shadow", "other")}, "families", len(ty["families"]), "源Token名", len(DEF))
