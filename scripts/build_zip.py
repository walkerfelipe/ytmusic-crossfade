"""Gera o .zip para enviar à Chrome Web Store.

Uso:  python scripts/build_zip.py
Saída: dist/ytmusic-crossfade-<versão>.zip

Inclui só o que a extensão usa (manifest, popup, scripts, ícones PNG e traduções).
Usa zipfile do Python para garantir caminhos com "/" (o Compress-Archive do
Windows PowerShell 5.1 grava "\\", que a loja não aceita).
"""
import json
import pathlib
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
FILES = ["manifest.json", "popup.html", "popup.js", "LICENSE"]
DIRS = {"src": "*.js", "icons": "*.png", "_locales": "*.json"}


def main():
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    # Todas as traduções precisam ter as mesmas chaves do idioma padrão e caber
    # nos limites da loja (nome até 75 caracteres, descrição até 132).
    default = manifest["default_locale"]
    ref_keys = set(json.loads((ROOT / "_locales" / default / "messages.json").read_text(encoding="utf-8")))
    for path in sorted(ROOT.glob("_locales/*/messages.json")):
        loc = path.parent.name
        msgs = json.loads(path.read_text(encoding="utf-8"))  # falha aqui se algum JSON estiver quebrado
        if set(msgs) != ref_keys:
            raise SystemExit(f"{loc}: faltando {sorted(ref_keys - set(msgs))}, sobrando {sorted(set(msgs) - ref_keys)}")
        for key, limit in (("extName", 75), ("extDescription", 132)):
            if len(msgs[key]["message"]) > limit:
                raise SystemExit(f"{loc}: {key} tem {len(msgs[key]['message'])} caracteres (máx. {limit})")

    paths = [ROOT / f for f in FILES]
    for d, pattern in DIRS.items():
        paths += sorted((ROOT / d).rglob(pattern))

    missing = [p for p in paths if not p.is_file()]
    if missing:
        raise SystemExit(f"arquivos faltando: {missing}")
    for size, icon in manifest.get("icons", {}).items():
        if not (ROOT / icon).is_file():
            raise SystemExit(f"ícone {size} não encontrado: {icon}")

    out = ROOT / "dist" / f"ytmusic-crossfade-{manifest['version']}.zip"
    out.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for p in paths:
            z.write(p, p.relative_to(ROOT).as_posix())

    print(f"{out.relative_to(ROOT).as_posix()}  ({out.stat().st_size / 1024:.1f} KB, {len(paths)} arquivos)")
    for p in paths:
        print("  " + p.relative_to(ROOT).as_posix())


if __name__ == "__main__":
    main()
