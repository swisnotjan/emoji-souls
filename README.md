# ⚔️ Emoji Souls — the Meadow of Fading Light

A 2D top-down souls-like demo that runs entirely in the browser. Three.js rendering,
Web Audio synthesized sound, emoji characters, shader grass/water, day/night cycle,
three unique bosses. No backend, no external assets.

## Run

Any static file server from this folder, e.g.:

```bash
python3 -m http.server 8421
# open http://localhost:8421
```

(ES modules require http://, opening index.html via file:// won't work.)

## Controls

| Input | Action |
|---|---|
| WASD / arrows | move |
| Shift (hold) | run (drains stamina) |
| Space | roll (i-frames) |
| LMB / RMB | light / heavy attack (aimed at cursor) |
| F | drink healing flask |
| E | interact (bonfires, items, inscriptions) |
| 1 / 2 / 3, wheel | switch weapon (sword / bow / staff) |

## The loop

- Rest at **bonfires**: restores HP/stamina/flasks, sets respawn, respawns enemies.
- Explore for **weapons and upgrades** (bow, staff, flask shards, HP/stamina/damage relics).
- Defeat **Cinder Wyrm** (south-east) and **the Hollow King** (north) to collect two sigils.
- The sigils unseal the **Rust Colossus** (west). Fell it to finish the demo.

## Tech notes

- `src/world.js` — terrain, instanced grass with wind + character-bend shader, shader
  water with wading/submersion, cuttable bushes, day/night lighting, boss arenas.
- `src/effects.js` — pooled additive particles, telegraphs, slash arcs, lightning,
  screen shake, hit-stop.
- `src/audio.js` — every sound synthesized live (oscillators + filtered noise +
  generated impulse reverb), generative explore/boss music.
- `src/bosses.js` — three phase-based bosses with unique attack languages
  (fire volleys/novas/meteors, teleport slashes/spirals/summons, stomps/rockets/lasers).
