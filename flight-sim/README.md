# Dublin to Belfast

A browser flight simulator. Fly a Ryanair 737-800 from stand to stand between Dublin, Belfast International and Belfast City.

## Play

Open `index.html` in Chrome, Edge, Firefox or Safari. It is one self-contained file: no server, no install, no downloads. Hardware acceleration must be on, because the game needs WebGL 2.

The first thing it does is build the world, which takes a few seconds.

## Controls

| Key | What it does |
| --- | --- |
| W / S | Faster / slower (S brakes on the ground) |
| A / D | Turn: steers on the ground, banks in the air |
| ↓ / ↑ | Nose up / nose down (can be swapped in the pause menu) |
| Q / E | Rudder |
| Space | Wheel brakes |
| R | Reverse thrust after landing |
| T | Autopilot: taxis, takes off, flies and lands |
| G | Landing gear |
| F / Shift+F | Flaps down / up a notch |
| X, B, L | Speed brake, parking brake, lights |
| V | Cockpit or outside |
| C, or 1 to 6 | Cameras: cockpit, chase, wing, tower, fly-by, cinematic |
| Mouse | Drag to look, wheel to zoom |
| M | Route map |
| P | Push back once boarding is done |
| N | Skip ahead to the next stage |
| Z | Fast-forward in the cruise |
| O | Change the next destination while at the stand |
| H / J | Guidance lines on or off / hide the display |
| K | Copilot works the gear and flaps |
| Esc | Pause, weather, time of day, graphics, volume |

A gamepad and touch screens work too.

## A flight

1. **Board.** Stairs, baggage belts, the fuel truck and catering work around the aircraft. The panel counts passengers and bags. A full turnaround takes about 95 seconds.
2. **Push back and taxi.** Follow the green line. The map shows the turns and the taxiway letters.
3. **Take off.** Hold W, then ↓ when prompted.
4. **Cruise.** Follow the magenta line on the map. The bar beside the map shows your height against the target height.
5. **Land.** Fly through the green gates. The map says which way to turn and whether you are high or low.
6. **Taxi in.** The map names your stand and draws the way there.

"Assisted" flying holds your speed, settles you on the centreline and softens the touchdown. "Hands-on" turns that off.

## What is and is not real

- All models, textures, sounds and scenery are generated in code. Nothing is downloaded.
- Coastline, hills, towns, runways and the main landmarks are placed from real positions, but simplified. Streets, houses, fields, terminals and taxiways are approximations, not surveyed data.
- It does not match Microsoft Flight Simulator, which streams satellite and aerial imagery of the real world.
- Not for navigation or training. Not affiliated with Ryanair or any airport.

## Work on it

```bash
npm install
```

```bash
npm run build
```

```bash
npm test
```

`npm run build` bundles `src/` into `index.html`. Three.js is the only runtime library. Add `?q=low`, `medium`, `high` or `ultra` to the address to force a graphics level.
