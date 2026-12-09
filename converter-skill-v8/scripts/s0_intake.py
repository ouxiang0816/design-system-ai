"""阶段0：解压源包并盘点（不做判断）。用法：python3 -I s0_intake.py <源zip> <工作目录>"""
import sys, zipfile, json, pathlib, re
zp, work = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
src = work / "_src"; src.mkdir(parents=True, exist_ok=True)
# Mac「压缩」不给中文文件名打 UTF-8 标记，zipfile 会按 cp437 解出乱码；__MACOSX 是 Mac 的附带文件，不解
with zipfile.ZipFile(zp) as z:
    for i in z.infolist():
        n = i.filename
        if not i.flag_bits & 0x800:
            try: n = n.encode("cp437").decode("utf-8")
            except UnicodeError: pass
        if n.startswith("__MACOSX/") or n.rsplit("/", 1)[-1] == ".DS_Store": continue
        i.filename = n; z.extract(i, src)
roots = [p for p in src.iterdir() if p.is_dir()]
root = roots[0] if len(roots) == 1 else src
files = []
for p in sorted(root.rglob("*")):
    if not p.is_file() or "/." in str(p): continue
    rel = str(p.relative_to(root)); f = {"path": rel, "type": p.suffix.lstrip(".") or "none", "bytes": p.stat().st_size}
    if p.suffix == ".md":
        f["headings"] = [l.strip() for l in p.read_text(errors="ignore").splitlines() if re.match(r"^#{1,3}\s", l)][:60]
    files.append(f)
(work / "_trace").mkdir(exist_ok=True)
json.dump({"source": zp.name, "root": str(root.relative_to(work)), "files": files}, open(work / "_trace/inventory.json", "w"), ensure_ascii=False, indent=1)
print(f"inventory: {len(files)} files, root={root.relative_to(work)}")
