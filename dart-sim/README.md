# DART Simulator

A 3D train game on Dublin's DART line, from Bray to Howth, with an extra branch to Dublin Airport. Everything you see and hear is generated in code: no 3D models, textures or audio files are downloaded.

## Play

Open `index.html` in Chrome, Edge, Firefox or Safari. It is one file and works offline. No server or install is needed.

A computer with a proper graphics card is recommended. If it runs slowly, open Settings and choose Medium or Low.

## Controls

| Key | Action |
| --- | --- |
| W | Power |
| S | Brake. Hold it when stopped past the marker to reverse |
| E | Open and close doors |
| Space | Emergency brake |
| C, or 1 to 5 | Change view: cab, chase, trackside, passenger, drone |
| Mouse, wheel | Look around, zoom |
| H | Horn |
| M | Full map |
| N | Skip ahead to the next station |
| P | Autopilot |
| T, Y | Move time on, change weather |
| V | Wipers |
| U, F | Hide the display, full screen |
| Esc | Pause |

A gamepad works too, and phones get on-screen buttons.

## Stopping at a station

The line on the mini map shows what to do: green means carry on, amber means brake soon, red means brake now. The white bar is where the front of the train should stop. Braking help, on by default, eases the train to the marker while you hold S. Once stopped, press E. Passengers get off and on in under 30 seconds, then press E again to leave.

## What is real and what is not

- The Bray to Howth stations, their order and their rough positions are real. Buildings, curves and heights are approximations, not survey data.
- Dublin Airport has no railway station. The branch from Howth Junction through Clongriffin to the airport is invented.
- The train is styled after the DART fleet and is not an exact copy of one class.

## Change the game

```bash
npm install
```

```bash
npm run build
```

```bash
npm test
```

`npm run build` bundles `src/` into `index.html`. The tests drive all four routes with the autopilot and check stopping accuracy, speed limits, station times and the timetable.

| File | What it does |
| --- | --- |
| `src/geo.js` | Track, stations, coast and hills |
| `src/sim.js` | Driving physics, signals, timetable, doors, scoring |
| `src/main.js` | Game loop, cameras, input, menus |
| `src/scenery.js`, `buildings.js`, `stations.js`, `landmarks.js`, `trees.js`, `terrain.js` | The world |
| `src/train.js`, `cab.js`, `people.js`, `traffic.js` | Trains, cockpit, passengers, road traffic |
| `src/sky.js`, `materials.js`, `textures.js`, `post.js`, `fx.js` | Sky, lighting, surfaces, effects |
| `src/hud.js`, `audio.js` | On-screen display and sound |
