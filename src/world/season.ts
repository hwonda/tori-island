// Winter decorations for the outdoor square: falling snow, snow patches on the ground and carols.
// On through December (Korean time). ?season=xmas forces them on, ?season=off turns them off.
import * as THREE from "three";
import { canvasTex } from "./kit";

export function isChristmas(now = Date.now()): boolean {
  const q = new URLSearchParams(location.search).get("season");
  if (q === "xmas") return true;
  if (q === "off") return false;
  return new Date(now + 9 * 3600e3).getUTCMonth() === 11;
}

// Real carols (traditional tunes, public domain), rendered as music-box arrangements by
// audio-archive/tools/carols.mjs. The earlier xmas1-3 were only "Christmas mood" originals.
export const CAROLS = ["/bgm/carol_jingle_bells.mp3", "/bgm/carol_silent_night.mp3", "/bgm/carol_deck_the_halls.mp3", "/bgm/carol_we_wish_you.mp3"];

/** Snowflakes drifting down over a disc of radius `r`. Returns the per-frame update. */
export function addSnow(scene: THREE.Scene, r = 34, n = 1800): (t: number, dt: number) => void {
  const flake = canvasTex(32, 32, (g, w, h) => {
    const grd = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    grd.addColorStop(0, "rgba(255,255,255,1)");
    grd.addColorStop(0.5, "rgba(255,255,255,.8)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
  });
  const pos = new Float32Array(n * 3);
  const speed = new Float32Array(n);
  const H = 22;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const d = Math.sqrt(Math.random()) * r;
    pos.set([Math.cos(a) * d, Math.random() * H, Math.sin(a) * d], i * 3);
    speed[i] = 0.8 + Math.random() * 0.9;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(
    geo,
    new THREE.PointsMaterial({ map: flake, size: 0.28, transparent: true, depthWrite: false, opacity: 0.95, sizeAttenuation: true }),
  );
  pts.frustumCulled = false;
  scene.add(pts);
  return (t, dt) => {
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      pos[k + 1] -= speed[i] * dt;
      pos[k] += Math.sin(t * 0.7 + i) * 0.25 * dt;
      pos[k + 2] += Math.cos(t * 0.5 + i * 1.3) * 0.2 * dt;
      if (pos[k + 1] < 0) pos[k + 1] += H;
    }
    geo.attributes.position.needsUpdate = true;
  };
}

/** Soft white snow patches lying on the ground (a transparent layer just above it). */
export function addSnowGround(scene: THREE.Scene, r = 31): void {
  const tex = canvasTex(1024, 1024, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const cx = w / 2;
    const cy = h / 2;
    for (let i = 0; i < 260; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random()) * (w / 2 - 20);
      const x = cx + Math.cos(a) * d;
      const y = cy + Math.sin(a) * d;
      const s = 10 + Math.random() * 38;
      const grd = g.createRadialGradient(x, y, 0, x, y, s);
      grd.addColorStop(0, "rgba(255,255,255,.85)");
      grd.addColorStop(0.6, "rgba(250,252,255,.55)");
      grd.addColorStop(1, "rgba(250,252,255,0)");
      g.fillStyle = grd;
      g.beginPath();
      g.ellipse(x, y, s, s * (0.6 + Math.random() * 0.4), Math.random() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
  });
  const m = new THREE.Mesh(new THREE.CircleGeometry(r, 64), new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.02;
  m.receiveShadow = true;
  scene.add(m);
}
