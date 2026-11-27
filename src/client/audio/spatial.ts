/** Distance attenuation + stereo pan for a sound at (x, z), heard from `listener`. */
export function spatial(x: number, z: number, listener: { x: number; z: number; yaw: number }): { gain: number; pan: number; dist: number } {
  const dx = x - listener.x, dz = z - listener.z;
  const dist = Math.hypot(dx, dz);
  const gain = 1 / (1 + dist / 9);
  // right vector for the listener's yaw is (cos, -sin)
  const pan = dist > 0.1 ? (dx * Math.cos(listener.yaw) - dz * Math.sin(listener.yaw)) / dist : 0;
  return { gain, pan, dist };
}
