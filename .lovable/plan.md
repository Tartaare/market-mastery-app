# Plan : Polymarket Paper Trading Pro

## 1. Données Polymarket (CLOB API)

Proxy serveur (`/api/public/poly/*`) pour contourner CORS et taper :
- `https://gamma-api.polymarket.com/markets?tag_slug=crypto-prices&active=true` → liste des marchés UP/DOWN BTC/ETH/SOL/XRP avec slug, dates, target price, condition_id, token_ids (YES/NO).
- `https://clob.polymarket.com/book?token_id=...` → orderbook complet (bids/asks/sizes).
- `https://clob.polymarket.com/prices-history?market=...&interval=1h` → historique prix YES.
- `https://clob.polymarket.com/trades?market=...` → derniers trades (tape).
- `https://clob.polymarket.com/markets/{condition_id}` → metadata détaillée + résolution.

Polling : markets 30s, orderbook 2s, trades 3s, history 60s. Cache mémoire serveur.

Sous-jacent crypto : Binance WSS `wss://stream.binance.com:9443/ws/btcusdt@trade/ethusdt@trade/...` côté client pour ticks live + REST klines pour candles historiques (1m/5m/15m/1h/4h/1d).

## 2. Charting (TradingView Lightweight Charts v4)

Composant `<TVChart>` avec :
- Candlesticks + volume + ligne target Polymarket (price-to-beat).
- Overlay prix YES Polymarket (axe secondaire).
- Timeframes 1m/5m/15m/1h/4h/1d, replay/pause.
- Outils de dessin : trendline, horizontale, fib retracement, rectangle (impl maison via `series.setMarkers` + canvas overlay).
- Indicateurs maison : EMA, SMA, RSI, MACD, Bollinger, VWAP, ATR (lib `src/lib/indicators.ts`).
- Crosshair partagé, tooltip OHLCV + prix YES + odds implicites.

## 3. Order book & Trading

UI orderbook style Polymarket : bids/asks YES + NO, depth chart, spread, mid.
Types d'ordres (moteur de matching local sur orderbook réel) :
- **Market** : remplit contre asks/bids réels, slippage calculé, fills partiels possibles.
- **Limit** : reste en attente, exécuté quand le book croise le prix (poll orderbook + trades pour matcher).
- **One-tap** (quick-buy YES/NO à 1¢/5¢/10¢/25¢ + montant USDC custom).
- **Stop-loss / Take-profit** sur position ouverte.
Fees Polymarket (0% spot mais slippage réel sur depth).

## 4. Portefeuille & PnL

- Positions YES/NO avec avg price, mark price (mid orderbook), uPnL, rPnL.
- Equity curve, exposure par marché/asset, Sharpe, win-rate, max drawdown.
- Historique trades exportable CSV/JSON.
- Settlement automatique à la résolution (lecture status Polymarket).

## 5. Historique des marchés résolus

Route `/history` : liste marchés `closed=true` avec :
- Chart sous-jacent + ligne target + zone résolution.
- Replay tick-by-tick (slider temporel) du book + prix YES.
- Stats : volume, OI, nombre de traders, prix final.

## 6. Backtester & Algo Lab

Route `/lab` avec éditeur Monaco multi-onglets :
- **JavaScript/TypeScript** : sandbox Web Worker, API `ctx.candles, ctx.book, ctx.position, ctx.buy(), ctx.sell(), ctx.limit()`.
- **Python** : Pyodide (WASM, lazy-load ~10MB au premier run) + numpy/pandas, mêmes APIs exposées via `pyodide.globals`.
- **Pine-like DSL** : parser maison (`src/lib/pine/`) supportant `study`, `input`, `plot`, `crossover`, `ema`, `rsi`, `strategy.entry/exit`. Transpilé vers JS interne.

Runtime :
- Backtest sur klines historiques Binance + replay orderbook Polymarket (si dispo).
- Résultats : equity curve, drawdown, Sharpe, Sortino, profit factor, win-rate, trades log, heatmap.
- **Live paper-trade** : un bot tourne en Web Worker, exécute sur prix live, alimente le portfolio "bot".
- **Leaderboard local** : classement strats par Sharpe/PnL stocké en localStorage.
- Alertes browser (Notification API) sur signaux.

## 7. UI/UX

- Theme dark Polymarket (yellow accent #FFD93D, vert #00C896, rouge #FF4D6D).
- Layout pro : sidebar nav, header avec equity live, command palette (cmd+k) pour marchés/actions.
- Responsive desktop-first, mobile simplifié.
- Notifications toast (fills, résolutions, alertes algo).
- Shortcuts clavier (B buy, S sell, ESC cancel, 1-4 quick amounts).

## Détails techniques

**Stack ajouts** : `lightweight-charts`, `@monaco-editor/react`, `pyodide` (CDN lazy), `comlink` (Web Worker RPC), `zod`.

**Server routes** (`src/routes/api/public/poly/*.ts`) :
- `markets.ts`, `book.ts`, `history.ts`, `trades.ts` — proxy + cache 2-60s selon endpoint, CORS ouvert, validation Zod.
- Binance proxy `binance/klines.ts` pour éviter rate-limit client.

**Stores** : refacto `src/lib/store.tsx` en plusieurs slices (markets, book, positions, orders, bots, settings) avec `useSyncExternalStore` pour perfs.

**Web Workers** :
- `workers/matcher.ts` — moteur de matching limit orders contre book/trades live.
- `workers/strategy.ts` — exécute user code (JS/Pine compilé), reçoit ticks via Comlink.
- `workers/pyodide.ts` — instance Pyodide isolée par bot.

**Persistance** : localStorage versionné (`pmpt:v2:*`), export/import JSON complet.

## Hors-scope (à demander si besoin)
- Vrai compte Polymarket (lecture-écriture on-chain) — on reste 100% paper.
- TradingView Charting Library officielle (licence requise).
- Comptes utilisateurs multi-device (pas de Lovable Cloud activé) — tout en local.

## Livraison en phases (j'enchaîne sans pause)
1. Proxy Polymarket + Binance + refacto fetch markets réels.
2. Orderbook UI + moteur market/limit + types d'ordres.
3. TVChart + indicateurs + overlay YES.
4. Historique résolus + replay.
5. Lab : éditeur + runtime JS + backtester + leaderboard.
6. Pyodide + Pine DSL + live bots + alertes.
7. Polish UI, shortcuts, command palette, exports.
