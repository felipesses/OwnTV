#!/usr/bin/env python3
"""
Mesclador e otimizador de EPG Brasil para o NexusTV (baseado em marcoshimselfxd/EPG-Scrapper-BR).

Melhorias para Android TV, Android Mobile e Web PWA:
- Indexação O(N) de programas por canal.
- Geração nativa de XMLTV compactado em GZIP (epg-br.xml.gz ~90% menor que o XML bruto).
- Injeção de múltiplos <display-name> (aliases brasileiros, tabela EQUIVALENCIAS e slugs .br)
  para maximizar o auto-match com listas IPTV Xtream Codes e M3U brasileiras.
- Fallback opcional --from-upstream para buscar feeds XML caso algum scraper falhe em CI.
"""
from __future__ import annotations

import argparse
import gzip
import os
import re
import urllib.request
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path

UPSTREAM_RAW_BASE = "https://raw.githubusercontent.com/marcoshimselfxd/EPG-Scrapper-BR/main"

FEED_FILES = [
    "epg_mitv.xml",
    "epg_tvmap.xml",
    "epg_webfinal.xml",
    "epg_guiadetv.xml",
    "epg_urbantv.xml",
    "epg_tvplus.xml",
    "epg_meuguia.xml",
    "epg_UFCfightpass.xml",
]

EQUIVALENCIAS = {
    "AGROMAIS": "AGRO",
    "AGRO+": "AGRO",
    "GLOBOSAT+": "GLOBOSAT",
    "AMCBRASIL": "AMC",
    "DISCOVERY": "DISCOVERYCHANNEL",
    "DISCOVERYSCIENE": "DISCOVERYSCIENCE",
    "DUMDUM": "ZOOMOO",
    "ZOOMOOKIDS": "ZOOMOO",
    "ESPN1": "ESPN",
    "ESPNBRASIL": "ESPN",
    "FILMARTS": "FILMARTES",
    "FOXNEWSCHANNEL": "FOXNEWS",
    "FOODNETWORKHDBRASIL": "FOODNETWORK",
    "CARTOONNETWORKBRAZIL": "CARTOONNETWORK",
    "H2": "HISTORY2",
    "INVESTIGACAODISCOVERY": "DISCOVERYINVESTIGACAO",
    "DISCOVERYINVESTIGACAO": "DISCOVERYINVESTIGACAO",
    "ID": "DISCOVERYINVESTIGACAO",
    "JPNEWS": "JOVEMPANNEWS",
    "LIFETIMEBRAZIL": "LIFETIME",
    "MAXPRIMEE": "MAXPRIME",
    "MUSICBOXBRAZIL": "MUSICBOXBRASIL",
    "PARAMOUNTNETWORK": "PARAMOUNTCHANNEL",
    "PREMIEREHD2": "PREMIERE2",
    "PREMIEREHD4": "PREMIERE4",
    "PREMIEREHD5": "PREMIERE5",
    "PREMIEREFC": "PREMIERE",
    "PREMIERECLUBES": "PREMIERE",
    "PREMIERE1": "PREMIERE",
    "PRIMEBOXBRASIL": "PRIMEBOXBRAZIL",
    "SICTV": "SIC",
    "SYFY": "USA",
    "USABR": "USA",
    "USAHD": "USA",
    "USANETWORK": "USA",
    "TRACEBRAZUCA": "TRACEBRASIL",
    "UNIVERSAL": "UNIVERSALTV",
    "UNIVERSALCHANNEL": "UNIVERSALTV",
    "WARNERCHANNEL": "WARNER",
    "WARNERBROSTV": "WARNER",
    "EENTERTAINMENTTELEVISION": "E",
    "HISTORYCHANNEL": "HISTORY",
    "DISCOVERYHDTHEATER": "DISCOVERYTHEATER",
    "TCMTURNERCLASSIC": "TCM",
    "TRAVELBOXBRAZIL": "TRAVELBOXBRASIL",
    "VIVA": "GLOBOPLAYNOVELAS",
    "CANALVIVA": "GLOBOPLAYNOVELAS",
    "SONY": "SONYCHANNEL",
    "PREMIERE5BRAZIL": "PREMIERE5",
}

NOMES_FINAIS = {
    "DISCOVERYCHANNEL": "Discovery Channel",
    "WARNER": "Warner Channel",
    "DISCOVERYTHEATER": "Discovery Theater",
    "E": "E!",
    "GLOBOSAT": "Globosat",
    "GLOBOPLAYNOVELAS": "Globoplay Novelas",
    "USA": "USA",
    "SONYCHANNEL": "Sony Channel",
    "PREMIERE5": "Premiere 5",
    "PREMIERE": "Premiere",
    "DISCOVERYINVESTIGACAO": "Discovery Investigação",
    "AGRO": "Agro+",
    "AMC": "AMC",
    "DISCOVERY": "Discovery",
    "DISCOVERYSCIENCE": "Discovery Science",
    "ZOOMOO": "ZooMoo",
    "ESPN": "ESPN",
    "FILMARTES": "Film & Arts",
    "FOXNEWS": "Fox News",
    "FOODNETWORK": "Food Network",
    "CARTOONNETWORK": "Cartoon Network",
    "HISTORY": "History",
    "HISTORY2": "History 2",
    "JOVEMPANNEWS": "Jovem Pan News",
    "LIFETIME": "Lifetime",
    "MAXPRIME": "Maxprime",
    "MUSICBOXBRASIL": "Music Box Brasil",
    "PARAMOUNTCHANNEL": "Paramount Channel",
    "PREMIERE2": "Premiere 2",
    "PREMIERE3": "Premiere 3",
    "PREMIERE4": "Premiere 4",
    "PREMIERE6": "Premiere 6",
    "PREMIERE7": "Premiere 7",
    "PREMIERE8": "Premiere 8",
    "PRIMEBOXBRAZIL": "Prime Box Brazil",
    "SIC": "SIC",
    "TRACEBRASIL": "Trace Brasil",
    "UNIVERSALTV": "Universal TV",
    "TCM": "TCM",
    "TRAVELBOXBRASIL": "Travel Box Brasil",
}

ALIASES_EXTRAS = {
    "PREMIERE": ["Premiere Clubes", "Premiere 1", "Premiere FC"],
    "GLOBOPLAYNOVELAS": ["Viva", "Canal Viva"],
    "ESPN": ["ESPN 1", "ESPN Brasil"],
    "DISCOVERYINVESTIGACAO": ["ID", "Investigação Discovery"],
    "HISTORY2": ["H2"],
    "WARNER": ["Warner", "Warner TV"],
    "SONYCHANNEL": ["Sony"],
    "UNIVERSALTV": ["Universal", "Universal Channel"],
    "DISCOVERYCHANNEL": ["Discovery"],
}


def normalizar_nome(nome: str) -> str:
    n = nome.upper()
    for orig, repl in (
        ("Ç", "C"), ("Ã", "A"), ("Õ", "O"), ("É", "E"), ("Ê", "E"),
        ("Á", "A"), ("Ó", "O"), ("Í", "I"), ("Ú", "U"), ("Â", "A"), ("Ô", "O"),
    ):
        n = n.replace(orig, repl)
    n = re.sub(r"\s*\[?(BR|PT|FHD|HD|4K|UHD|SD|HEVC|H265|H\.265)\]?\s*$", "", n)
    for ch in (" ", "_", "-", "!", "+", "&", ".", ",", "|", "/", "(", ")", "[", "]"):
        n = n.replace(ch, "")
    return EQUIVALENCIAS.get(n, n)


def carregar_xml(caminho: Path):
    if not caminho.is_file() or caminho.stat().st_size == 0:
        return None
    tree = ET.parse(caminho)
    root = tree.getroot()

    canais: dict[str, str] = {}
    logos: dict[str, str] = {}
    for ch in root.findall(".//channel"):
        cid = ch.get("id", "").strip()
        dn = ch.find("display-name")
        nome = (dn.text or "").strip() if dn is not None else cid
        if cid and nome:
            canais[cid] = nome
            icon = ch.find("icon")
            if icon is not None and icon.get("src"):
                logos[cid] = icon.get("src", "").strip()

    progs_by_cid: dict[str, list[ET.Element]] = defaultdict(list)
    for prog in root.findall(".//programme"):
        cid = prog.get("channel", "").strip()
        if cid:
            progs_by_cid[cid].append(prog)

    return {"canais": canais, "logos": logos, "progs_by_cid": progs_by_cid}


def garantir_fontes(source_dir: Path, allow_upstream: bool) -> None:
    source_dir.mkdir(parents=True, exist_ok=True)
    for fname in FEED_FILES:
        target = source_dir / fname
        if target.is_file() and target.stat().st_size > 1024:
            continue
        if not allow_upstream:
            continue
        url = f"{UPSTREAM_RAW_BASE}/{fname}"
        print(f"  Baixando fallback upstream: {url}")
        req = urllib.request.Request(url, headers={"User-Agent": "NexusTV-EPG-Builder/1.0"})
        with urllib.request.urlopen(req, timeout=60) as resp:
            target.write_bytes(resp.read())


def salvar_xmltv(root: ET.Element, out_path: Path) -> tuple[int, int]:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    xml_bytes = ET.tostring(root, encoding="utf-8", xml_declaration=True)
    if out_path.suffix == ".gz":
        compressed = gzip.compress(xml_bytes, compresslevel=9)
        out_path.write_bytes(compressed)
        return len(xml_bytes), len(compressed)
    out_path.write_bytes(xml_bytes)
    return len(xml_bytes), len(xml_bytes)


def mesclar(source_dir: Path, out_path: Path, ufc_out: Path | None = None) -> tuple[int, int]:
    root = ET.Element("tv")
    root.set("generator-info-name", "NexusTV EPG Brasil (EPG-Scrapper-BR)")

    reverse_equiv: dict[str, list[str]] = defaultdict(list)
    for k, v in EQUIVALENCIAS.items():
        reverse_equiv[v].append(k)

    nomes_processados: dict[str, str] = {}
    programmes_to_append: list[ET.Element] = []

    for fname in FEED_FILES:
        caminho = source_dir / fname
        dados = carregar_xml(caminho)
        if not dados:
            print(f"  Pulando {fname} (ausente)")
            continue

        print(f"  Processando {fname}...")
        adicionados = 0
        for cid, nome in dados["canais"].items():
            progs = dados["progs_by_cid"].get(cid, [])
            if not progs:
                continue
            nome_norm = normalizar_nome(nome)
            if not nome_norm or nome_norm in nomes_processados:
                continue

            nome_final = NOMES_FINAIS.get(nome_norm, nome)
            nomes_processados[nome_norm] = nome_final

            channel_el = ET.SubElement(root, "channel")
            channel_el.set("id", nome_final)

            # Aliases para auto-match em listas M3U / Xtream brasileiras
            aliases: list[str] = [nome_final]
            if nome != nome_final:
                aliases.append(nome)
            for extra in ALIASES_EXTRAS.get(nome_norm, []):
                if extra not in aliases:
                    aliases.append(extra)
            slug_br = f"{nome_norm.lower()}.br"
            if slug_br not in aliases:
                aliases.append(slug_br)

            for alias in aliases:
                dn = ET.SubElement(channel_el, "display-name")
                dn.set("lang", "pt")
                dn.text = alias

            logo_url = dados["logos"].get(cid)
            if logo_url:
                icon_el = ET.SubElement(channel_el, "icon")
                icon_el.set("src", logo_url)

            for p in progs:
                cloned = ET.fromstring(ET.tostring(p, encoding="utf-8"))
                cloned.set("channel", nome_final)
                programmes_to_append.append(cloned)

            adicionados += 1
        print(f"    {adicionados} canais adicionados")

    for p in programmes_to_append:
        root.append(p)

    raw_len, out_len = salvar_xmltv(root, out_path)
    print(
        f"\nConcluído: {len(nomes_processados)} canais, {len(programmes_to_append)} programas | "
        f"XML bruto: {raw_len / 1024:.0f} KB -> Saída ({out_path.name}): {out_len / 1024:.0f} KB"
    )

    if ufc_out is not None:
        ufc_src = source_dir / "epg_UFCfightpass.xml"
        if ufc_src.is_file():
            ufc_tree = ET.parse(ufc_src)
            salvar_xmltv(ufc_tree.getroot(), ufc_out)
            print(f"Feed UFC salvo em: {ufc_out} ({ufc_out.stat().st_size / 1024:.1f} KB)")

    return len(nomes_processados), len(programmes_to_append)


def main() -> None:
    parser = argparse.ArgumentParser(description="Mesclador GZIP de EPG Brasil do NexusTV")
    parser.add_argument(
        "--source-dir",
        type=Path,
        default=Path(__file__).resolve().parent,
        help="Diretório contendo os arquivos epg_*.xml",
    )
    parser.add_argument(
        "--from-upstream",
        action="store_true",
        help="Baixa feeds ausentes do repositório marcoshimselfxd/EPG-Scrapper-BR",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=Path(__file__).resolve().parents[2] / "dist" / "epg-br.xml.gz",
        help="Arquivo de saída (.xml.gz ou .xml)",
    )
    parser.add_argument(
        "--ufc-out",
        type=Path,
        default=Path(__file__).resolve().parents[2] / "dist" / "epg-ufc.xml.gz",
        help="Arquivo compactado dedicado do UFC Fight Pass",
    )
    parser.add_argument(
        "--min-programmes",
        type=int,
        default=5000,
        help="Falha caso o total de programas fique abaixo deste limite",
    )
    args = parser.parse_args()

    garantir_fontes(args.source_dir, allow_upstream=args.from_upstream)
    _, total_progs = mesclar(args.source_dir, args.out, args.ufc_out)
    if total_progs < args.min_programmes:
        raise SystemExit(
            f"Erro: EPG gerado com apenas {total_progs} programas (mínimo esperado: {args.min_programmes})."
        )


if __name__ == "__main__":
    main()
