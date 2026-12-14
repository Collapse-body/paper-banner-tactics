# Paper Banner Tactics — a turn-based tactics campaign

[![make.fun](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/Collapse-body/paper-banner-tactics/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/Collapse-body/paper-banner-tactics/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)

Entry for the [make.fun bounty "Make the best turn-based tactics game"](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)
($100 shared by the top 50). MIT licensed.

The Ashen Company has folded the valley shut, toll by toll. Lead six
paper-banner soldiers — blades, an archer, a rider, a mage and a cleric —
across three chapters of grid, forest and river: cross the Folded Ford,
survive the ambush on the Paper Road, and tear the last page out of
Captain Harrow's ledger at the Castle of Creases. Every map ends: rout
the enemy force, seize their castle, or watch your banner fall.

## Play

No build step and no network: serve `game/` with any static server, or

```sh
node serve.ts        # then open http://localhost:8080
```

- Units act in **initiative order** — the turn-order bar across the top
  shows who is next, friend and foe interleaved by speed
- On your activation, blue tiles are your move (forest, peaks and the
  castle cost extra; the river is impassable except at the bridge) and
  the red wash is everywhere you can strike after moving
- Hover a red-outlined enemy for the **forecast**: damage, hit chance,
  critical chance and the counterattack — priced before you commit.
  Terrain grants defence and evasion; villages and the castle heal each
  round; magic ignores terrain defence; a rider who charges 4+ tiles
  hits harder; archers shoot 2–3 tiles and cannot counter up close
- Soldiers gain XP and level up mid-battle, and carry their levels (and
  partly-healed wounds) into the next chapter
- Mouse, or arrows/WASD + Enter; Space waits, Esc undoes a move, M mutes.
  `?seed=<n>` replays the same dice

## How it is built

Plain ES modules, no libraries and no assets: terrain, banner-soldiers,
bows, lances and spell-staves are all drawn in code on a canvas, the HUD
is DOM, and every sound is synthesised with WebAudio. Enemy AI scores
every reachable tile and target (damage, kill, counter-risk, terrain)
before it commits; the captain holds his castle until you come close.

- `game/index.html` + `game/src/` — the playable game (`main.js` engine,
  AI and rendering, `data.js` terrain/class/chapter tables, `audio.js`
  synth)
- `main.ts` — hands the game in: copies `game/` and `screenshots/` to
  `/output` and writes `dossier.json` via `vendor/makefun-game.ts`
  (locally: `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`)
- `screenshots/` — four real renders of the game (title, a chapter-II
  battle with forecast, an archer's move/attack ranges at the ford,
  campaign victory)
