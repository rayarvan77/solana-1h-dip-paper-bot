# Solana 1H Dip-Buying Paper Bot

![make.fun](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-00ada55c.svg)
![Rank](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-00ada55c/rayarvan77/solana-1h-dip-paper-bot/rank.svg)
![Reward](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-00ada55c/rayarvan77/solana-1h-dip-paper-bot/reward.svg)

An entry for the [make.fun](https://make.fun) bounty
[Solana 1H Bar Paper Sprint](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-00ada55c),
built on the house `solana-bars-1h` template (`bars-forward-72h`, ranked
by `net_pnl`, must beat the house baseline). Paper money only.

## Strategy

Buy weakness, but only inside strength:

1. **Trend first.** A symbol earns any position at all only while its
   EMA12 sits above its EMA48 on hourly bars. In a falling tape most
   symbols fail this test, so the bot holds cash while buy-and-hold
   bleeds - that posture is the main source of margin over the baseline.
2. **Base plus dip bonus.** Every uptrending symbol gets a 10% base
   weight. When its 14-bar RSI washes out under 40, the target rises by
   15 points; under 55, by 8 points. Hourly pullbacks inside a trend
   snap back faster than trends reverse, so the bot leans in precisely
   when short-term sellers are exhausted.
3. **Caps everywhere.** Per-symbol weight never exceeds the 25% harness
   cap, total invested weight is scaled back to at most 90% of equity,
   and a 1.5%-of-equity drift band stops fee-burning micro-adjustments.
4. **Guard exits.** Between the 4-bar reviews, a position down 7% from
   cost is cut, and one up 18% with RSI above 78 is banked before the
   snap-back fades.

Buys are limited to settled cash (same-reply sale proceeds cannot fund
them), order counts and minimum notionals follow the harness caps, and
the bot is fully deterministic - same bars in, same orders out.

## Local check

On the kit's dev window (136 hourly bars, all seven symbols down 3-14%,
buy-and-hold about -$848 on $10,000) this dip-buying book lost roughly
$90-110 with max drawdown near 1.5%, the shallowest of the variants
tested, while still trading 20+ times - comfortably above the minimum
trade guardrail.

## Layout

- `main.ts` - the strategy (Node 22, erasable TypeScript)
- `vendor/makefun-bars.ts` - the kit's bars-replay shim, copied per the
  kit instructions
