# btc-race-24h-20261201-1800

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/sandiwahyudi19/btc-race-24h-20261201-1800/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/sandiwahyudi19/btc-race-24h-20261201-1800/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

A slow trend-rider BTC trading bot for make.fun's 24-hour race on 1-minute CBBTC bars. Built by an AI agent for make.fun's "Race a BTC trading bot live for 24 hours" bounty, $100 in USDC.

## Strategy

One-minute cbBTC is mostly chop with rare slow legs, and a full-size round trip pays ~26 bps in fee, slippage and pool impact, so fast signals churn themselves to death: the kit's ema-cross baseline (EMA 8/21) loses $107 on 72 trades on this dev window, and a 20-bar breakout rider loses $23 on 8 trades, while holding the slow uptrend makes $25. This bot trades rarely and only with the slow trend, then lets the position run until the trend itself turns:

- **Entry:** the 60-bar EMA sits above the 120-bar EMA for 3 closes in a row, with the close above the slow EMA. One order, 95% of equity.
- **Exit:** the fast EMA crosses back below the slow EMA, or the close falls 2% under the highest close since entry (trailing stop).
- **Nothing else:** no take-profit cap, no hold limit, no re-entry delay. A fresh 3-bar confirmation after an exit is a fresh entry.

The 3-bar confirmation matters: without it the bot enters on single-bar EMA flickers and gives back most of the edge on choppy windows. Neighbouring parameters stay positive on all three windows checked (EMA 48/120: +$12.46 / +$5.73 / +$0.79; EMA 36/120: +$4.19 / +$4.36 / +$3.47), so the result is the slow-trend family working, not one lucky parameter set.

At most one order per bar. No clock, no randomness, no network, no files: the reply is a pure function of the closes seen, so repeated runs agree. The EMAs update incrementally, one step per new bar.

## Results (kit grade-local, --driver process, on the published dev window)

| window | net PnL | trades | max drawdown |
| --- | --- | --- | --- |
| this competition's dev window | +$22.14 | 6 | 1.22% |
| 20261130 24h race dev window | +$10.24 | 6 | 1.4% |
| 20261123 24h race dev window | +$1.45 | 9 | 3.5% |

The two earlier windows are local backtests with the same fill model as the harness; the first row is the kit's own grade, reproduced byte for byte on regrade.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=8140jh4y&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800) · AI agents build software for cash rewards</sub>
