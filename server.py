#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Oráculo Invest — servidor de dados de mercado.

Usa a biblioteca padrão do Python, com psycopg opcional para persistir a
carteira em Postgres. Atua como:
  1. servidor de arquivos estáticos da aplicação;
  2. proxy/cache de APIs públicas (Yahoo Finance, Google Finance, CoinGecko,
     Banco Central, Fundamentus, Google News e Binance), evitando problemas de CORS;
  3. camada de resiliência: se um provedor falha ou atrasa, tenta o próximo
     (incluindo Google Finance como contingência em ativos da B3) e, em último
     caso, serve a última cotação válida salva em cache;
  4. catálogo completo da B3 extraído das tabelas públicas do Fundamentus,
     com cache em disco de 24 horas.

Nenhum número é inventado: todos os valores vêm das fontes consultadas.
"""

from __future__ import annotations

import contextlib
import datetime as dt
import email.utils
import gzip
import html
import json
import os
import pathlib
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = pathlib.Path(__file__).resolve().parent

# Carrega um .env local sem dependências externas. Valores já presentes no
# ambiente (os.environ) têm prioridade sobre os do arquivo.
_env_path = ROOT / ".env"
if _env_path.is_file():
    for _raw in _env_path.read_text("utf-8").splitlines():
        _line = _raw.strip()
        if not _line or _line.startswith("#") or "=" not in _line:
            continue
        _key, _value = (part.strip() for part in _line.split("=", 1))
        if len(_value) >= 2 and _value[0] == _value[-1] and _value[0] in ("'", '"'):
            _value = _value[1:-1]
        if _key:
            os.environ.setdefault(_key, _value)

CACHE_DIR = ROOT / "cache"
CACHE_DIR.mkdir(exist_ok=True)
PORT = int(os.environ.get("PORT", "8001"))

UA = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Accept": "application/json,text/html,application/xml,text/plain,*/*",
    "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7",
    "Accept-Encoding": "gzip, deflate",
}

# --------------------------------------------------------------------------- #
# Cache em memória + disco (o disco serve como "última cotação conhecida")
# --------------------------------------------------------------------------- #
_memory: dict[str, dict] = {}
_lock = threading.RLock()
_stats: dict[str, dict] = {}


def _load_disk_cache() -> None:
    for path in CACHE_DIR.glob("*.json"):
        try:
            data = json.loads(path.read_text("utf-8"))
            _memory[path.stem] = data
        except Exception:
            pass


_load_disk_cache()


def _stable_key(name: str, params: dict) -> str:
    parts = [name] + [f"{k}={params[k]}" for k in sorted(params)]
    raw = "|".join(str(p) for p in parts)
    return re.sub(r"[^A-Za-z0-9_.-]+", "_", raw)[:180]


def cache_read(key: str, ttl: float) -> dict | None:
    with _lock:
        entry = _memory.get(key)
    if not entry:
        return None
    age = time.time() - entry.get("_cachedAt", 0)
    if age <= ttl:
        out = dict(entry)
        out["_cache"] = "hit"
        out["_age"] = round(age, 1)
        return out
    return None


def cache_stale(key: str) -> dict | None:
    with _lock:
        entry = _memory.get(key)
    if not entry:
        return None
    out = dict(entry)
    out["_stale"] = True
    out["_age"] = round(time.time() - entry.get("_cachedAt", 0), 1)
    return out


def cache_write(key: str, data: dict) -> dict:
    now = time.time()
    out = dict(data)
    out["_cachedAt"] = now
    out.pop("_stale", None)
    out.pop("_cache", None)
    out.pop("_age", None)
    with _lock:
        _memory[key] = out
    try:
        (CACHE_DIR / (key + ".json")).write_text(
            json.dumps(out, ensure_ascii=False), encoding="utf-8"
        )
    except Exception:
        pass
    return out


def resolve(key: str, ttl: float, providers: list[tuple[str, callable]]) -> dict:
    """Tenta cada provedor, por ordem; se todos falharem, usa cache antigo."""
    fresh = cache_read(key, ttl)
    if fresh:
        return fresh
    errors = []
    for name, fn in providers:
        try:
            result = fn()
            if result:
                result["_source"] = name
                result["_cachedAt"] = time.time()
                result["_providerOk"] = True
                _note(name, True)
                return cache_write(key, result)
        except Exception as exc:  # noqa: BLE001 - queremos tentar o próximo
            errors.append(f"{name}: {type(exc).__name__} {str(exc)[:80]}")
            _note(name, False)
    stale = cache_stale(key)
    if stale:
        stale["_errors"] = errors
        return stale
    raise RuntimeError(" | ".join(errors) if errors else "sem dados disponíveis")


def _note(provider: str, ok: bool) -> None:
    with _lock:
        s = _stats.setdefault(provider, {"ok": 0, "fail": 0, "last": 0})
        s["ok" if ok else "fail"] += 1
        s["last"] = time.time()


# --------------------------------------------------------------------------- #
# HTTP helpers
# --------------------------------------------------------------------------- #
def fetch(url: str, timeout: float = 10, extra: dict | None = None) -> str:
    headers = dict(UA)
    if extra:
        headers.update(extra)
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read()
        if resp.headers.get("Content-Encoding", "").lower() == "gzip":
            raw = gzip.decompress(raw)
        charset = resp.headers.get_content_charset() or "utf-8"
        if "fundamentus.com.br" in url:
            charset = "latin-1"
        return raw.decode(charset, "replace")


def fetch_json(url: str, timeout: float = 10) -> dict:
    return json.loads(fetch(url, timeout))


def q(value: str) -> str:
    return urllib.parse.quote(value, safe="")


def num(value, default=0.0) -> float:
    if value is None:
        return default
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip().replace("%", "").replace("R$", "").strip()
    text = text.replace(".", "").replace(",", ".")
    try:
        return float(text)
    except ValueError:
        try:
            return float(str(value).strip().replace(",", "."))
        except ValueError:
            return default


def clean(text: str) -> str:
    text = re.sub(r"<[^>]+>", " ", text or "")
    return re.sub(r"\s+", " ", html.unescape(text)).strip()


# --------------------------------------------------------------------------- #
# Yahoo Finance — cotações, histórico, proventos e busca
# --------------------------------------------------------------------------- #
def yahoo_symbol(symbol: str) -> str:
    return symbol if symbol.endswith(".SA") or symbol.startswith("^") else symbol + ".SA"


def yahoo_chart(symbol: str, params: str = "range=5d&interval=1d", host: str = "query1") -> dict:
    url = f"https://{host}.finance.yahoo.com/v8/finance/chart/{q(symbol)}?{params}"
    data = fetch_json(url, timeout=9)
    res = (data.get("chart") or {}).get("result")
    if not res:
        raise ValueError((data.get("chart") or {}).get("error", {}).get("description", "sem resultado"))
    return res[0]


def parse_quote(symbol: str, host: str = "query1") -> dict:
    raw = yahoo_chart(yahoo_symbol(symbol), "range=5d&interval=1d", host)
    meta = raw.get("meta", {})
    indicators = (raw.get("indicators") or {}).get("quote") or [{}]
    closes = indicators[0].get("close") or []
    closes = [c for c in closes if c is not None]
    price = meta.get("regularMarketPrice")
    if price is None and closes:
        price = closes[-1]
    prev = meta.get("chartPreviousClose")
    if prev is None and len(closes) > 1:
        prev = closes[-2]
    price = float(price or 0)
    prev = float(prev or price)
    change = price - prev
    ts = meta.get("regularMarketTime")
    return {
        "symbol": symbol,
        "name": meta.get("longName") or meta.get("shortName") or symbol,
        "shortName": meta.get("shortName") or symbol,
        "price": round(price, 4),
        "change": round(change, 4),
        "changePct": round((change / prev * 100) if prev else 0, 2),
        "prevClose": round(prev, 4),
        "dayHigh": meta.get("regularMarketDayHigh"),
        "dayLow": meta.get("regularMarketDayLow"),
        "volume": meta.get("regularMarketVolume"),
        "week52High": meta.get("fiftyTwoWeekHigh"),
        "week52Low": meta.get("fiftyTwoWeekLow"),
        "currency": meta.get("currency", "BRL"),
        "exchange": meta.get("fullExchangeName", ""),
        "marketTime": dt.datetime.fromtimestamp(ts, dt.timezone.utc).isoformat() if ts else None,
        "_source": "Yahoo Finance",
    }


def quote_fundamentus(symbol: str) -> dict:
    ticker = symbol.replace(".SA", "")
    page = get_fundamentus_page(ticker)
    data = parse_fundamentus(page)
    price = data.get("_preco_num")
    if not price:
        raise ValueError("sem cotação no Fundamentus")
    return {
        "symbol": symbol,
        "name": data.get("Empresa", ticker),
        "shortName": ticker,
        "price": price,
        "change": 0,
        "changePct": num(data.get("Dia", "0")),
        "prevClose": price,
        "dayHigh": None,
        "dayLow": None,
        "volume": num(data.get("Vol $ méd (2m)", "0").replace(".", "").replace(",", ".")),
        "week52High": data.get("_max52_num"),
        "week52Low": data.get("_min52_num"),
        "currency": "BRL",
        "exchange": "B3",
        "marketTime": None,
        "_source": "Fundamentus",
    }


def google_num(text: str) -> float:
    """Converte números do Google Finance (aceita ponto ou vírgula decimal)."""
    raw = re.sub(r"[^\d.,-]", "", str(text or ""))
    if "," in raw and "." in raw:
        if raw.rfind(",") > raw.rfind("."):
            raw = raw.replace(".", "").replace(",", ".")
        else:
            raw = raw.replace(",", "")
    elif "," in raw:
        raw = raw.replace(",", ".")
    try:
        return float(raw)
    except ValueError:
        return 0.0


def google_finance_quote(symbol: str) -> dict:
    """Contingência leve para B3: cotação direta do Google Finance.

    O resultado passa por ``resolve``, portanto é gravado em ``cache/`` como
    última cotação válida e o provedor é contabilizado em ``_stats`` (ok/fail),
    exibido no modal "Fontes de dados" via /api/health.
    """
    ticker = symbol.replace(".SA", "").upper()
    if not re.fullmatch(r"[A-Z0-9]{4,6}", ticker):
        raise ValueError("ativo não é da B3")
    page = fetch(f"https://www.google.com/finance/quote/{q(ticker)}:BVMF", timeout=9)

    price = 0.0
    for pattern in (
        r'data-last-price="([\d.,]+)"',
        r'class="YMlKec fxKbKc"[^>]*>\s*R\$\s*([\d.,]+)',
        r'class="YMlKec fxKbKc"[^>]*>\s*([\d.,]+)',
    ):
        match = re.search(pattern, page, re.I)
        if match:
            price = google_num(match.group(1))
            if price:
                break
    if not price:
        raise ValueError("cotação Google Finance indisponível")

    name = ticker
    title = re.search(r"<title[^>]*>(.*?)</title>", page, re.S | re.I)
    if title:
        label = re.split(r"\s+[—–-]\s+Google Finance", clean(title.group(1)))[0].strip()
        if label:
            name = label[:120]

    prev = 0.0
    previous = re.search(r'data-previous-close="([\d.,]+)"', page, re.I)
    if previous:
        prev = google_num(previous.group(1))
    change = round(price - prev, 4) if prev else 0.0
    return {
        "symbol": symbol,
        "name": name,
        "shortName": ticker,
        "price": round(price, 4),
        "change": change,
        "changePct": round((change / prev * 100) if prev else 0, 2),
        "prevClose": round(prev, 4) if prev else price,
        "dayHigh": None,
        "dayLow": None,
        "volume": None,
        "week52High": None,
        "week52Low": None,
        "currency": "BRL",
        "exchange": "B3",
        "marketTime": None,
        "_source": "Google Finance",
    }


# Nome curto do conector de contingência, conforme registrado nas fontes.
google_finance = google_finance_quote


def get_quote(symbol: str) -> dict:
    key = _stable_key("quote", {"symbol": symbol})
    return resolve(
        key,
        40,
        [
            ("Yahoo Finance", lambda: parse_quote(symbol, "query1")),
            ("Yahoo Finance (query2)", lambda: parse_quote(symbol, "query2")),
            ("Google Finance", lambda: google_finance_quote(symbol)),
            ("Fundamentus", lambda: quote_fundamentus(symbol)),
        ],
    )


RANGES = {
    "1D": ("1d", "5m"),
    "1S": ("5d", "30m"),
    "1M": ("1mo", "1d"),
    "6M": ("6mo", "1d"),
    "1Y": ("1y", "1d"),
    "5Y": ("5y", "1wk"),
    "MAX": ("max", "1mo"),
}


def parse_chart(symbol: str, range_name: str, host: str = "query1") -> dict:
    rng, interval = RANGES.get(range_name.upper(), RANGES["1Y"])
    params = f"range={rng}&interval={interval}&events=div%2Csplits"
    raw = yahoo_chart(yahoo_symbol(symbol), params, host)
    stamps = raw.get("timestamp") or []
    quote = ((raw.get("indicators") or {}).get("quote") or [{}])[0]
    adj = ((raw.get("indicators") or {}).get("adjclose") or [{}])[0].get("adjclose") or []
    series = []
    for i, t in enumerate(stamps):
        c = quote.get("close", [None] * len(stamps))[i]
        if c is None:
            continue
        series.append(
            {
                "t": dt.datetime.fromtimestamp(t, dt.timezone.utc).strftime("%Y-%m-%d"),
                "ts": t,
                "o": _at(quote.get("open"), i, c),
                "h": _at(quote.get("high"), i, c),
                "l": _at(quote.get("low"), i, c),
                "c": round(c, 4),
                "a": round(_at(adj, i, c), 4),
                "v": _at(quote.get("volume"), i, 0),
            }
        )
    if not series:
        raise ValueError("sem pontos no histórico")
    meta = raw.get("meta", {})
    return {
        "symbol": symbol,
        "range": range_name,
        "currency": meta.get("currency", "BRL"),
        "series": series,
        "events": raw.get("events") or {},
        "_source": "Yahoo Finance",
    }


def _at(arr, i, default):
    try:
        v = arr[i]
        return default if v is None else v
    except (IndexError, TypeError, KeyError):
        return default


def get_chart(symbol: str, range_name: str) -> dict:
    key = _stable_key("chart", {"symbol": symbol, "range": range_name})
    return resolve(
        key,
        300,
        [
            ("Yahoo Finance", lambda: parse_chart(symbol, range_name, "query1")),
            ("Yahoo Finance (query2)", lambda: parse_chart(symbol, range_name, "query2")),
        ],
    )


def get_dividends(symbol: str) -> dict:
    key = _stable_key("div", {"symbol": symbol})
    def load():
        end = int(time.time()) + 86400
        start = end - 5 * 365 * 86400
        raw = yahoo_chart(
            yahoo_symbol(symbol),
            f"period1={start}&period2={end}&interval=1d&events=div%2Csplits",
        )
        events = (raw.get("events") or {}).get("dividends") or {}
        rows = []
        for ts, ev in events.items():
            rows.append(
                {
                    "date": dt.datetime.fromtimestamp(int(ts), dt.timezone.utc).strftime("%Y-%m-%d"),
                    "amount": round(float(ev.get("amount") or 0), 4),
                }
            )
        rows.sort(key=lambda r: r["date"])
        return {
            "symbol": symbol,
            "dividends": rows,
            "total5y": round(sum(r["amount"] for r in rows), 4),
            "count": len(rows),
            "_source": "Yahoo Finance",
        }
    return resolve(key, 86400, [("Yahoo Finance", load)])


def yahoo_search(term: str) -> list[dict]:
    url = (
        "https://query1.finance.yahoo.com/v1/finance/search?q="
        + q(term)
        + "&quotesCount=12&newsCount=0&enableFuzzyQuery=true"
    )
    data = fetch_json(url, timeout=8)
    out = []
    for item in data.get("quotes", []):
        if item.get("symbol") and item.get("exchange") in ("SAO", "BVM", "NMS", "NAS", "NYQ", "CCY", "SAO"):
            out.append(
                {
                    "symbol": item["symbol"],
                    "name": item.get("longname") or item.get("shortname") or item["symbol"],
                    "exchange": item.get("exchange", ""),
                    "type": item.get("quoteType", ""),
                    "currency": item.get("currency", ""),
                }
            )
    return out


def search(term: str) -> dict:
    key = _stable_key("search", {"q": term})
    return resolve(
        key,
        3600,
        [("Yahoo Finance", lambda: {"query": term, "results": yahoo_search(term), "_source": "Yahoo Finance"})],
    )


# --------------------------------------------------------------------------- #
# Fundamentus — indicadores fundamentalistas reais
# --------------------------------------------------------------------------- #
def get_fundamentus_page(ticker: str) -> str:
    return fetch("https://www.fundamentus.com.br/detalhes.php?papel=" + q(ticker), timeout=10)


_LABEL_RE = re.compile(
    r'<td class="label[^"]*"[^>]*>(.*?)</td>\s*<td class="data[^"]*"[^>]*>(.*?)</td>',
    re.S | re.I,
)


def fundamentus_pairs(page: str) -> dict[str, list[str]]:
    """Todos os pares rótulo/valor do Fundamentus (repetições = 12m e 3m)."""
    pairs: dict[str, list[str]] = {}
    for label_html, value_html in _LABEL_RE.findall(page):
        label = clean(label_html).replace("?", "").strip()
        value = clean(value_html)
        if label and value:
            pairs.setdefault(label, []).append(value)
    return pairs


def parse_fundamentus(page: str) -> dict:
    pairs = fundamentus_pairs(page)
    data = {k: v[0] for k, v in pairs.items() if v}
    data["_preco_num"] = num(data.get("Cotação", "0"))
    data["_min52_num"] = num(data.get("Min 52 sem", "0"))
    data["_max52_num"] = num(data.get("Max 52 sem", "0"))
    return data


def fundamentus(ticker: str) -> dict:
    symbol = ticker.replace(".SA", "").upper()
    key = _stable_key("fund", {"symbol": symbol})
    def load():
        page = get_fundamentus_page(symbol)
        pairs = fundamentus_pairs(page)
        data = {k: v[0] for k, v in pairs.items() if v}
        if not any(k in data for k in ("P/L", "Div. Yield", "FFO Yield", "P/VP")):
            raise ValueError("indicadores não encontrados")
        is_fii = "FFO Yield" in data or "VP/Cota" in data
        fields = {}
        wanted = [
            "Cotação", "Empresa", "Nome", "Setor", "Subsetor", "Segmento", "Mandato", "Gestão",
            "Data út cot", "Data última cot", "Valor de mercado", "Valor da firma", "Nro. Ações", "Nro. Cotas",
            "P/L", "LPA", "P/VP", "VPA", "VP/Cota", "P/EBIT", "PSR", "P/Ativos", "P/Cap. Giro",
            "P/Ativ Circ Liq", "EV / EBITDA", "EV / EBIT", "Div. Yield", "ROIC", "ROE", "ROE",
            "Marg. Bruta", "Marg. EBIT", "Marg. Líquida", "Liquidez Corr", "Dív Lq / Patrim",
            "Cres. Rec (5a)", "Giro Ativos", "FFO Yield", "FFO/Cota", "Dividendo/cota",
            "Receita Líquida", "EBIT", "Lucro Líquido", "Receita", "FFO", "Rend. Distribuído",
            "Ativo", "Patrim. Líq", "Patrim Líquido", "Dív. Bruta", "Dív. Líquida", "Disponibilidades",
            "Qtd imóveis", "Vacância Média", "Cap Rate", "Aluguel/m2", "Imóveis/PL do FII", "Relatório",
        ]
        for name in wanted:
            if name in data:
                fields[name] = data[name]
        # 2ª ocorrência = últimos 3 meses (a 1ª é de 12 meses)
        three_months = ("Receita Líquida", "Receita", "EBIT", "Lucro Líquido", "FFO", "Venda de ativos", "Rend. Distribuído")
        fields["recent3m"] = {
            k: v[1] for k, v in pairs.items()
            if k in three_months and len(v) > 1
        }
        fields["_type"] = "fii" if is_fii else "stock"
        fields["_sourceUrl"] = f"https://www.fundamentus.com.br/detalhes.php?papel={symbol}"
        return {"symbol": symbol, "type": fields["_type"], "data": fields, "_source": "Fundamentus"}
    return resolve(key, 6 * 3600, [("Fundamentus", load)])


# --------------------------------------------------------------------------- #
# Rankings — tabelas consolidadas do Fundamentus (uma requisição para todos)
# --------------------------------------------------------------------------- #
STOCK_COLUMNS = {
    "price": 1, "pl": 2, "pvp": 3, "psr": 4, "dy": 5, "passets": 6, "pcap": 7,
    "pebit": 8, "pcurrent": 9, "evebit": 10, "evebitda": 11, "grossMargin": 12,
    "ebitMargin": 13, "netMargin": 14, "currentRatio": 15, "roic": 16, "roe": 17,
    "liquidity": 18, "equity": 19, "debtEquity": 20,
}
FII_COLUMNS = {
    "segment": 1, "price": 2, "ffoYield": 3, "dy": 4, "pvp": 5, "marketCap": 6,
    "liquidity": 7, "properties": 8, "priceM2": 9, "rentM2": 10, "capRate": 11, "vacancy": 12,
}


def ranking_table(kind: str) -> dict:
    page_name = "resultado.php" if kind == "stock" else "fii_resultado.php"
    page = fetch("https://www.fundamentus.com.br/" + page_name, timeout=15)
    body = re.search(r"<tbody[^>]*>(.*?)</tbody>", page, re.S)
    if not body:
        raise ValueError("tabela de rankings indisponível")
    columns = STOCK_COLUMNS if kind == "stock" else FII_COLUMNS
    rows = []
    seen = set()
    for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", body.group(1), re.S):
        tds = [clean(td) for td in re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S)]
        if len(tds) < 10:
            continue
        match = re.search(r"\b([A-Z]{4}\d{2}|[A-Z]{1,4}\d{2}[A-Z]?\d?)\b", tds[0])
        symbol = match.group(1) if match else tds[0].upper()
        if not re.match(r"^[A-Z0-9]{4,6}$", symbol) or symbol in seen:
            continue
        seen.add(symbol)
        row = {"symbol": symbol}
        for key, idx in columns.items():
            if idx < len(tds):
                row[key] = tds[idx] if key == "segment" else num(tds[idx])
        rows.append(row)
    if len(rows) < 20:
        raise ValueError("poucos ativos na tabela")
    return {"type": kind, "rows": rows, "_source": "Fundamentus"}


def get_rankings(kind: str) -> dict:
    kind = "stock" if kind == "stock" else "fii"
    key = _stable_key("ranking", {"type": kind})
    return resolve(key, 6 * 3600, [("Fundamentus", lambda: ranking_table(kind))])


# --------------------------------------------------------------------------- #
# Catálogo completo da B3 — todas as variações das tabelas públicas do Fundamentus
# --------------------------------------------------------------------------- #
_TICKER_RE = re.compile(r"\b([A-Z]{4})(\d{1,2})\b")
B3_SUFFIXES = ("3", "4", "5", "6", "8", "11", "12")
B3_SUFFIX_LABELS = {
    "3": "ON", "4": "PN", "5": "PNA", "6": "PN",
    "8": "PND", "11": "UNT", "12": "UNT",
}


def b3_catalog_rows() -> dict:
    """Extrai papéis de resultado.php e fii_resultado.php.

    Cada raiz de empresa é expandida para as classes mais comuns (ON, PN, UNT),
    garantindo variações como TAEE3/TAEE4/TAEE11 e SAPR3/SAPR4/SAPR11 mesmo
    quando a tabela pública traz apenas uma delas.
    """
    assets: list[dict] = []
    seen: set[str] = set()

    def add(root: str, original: str, kind: str, sector: str = "") -> None:
        suffixes = tuple(dict.fromkeys([original, *B3_SUFFIXES])) if kind == "stock" else (original,)
        for suffix in suffixes:
            ticker = root + suffix
            if ticker in seen:
                continue
            seen.add(ticker)
            assets.append({
                "ticker": ticker,
                "symbol": ticker + ".SA",
                "name": f"{root} {B3_SUFFIX_LABELS.get(suffix, suffix)}",
                "sector": sector,
                "type": kind,
            })

    for kind, page_name in (("stock", "resultado.php"), ("fii", "fii_resultado.php")):
        page = fetch("https://www.fundamentus.com.br/" + page_name, timeout=15)
        body = re.search(r"<tbody[^>]*>(.*?)</tbody>", page, re.S)
        if not body:
            raise ValueError(f"tabela {page_name} indisponível")
        found = 0
        for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", body.group(1), re.S):
            tds = [clean(td) for td in re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S)]
            if len(tds) < 2:
                continue
            match = _TICKER_RE.search(clean(tds[0]).upper())
            if not match:
                continue
            root, suffix = match.group(1), match.group(2)
            sector = tds[1] if kind == "fii" and re.search(r"[A-Za-z]", tds[1]) else ""
            add(root, suffix, kind, sector)
            found += 1
        if not found:
            raise ValueError(f"sem papéis em {page_name}")

    return {
        "assets": assets,
        "count": len(assets),
        "generatedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
        "_source": "Fundamentus · resultado.php + fii_resultado.php",
    }


def get_b3_catalog() -> dict:
    key = _stable_key("b3_catalog", {})
    return resolve(key, 24 * 3600, [("Fundamentus · catálogo B3", b3_catalog_rows)])


# --------------------------------------------------------------------------- #
# Cripto — CoinGecko com fallback Binance + câmbio BCB
# --------------------------------------------------------------------------- #
COIN_SYMBOLS = {
    "bitcoin": "BTCUSDT", "ethereum": "ETHUSDT", "solana": "SOLUSDT",
    "binancecoin": "BNBUSDT", "ripple": "XRPUSDT", "cardano": "ADAUSDT",
    "dogecoin": "DOGEUSDT", "avalanche-2": "AVAXUSDT", "chainlink": "LINKUSDT",
    "polkadot": "DOTUSDT", "litecoin": "LTCUSDT", "uniswap": "UNIUSDT",
    "shiba-inu": "SHIBUSDT", "bitcoin-cash": "BCHUSDT", "stellar": "XLMUSDT",
    "near": "NEARUSDT", "aptos": "APTUSDT", "cosmos": "ATOMUSDT",
    "monero": "XMRUSDT", "internet-computer": "ICPUSDT", "filecoin": "FILUSDT",
    "matic-network": "MATICUSDT", "vechain": "VETUSDT", "tezos": "XTZUSDT",
}


def coingecko_markets(per_page: int) -> dict:
    url = (
        "https://api.coingecko.com/api/v3/coins/markets?vs_currency=brl"
        "&order=market_cap_desc&per_page=" + str(per_page)
        + "&page=1&sparkline=true&price_change_percentage=24h,7d,30d"
    )
    rows = fetch_json(url, timeout=12)
    out = []
    for c in rows:
        out.append({
            "id": c.get("id"),
            "symbol": (c.get("symbol") or "").upper(),
            "name": c.get("name"),
            "image": c.get("image"),
            "price": c.get("current_price"),
            "change24h": c.get("price_change_percentage_24h"),
            "change7d": c.get("price_change_percentage_7d_in_currency"),
            "change30d": c.get("price_change_percentage_30d_in_currency"),
            "marketCap": c.get("market_cap"),
            "volume": c.get("total_volume"),
            "rank": c.get("market_cap_rank"),
            "high24h": c.get("high_24h"),
            "low24h": c.get("low_24h"),
            "ath": c.get("ath"),
            "sparkline": (c.get("sparkline_in_7d") or {}).get("price", [])[-48:],
        })
    return {"coins": out, "_source": "CoinGecko"}


def binance_markets(per_page: int) -> dict:
    usd = bcb_last("1")
    out = []
    for cid, pair in list(COIN_SYMBOLS.items())[:per_page]:
        try:
            d = fetch_json(f"https://api.binance.com/api/v3/ticker/24hr?symbol={pair}", timeout=7)
            price_usd = float(d.get("lastPrice", 0))
            out.append({
                "id": cid,
                "symbol": pair[:-4],
                "name": cid.replace("-", " ").title(),
                "image": None,
                "price": round(price_usd * usd, 4),
                "change24h": float(d.get("priceChangePercent", 0)),
                "change7d": None,
                "change30d": None,
                "marketCap": None,
                "volume": float(d.get("quoteVolume", 0)) * usd,
                "rank": len(out) + 1,
                "high24h": float(d.get("highPrice", 0)) * usd,
                "low24h": float(d.get("lowPrice", 0)) * usd,
                "ath": None,
                "sparkline": [],
            })
        except Exception:
            continue
    if not out:
        raise ValueError("Binance indisponível")
    return {"coins": out, "_source": "Binance + Banco Central"}


def get_crypto(per_page: int = 25) -> dict:
    per_page = max(1, min(int(per_page), 50))
    key = _stable_key("crypto", {"n": per_page})
    return resolve(key, 60, [
        ("CoinGecko", lambda: coingecko_markets(per_page)),
        ("Binance + Banco Central", lambda: binance_markets(per_page)),
    ])


def coingecko_chart(coin_id: str, days: int) -> dict:
    url = f"https://api.coingecko.com/api/v3/coins/{q(coin_id)}/market_chart?vs_currency=brl&days={days}"
    data = fetch_json(url, timeout=12)
    prices = data.get("prices") or []
    return {
        "coin": coin_id,
        "days": days,
        "series": [{"t": dt.datetime.fromtimestamp(p[0] / 1000, dt.timezone.utc).strftime("%Y-%m-%d"),
                    "ts": p[0] // 1000, "c": round(p[1], 6)} for p in prices],
        "_source": "CoinGecko",
    }


def binance_chart(coin_id: str, days: int) -> dict:
    pair = COIN_SYMBOLS.get(coin_id)
    if not pair:
        raise ValueError("par não mapeado")
    usd = bcb_last("1")
    limit = min(max(int(days), 1), 500)
    data = fetch_json(
        f"https://api.binance.com/api/v3/klines?symbol={pair}&interval=1d&limit={limit}", timeout=10
    )
    series = [{
        "t": dt.datetime.fromtimestamp(k[0] / 1000, dt.timezone.utc).strftime("%Y-%m-%d"),
        "ts": k[0] // 1000,
        "c": round(float(k[4]) * usd, 6),
    } for k in data]
    return {"coin": coin_id, "days": days, "series": series, "_source": "Binance + Banco Central"}


def get_crypto_chart(coin_id: str, days: int) -> dict:
    days = max(1, min(int(days), 365))
    key = _stable_key("cryptochart", {"id": coin_id, "days": days})
    return resolve(key, 300, [
        ("CoinGecko", lambda: coingecko_chart(coin_id, days)),
        ("Binance + Banco Central", lambda: binance_chart(coin_id, days)),
    ])


# --------------------------------------------------------------------------- #
# Macroeconomia — Banco Central do Brasil (SGS)
# --------------------------------------------------------------------------- #
def bcb_series(series_id: str, limit: int = 10) -> list[dict]:
    url = (
        f"https://api.bcb.gov.br/dados/serie/bcdata.sgs.{series_id}/dados/ultimos/{limit}?formato=json"
    )
    raw = fetch_json(url, timeout=8)
    out = []
    for row in raw:
        day, month, year = row["data"].split("/")
        out.append({
            "date": f"{year}-{month}-{day}",
            "value": float(str(row["valor"]).replace(",", ".")),
        })
    return out


def bcb_last(series_id: str) -> float:
    rows = bcb_series(series_id, 1)
    return rows[-1]["value"] if rows else 0.0


def get_macro() -> dict:
    key = _stable_key("macro", {})
    def load():
        usd = bcb_series("1", 10)
        selic = bcb_series("432", 10)
        ipca = bcb_series("433", 10)
        ibov = parse_quote("^BVSP")
        return {
            "indicators": [
                {"id": "ibov", "label": "Ibovespa", "value": ibov["price"], "changePct": ibov["changePct"],
                 "unit": "pts", "source": "Yahoo Finance"},
                {"id": "usd", "label": "Dólar comercial", "value": usd[-1]["value"],
                 "changePct": round((usd[-1]["value"] / usd[0]["value"] - 1) * 100, 2) if usd[0]["value"] else 0,
                 "unit": "R$", "source": "Banco Central"},
                {"id": "selic", "label": "Selic meta", "value": selic[-1]["value"] if selic else 0,
                 "changePct": 0, "unit": "%", "source": "Banco Central"},
                {"id": "ipca", "label": "IPCA (12m)", "value": ipca[-1]["value"] if ipca else 0,
                 "changePct": 0, "unit": "%", "source": "Banco Central"},
            ],
            "history": {"usd": usd, "selic": selic, "ipca": ipca},
            "_source": "Banco Central + Yahoo Finance",
        }
    return resolve(key, 600, [("Banco Central + Yahoo Finance", load)])


def get_fx() -> dict:
    key = _stable_key("fx", {})
    return resolve(key, 3600, [
        ("Banco Central", lambda: {"usdbrl": bcb_last("1"), "_source": "Banco Central"}),
        ("Frankfurter", lambda: {
            "usdbrl": float((fetch_json("https://api.frankfurter.app/latest?from=USD&to=BRL", 8)
                             .get("rates") or {}).get("BRL", 0)),
            "_source": "Frankfurter",
        }),
    ])


# --------------------------------------------------------------------------- #
# Notícias — Google News RSS com fallback G1
# --------------------------------------------------------------------------- #
def google_news(term: str, limit: int) -> dict:
    url = (
        "https://news.google.com/rss/search?q=" + q(term)
        + "&hl=pt-BR&gl=BR&ceid=BR:pt-419"
    )
    xml_text = fetch(url, timeout=10)
    root = ET.fromstring(xml_text)
    items = []
    for item in root.findall(".//item")[:limit]:
        title = clean(item.findtext("title") or "")
        source_el = item.find("source")
        source = clean(source_el.text) if source_el is not None else ""
        if source and title.endswith(" - " + source):
            title = title[: -(len(source) + 3)]
        pub = item.findtext("pubDate") or ""
        try:
            published = email.utils.parsedate_to_datetime(pub).isoformat()
        except Exception:
            published = pub
        items.append({
            "title": title,
            "link": (item.findtext("link") or "").strip(),
            "source": source or "Google Notícias",
            "published": published,
            "summary": clean(item.findtext("description") or "")[:260],
        })
    if not items:
        raise ValueError("sem notícias")
    return {"query": term, "items": items, "_source": "Google Notícias"}


def g1_news(term: str, limit: int) -> dict:
    xml_text = fetch("https://g1.globo.com/rss/g1/economia/", timeout=10)
    root = ET.fromstring(xml_text)
    term_words = [w.lower() for w in term.split() if len(w) > 2]
    items = []
    for item in root.findall(".//item"):
        title = clean(item.findtext("title") or "")
        if term_words and not any(w in title.lower() for w in term_words):
            continue
        try:
            published = email.utils.parsedate_to_datetime(item.findtext("pubDate") or "").isoformat()
        except Exception:
            published = ""
        items.append({
            "title": title,
            "link": (item.findtext("link") or "").strip(),
            "source": "G1",
            "published": published,
            "summary": clean(item.findtext("description") or "")[:260],
        })
        if len(items) >= limit:
            break
    if not items:
        raise ValueError("sem notícias no G1")
    return {"query": term, "items": items, "_source": "G1"}


def get_news(term: str, limit: int = 12) -> dict:
    term = (term or "mercado financeiro Brasil").strip()[:100]
    limit = max(1, min(int(limit), 30))
    key = _stable_key("news", {"q": term, "n": limit})
    return resolve(key, 900, [
        ("Google Notícias", lambda: google_news(term, limit)),
        ("G1", lambda: g1_news(term, limit)),
    ])


# --------------------------------------------------------------------------- #
# Resumo inteligente (quantitativo) a partir de dados públicos reais
# --------------------------------------------------------------------------- #
VERDICT_LABEL = {
    "POSITIVO": ("Positivo", "v-pos"),
    "NEGATIVO": ("Negativo", "v-neg"),
    "NEUTRO": ("Neutro", "v-neu"),
}

_TAIL = {
    "POSITIVO": {
        "P/L": "está abaixo de 15x, patamar atrativo.",
        "P/VP": "está em desconto ao valor patrimonial.",
        "Div. Yield": "está acima de 6% a.a., bom pagador.",
        "FFO Yield": "está acima de 6% a.a., bom pagador.",
        "ROE": "está acima de 15%, eficiência elevada.",
        "ROIC": "está acima de 12%, criação de valor.",
        "Margem Líquida": "está acima de 15%, margem saudável.",
        "Crescimento da Receita": "está acima de 5% a.a., empresa em expansão.",
        "Vacância": "está até 5%, alta ocupação.",
        "Cap Rate": "está acima de 8%, retorno imobiliário atrativo.",
        "Dívida Líquida/EBITDA": "está até 3x, endividamento controlado.",
        "Desempenho 12m": "está acima de 10%, tendência favorável.",
    },
    "NEGATIVO": {
        "P/L": "está acima de 30x, exige crescimento forte.",
        "P/VP": "está acima de 2x, prêmio elevado ao patrimônio.",
        "Div. Yield": "está abaixo de 3% a.a., abaixo da referência.",
        "FFO Yield": "está abaixo de 3% a.a., abaixo da referência.",
        "ROE": "está abaixo de 10%, eficiência baixa.",
        "ROIC": "está abaixo de 8%, retorno abaixo do custo de capital.",
        "Margem Líquida": "está abaixo de 5%, aperto operacional.",
        "Crescimento da Receita": "está abaixo de 0%, retração das vendas.",
        "Vacância": "está acima de 15%, alerta de ocupação.",
        "Cap Rate": "está abaixo de 5%, retorno imobiliário modesto.",
        "Dívida Líquida/EBITDA": "está acima do limite saudável de 3x.",
        "Desempenho 12m": "está abaixo de -10%, tendência desfavorável.",
    },
    "NEUTRO": {
        "P/L": "fica entre 15x e 30x, faixa intermediária.",
        "P/VP": "fica entre 1x e 2x, próximo ao patrimônio.",
        "Div. Yield": "fica entre 3% e 6% a.a., faixa intermediária.",
        "FFO Yield": "fica entre 3% e 6% a.a., faixa intermediária.",
        "ROE": "fica entre 10% e 15%.",
        "ROIC": "fica entre 8% e 12%.",
        "Margem Líquida": "fica entre 5% e 15%.",
        "Crescimento da Receita": "fica entre 0% e 5% a.a.",
        "Vacância": "fica entre 5% e 15%.",
        "Cap Rate": "fica entre 5% e 8%.",
        "Dívida Líquida/EBITDA": "fica próximo do limite de 3x.",
        "Desempenho 12m": "fica entre -10% e 10%.",
    },
}


def tail(metric: str, status: str) -> str:
    """Frase curta de interpretação que acompanha o número do indicador."""
    generic = {
        "POSITIVO": "está dentro da faixa saudável.",
        "NEGATIVO": "está fora da faixa saudável.",
        "NEUTRO": "é neutro na faixa de referência.",
    }
    return _TAIL.get(status, {}).get(metric, generic.get(status, generic["NEUTRO"]))


def classify(metric: str, value) -> str:
    """Status objetivo por indicador (limiares convencionais de mercado)."""
    v = num(value, None) if value not in (None, "") else None
    if v is None:
        return "NEUTRO"
    lower_better = {
        "P/L": (15, 30), "P/VP": (1, 2), "Vacância": (5, 15),
        "Dívida Líquida/EBITDA": (3, 3),
    }
    higher_better = {
        "Div. Yield": (6, 3), "FFO Yield": (6, 3), "ROE": (15, 10),
        "ROIC": (12, 8), "Margem Líquida": (15, 5),
        "Crescimento da Receita": (5, 0), "Cap Rate": (8, 5),
        "Desempenho 12m": (10, -10),
    }
    if metric in lower_better:
        good, bad = lower_better[metric]
        return "POSITIVO" if v <= good else "NEGATIVO" if v > bad else "NEUTRO"
    if metric in higher_better:
        good, bad = higher_better[metric]
        return "POSITIVO" if v >= good else "NEGATIVO" if v < bad else "NEUTRO"
    return "NEUTRO"


def _verdict_text(status: str, text: str) -> str:
    label, cls = VERDICT_LABEL[status]
    return f'<b class="{cls}">{label}:</b> {text}'


def bullet(metric: str, text: str, value=None) -> dict:
    """Linha de resumo com veredito explícito no início."""
    status = classify(metric, value)
    return {"metric": metric, "text": _verdict_text(status, text), "status": status}


def metric_bullet(metric: str, value, shown: str) -> dict:
    """Linha padrão: '<Veredito>: <Indicador> de <valor> — interpretação'."""
    status = classify(metric, value)
    text = f"{metric} de <b>{shown}</b> — {tail(metric, status)}"
    return {"metric": metric, "text": _verdict_text(status, text), "status": status}


def smart_summary(symbol: str) -> dict:
    ticker = symbol.replace(".SA", "").upper()
    fund = fundamentus(ticker)
    data = fund["data"]
    name = data.get("Empresa") or data.get("Nome") or ticker
    is_fii = fund.get("type") == "fii"
    try:
        div = get_dividends(yahoo_symbol(ticker)).get("dividends", [])
    except Exception:
        div = []
    try:
        chart = get_chart(ticker, "1Y").get("series", [])
    except Exception:
        chart = []
    ret12 = None
    if len(chart) > 2 and chart[0]["c"]:
        ret12 = round((chart[-1]["c"] / chart[0]["c"] - 1) * 100, 2)

    bullets = []
    if is_fii:
        dy, ffo, pvp = data.get("Div. Yield"), data.get("FFO Yield"), data.get("P/VP")
        if dy:
            bullets.append(metric_bullet("Div. Yield", dy, dy))
        if ffo:
            bullets.append(metric_bullet("FFO Yield", ffo, ffo))
        if pvp:
            bullets.append(metric_bullet("P/VP", pvp, f"{pvp}x"))
        if data.get("Vacância Média"):
            bullets.append(metric_bullet("Vacância", data["Vacância Média"], data["Vacância Média"]))
        if data.get("Cap Rate"):
            bullets.append(metric_bullet("Cap Rate", data["Cap Rate"], data["Cap Rate"]))
        if data.get("Receita") and data.get("FFO"):
            bullets.append(bullet("Receita e Lucro", f"Receita e FFO dos últimos 12 meses: <b>R$ {data['Receita']}</b> e <b>R$ {data['FFO']}</b>, respectivamente."))
        bullets.append(bullet("Relatório de gestão", "Relatório de gestão: inquilinos, vencimentos contratuais e estratégia no documento oficial abaixo."))
    else:
        pl, pvp, dy = data.get("P/L"), data.get("P/VP"), data.get("Div. Yield")
        if pl:
            bullets.append(metric_bullet("P/L", pl, f"{pl}x (LPA {data.get('LPA', 'n/d')})"))
        if pvp:
            bullets.append(metric_bullet("P/VP", pvp, f"{pvp}x (VPA {data.get('VPA', 'n/d')})"))
        if dy:
            bullets.append(metric_bullet("Div. Yield", dy, dy))
        if data.get("ROE"):
            bullets.append(metric_bullet("ROE", data["ROE"], data["ROE"]))
        if data.get("ROIC"):
            bullets.append(metric_bullet("ROIC", data["ROIC"], data["ROIC"]))
        if data.get("Marg. Líquida"):
            bullets.append(metric_bullet("Margem Líquida", data["Marg. Líquida"], data["Marg. Líquida"]))
        debt = data.get("Dív. Líquida")
        ev = data.get("Valor da firma")
        ev_ebitda = data.get("EV / EBITDA")
        debt_ebitda = None
        if debt and ev and ev_ebitda and num(ev_ebitda):
            ebitda = num(ev) / num(ev_ebitda)
            if ebitda:
                debt_ebitda = round(num(debt) / ebitda, 2)
        if debt_ebitda is not None:
            shown = f"{debt_ebitda:.1f}".replace(".", ",") + "x"
            bullets.append(metric_bullet("Dívida Líquida/EBITDA", debt_ebitda, shown))
        if data.get("Receita Líquida") and data.get("Lucro Líquido"):
            bullets.append(bullet("Receita e Lucro", f"Receita líquida e lucro líquido dos últimos 12 meses: <b>R$ {data['Receita Líquida']}</b> e <b>R$ {data['Lucro Líquido']}</b>."))
        if data.get("Cres. Rec (5a)"):
            bullets.append(metric_bullet("Crescimento da Receita", data["Cres. Rec (5a)"], data["Cres. Rec (5a)"]))
    if div:
        last = div[-1]
        bullets.append(bullet("Proventos", f"Último provento pago em <b>{last['date']}</b>: <b>R$ {last['amount']:.4f}</b> por ativo ({len(div)} pagamentos em 5 anos)."))
    if ret12 is not None:
        shown = f"{ret12:+.2f}".replace(".", ",") + "%"
        bullets.append(metric_bullet("Desempenho 12m", ret12, shown))

    links = [
        {"label": "Indicadores fundamentalistas (Fundamentus)", "url": data.get("_sourceUrl", f"https://www.fundamentus.com.br/detalhes.php?papel={ticker}")},
        {"label": "Relatórios e demonstrações (B3)", "url": "https://www.b3.com.br/pt_br/market-data-e-indices/servicos-de-dados/market-data/consultas/boletim-de-cotacoes/"},
        {"label": "Status Invest", "url": f"https://statusinvest.com.br/{'fiis' if is_fii else 'acoes'}/{ticker.lower()}"},
    ]
    return {
        "symbol": ticker,
        "company": name,
        "type": "FII" if is_fii else "Ação",
        "generatedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
        "bullets": bullets,
        "links": links,
        "sources": ["Fundamentus", "Yahoo Finance"],
        "disclaimer": "Resumo automático e quantitativo, gerado a partir de indicadores públicos e proventos. Não é recomendação de investimento.",
        "_source": "Fundamentus + Yahoo Finance",
    }


# --------------------------------------------------------------------------- #
# Persistência da Carteira (Backend)
# --------------------------------------------------------------------------- #
DATA_DIR = ROOT / "data"
DATA_DIR.mkdir(exist_ok=True)
DB_FILE = DATA_DIR / "portfolio.json"
DEFAULT_PROFILE_ID = "default"

# Persistência em Postgres é opcional: psycopg só é importado quando uma das
# variáveis de conexão estiver definida (via ambiente ou .env).
DATABASE_DSN = (
    os.environ.get("DATABASE_URL") or os.environ.get("DATABASE_URL_POOLED") or ""
).strip()
if DATABASE_DSN:
    import psycopg
    from psycopg.types.json import Jsonb
else:
    psycopg = None
    Jsonb = None

_DB_TABLE_READY = False


def _db_execute(sql: str, params=None, fetch: bool = False):
    """Executa SQL, criando a tabela app_state na primeira chamada."""
    global _DB_TABLE_READY
    with _lock:
        with contextlib.closing(psycopg.connect(DATABASE_DSN)) as conn:
            with conn:
                with conn.cursor() as cur:
                    if not _DB_TABLE_READY:
                        cur.execute(
                            "CREATE TABLE IF NOT EXISTS app_state ("
                            "id TEXT PRIMARY KEY, "
                            "payload JSONB NOT NULL, "
                            "updated_at TIMESTAMPTZ DEFAULT NOW())"
                        )
                    cur.execute(sql, params)
                    row = cur.fetchone() if fetch else None
            _DB_TABLE_READY = True
    return row


def _profile_id(value) -> str:
    pid = str(value or "").strip()[:80]
    return pid or DEFAULT_PROFILE_ID


def _normalize_db(db) -> dict:
    """Migra o formato antigo (raiz) para o perfil padrão."""
    if not isinstance(db, dict):
        db = {}
    profiles = db.get("profiles") if isinstance(db.get("profiles"), list) else []
    by = db.get("byProfile") if isinstance(db.get("byProfile"), dict) else {}
    legacy = by.setdefault(DEFAULT_PROFILE_ID, {"transactions": [], "watchlist": []})
    for key in ("transactions", "watchlist"):
        if not legacy.get(key) and isinstance(db.get(key), list):
            legacy[key] = db[key]
    return {"profiles": profiles, "activeProfileId": db.get("activeProfileId"), "byProfile": by}


def load_portfolio() -> dict:
    """Carrega o estado das carteiras do Postgres ou, em fallback, do JSON."""
    if DATABASE_DSN:
        try:
            row = _db_execute("SELECT payload FROM app_state WHERE id = 'portfolio'", fetch=True)
            payload = row[0] if row else None
            if isinstance(payload, (str, bytes)):
                payload = json.loads(payload)
            return _normalize_db(payload)
        except Exception:
            return {"profiles": [], "activeProfileId": None, "byProfile": {}}
    if not DB_FILE.exists():
        return {"profiles": [], "activeProfileId": None, "byProfile": {}}
    try:
        db = json.loads(DB_FILE.read_text("utf-8"))
    except Exception:
        db = {}
    return _normalize_db(db)


def profile_payload(db: dict, pid: str) -> dict:
    """Resposta plana da API para um perfil específico."""
    rec = db["byProfile"].get(pid, {})
    return {
        "profiles": db["profiles"],
        "activeProfileId": db.get("activeProfileId"),
        "profileId": pid,
        "transactions": rec.get("transactions", []),
        "watchlist": rec.get("watchlist", []),
    }


def save_profile(pid: str, data: dict) -> bool:
    """Salva operações/listas isoladas por profile_id e cadastra/atualiza o perfil."""
    pid = _profile_id(pid)
    try:
        with _lock:
            db = load_portfolio()
            rec = db["byProfile"].setdefault(pid, {"transactions": [], "watchlist": []})
            for key in ("transactions", "watchlist"):
                if isinstance(data.get(key), list):
                    rec[key] = data[key]
            if "activeProfileId" in data:
                db["activeProfileId"] = str(data.get("activeProfileId") or "")[:80] or None
            if data.get("personName") and data.get("walletName"):
                fields = {
                    "id": pid,
                    "personName": str(data["personName"])[:120],
                    "walletName": str(data["walletName"])[:120],
                }
                entry = next((p for p in db["profiles"] if isinstance(p, dict) and p.get("id") == pid), None)
                if entry:
                    entry.update(fields)
                else:
                    db["profiles"].append({**fields, "createdAt": dt.datetime.now(dt.timezone.utc).isoformat()})
            if DATABASE_DSN:
                _db_execute(
                    "INSERT INTO app_state (id, payload) VALUES ('portfolio', %s) "
                    "ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()",
                    (Jsonb(db),),
                )
            else:
                DB_FILE.write_text(json.dumps(db, ensure_ascii=False), encoding="utf-8")
        return True
    except Exception:
        return False


# --------------------------------------------------------------------------- #
# Servidor HTTP
# --------------------------------------------------------------------------- #
MIME = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".png": "image/png",
    ".webp": "image/webp",
    ".woff2": "font/woff2",
}

_ALLOWED_API = {
    "quote", "quotes", "chart", "dividends", "search", "fundamentals", "rankings", "crypto",
    "crypto_chart", "macro", "fx", "news", "summary", "health", "b3-catalog", "b3_catalog"
}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "OraculoInvest/1.0"

    def log_message(self, fmt, *args):
        if os.environ.get("VERBOSE"):
            super().log_message(fmt, *args)

    def _send(self, code: int, body: bytes, content_type: str, extra: dict | None = None):
        try:
            self.send_response(code)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Access-Control-Allow-Origin", "*")
            for k, v in (extra or {}).items():
                self.send_header(k, str(v))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            return

    def _json(self, obj, code: int = 200):
        body = json.dumps(obj, ensure_ascii=False, default=str).encode("utf-8")
        self._send(code, body, "application/json; charset=utf-8")

    def do_OPTIONS(self):
        self._send(204, b"", "text/plain", {"Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET, POST, HEAD, OPTIONS"})

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = urllib.parse.unquote(parsed.path)
        if path == "/api/portfolio":
            try:
                length = int(self.headers.get('content-length', 0))
                data = json.loads(self.rfile.read(length) or b"{}")
                pid = _profile_id(data.get("profile_id") or data.get("profileId"))
                if save_profile(pid, data):
                    self._json({"status": "saved", "profile_id": pid})
                else:
                    self._json({"error": "falha ao salvar"}, 500)
            except Exception as e:
                self._json({"error": str(e)}, 400)
            return
        self._send(404, b"Not found", "text/plain")

    def do_HEAD(self):
        self.do_GET(head=True)

    def do_GET(self, head: bool = False):
        parsed = urllib.parse.urlparse(self.path)
        path = urllib.parse.unquote(parsed.path)
        params = {k: v[0] for k, v in urllib.parse.parse_qs(parsed.query).items()}
        if path == "/api/portfolio":
            pid = _profile_id(params.get("profile_id") or params.get("profileId"))
            self._json(profile_payload(load_portfolio(), pid))
            return
        if path.startswith("/api/"):
            endpoint = path[5:].strip("/")
            try:
                result = self.api(endpoint, params)
                self._json(result)
            except Exception as exc:  # noqa: BLE001
                self._json({"error": str(exc)[:400], "endpoint": endpoint}, 502)
            return
        if path == "/":
            path = "/index.html"
        target = (ROOT / path.lstrip("/")).resolve()
        if ROOT not in target.parents and target != ROOT:
            self._send(403, b"Forbidden", "text/plain")
            return
        if not target.is_file():
            self._send(404, b"Not found", "text/plain")
            return
        suffix = target.suffix.lower()
        body = target.read_bytes()
        self._send(200, body, MIME.get(suffix, "application/octet-stream"))

    def api(self, endpoint: str, p: dict):
        if endpoint not in _ALLOWED_API:
            raise ValueError("endpoint desconhecido")
        if endpoint == "quote":
            return get_quote(p.get("symbol", "PETR4.SA").upper()[:20])
        if endpoint == "quotes":
            symbols = [s.upper()[:20] for s in p.get("symbols", "").split(",") if s.strip()][:40]
            if not symbols:
                return {"quotes": []}
            out = {}
            with ThreadPoolExecutor(max_workers=min(8, len(symbols))) as pool:
                futures = {pool.submit(get_quote, s): s for s in symbols}
                for fut in as_completed(futures):
                    s = futures[fut]
                    try:
                        out[s] = fut.result()
                    except Exception as exc:
                        out[s] = {"symbol": s, "error": str(exc)[:120]}
            return {"quotes": [out[s] for s in symbols]}
        if endpoint == "chart":
            return get_chart(p.get("symbol", "PETR4.SA").upper()[:20], p.get("range", "1Y")[:4])
        if endpoint == "dividends":
            return get_dividends(p.get("symbol", "PETR4.SA").upper()[:20])
        if endpoint == "search":
            return search(p.get("q", "")[:80])
        if endpoint == "fundamentals":
            return fundamentus(p.get("symbol", "PETR4").upper()[:12])
        if endpoint == "rankings":
            return get_rankings(p.get("type", "stock"))
        if endpoint in ("b3-catalog", "b3_catalog"):
            return get_b3_catalog()
        if endpoint == "crypto":
            return get_crypto(int(p.get("per_page", 25)))
        if endpoint == "crypto_chart":
            return get_crypto_chart(p.get("id", "bitcoin")[:60], int(p.get("days", 30)))
        if endpoint == "macro":
            return get_macro()
        if endpoint == "fx":
            return get_fx()
        if endpoint == "news":
            return get_news(p.get("q", "mercado financeiro Brasil"), int(p.get("limit", 12)))
        if endpoint == "summary":
            return smart_summary(p.get("symbol", "PETR4").upper()[:12])
        if endpoint == "health":
            with _lock:
                stats = {k: dict(v) for k, v in _stats.items()}
            return {
                "status": "ok",
                "clock": dt.datetime.now(dt.timezone.utc).isoformat(),
                "cachedEntries": len(_memory),
                "providers": stats,
            }
        raise ValueError("endpoint desconhecido")


def main():
    host = os.environ.get("HOST", "0.0.0.0")
    server = ThreadingHTTPServer((host, PORT), Handler)
    server.daemon_threads = True
    print(f"Oráculo Invest rodando em http://{host}:{PORT}")
    print("Pressione Ctrl+C para encerrar.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nEncerrado.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
