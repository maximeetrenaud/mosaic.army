#!/usr/bin/env python3
"""Assemble les deux versions de la page à partir des mêmes sources :
   - le prototype (un seul fichier HTML, base partagée de Claude)
   - le site en ligne (index.html pour l'hébergement OVH, avec shared.js à côté)"""
import pathlib, sys
SRC = pathlib.Path(__file__).parent
SITE = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else SRC.parent
PROTO = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else SRC.parent / "data" / "prototype.html"

page = (SRC / "page.html").read_text()
css = (SRC / "base.css").read_text() + (SRC / "extra.css").read_text()
shared = (SITE / "shared.js").read_text()
app = (SRC / "app.js").read_text()
i18n = (SRC / "i18n.js").read_text() + "\n" + (SRC / "legal.js").read_text()

import base64
FAV = (SITE / "favicon.svg").read_text()
ICONS_SITE = '<link rel="icon" href="/favicon.svg" type="image/svg+xml">\n<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">'
ICONS_PROTO = '<link rel="icon" href="data:image/svg+xml;base64,' + base64.b64encode(FAV.encode()).decode() + '">'
def build(head, scripts, icons=ICONS_SITE):
    return page.replace("{{CSS}}", css).replace("{{ICONS}}", icons).replace("{{HEAD_SCRIPTS}}", head).replace("{{SCRIPTS}}", scripts)

proto = build("", icons=ICONS_PROTO, scripts=f"<script>\n{shared}\n</script>\n<script>\n{i18n}\n</script>\n<script>\n{(SRC / 'backend-artifact.js').read_text()}\n</script>\n<script>\n{app}\n</script>")
PROTO.write_text(proto)
site = build('<script src="/shared.js"></script>', f"<script>\n{i18n}\n</script>\n<script>\n{(SRC / 'backend-php.js').read_text()}\n</script>\n<script>\n{app}\n</script>")
(SITE / "index.html").write_text(site)
# version anglaise des aperçus de lien (WhatsApp, iMessage…) : mosaic.army/en
EN_META = {
    '<html lang="fr">': '<html lang="en">',
    '<meta property="og:url" content="https://mosaic.army/">': '<meta property="og:url" content="https://mosaic.army/en">',
    '<meta property="og:title" content="mosaic.army — l\'œuvre qui ne sera jamais finie">': '<meta property="og:title" content="mosaic.army — the artwork that will never be finished">',
    '<meta property="og:description" content="mosaic.army est une œuvre d\'art interactive et collective. Un personnage marche, et chacun de ses pas est dessiné par une personne différente.">': '<meta property="og:description" content="mosaic.army is an interactive, collective artwork. A character walks, and each of its steps is drawn by a different person.">',
    '<meta property="og:image" content="https://mosaic.army/og.png">': '<meta property="og:image" content="https://mosaic.army/og-en.png">',
    '<meta property="og:image:secure_url" content="https://mosaic.army/og.png">': '<meta property="og:image:secure_url" content="https://mosaic.army/og-en.png">',
    '<meta name="twitter:image" content="https://mosaic.army/og.png">': '<meta name="twitter:image" content="https://mosaic.army/og-en.png">',
    '<meta property="og:image:alt" content="Le robot de mosaic.army qui marche, en pixel art">': '<meta property="og:image:alt" content="The mosaic.army robot walking, in pixel art">',
    '<meta property="og:locale" content="fr_FR">': '<meta property="og:locale" content="en_GB">',
    "<title>mosaic.army — l'œuvre qui ne sera jamais finie</title>": "<title>mosaic.army — the artwork that will never be finished</title>",
}
site_en = site
for a, b2 in EN_META.items():
    assert a in site_en, a
    site_en = site_en.replace(a, b2)
(SITE / "index-en.html").write_text(site_en)
print("prototype :", PROTO, len(proto), "octets")
print("site      :", SITE / "index.html", len(site), "octets")
