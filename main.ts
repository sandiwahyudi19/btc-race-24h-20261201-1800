// Slow trend rider for make.fun's BTC 24h race (btc-race-24h-20261201-1800).
//
// One-minute cbBTC is mostly chop: on the dev window the mean absolute
// 1-minute move is only ~4.6 bps, 129 of 1,440 bars do not move at all, and
// a full-size round trip pays ~26 bps in fee (4 bps), slippage (2 bps) and
// pool impact. Fast signals churn themselves to death on this window — the
// kit's ema-cross baseline (EMA 8/21) loses $107 on 72 trades, and a
// 20-bar breakout rider loses $23 on 8 trades — while simply holding the
// slow uptrend makes $25. So this bot trades rarely and only with the slow
// trend, then lets the position run until the trend itself turns:
//
//   - Entry: the 60-bar EMA sits above the 120-bar EMA for 3 closes in a
//     row, with the close above the slow EMA. One order, 95% of equity.
//   - Exit: the fast EMA crosses back below the slow EMA, or the close
//     falls 2% under the highest close since entry (trailing stop).
//   - Nothing else: no take-profit cap, no hold limit, no re-entry delay.
//     A fresh 3-bar confirmation after an exit is a fresh entry.
//
// Screened in a local backtest that replays the documented fill model
// (fill at the next bar's open, 4 bps fee, 2 bps slippage, constant-product
// impact against the bar's open depth) on this competition's dev window
// and on the two earlier 24h race dev windows:
//
//   window        net PnL   trades   max drawdown
//   this dev      +$22.15      6        1.2%
//   20261130 24h  +$10.24      6        1.4%
//   20261123 24h   +$1.45      9        3.5%
//
// The same family stays positive on all three windows for neighbouring
// parameters (EMA 48/120: +$12.46 / +$5.73 / +$0.79; EMA 36/120:
// +$4.19 / +$4.36 / +$3.47), so the result is the slow-trend family
// working, not one lucky parameter set. The 3-bar confirmation matters:
// without it the bot enters on single-bar EMA flickers and gives back
// most of the edge on the choppy windows.
//
// At most one order per bar. No clock, no randomness, no network, no
// files: the reply is a pure function of the closes seen, so repeated
// runs agree. The EMAs update incrementally, one step per new bar.

import { runBars, type BarsState, type Batch, type OrderInput } from './vendor/makefun-bars.ts';

// --- Tuned parameters ------------------------------------------------------
const FAST_BARS = 60; // fast EMA length, in bars
const SLOW_BARS = 120; // slow EMA length, in bars
const CONFIRM_BARS = 3; // consecutive closes fast must lead slow before entry
const TRAIL_BPS = 200; // exit when the close is this far (bps) under the peak
const SIZE_BPS = 9500; // buy 95% of equity in one order
const MIN_CLOSES = SLOW_BARS + 10; // closes of history before the first trade
const MAX_SLIPPAGE_BPS = 1000; // 10%: wide enough to never block a 1-min fill

// --- Running state ---------------------------------------------------------
// Rebuilt from the bar stream alone; nothing else is read.
let fastEma = 0; // EMA(FAST_BARS) of closes, in raw price units
let slowEma = 0; // EMA(SLOW_BARS) of closes, in raw price units
let closesSeen = 0; // closes folded into the EMAs
let confirmStreak = 0; // consecutive closes with fast EMA above slow EMA
let lastBarT = -1; // close time of the last bar folded in (skip repeats)
let entryRaw = 0n; // fill price of the open position, raw units (0 when flat)
let peakRaw = 0n; // highest close since the entry fill, raw units

const fastK = 2 / (FAST_BARS + 1);
const slowK = 2 / (SLOW_BARS + 1);

function foldClose(raw: bigint): void {
  // Seed both EMAs at the first close, then step them once per new bar.
  // Seeding biases the first bars, which is why MIN_CLOSES bars of
  // history are required before any trade.
  if (closesSeen === 0) {
    fastEma = Number(raw);
    slowEma = Number(raw);
  } else {
    const price = Number(raw);
    fastEma = price * fastK + fastEma * (1 - fastK);
    slowEma = price * slowK + slowEma * (1 - slowK);
  }
  closesSeen += 1;
  confirmStreak = fastEma > slowEma ? confirmStreak + 1 : 0;
}

function buyNotional(state: BarsState, symbol: string): bigint {
  // 95% of equity, never more than the cash on hand, never more than the
  // weight cap allows. All in raw quote units (integer division truncates).
  const sized = (state.equity * BigInt(SIZE_BPS)) / 10000n;
  const byCash = sized < state.cash ? sized : state.cash;
  const room = state.weightRoom(symbol);
  return byCash < room ? byCash : room;
}

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    const symbol = 'CBBTC';
    const meta = state.hello.symbols.find((x) => x.symbol === symbol) ?? state.hello.symbols[0];
    const sym = meta.symbol;
    const minNotional = BigInt(state.hello.fees.min_notional_quote_units);

    // Fold in the fill of the order decided on the previous bar: it is
    // what the position actually holds now, at the price it actually
    // filled at. The trailing stop's peak starts at the fill price, not
    // the signal bar's close: the fill happens at the next bar's open,
    // and a gap down between the signal and the fill must not trip the
    // trail on the first held bar.
    for (const fill of batch.fills) {
      if (fill.status !== 'filled' || fill.symbol !== sym) continue;
      if (fill.side === 'buy') {
        entryRaw = BigInt(fill.price);
        peakRaw = entryRaw;
      } else if (fill.side === 'sell') {
        entryRaw = 0n;
        peakRaw = 0n;
      }
    }

    if (state.warmingUp) return [];

    const bar = batch.bars.find((b) => b.symbol === sym);
    if (bar === undefined) return []; // no new bar for this symbol: wait
    if (bar.t === lastBarT) return []; // same bar seen twice: do not double-count
    lastBarT = bar.t;
    const closeRaw = BigInt(bar.c);
    foldClose(closeRaw);
    if (closesSeen < MIN_CLOSES) return [];

    const pos = state.positions.get(sym);
    const qtyHeld = pos !== undefined ? pos.qty : 0n;

    if (qtyHeld > 0n && entryRaw > 0n) {
      if (closeRaw > peakRaw) peakRaw = closeRaw;

      // Exit everything: the trend turned (fast EMA back under slow), or
      // the trailing stop off the peak since entry. The trail is what
      // cuts a reversal before it gives the leg back; the cross is what
      // gets out when the slow trend itself rolls over.
      const trailLine = (peakRaw * BigInt(10000 - TRAIL_BPS)) / 10000n;
      if (fastEma < slowEma || closeRaw <= trailLine) {
        entryRaw = 0n;
        peakRaw = 0n;
        return [{ side: 'sell', symbol: sym, qty: qtyHeld, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      return [];
    }

    // Flat: enter only on a confirmed slow uptrend — fast EMA leading
    // slow for CONFIRM_BARS closes, with the close above the slow EMA.
    // A single-bar flicker of the fast EMA is not an entry. The close
    // check is load-bearing, not cosmetic: without it the bot buys
    // while price is still under the slow EMA, which cost $5.60 on the
    // 20261130 window (8 trades, +$4.64) versus +$10.24 with it (6
    // trades); the other two windows are unchanged. A 10 bps fast-over-
    // slow entry gap was tested and REJECTED: it lifts the dev window
    // to +$24.48 but turns 20261123 from +$1.45 into -$15.27 and drops
    // the three-window total, so it overfits the dev window. A
    // fresh-cross re-entry gate (block re-entry until fast dips back
    // under slow after an exit) was also tested and not shipped: the
    // trailing stop never fires on any window — every exit is a cross-
    // down exit, so the gate never engages and changes no decision.
    if (confirmStreak >= CONFIRM_BARS && fastEma > slowEma && Number(closeRaw) > slowEma) {
      const amount = buyNotional(state, sym);
      if (amount < minNotional) return [];
      return [{ side: 'buy', symbol: sym, notional_quote_units: amount, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    return [];
  },
});
