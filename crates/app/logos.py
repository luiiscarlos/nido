"""Brings the logos of `BRANDS` again, by hand and before each release: their certificates expire.

    pip install cryptography
    python crates/app/logos.py

Each brand publishes its logo for mail programs (BIMI) in a certificate that says which domains it is
for. Its terms give a licence to keep it and show it next to the mail of those domains, unaltered,
while the certificate is not revoked: https://bimigroup.org/resources/VMC_Requirements_latest.pdf
(appendix D). Everything is taken from the certificate, once its signature is checked.
"""

import base64
import gzip
import json
import pathlib
import re
import subprocess
import urllib.request

from cryptography import x509
from cryptography.hazmat.primitives import hashes
from cryptography.x509.oid import ExtensionOID

# One name for each certificate: the domain that publishes it. All of one authority, so that there is
# one list of revoked certificates to ask for (`crates/revocation`).
BRANDS = {
    "adobe": "adobe.com", "aliexpress": "aliexpress.com", "amazon": "amazon.com",
    "american-express": "americanexpress.com", "apple": "apple.com", "atlassian": "atlassian.com",
    "blablacar": "blablacar.com", "booking": "booking.com", "cabify": "cabify.com",
    "disney-plus": "disneyplus.com", "dhl": "dhl.com", "doctolib": "doctolib.com",
    "dropbox": "dropbox.com", "duolingo": "duolingo.com", "ebay": "ebay.com", "ebay-es": "ebay.es",
    "el-corte-ingles": "elcorteingles.es", "el-pais": "elpais.com", "epic-games": "epicgames.com",
    "fnac": "fnac.es", "garmin": "garmin.com", "glovo": "glovoapp.com", "hbo-max": "hbomax.com",
    "hm": "hm.com", "iberia": "iberia.com", "idealista": "idealista.com", "ikea": "ikea.com",
    "klarna": "klarna.com", "linkedin": "linkedin.com", "mastercard": "mastercard.com",
    "mediamarkt": "mediamarkt.es", "mozilla": "mozilla.org", "netflix": "account.netflix.com",
    "nintendo": "nintendo.com", "notion": "notion.so", "openai": "openai.com",
    "paypal": "paypal.com", "paypal-es": "paypal.es", "pccomponentes": "pccomponentes.com",
    "reddit": "redditmail.com", "revolut": "revolut.com", "ryanair": "ryanair.com",
    "seur": "seur.com", "shein": "shein.com", "steam": "steampowered.com", "strava": "strava.com",
    "ups": "ups.com", "vinted": "vinted.com", "visa": "visa.com", "wise": "wise.com",
    "zara": "zara.com",
}
# The authority that signs them, by its fingerprint.
AUTHORITY = "0f2024a1f5ab051c55369d7353e55255bed427e3ebd6d7c59a212d38361b930a"
CRL = "http://crl3.digicert.com/DigiCertVerifiedMarkRSA4096SHA2562021CA1.crl"
LOGOTYPE = x509.ObjectIdentifier("1.3.6.1.5.5.7.1.12")
ROOT = pathlib.Path(__file__).parents[2]


def get(url):
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    return urllib.request.urlopen(request, timeout=30).read()


def certificate(domain):
    answer = json.loads(get(f"https://dns.google/resolve?name=default._bimi.{domain}&type=TXT"))
    record = " ".join(a["data"].replace('"', "") for a in answer["Answer"])
    leaf, *chain = x509.load_pem_x509_certificates(get(re.search(r"a=\s*(https[^;\s]+)", record)[1]))
    issuer = next(c for c in chain if c.fingerprint(hashes.SHA256()).hex() == AUTHORITY)
    leaf.verify_directly_issued_by(issuer)
    return leaf


def logo(leaf):
    raw = leaf.extensions.get_extension_for_oid(LOGOTYPE).value.value
    svg = base64.b64decode(re.search(rb"base64,([A-Za-z0-9+/=\s]+)", raw)[1])
    svg = gzip.decompress(svg) if svg[:2] == b"\x1f\x8b" else svg
    # An image does not run them, but none should have them either.
    assert not re.search(rb"<script|<foreignObject|<!ENTITY|\son\w+=|href=[\"'](?!#)", svg, re.I)
    return svg


revoked = x509.load_der_x509_crl(get(CRL))
rows = []
for name, domain in sorted(BRANDS.items()):
    leaf = certificate(domain)
    assert not revoked.get_revoked_certificate_by_serial_number(leaf.serial_number), name
    names = leaf.extensions.get_extension_for_oid(ExtensionOID.SUBJECT_ALTERNATIVE_NAME).value
    domains = sorted({d.lower() for d in names.get_values_for_type(x509.DNSName)})
    assert domain in domains, name
    (ROOT / f"ui/src/logos/{name}.svg").write_bytes(logo(leaf))
    until = int(leaf.not_valid_after_utc.timestamp())
    quoted = ", ".join(f'"{d}"' for d in domains)
    rows.append(f'Brand {{ name: "{name}", serial: "{leaf.serial_number:x}", until: {until}, domains: &[{quoted}] }},')
    print(name, leaf.not_valid_after_utc.date())
target = ROOT / "crates/app/src/logos/brands.rs"
target.write_text(
    "//! Written by `crates/app/logos.py`: do not edit by hand.\n\nuse super::Brand;\n\n"
    f"pub const BRANDS: [Brand; {len(rows)}] = [\n" + "\n".join(rows) + "\n];\n", encoding="utf-8")
subprocess.run(["rustfmt", "--edition", "2024", target], check=True)
