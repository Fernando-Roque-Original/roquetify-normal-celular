import os, zipfile, sys
AA = os.path.dirname(os.path.abspath(__file__))
base = os.path.join(AA, "build", "base.apk")
dst = os.path.join(AA, "build", "com-assets.apk")
assets = os.path.join(AA, "assets")
lib = os.path.join(AA, "lib")
abi_filter = os.environ.get("ROQUETIFY_ABI", "arm64-v8a").strip()

if not os.path.isfile(base):
    sys.exit("base.apk nao existe")

n_assets = 0
n_libs = 0
with zipfile.ZipFile(base, "r") as zin, zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zout:
    for item in zin.infolist():
        if item.filename.startswith("assets") or item.filename.startswith("lib/"):
            continue
        zout.writestr(item, zin.read(item.filename))
    if os.path.isdir(assets):
        for root, _, files in os.walk(assets):
            for f in sorted(files):
                full = os.path.join(root, f)
                rel = os.path.relpath(full, assets).replace(os.sep, "/")
                zout.write(full, "assets/" + rel)
                n_assets += 1
    if os.path.isdir(lib):
        for abi in sorted(os.listdir(lib)):
            if abi_filter != "universal" and abi != abi_filter:
                continue
            pasta = os.path.join(lib, abi)
            if not os.path.isdir(pasta):
                continue
            for f in sorted(os.listdir(pasta)):
                if not f.endswith(".so"):
                    continue
                full = os.path.join(pasta, f)
                info = zipfile.ZipInfo("lib/" + abi + "/" + f)
                info.compress_type = zipfile.ZIP_STORED
                info.external_attr = 0o644 << 16
                with open(full, "rb") as src:
                    zout.writestr(info, src.read())
                n_libs += 1
os.replace(dst, base)
print("%d assets, %d .so (abi=%s)" % (n_assets, n_libs, abi_filter))
