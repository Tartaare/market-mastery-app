Objectif principal :
reproduire fidèlement le comportement de trading de Polymarket, pas seulement l’interface. Le simulateur doit donner l’impression d’utiliser la vraie plateforme, avec les mêmes notions de prix-probabilité, carnet d’ordres, ordres limités, statuts d’exécution, PnL, résolution et historique. Voici mes idées, ajoute tout ce qui te parait pertinent et que j'aurais oublié de mentionner.

Polymarket CLOB API (vrais marchés + carnet d'ordres réel)
On récupère les vrais markets UP/DOWN de Polymarket via l'API CLOB (orderbook, trades, prix mid/last, volume). Plus fidèle, mais les marchés disponibles dépendent de ce que Polymarket liste réellement.

Contraintes fonctionnelles :
- Modélise les entités Market, Event, Outcome, Token, Order, Fill, Position, Trade, Portfolio, Resolution, FeeProfile, OrderBookSnapshot, PriceHistoryPoint.
- Supporte les marchés binary Up/Down et, de façon générique, les marchés à deux outcomes avec prix entre 0 et 1.
- Affiche les prix comme Polymarket : midpoint du spread par défaut, et dernier trade si le spread est trop large.
- Implémente un carnet bid/ask en temps réel, avec profondeur, spread, best bid, best ask, last trade, partial fills, market impact et slippage.
- Implémente tous les types d’ordres nécessaires pour coller à Polymarket : GTC, GTD, FOK, FAK, post-only, annulation d’ordre, annulation par marché, annulation totale.
- Implémente la logique de market order comme un limit order marketable exécuté contre la meilleure liquidité disponible.
- Valide les tick sizes, les tailles minimales, les expirations, les balances disponibles et les montants réservés par les ordres ouverts.
- Simule les frais taker selon la catégorie du marché, avec frais calculés au match, fee maker à zéro et arrondi de précision réaliste.
- Gère les positions ouvertes, fermées et redeemable, avec avgPrice, currentValue, cashPnl, realizedPnl, percentPnl et historique complet des trades.
- Gère la résolution des marchés : état open, resolving, resolved, redeemable, redeemed. Un token gagnant doit se convertir en 1 unité de collateral simulée ; un token perdant vaut 0.
- Pour les marchés 5m et 15m, stocke le prix de départ de la fenêtre, le prix courant, le prix à battre, le moment exact de clôture et la logique de résolution Up/Down.
- Prévois une couche de replay historique : enregistre chaque snapshot de carnet, chaque trade et chaque changement de prix pour pouvoir rejouer un marché à l’identique.
- Prévois une couche temps réel via WebSocket avec reconnection, resync, anti-désynchronisation et horodatage monotone.

- Carnet d'ordres + ordres Market / Limit / One-tap

- Order book réaliste (synth ou Polymarket), market/limit, annulation, fills partiels.

- Historique marchés résolus + replay

- Page historique avec chart du sous-jacent, target, résultat. Mode replay tick-by-tick.

- Backtester avec equity curve, drawdown, Sharpe, trades log

- Moteur de backtest sur données historiques crypto + UI metrics.

- Paper-trade live des algos + alertes + leaderboard stratégies

- Bot runner live, notifications, classement local des stratégies.

Open-source, candles/volume/lignes, on code nous-mêmes RSI/MACD/EMA. Recommandé — pas de licence.
Contraintes UI :
- TradingView Lightweight Charts (gratuit, candlesticks + indicateurs custom)
- Crée une page Browse avec recherche, filtres, catégories, tendances, volume, liquidité, ending soon et marchés actifs.
- Crée une page Market Detail avec chart, carnet, spread, last trade, volume, règles, source de résolution, état du marché et flux live.
- Crée un order ticket avec side, size, price, type d’ordre, post-only, GTD expiry, frais estimés et validation inline.
- Crée une page Portfolio avec positions ouvertes, positions fermées, PnL réalisé / non réalisé, valeur totale, ordres ouverts, historique des trades et marchés redeemable.
- Crée un panneau d’activité live qui reflète les fills et les mises à jour de carnet en temps réel.
- L’interface doit être très proche d’un terminal de trading sobre, dense, rapide, et optimisée pour l’usage mobile et desktop.
- Attention, quand on ouvre un marché en cours: il faut afficher correctement le prix (même passé) + target, etc. afin que l'utilisateur comprenne bien l'évolution du marché, la target, l'état, etc.

Contraintes techniques :
- Sépare clairement ingestion des données, moteur de matching, portefeuille, résolution, et couche UI.
- Le moteur doit être déterministe et testable.
- Ajoute des tests unitaires et d’intégration pour : matching, fills partiels, post-only, GTD expiration, calcul de PnL, frais, résolution, et replay historique.
- Ajoute un mode “simulation speed” pour rejouer un marché plus vite ou plus lentement.

Critères d’acceptation :
- Un utilisateur doit pouvoir ouvrir un marché, voir un carnet réaliste, placer un ordre, le voir se remplir partiellement ou totalement, suivre son PnL en direct, puis voir la position se résoudre et devenir redeemable.
- La simulation doit produire des résultats cohérents avec les règles de marché, les contraintes de carnet et les frais.
- L’UI doit rester fidèle, stable et réactive même lors de mises à jour fréquentes du carnet.