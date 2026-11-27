// Weapon definitions. Server is authoritative; client uses these for prediction/UI.
export const WEAPONS = [
  { name: 'Rifle',   dmg: 22, rate: 0.09, mag: 30, reload: 1.9, spread: 0.010, pellets: 1,  auto: true,  head: 1.8, range: 200, falloff: 0,  zoom: 1.3 },
  { name: 'Shotgun', dmg: 12, rate: 0.80, mag: 6,  reload: 2.6, spread: 0.055, pellets: 10, auto: false, head: 1.5, range: 60,  falloff: 28, zoom: 1.1 },
  { name: 'Sniper',  dmg: 80, rate: 1.30, mag: 5,  reload: 2.6, spread: 0.0015, pellets: 1, auto: false, head: 2.0, range: 300, falloff: 0,  zoom: 4.0 },
];
export const MAX_HP = 100;
