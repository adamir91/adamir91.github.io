// Cliente da camada de dados (mesma origem; o servidor faz proxy/cache/fallback).
const MEM = new Map();

export const API = {
  async get(endpoint, params = {}, opts = {}) {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') query.set(k, String(v));
    });
    const url = '/api/' + endpoint + (query.toString() ? '?' + query.toString() : '');
    const ttl = opts.ttl ?? 0;
    if (ttl > 0 && MEM.has(url) && Date.now() - MEM.get(url).t < ttl) return MEM.get(url).v;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    try {
      const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
      let json;
      try { json = await res.json(); } catch { throw new Error('Resposta inválida do servidor de dados'); }
      if (!res.ok || json.error) throw new Error(json.error || 'Falha na consulta (' + res.status + ')');
      if (ttl > 0) MEM.set(url, { t: Date.now(), v: json });
      return json;
    } finally {
      clearTimeout(timer);
    }
  },

  quote(symbol) { return this.get('quote', { symbol }); },
  quotes(symbols) { return this.get('quotes', { symbols: symbols.join(',') }); },
  chart(symbol, range = '1Y') { return this.get('chart', { symbol, range }); },
  dividends(symbol) { return this.get('dividends', { symbol }); },
  fundamentals(symbol) { return this.get('fundamentals', { symbol }); },
  rankings(type = 'stock') { return this.get('rankings', { type }); },
  crypto(n = 25) { return this.get('crypto', { per_page: n }); },
  cryptoChart(id, days = 30) { return this.get('crypto_chart', { id, days }); },
  macro() { return this.get('macro'); },
  fx() { return this.get('fx'); },
  news(q, limit = 12) { return this.get('news', { q, limit }); },
  summary(symbol) { return this.get('summary', { symbol }); },
  search(q) { return this.get('search', { q }); },

  clearCache() { MEM.clear(); },
};
