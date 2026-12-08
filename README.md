# Sunbelt Cup Soccer

An original offline desktop-browser 6v6 tactical arcade soccer game built with native Canvas 2D, deterministic 60Hz 2.5D ball physics, procedural WebAudio synthesis, and zero external network dependencies.

## Features
- **Three Playable Modes**: Quick Match (two 45-minute virtual halves), Campus Cup (3-round knockout tournament with 8 original campus clubs and progression rewards), and Penalty Shootout (5-round + sudden death with aim arc, power bar, and goalkeeper prediction).
- **Tactical Gameplay & Depth**: Crisp ground passes, lobbed through-balls, charged rising shots with topspin/curve, sprint stamina rings, active player switching, teammate pressing, and live formation switching (Balanced / High Press / Counter).
- **Broadcast Feel & Polish**: Mowed grass turf pitch with full markings, 3D-depth goals with rippling nets, 2.5D ball elevation & shadow separation, reactive stadium crowd & confetti celebrations, live tactical minimap, and synthesized WebAudio effects.

## Run Locally
```bash
node serve.ts
# Open http://127.0.0.1:8080 in desktop Chrome
```

## Build Dossier
```bash
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts
```
