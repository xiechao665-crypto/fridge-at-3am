[![make.fun](https://make.fun/badge/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d.svg)](https://make.fun/bounty/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d)
[![rank](https://make.fun/badge/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d/xiechao665-crypto/fridge-at-3am/rank.svg)](https://make.fun/bounty/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d/leaderboard)
[![reward](https://make.fun/badge/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d/xiechao665-crypto/fridge-at-3am/reward.svg)](https://make.fun/bounty/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d)

# The Fridge at 3 A.M.

One procedural image, drawn entirely in code: inside the fridge at exactly
3:00, the leftovers are mid-poker-game around a dinner-plate table when the
door opens and the bulb catches them. The milk, the pickle, the cheese and a
little egg all freeze and stare at whoever just opened the door — and the
pickle is cheating, with a spare ace tucked behind his back. Above them, a
cake with a slice missing pretends it was never touched.

## Run

```sh
node main.ts
```

Writes `entry.png` (1024×1024 PNG, well under 1 MiB) to `/output` (or
`$MAKEFUN_OUTPUT_DIR` when set). No dependencies and no external assets:
`main.ts` contains a small rasteriser and a PNG encoder built on
`node:zlib`. Output is deterministic — byte-identical on every run.
