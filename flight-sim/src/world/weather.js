// Weather presets. vis = visibility (m), cover = cloud cover 0-1, base/top in metres, wind in kt from heading.
export const WEATHER = {
  clear: { name: 'Clear', vis: 105000, mie: 0.5, cover: 0.0, base: 1500, top: 2300, density: 1, overcast: 0, dark: 0, cirrus: 0.5, rain: 0, wind: 7, windDir: 250, turb: 0.1, storm: 0 },
  fair: { name: 'Fair weather', vis: 88000, mie: 0.6, cover: 0.47, base: 1250, top: 2250, density: 1, overcast: 0, dark: 0, cirrus: 0.7, rain: 0, wind: 11, windDir: 260, turb: 0.25, storm: 0 },
  broken: { name: 'Broken cloud', vis: 60000, mie: .85, cover: 0.62, base: 1050, top: 2350, density: 1.1, overcast: 0.12, dark: 0.1, cirrus: 0.5, rain: 0, wind: 15, windDir: 250, turb: 0.4, storm: 0 },
  overcast: { name: 'Overcast & rain', vis: 15000, mie: 2.2, cover: 0.92, base: 620, top: 1750, density: 1.2, overcast: 0.86, dark: 0.3, cirrus: 0, rain: 0.65, wind: 18, windDir: 235, turb: 0.5, storm: 0 },
  storm: { name: 'Thunderstorm', vis: 8500, mie: 3, cover: 0.97, base: 520, top: 2500, density: 1.5, overcast: 0.95, dark: 0.85, cirrus: 0, rain: 1, wind: 26, windDir: 245, turb: 1, storm: 1 },
  fog: { name: 'Morning mist', vis: 3800, mie: 2.5, cover: 0.3, base: 1400, top: 2100, density: 0.8, overcast: 0.25, dark: 0, cirrus: 0.5, rain: 0, wind: 3, windDir: 270, turb: 0.05, storm: 0 },
};
export const blendWx = (a, b, t) => { const o = { ...b }; for (const k in a) if (typeof a[k] === 'number') o[k] = a[k] + (b[k] - a[k]) * t; return o; };
