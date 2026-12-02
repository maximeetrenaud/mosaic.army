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

def build(head, scripts):
    return page.replace("{{CSS}}", css).replace("{{HEAD_SCRIPTS}}", head).replace("{{SCRIPTS}}", scripts)

proto = build("", f"<script>\n{shared}\n</script>\n<script>\n{i18n}\n</script>\n<script>\n{(SRC / 'backend-artifact.js').read_text()}\n</script>\n<script>\n{app}\n</script>")
PROTO.write_text(proto)
site = build('<script src="/shared.js"></script>', f"<script>\n{i18n}\n</script>\n<script>\n{(SRC / 'backend-php.js').read_text()}\n</script>\n<script>\n{app}\n</script>")
(SITE / "index.html").write_text(site)
print("prototype :", PROTO, len(proto), "octets")
print("site      :", SITE / "index.html", len(site), "octets")
