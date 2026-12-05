import os, shutil
AA = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AA)
ASSETS = os.path.join(AA, "assets")
WEB = os.path.join(ASSETS, "web")
LIXO = (".antes-", ".bak-", ".orig", ".rej", "~")
def ehLixo(n): return any(m in n for m in LIXO)
def copiar(o, d, c=None):
    if c is None: c = {"n": 0, "lixo": 0}
    if not os.path.isdir(o): return c
    os.makedirs(d, exist_ok=True)
    for nome in sorted(os.listdir(o)):
        oo = os.path.join(o, nome); dd = os.path.join(d, nome)
        if os.path.isdir(oo): copiar(oo, dd, c); continue
        if ehLixo(nome): c["lixo"] += 1; continue
        shutil.copy2(oo, dd); c["n"] += 1
    return c

for sub in ("src", "icons", "presets"):
    for base in (ASSETS, WEB):
        alvo = os.path.join(base, sub)
        if os.path.isdir(alvo):
            shutil.rmtree(alvo)

c1 = copiar(os.path.join(RAIZ, "src"), os.path.join(ASSETS, "src"))
c2 = copiar(os.path.join(RAIZ, "src"), os.path.join(WEB, "src"))
n = 0
for nome in ["index.html", "styles.css", "mobile.css", "sw.js", "manifest.webmanifest"]:
    o = os.path.join(RAIZ, nome)
    if not os.path.isfile(o): continue
    for d in (ASSETS, WEB):
        os.makedirs(d, exist_ok=True)
        shutil.copy2(o, os.path.join(d, nome))
        n += 1
for p in ("icons", "presets"):
    o = os.path.join(RAIZ, p)
    if os.path.isdir(o):
        copiar(o, os.path.join(ASSETS, p))
        copiar(o, os.path.join(WEB, p))
for extra in ("server.mjs", "package.json"):
    o = os.path.join(RAIZ, extra)
    if os.path.isfile(o):
        shutil.copy2(o, os.path.join(WEB, extra))
e = os.path.join(ASSETS, "android-entry.cjs")
if os.path.isfile(e):
    shutil.copy2(e, os.path.join(WEB, "android-entry.cjs"))
print("OK normal sync: src=%d+%d soltos=%d package.json+server.mjs=ok" % (c1["n"], c2["n"], n))
