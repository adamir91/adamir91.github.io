// Universo de ativos negociados (tickers reais da B3 e IDs reais do CoinGecko).
const S = (symbol, name, sector) => ({ symbol, name, sector, type: 'stock' });
const F = (symbol, name, segment) => ({ symbol, name, sector: segment, type: 'fii' });
const E = (symbol, name, segment) => ({ symbol, name, sector: segment, type: 'fund' });

export const STOCKS = [
  S('PETR4.SA', 'Petrobras PN', 'Petróleo & Gás'), S('PETR3.SA', 'Petrobras ON', 'Petróleo & Gás'),
  S('VALE3.SA', 'Vale ON', 'Mineração'), S('PRIO3.SA', 'Prio ON', 'Petróleo & Gás'),
  S('RRRP3.SA', '3R Petroleum ON', 'Petróleo & Gás'), S('RECV3.SA', 'PetroReconcavo ON', 'Petróleo & Gás'),
  S('ITUB4.SA', 'Itaú Unibanco PN', 'Financeiro'), S('ITUB3.SA', 'Itaú Unibanco ON', 'Financeiro'),
  S('BBDC4.SA', 'Bradesco PN', 'Financeiro'), S('BBAS3.SA', 'Banco do Brasil ON', 'Financeiro'),
  S('BPAC11.SA', 'BTG Pactual UNT', 'Financeiro'), S('SANB11.SA', 'Santander UNT', 'Financeiro'),
  S('BBSE3.SA', 'BB Seguridade ON', 'Seguros'), S('PSSA3.SA', 'Porto Seguro ON', 'Seguros'),
  S('CXSE3.SA', 'Caixa Seguridade ON', 'Seguros'), S('B3SA3.SA', 'B3 ON', 'Financeiro'),
  S('ABEV3.SA', 'Ambev ON', 'Consumo'), S('WEGE3.SA', 'WEG ON', 'Industrial'),
  S('LREN3.SA', 'Lojas Renner ON', 'Varejo'), S('MGLU3.SA', 'Magazine Luiza ON', 'Varejo'),
  S('NTCO3.SA', 'Natura ON', 'Consumo'), S('VVAR3.SA', 'Vivara ON', 'Varejo'),
  S('CVCB3.SA', 'CVC Brasil ON', 'Turismo'), S('HAPV3.SA', 'Hapvida ON', 'Saúde'),
  S('RDOR3.SA', 'Rede D’Or ON', 'Saúde'), S('FLRY3.SA', 'Fleury ON', 'Saúde'),
  S('ELET3.SA', 'Eletrobras ON', 'Energia'), S('ELET6.SA', 'Eletrobras PN', 'Energia'),
  S('CMIG4.SA', 'Cemig PN', 'Energia'), S('EGIE3.SA', 'Engie Brasil ON', 'Energia'),
  S('SBSP3.SA', 'Sabesp ON', 'Saneamento'), S('ALUP11.SA', 'Alupar UNT', 'Energia'),
  S('UGPA3.SA', 'Ultrapar ON', 'Combustíveis'), S('EMBR3.SA', 'Embraer ON', 'Aeroespacial'),
  S('JBSS3.SA', 'JBS ON', 'Alimentos'), S('BRFS3.SA', 'BRF ON', 'Alimentos'),
  S('MRFG3.SA', 'Marfrig ON', 'Alimentos'), S('BEEF3.SA', 'Minerva ON', 'Alimentos'),
  S('SMFT3.SA', 'Smart Fit ON', 'Serviços'), S('VIVT3.SA', 'Telefônica Vivo ON', 'Telecom'),
  S('TIMS3.SA', 'TIM ON', 'Telecom'), S('TOTS3.SA', 'Totvs ON', 'Tecnologia'),
  S('LWSA3.SA', 'Locaweb ON', 'Tecnologia'), S('INTB3.SA', 'Intelbras ON', 'Tecnologia'),
  S('RAIL3.SA', 'Rumo ON', 'Logística'), S('CCRO3.SA', 'CCR ON', 'Infraestrutura'),
  S('ECOR3.SA', 'Ecorodovias ON', 'Infraestrutura'), S('RENT3.SA', 'Localiza ON', 'Locação'),
  S('MOVI3.SA', 'Movida ON', 'Locação'), S('SLCE3.SA', 'SLC Agrícola ON', 'Agronegócio'),
  S('AGRO3.SA', 'BrasilAgro ON', 'Agronegócio'), S('CSNA3.SA', 'CSN ON', 'Siderurgia'),
  S('GGBR4.SA', 'Gerdau PN', 'Siderurgia'), S('GOAU4.SA', 'Metalúrgica Gerdau PN', 'Siderurgia'),
  S('USIM5.SA', 'Usiminas PNA', 'Siderurgia'),
  S('ITSA4.SA', 'Itaúsa PN', 'Financeiro'), S('TAEE11.SA', 'Taesa UNT', 'Energia'),
  S('TRPL4.SA', 'Transmissão Paulista PN', 'Energia'), S('CPLE6.SA', 'Copel PN', 'Energia'),
  S('SAPR11.SA', 'Sanepar UNT', 'Saneamento'), S('KLBN11.SA', 'Klabin UNT', 'Papel & Celulose'),
  S('SUZB3.SA', 'Suzano ON', 'Papel & Celulose'), S('CSAN3.SA', 'Cosan ON', 'Energia & Commodities'),
  S('VBBR3.SA', 'Vibra Energia ON', 'Combustíveis'), S('EQTL3.SA', 'Equatorial ON', 'Energia'),
  S('ENEV3.SA', 'Eneva ON', 'Energia'), S('MULT3.SA', 'Multiplan ON', 'Shoppings'),
  S('ALOS3.SA', 'Allos ON', 'Shoppings'), S('CYRE3.SA', 'Cyrela ON', 'Construção Civil'),
  S('MRVE3.SA', 'MRV ON', 'Construção Civil'), S('RADL3.SA', 'Raia Drogasil ON', 'Varejo'),
];

export const FIIS = [
  F('HGLG11.SA', 'CSHG Logística', 'Logística'), F('HGBS11.SA', 'Hedge Brasil Shopping', 'Shoppings'),
  F('HGRE11.SA', 'CSHG Real Estate', 'Híbrido'), F('HGRU11.SA', 'CSHG Primária', 'Renda Urbana'),
  F('HACT11.SA', 'CSHG Ativo', 'Logística'), F('HFOF11.SA', 'Hedge Brazil Fund of Funds', 'Fundos de FIIs'),
  F('KNRI11.SA', 'Kinea Renda Imobiliária', 'Híbrido'), F('KNIP11.SA', 'Kinea Índices de Preços', 'Híbrido'),
  F('MXRF11.SA', 'Maxi Renda', 'Híbrido'), F('VISC11.SA', 'Vinci Shopping Centers', 'Shoppings'),
  F('VINO11.SA', 'Vinci Offices', 'Escritórios'), F('VILG11.SA', 'Vinci Logística', 'Logística'),
  F('VGHF11.SA', 'Valora Hedge Fund', 'Híbrido'), F('CSHG11.SA', 'CSHG Imobiliário FOF', 'Fundos de FIIs'),
  F('HSML11.SA', 'HSI Malls', 'Shoppings'), F('HCTR11.SA', 'Hectare CE', 'Híbrido'),
  F('GALG11.SA', 'Galena Logística', 'Logística'), F('GGRC11.SA', 'GGRCorp', 'Logística'),
  F('GGRI11.SA', 'GGR Income', 'Híbrido'), F('RBRP11.SA', 'RBR Properties', 'Híbrido'),
  F('RBRL11.SA', 'RBR Logística', 'Logística'), F('BCFF11.SA', 'BTG Pactual FOF', 'Fundos de FIIs'),
  F('BCHF11.SA', 'BCG II Hedge FOF', 'Fundos de FIIs'), F('IRDM11.SA', 'Iridium', 'Híbrido'),
  F('DIVO11.SA', 'Dividendos', 'Híbrido'), F('XPLG11.SA', 'XP Log', 'Logística'),
  F('XPML11.SA', 'XP Malls', 'Shoppings'), F('ALZR11.SA', 'Alianza Trust', 'Logística'),
  F('TRXF11.SA', 'TRX Real Estate', 'Híbrido'), F('LVBI11.SA', 'Livian VBI', 'Logística'),
  F('KNCR11.SA', 'Kinea Rendimentos Imobiliários', 'Renda Fixa'),
  F('BTLG11.SA', 'BTG Pactual Logística', 'Logística'),
  F('BRCO11.SA', 'Bresco Logística', 'Logística'),
  F('CPTS11.SA', 'Capitania Securities', 'Fundos de FIIs'),
  F('HGCR11.SA', 'CSHG Recebíveis Imobiliários', 'Renda Fixa'),
  F('RECR11.SA', 'RBR Recebíveis Imobiliários', 'Renda Fixa'),
];

export const FUNDS = [
  E('BOVA11.SA', 'iShares Ibovespa', 'ETF · Ibovespa'), E('BOVV11.SA', 'iShares Ibovespa VL', 'ETF · Ibovespa'),
  E('IVVB11.SA', 'iShares S&P 500', 'ETF · S&P 500'), E('SMAL11.SA', 'iShares Small Caps', 'ETF · Small Caps'),
  E('XBOV11.SA', 'XP ETF Ibovespa', 'ETF · Ibovespa'), E('WRLD11.SA', 'iShares MSCI World', 'ETF · MSCI World'),
  E('HASH11.SA', 'Hashdex Nasdaq Crypto', 'ETF · Cripto'),
];

export const CRYPTO = [
  { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' }, { id: 'ethereum', symbol: 'ETH', name: 'Ethereum' },
  { id: 'solana', symbol: 'SOL', name: 'Solana' }, { id: 'binancecoin', symbol: 'BNB', name: 'BNB' },
  { id: 'ripple', symbol: 'XRP', name: 'XRP' }, { id: 'cardano', symbol: 'ADA', name: 'Cardano' },
  { id: 'dogecoin', symbol: 'DOGE', name: 'Dogecoin' }, { id: 'avalanche-2', symbol: 'AVAX', name: 'Avalanche' },
  { id: 'chainlink', symbol: 'LINK', name: 'Chainlink' }, { id: 'polkadot', symbol: 'DOT', name: 'Polkadot' },
  { id: 'litecoin', symbol: 'LTC', name: 'Litecoin' }, { id: 'uniswap', symbol: 'UNI', name: 'Uniswap' },
  { id: 'shiba-inu', symbol: 'SHIB', name: 'Shiba Inu' }, { id: 'bitcoin-cash', symbol: 'BCH', name: 'Bitcoin Cash' },
  { id: 'stellar', symbol: 'XLM', name: 'Stellar' }, { id: 'near', symbol: 'NEAR', name: 'NEAR Protocol' },
  { id: 'aptos', symbol: 'APT', name: 'Aptos' }, { id: 'cosmos', symbol: 'ATOM', name: 'Cosmos' },
  { id: 'monero', symbol: 'XMR', name: 'Monero' }, { id: 'internet-computer', symbol: 'ICP', name: 'Internet Computer' },
];

export const ALL = [...STOCKS, ...FIIS, ...FUNDS];

export function find(symbol) {
  const s = String(symbol || '').toUpperCase();
  return ALL.find(a => a.symbol === s || a.symbol === s + '.SA') || null;
}
export function meta(symbol) {
  return find(symbol) || { symbol: String(symbol).toUpperCase(), name: symbol, sector: 'Ativo', type: 'stock' };
}
export function byType(type) {
  return ALL.filter(a => a.type === type);
}
export function searchLocal(term) {
  const t = String(term || '').toLowerCase().trim();
  if (!t) return ALL.slice(0, 20);
  return ALL.filter(a => a.symbol.toLowerCase().includes(t) || a.name.toLowerCase().includes(t) || a.sector.toLowerCase().includes(t)).slice(0, 20);
}
export function cryptoSymbol(id) {
  return CRYPTO.find(c => c.id === id);
}

// Destaques exibidos quando a busca está vazia (apenas ativos com cotação real).
export const FEATURED = {
  stock: ['PETR4.SA', 'VALE3.SA', 'ITUB4.SA', 'BBAS3.SA', 'WEGE3.SA', 'ELET3.SA',
    'B3SA3.SA', 'ABEV3.SA', 'PRIO3.SA', 'RDOR3.SA', 'LREN3.SA', 'TOTS3.SA'],
  fii: ['HGLG11.SA', 'MXRF11.SA', 'KNRI11.SA', 'XPLG11.SA', 'XPML11.SA', 'VISC11.SA',
    'HGRE11.SA', 'GALG11.SA', 'GGRC11.SA', 'BTLG11.SA', 'IRDM11.SA', 'DIVO11.SA'],
  fund: ['BOVA11.SA', 'IVVB11.SA', 'SMAL11.SA', 'XBOV11.SA', 'WRLD11.SA', 'HASH11.SA', 'BOVV11.SA'],
};

const CLASS_LABELS = { '3': 'ON', '4': 'PN', '5': 'PNA', '6': 'PN', '8': 'PND', '11': 'UNT', '12': 'UNT' };

// Metadados para qualquer papel do catálogo da B3, incluindo variações ON/PN/UNT
// ausentes da lista local (ex.: TAEE3, SAPR3 derivados de TAEE11/SAPR11).
export function b3Meta(symbol) {
  const raw = String(symbol || '').replace(/\.SA$/i, '').toUpperCase();
  const direct = find(raw);
  if (direct) return direct;
  const match = /^([A-Z]{4})(\d{1,2})$/.exec(raw);
  if (!match) return { symbol: raw + '.SA', name: raw, sector: 'B3', type: 'stock' };
  const root = match[1];
  const label = CLASS_LABELS[match[2]] || match[2];
  const base = find(root + '4.SA') || find(root + '3.SA') || find(root + '11.SA');
  const company = base ? base.name.replace(/\s+(ON|PN|PNA|PNB|PNC|PND|UNT)\s*$/i, '') : root;
  return {
    symbol: raw + '.SA',
    name: `${company} ${label}`,
    sector: base ? base.sector : 'B3',
    type: base && base.type === 'fii' ? 'fii' : 'stock',
  };
}
