# Prompt for Claude Code: Emoji Souls

Build a web game called **Emoji Souls** — a 2D top-down souls-like, inspired by Elden Ring in tone and feel (slightly lighter and brighter, so emoji characters don't clash against a grim world). This is a demo, but a complete one: with exploration, a combat system, bosses, and a light narrative.

## Tech stack
Choose the optimal stack yourself (vanilla JS or React), but you must use **Three.js** for rendering and all visual effects (particles, grass shaders, lighting, shadows). The game must run entirely in the browser with no backend — everything on the frontend. Audio is generated via a synthesizer (Web Audio API), no external audio or graphic assets except emoji used as character sprites/textures.

## Visual style
- Characters (player, enemies, bosses) are emoji (rendered as billboard sprites facing the camera, with slight squash/stretch during animations).
- Environment (ground, grass, bushes, water, rocks, campfires, ruins, trees) is **not emoji-based** — regular stylized low-poly/gradient graphics built with Three.js geometry and shaders.
- Camera: top-down with a slight tilt (classic ARPG style), subtle parallax/zoom on key actions.

## Core mechanics
- Walking and running (different animations and speeds; running drains stamina).
- Light and heavy attack for each weapon type, with distinct timing, damage, and stamina cost.
- On-the-fly weapon switching: sword (melee), bow (ranged, with aiming and draw), magic weapon (staff/book/wand — spells with elemental visual effects).
- Roll with an invincibility window (i-frames), directional, costs stamina.
- Healing item with a limited number of charges (Estus Flask style), replenished at a bonfire.
- Bonfires — save/rest points that respawn enemies on use and restore HP/stamina/healing charges.
- HP and stamina with honest regen (stamina only regenerates when idle/out of action; HP only via bonfire or healing item).
- Inertia and weight: acceleration/deceleration in movement, knockback from hits, slight kickback for ranged/caster attacks, "heaviness" on heavy attacks (windup/recovery frames, animations can't be instantly canceled).

## Enemies (5-6 types)
Balance "swarms" against "elites":
- 2-3 small, fast, weak enemy types that appear in groups and surround the player.
- 2-3 slow, large/tanky enemy types that appear solo, hit hard, but are easy to kite.
- Each type has its own attack pattern and telegraph (wind-up before the hit) so it reads clearly visually.

## Bosses (3 unique)
- Each has its own arena that **seals shut** (visual barrier/effect) when the player enters — no escaping until victory or death.
- Each boss is mechanically unique: at least 2-3 attack phases, a distinct visual language (e.g., elemental/fire, shadow/spectral, mechanical/tech — your choice, the key is that patterns don't repeat between bosses).
- Impressive, cinematic (no cutscenes) boss intros and special-attack telegraphs.

## World and environment
- A small open map to explore, with items scattered around: weapons, consumables, lore objects (see narrative).
- Grass: a shader with wind sway plus reaction (bending/parting) to player and NPC movement.
- Bushes can be cut down with weapons (simple destruction physics/animation).
- Bodies of water: can be waded into knee-deep, with ripple effects, movement slowdown, and the lower part of the sprite visually submerged.
- Day/night cycle: dynamic lighting, shifting sky color, shadow direction and length recalculated based on the sun/moon position.

## Progression and narrative
Minimal, no cutscenes, delivered through mysterious hints:
- A bit of lore through the environment (ruins, notes/inscriptions, unusual items).
- Light progression: discoverable upgrades (extra healing charge, weapon/stamina/HP upgrades), NPC hints or "messages" scattered in the world.
- An atmosphere of mystery and solitude in the Elden Ring vein, but without the grimness, thanks to the bright palette and emoji.

## Game feel
- Hits must feel "heavy": screen shake, hit-stop (brief frame freeze), particles matching the weapon/element type.
- Spell/attack effects should be elemental and impressive (fire, ice, lightning, etc. — your choice), built with Three.js particles and shaders, not png sprites.
- Character animations — smooth, with interpolation between states (idle/walk/run/attack/roll/hit/death), no jarring snaps.

## Controls
Keyboard and mouse only: WASD/arrow keys — movement, LMB/RMB — light/heavy attack, dedicated key — roll, dedicated key — healing item, number keys/scroll wheel — weapon switch, hold Shift — run.

## Final deliverable
Assemble this as one self-contained demo: a main menu (can be minimalistic), one open location with 3 boss arenas, placed enemies, bonfire(s), and collectible items. The game must be fully playable from start to the final boss in a single run.
