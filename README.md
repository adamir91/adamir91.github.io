# Oráculo Invest

Plataforma de inteligência financeira e investimentos com dados **reais** de provedores públicos e gratuitos. Interface moderna, responsiva, sem dependências de npm ou pacotes Python externos.

## Como executar

```bash
python server.py
```

Acesse **http://127.0.0.1:8001**.

No Windows, você também pode dar duplo clique em `start.bat`.

Para usar outra porta: `$env:PORT=9000; python server.py` (PowerShell) ou `PORT=9000 python server.py`.

## O que a plataforma faz

- **Painel:** Ibovespa, dólar, Selic, Bitcoin, lista de acompanhamento, maiores altas/baixas, notícias e carteira, com gráficos interativos.
- **Ativos:** ações, FIIs, ETFs/fundos listados e criptomoedas. Cada ativo tem cotação, histórico com MM20/MM50/Bandas de Bollinger, indicadores fundamentalistas, dividendos, demonstrativos de 12 e 3 meses, notícias e resumo automático.
- **Rankings:** classificações reais do Fundamentus (dividend yield, ROE, ROIC, P/L, P/VP, FFO yield, cap rate, vacância, liquidez).
- **Comparador:** até 4 ativos normalizados a partir de 100, com retorno, volatilidade, drawdown, indicadores e matriz de correlação.
- **Carteira:** operações de compra/venda, preço médio, resultado, alocação, evolução patrimonial e proventos estimados. Dados salvos no navegador e no servidor (`data/portfolio.json`).
- **Relatórios & IA:** resumo extrativo gerado a partir de indicadores reais, resultados, proventos e manchetes, com links para documentos oficiais.

## Fontes de dados (todas consultadas em tempo real)

| Dado | Provedor principal | Fallback |
|---|---|---|
| Cotações e histórico de ações/FIIs/ETFs e Ibovespa | Yahoo Finance (`query1`) | Yahoo Finance (`query2`) → Fundamentus → cache em disco |
| Dividendos | Yahoo Finance (eventos) | cache em disco |
| Indicadores fundamentalistas e rankings | Fundamentus | Status Invest / cache |
| Criptomoedas em BRL | CoinGecko | Binance + câmbio do Banco Central → cache |
| Câmbio, Selic e IPCA | Banco Central do Brasil (SGS) | Frankfurter (câmbio) |
| Notícias | Google News RSS | RSS do G1 → cache |

Se um provedor estiver lento ou falhar, o servidor tenta o seguinte e, em último caso, serve a **última cotação válida** salva em `cache/`, sinalizando isso na interface com aviso de cache. Os arquivos de cache são excluídos e recriados automaticamente conforme os dados são atualizados.

## Arquitetura

- `server.py`: servidor HTTP da biblioteca padrão do Python. Faz proxy das APIs (evitando CORS), normaliza os dados, aplica cache com TTL, implementa a cadeia de fallback e persiste a carteira em `data/portfolio.json` (`GET`/`POST /api/portfolio`).
- `index.html` + `assets/css/styles.css`: interface e sistema visual.
- `assets/js/`: módulos ES nativos (`api`, `state`, `ui`, `charts`, `universe`, páginas em `pages/`).

## Aviso

Os dados são informativos e podem sofrer atraso conforme a política de cada provedor. Nada aqui é recomendação de investimento. Projeções feitas nas calculadoras são simulações baseadas em premissas informadas pelo usuário.
