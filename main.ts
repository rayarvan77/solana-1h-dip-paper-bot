// Solana 1H dip-buying paper bot (deterministic, paper capital only).
//
// Where a momentum bot chases strength, this one buys weakness - but only
// inside an established uptrend. Each symbol in an uptrend (EMA12 above
// EMA48) earns a small base position; when its 14-bar RSI washes out below
// 40 the position is topped up aggressively, and below 55 it is topped up
// moderately, on the view that hourly pullbacks inside a trend snap back
// faster than trends reverse. Symbols out of trend get nothing, so in a
// falling tape the bot mostly holds cash and lets buy-and-hold bleed.
// Decisions are reviewed every 4 bars; a 7% stop and an RSI blow-off
// take-profit guard the exits between reviews. Fully deterministic.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, OrderInput } from './vendor/makefun-bars.ts';

const REVIEW_EVERY = 4;        // bars between allocation reviews
const BASE_WEIGHT = 0.10;      // weight for any symbol in an uptrend
const DEEP_DIP_BONUS = 0.15;   // extra weight when RSI < 40
const MILD_DIP_BONUS = 0.08;   // extra weight when RSI < 55
const MAX_TOTAL = 0.90;        // never invest more than 90% of equity
const STOP_LOSS = 0.93;        // exit at 93% of cost
const TAKE_PROFIT = 1.18;      // trim fully at +18% if RSI is blown off
const SLIPPAGE_BPS = 300;
const DRIFT = 0.015;           // ignore adjustments under 1.5% of equity

const series = new Map<string, number[]>();

function pricesOf(symbol: string): number[] {
  let rows = series.get(symbol);
  if (!rows) { rows = []; series.set(symbol, rows); }
  return rows;
}

function emaLevel(values: number[], period: number): number {
  const alpha = 2 / (period + 1);
  let level = values[0];
  for (const value of values) level = alpha * value + (1 - alpha) * level;
  return level;
}

// Classic 14-bar RSI over hourly closes; 50 (neutral) until enough bars.
function rsi14(values: number[]): number {
  if (values.length < 15) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = values.length - 14; i < values.length; i++) {
    const change = values[i] - values[i - 1];
    if (change > 0) gains += change; else losses -= change;
  }
  if (losses === 0) return 100;
  return 100 - 100 / (1 + gains / losses);
}

function trendingUp(values: number[]): boolean {
  return values.length >= 8 && emaLevel(values, 12) > emaLevel(values, 48);
}

function desiredWeights(state: BarsState): Map<string, number> {
  const wanted = new Map<string, number>();
  for (const symbol of state.symbols.keys()) {
    const values = pricesOf(symbol);
    if (!trendingUp(values)) continue;
    const rsi = rsi14(values);
    let weight = BASE_WEIGHT;
    if (rsi < 40) weight += DEEP_DIP_BONUS;
    else if (rsi < 55) weight += MILD_DIP_BONUS;
    wanted.set(symbol, Math.min(weight, 0.25));
  }
  const total = [...wanted.values()].reduce((a, b) => a + b, 0);
  if (total > MAX_TOTAL) {
    for (const [symbol, weight] of wanted) {
      wanted.set(symbol, (weight * MAX_TOTAL) / total);
    }
  }
  return wanted;
}

// Reconcile holdings with desired weights. Sells go out first; buys are
// limited to cash already settled, since same-reply sale proceeds cannot
// fund them - the next review tops up any remainder.
function reconcile(state: BarsState, wanted: Map<string, number>): OrderInput[] {
  const equity = Number(state.equity);
  const minNotional = Number(state.hello.fees.min_notional_quote_units);
  const orders: OrderInput[] = [];
  let cashLeft = Number(state.cash);
  for (const symbol of state.symbols.keys()) {
    const held = state.positions.get(symbol);
    if (!held) continue;
    const heldValue = Number(state.value(symbol, held.qty));
    const diff = (wanted.get(symbol) ?? 0) * equity - heldValue;
    if (diff < -DRIFT * equity && heldValue > 0) {
      const qty = BigInt(Math.floor(Number(held.qty) * Math.min(1, -diff / heldValue)));
      if (qty > 0n) orders.push({ side: 'sell', symbol, qty, max_slippage_bps: SLIPPAGE_BPS });
    }
  }
  for (const [symbol, weight] of wanted) {
    const held = state.positions.get(symbol);
    const heldValue = held ? Number(state.value(symbol, held.qty)) : 0;
    const diff = weight * equity - heldValue;
    if (diff > DRIFT * equity) {
      const spend = Math.min(diff, cashLeft * 0.995, Number(state.weightRoom(symbol)));
      if (spend >= Math.max(minNotional, DRIFT * equity * 0.5)) {
        orders.push({
          side: 'buy', symbol,
          notional_quote_units: BigInt(Math.floor(spend)),
          max_slippage_bps: SLIPPAGE_BPS,
        });
        cashLeft -= spend;
      }
    }
  }
  return orders.slice(0, state.hello.caps.max_orders_per_bar);
}

// Between reviews: cut anything down 7% from cost, and bank a position
// that is up 18% with RSI above 78 before the snap-back fades.
function guardExits(state: BarsState): OrderInput[] {
  const orders: OrderInput[] = [];
  for (const [symbol, held] of state.positions) {
    const value = Number(state.value(symbol, held.qty));
    const cost = Number(held.cost);
    if (cost <= 0) continue;
    const stopped = value < STOP_LOSS * cost;
    const blownOff = value > TAKE_PROFIT * cost && rsi14(pricesOf(symbol)) > 78;
    if (stopped || blownOff) {
      orders.push({ side: 'sell', symbol, qty: held.qty, max_slippage_bps: SLIPPAGE_BPS });
    }
  }
  return orders;
}

await runBars({
  onBatch(state, batch) {
    for (const bar of batch.bars) {
      const info = state.symbols.get(bar.symbol);
      if (info) pricesOf(bar.symbol).push(Number(bar.c) / 10 ** info.price_scale);
    }
    if (state.warmingUp) return [];
    const exits = guardExits(state);
    if (exits.length > 0) return exits;
    const tradableSeq = state.seq - state.warmupBars;
    if (tradableSeq % REVIEW_EVERY !== 0) return [];
    return reconcile(state, desiredWeights(state));
  },
});
