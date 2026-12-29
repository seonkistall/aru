/**
 * Renders a face whose skin is known, for teaching the scan model.
 *
 * The oil, redness and texture are chosen first and the picture is drawn from them, so every
 * picture comes with the right answer. No photograph of a person is involved. The same skin
 * can be drawn again under other light, which no labelled photo collection offers and which
 * is what the published formula was found to get wrong (docs/scan-model.md).
 *
 * What it leaves out, and a real selfie has: eyebrows, eyes, lips, make-up, a phone's own
 * beautifying, and more than one head shape. That is why a model taught here is not allowed
 * to replace the published reading.
 *
 * Glasses are drawn to test with and never taught: a model taught on them, at 30 faces in 100,
 * was 24% further off on the texture of bare faces.
 */
import { readFileSync } from "node:fs";
import { random } from "./random.mjs";

const DEGREES = Math.PI / 180;
/** Distance from the lens to the face, in the mesh's own centimetres. */
const CAMERA = 45;

/** MediaPipe's canonical face (468 points, Apache-2.0; see README.md beside this file). */
export function loadMesh(path = new URL("./canonical_face_model.obj", import.meta.url)) {
  const lines = readFileSync(path, "utf8").split("\n");
  const fields = (kind) => lines.filter((line) => line.startsWith(`${kind} `)).map((line) => line.trim().split(/\s+/).slice(1));
  return {
    points: fields("v").map((parts) => parts.slice(0, 3).map(Number)),
    faces: fields("f").map((parts) => parts.map((part) => Number(part.split("/")[0]) - 1)),
  };
}

/** Colour of light at a temperature, linear RGB with green at 1. A rough blackbody fit. */
function kelvin(temperature) {
  const t = temperature / 100;
  const red = t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332;
  const green = t <= 66 ? 99.47 * Math.log(t) - 161.1 : 288.1 * (t - 60) ** -0.0755;
  const blue = t >= 66 ? 255 : t <= 19 ? 0 : 138.5 * Math.log(t - 10) - 305;
  const linear = [red, green, blue].map((c) => (Math.min(255, Math.max(1, c)) / 255) ** 2.2);
  return [linear[0] / linear[1], 1, linear[2] / linear[1]];
}

/** Hair, stubble and spots. They stay with the person, and none of them is an answer. */
function looks({ next, range, pick }) {
  const hair = pick([0.03, 0.05, 0.12, 0.3]);
  return {
    // How far down a fringe reaches, in the mesh's centimetres: 8.3 is the top of the
    // forehead and 5 the brows. How much of the skin shows between its strands.
    fringe: next() < 0.45 ? { line: range(4.6, 7.8), gaps: next() < 0.4 ? range(0.2, 0.7) : 0 } : null,
    // Hair hanging over the outer cheeks.
    sides: next() < 0.3 ? range(5.2, 6.8) : null,
    hair: [hair, hair * range(0.6, 0.85), hair * range(0.3, 0.65)],
    stubble: next() < 0.2 ? range(0.1, 0.45) : 0,
    spots: next() < 0.35 ? Array.from({ length: 3 + Math.floor(next() * 9) }, () => ({ x: range(-6, 6), y: range(-7, 7), r: range(0.08, 0.28), red: range(0, 1.2), brown: range(0, 0.6) })) : [],
  };
}

/** One pair of glasses, in the mesh's centimetres. The bottom of the frame crosses the upper
 *  cheeks, where two of the five patches of each cheek are read. */
export function glassesFor(person) {
  const { next, range } = random(person * 4273 + 332);
  const dark = range(0.02, 0.07);
  return {
    rim: range(0.06, 0.3),
    // Half a lens across and down, how square it is, and how high it sits.
    half: [range(2.2, 2.75), range(1.7, 2.3)],
    corner: range(2.2, 4.5),
    y: range(2.15, 2.6),
    colour: next() < 0.65 ? [dark, dark, dark] : [0.35, 0.27, 0.16].map((v) => v * range(0.6, 1.4)),
    // A lamp or a window mirrored in the lens: how bright, where, and its half sides.
    glare: range(0.01, 0.33),
    spot: [range(-1.2, 1.2), range(-1.6, 0.8), range(0.4, 1.1), range(0.4, 1.1)],
  };
}

/** Light set-ups. "taught" is what the model trains on, "unseen" is only ever tested on. */
function lightsFor(family, dice) {
  const lights = [];
  const add = (az, el, power, temperature, size) => lights.push({ az, el, power, color: kelvin(temperature), size });
  const kind = dice.next();
  const { range } = dice;
  return {
    fill(side) {
      if (family === "taught") {
        if (kind < 0.35) {
          // roughly in front
          add(range(-25, 25), range(0, 35), 1, range(3500, 7000), range(0.2, 1));
        } else if (kind < 0.7) {
          // a window at the side
          add(side * range(25, 75), range(0, 35), 1, range(4200, 7500), range(0.3, 1));
        } else if (kind < 0.85) {
          // a ceiling lamp
          add(range(-30, 30), range(45, 75), 1, range(2800, 5500), range(0.1, 0.6));
        } else {
          // a window and a lamp on the other side
          add(side * range(20, 60), range(0, 30), 1, range(5200, 7500), 0.6);
          add(-side * range(20, 70), range(10, 50), range(0.2, 0.7), range(2700, 4000), 0.4);
        }
      } else if (kind < 0.5) {
        // a bathroom mirror with a lamp on each side
        const angle = range(35, 65);
        add(angle, range(5, 25), range(0.5, 1), range(2700, 6500), 0.3);
        add(-angle, range(5, 25), range(0.3, 1), range(2700, 6500), 0.3);
      } else {
        // a lamp above and a screen below
        add(range(-50, 50), range(40, 65), 1, range(2700, 4500), 0.25);
        add(0, range(-30, -10), range(0.15, 0.5), range(6000, 8000), 0.8);
      }
      return lights;
    },
  };
}

/** Everything about one picture, from one number. */
export function randomScene(seed, family) {
  const dice = random(seed * 7919 + (family === "taught" ? 11 : 5000011));
  const { range, normal, next } = dice;
  const [width, height] = dice.pick([[480, 640], [540, 720], [720, 960]]);
  const lighting = lightsFor(family, dice);
  const lights = lighting.fill(next() < 0.5 ? -1 : 1);
  const ambient = range(0.2, 0.65);
  const ambientColor = kelvin(range(3500, 7000));
  // The phone's own white balance: it takes out most of the light's average colour.
  const total = lights.reduce((sum, light) => sum + light.power, ambient);
  const trust = range(0.7, 1);
  const balance = (k) => range(0.94, 1.06) / (lights.reduce((sum, light) => sum + light.power * light.color[k], ambient * ambientColor[k]) / total) ** trust;
  return {
    seed,
    width,
    height,
    // the answers
    oil: next(),
    redness: next(),
    texture: next(),
    // the person
    melanin: range(0.05, 1),
    faceHeight: range(0.5, 0.8),
    yaw: normal() * 7,
    pitch: normal() * 6,
    roll: normal() * 4,
    shape: [range(0.9, 1.1), range(0.92, 1.08), range(0.8, 1.15)],
    ...looks(dice),
    // the light
    lights,
    // A soft edge across the face: the shadow of a phone, a hand or the brim of a hat.
    shadow: next() < 0.35 ? { angle: range(0, Math.PI * 2), at: range(-5, 5), soft: range(0.5, 4), depth: range(0.1, 0.5) } : null,
    ambient,
    ambientSlope: range(-0.25, 0.45),
    ambientColor,
    // the camera
    exposure: range(0.2, 0.48),
    wb: [balance(0), 1, balance(2)],
    contrast: range(0.85, 1.2),
    saturation: range(0.8, 1.25),
    // From a clean, smoothed picture to a grainy one: phones differ this much.
    noise: Math.exp(range(Math.log(0.3), Math.log(7))),
    blur: next() < 0.45 ? range(1.3, 6) : range(0, 1.3),
    sharpen: range(0, 0.8),
    vignette: range(0, 0.25),
    // Unseen pictures also shine and are toned in a way no taught picture is.
    haze: family === "taught" ? 0 : range(0.2, 0.5),
    curve: family === "taught" ? 0 : range(0.15, 0.45),
    // things that look like the answers and are not
    blush: next() < 0.25 ? range(0, 0.5) : 0,
    freckles: next() < 0.3 ? range(0, 0.5) : 0,
  };
}

/** Nothing on this person's face. A thing drawn on a face from now on has to be named here too. */
export const isBare = ({ fringe, sides, stubble, glasses }) => !fringe && !sides && !stubble && !glasses;

/** The same person's skin and head in another picture's light, framing and camera. */
export function samePerson(person, light) {
  const { oil, redness, texture, melanin, shape, freckles, fringe, sides, hair, stubble, spots, seed } = person;
  return { ...light, oil, redness, texture, melanin, shape, freckles, fringe, sides, hair, stubble, spots, seed, blush: 0 };
}

/** Another picture taken with the phone that took `scene`: its size, tones and sharpening. */
export function samePhone({ width, height, contrast, saturation, sharpen, vignette, haze, curve }, other) {
  return { ...other, width, height, contrast, saturation, sharpen, vignette, haze, curve };
}

/** The same place on another day: the lamps are where they were, the phone nearly so. */
export function anotherDay(scene, seed) {
  const { normal } = random(seed * 6151 + 3);
  const nudge = (value, share) => value * (1 + normal() * share);
  return {
    ...scene,
    yaw: scene.yaw + normal() * 4,
    pitch: scene.pitch + normal() * 4,
    roll: scene.roll + normal() * 3,
    faceHeight: Math.min(0.85, Math.max(0.45, nudge(scene.faceHeight, 0.06))),
    fringe: scene.fringe && { ...scene.fringe, line: scene.fringe.line + normal() * 0.3 },
    lights: scene.lights.map((light) => ({ ...light, az: light.az + normal() * 6, el: light.el + normal() * 4, power: nudge(light.power, 0.1) })),
    ambient: nudge(scene.ambient, 0.15),
    exposure: nudge(scene.exposure, 0.06),
    wb: [nudge(scene.wb[0], 0.015), 1, nudge(scene.wb[2], 0.015)],
    noise: nudge(scene.noise, 0.15),
    blur: Math.max(0, nudge(scene.blur, 0.15)),
  };
}

/** The same person and picture with the skin moved by `step`, away from the nearer end. */
export function changedSkin(scene, step) {
  const move = (value) => (value > 0.5 ? value - step : value + step);
  return { ...scene, oil: move(scene.oil), redness: move(scene.redness), texture: move(scene.texture) };
}

/** The same picture with the skin as it may be another day: each axis on its own stays, or moves
 *  either way. On its own, so no axis can be read off another. */
export function driftedSkin(scene, seed) {
  const { next, range } = random(seed * 97 + 13);
  const move = (value) => {
    if (next() < 0.34) return value;
    const step = range(0.1, 0.5) * (next() < 0.5 ? -1 : 1);
    return value + step < 0 || value + step > 1 ? value - step : value + step;
  };
  return { ...scene, oil: move(scene.oil), redness: move(scene.redness), texture: move(scene.texture) };
}

const TO_SRGB = Float32Array.from({ length: 4097 }, (_, i) => {
  const v = i / 4096;
  return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
});

/** Smooth noise in [-0.5, 0.5], about one bump per unit. */
function bumps(seed) {
  const corner = (x, y) => {
    let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296 - 0.5;
  };
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    return (corner(xi, yi) * (1 - u) + corner(xi + 1, yi) * u) * (1 - v) + (corner(xi, yi + 1) * (1 - u) + corner(xi + 1, yi + 1) * u) * v;
  };
}

/** Which triangle each pixel sees, and where in it. */
function rasterise(screen, faces, width, height) {
  const triangle = new Int32Array(width * height).fill(-1);
  const depth = new Float32Array(width * height).fill(-1e9);
  const second = new Float32Array(width * height);
  const third = new Float32Array(width * height);
  faces.forEach(([a, b, c], t) => {
    const A = screen[a];
    const B = screen[b];
    const C = screen[c];
    const area = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
    if (Math.abs(area) < 1e-6) return;
    const x0 = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0])));
    const x1 = Math.min(width - 1, Math.ceil(Math.max(A[0], B[0], C[0])));
    const y0 = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1])));
    const y1 = Math.min(height - 1, Math.ceil(Math.max(A[1], B[1], C[1])));
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const wb = ((x - A[0]) * (C[1] - A[1]) - (y - A[1]) * (C[0] - A[0])) / area;
        const wc = ((B[0] - A[0]) * (y - A[1]) - (B[1] - A[1]) * (x - A[0])) / area;
        if (wb < -1e-3 || wc < -1e-3 || wb + wc > 1.001) continue;
        const z = (1 - wb - wc) * A[2] + wb * B[2] + wc * C[2];
        const i = y * width + x;
        if (z <= depth[i]) continue;
        depth[i] = z;
        triangle[i] = t;
        second[i] = wb;
        third[i] = wc;
      }
    }
  });
  return { triangle, second, third };
}

/** Lens blur and the phone's sharpening, in place. */
function lens(pixels, width, blur, sharpen) {
  const spread = (from, to, step, share) => {
    for (let i = 0; i < from.length; i += 1) {
      const before = i - step * 3 >= 0 ? from[i - step * 3] : from[i];
      const after = i + step * 3 < from.length ? from[i + step * 3] : from[i];
      to[i] = from[i] * (1 - 2 * share) + (before + after) * share;
    }
  };
  const between = new Float32Array(pixels.length);
  // One pass spreads a little; a soft picture takes several.
  for (let left = blur; left > 0.04; left -= 1.2) {
    const share = Math.min(0.3, left * 0.25);
    spread(pixels, between, 1, share);
    spread(between, pixels, width, share);
  }
  if (sharpen > 0.05) {
    const low = new Float32Array(pixels.length);
    spread(pixels, between, 1, 0.25);
    spread(between, low, width, 0.25);
    for (let i = 0; i < pixels.length; i += 1) pixels[i] += (pixels[i] - low[i]) * sharpen;
  }
}

/** Puts glasses on a face that is already lit, in place: the frame, its shadow on the cheek, a
 *  lens that lets most light through, and one lamp or window mirrored in each lens. Returns
 *  how much brighter it made the picture. */
function wearGlasses(glasses, mesh, { linear, triangle, second, third, lights, ambient, tilt }) {
  const [w, h] = glasses.half;
  // Distance from the lens's outline, about in centimetres: negative inside.
  const outline = (x, y) => (((Math.abs(Math.abs(x) - 3.2) / w) ** glasses.corner + (Math.abs(y - glasses.y) / h) ** glasses.corner) ** (1 / glasses.corner) - 1) * h;
  const [key] = lights;
  const direct = key.power / lights.reduce((sum, light) => sum + light.power, ambient);
  // The frame stands 1.2 cm off the skin. A lamp throws a line, a window hardly any.
  const away = [0, 1].map((k) => Math.max(-1.5, Math.min(1.5, (1.2 * key.to[k]) / Math.max(0.3, key.to[2]))));
  const soft = 0.08 + 0.7 * key.size;
  const dark = 0.75 * direct * Math.min(1, glasses.rim / soft);
  const [cx, cy, sw, sh] = glasses.spot;
  const edge = (v, size) => Math.min(1, Math.max(0, (size - Math.abs(v)) / 0.25));
  const facing = lights.map((light) => light.power * Math.max(0, light.to[2]));
  let change = 0;
  for (let i = 0; i < triangle.length; i += 1) {
    if (triangle[i] < 0) continue;
    const [a, b, c] = mesh.faces[triangle[i]].map((p) => mesh.points[p]);
    const [wb, wc] = [second[i], third[i]];
    // It shifts against the face as the head turns.
    const Y = a[1] * (1 - wb - wc) + b[1] * wb + c[1] * wc + tilt[1];
    if (Y < glasses.y - h - 2.5 || Y > glasses.y + h + 2.5) continue;
    const X = a[0] * (1 - wb - wc) + b[0] * wb + c[0] * wc + tilt[0];
    const out = outline(X, Y);
    const rim = (out >= 0 && out < glasses.rim) || (Math.abs(X) < 3.2 - w + 0.05 && Math.abs(Y - glasses.y - 0.6) < glasses.rim * 0.7);
    const shadow = Math.max(0, 1 - Math.max(0, Math.abs(outline(X + away[0], Y + away[1]) - glasses.rim / 2) - glasses.rim / 2) / soft);
    const glare = out < 0 ? glasses.glare * edge(X - Math.sign(X) * 3.2 - cx, sw) * edge(Y - glasses.y - cy, sh) : 0;
    for (let k = 0; k < 3; k += 1) {
      const before = linear[i * 3 + k];
      let v = before * (1 - dark * shadow) * (out < 0 ? 0.94 : 1) + glare * key.color[k];
      if (rim) v = glasses.colour[k] * lights.reduce((sum, light, n) => sum + facing[n] * light.color[k], ambient);
      linear[i * 3 + k] = v;
      change += (v - before) * [0.3, 0.59, 0.11][k];
    }
  }
  return change;
}

/**
 * Draws a scene. Returns the frame and its 468 landmarks, as the browser would hand them over.
 * Another `shot` of a scene is the next photo a moment later: a hair's movement and new noise.
 */
export function renderScene(mesh, scene, { shot = 0 } = {}) {
  const { width, height } = scene;
  const size = width * height;
  // The head and the skin's pattern belong to the person, so they follow the scene's seed.
  const dice = random(scene.seed * 31 + 7);
  const [cosYaw, sinYaw] = [Math.cos(scene.yaw * DEGREES), Math.sin(scene.yaw * DEGREES)];
  const [cosPitch, sinPitch] = [Math.cos(scene.pitch * DEGREES), Math.sin(scene.pitch * DEGREES)];
  const [cosRoll, sinRoll] = [Math.cos(scene.roll * DEGREES), Math.sin(scene.roll * DEGREES)];
  const bent = Array.from({ length: 4 }, () => dice.normal() * 0.12);
  const points = mesh.points.map(([x0, y0, z0]) => {
    let x = x0 * scene.shape[0];
    let y = y0 * scene.shape[1];
    let z = (z0 + bent[0] * Math.sin(x0 * 0.5) + bent[1] * Math.cos(y0 * 0.45) + bent[2] * Math.cos(x0 * 0.4 + y0 * 0.3)) * scene.shape[2];
    [x, z] = [x * cosYaw + z * sinYaw, -x * sinYaw + z * cosYaw];
    [y, z] = [y * cosPitch - z * sinPitch, y * sinPitch + z * cosPitch];
    [x, y] = [x * cosRoll - y * sinRoll, x * sinRoll + y * cosRoll];
    return [x, y, z];
  });

  const normals = points.map(() => [0, 0, 0]);
  for (const [a, b, c] of mesh.faces) {
    const u = points[b].map((v, k) => v - points[a][k]);
    const w = points[c].map((v, k) => v - points[a][k]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    for (const i of [a, b, c]) for (let k = 0; k < 3; k += 1) normals[i][k] += n[k];
  }

  const ys = points.map((point) => point[1]);
  const [low, high] = [Math.min(...ys), Math.max(...ys)];
  const zoom = (scene.faceHeight * height) / (high - low);
  const centreX = width * (0.5 + dice.normal() * 0.03) + shot * 1.7;
  const centreY = height * (0.48 + dice.normal() * 0.03) - shot * 1.3;
  const screen = points.map(([x, y, z]) => {
    const near = CAMERA / (CAMERA - z);
    return [centreX + x * zoom * near, centreY - (y - (high + low) / 2) * zoom * near, z];
  });
  const { triangle, second, third } = rasterise(screen, mesh.faces, width, height);

  const lights = scene.lights.map((light) => {
    const to = [Math.sin(light.az * DEGREES) * Math.cos(light.el * DEGREES), Math.sin(light.el * DEGREES), Math.cos(light.az * DEGREES) * Math.cos(light.el * DEGREES)];
    return { ...light, to, half: Math.hypot(to[0], to[1], to[2] + 1), wrap: 0.12 + 0.1 * light.size, tight: 60 / (1 + 2.5 * light.size) };
  });
  const [poreA, poreB, tiltX, tiltY, patches] = [1, 2, 3, 4, 5].map((k) => bumps(scene.seed + k));
  const wall = [dice.range(0.05, 0.7)];
  wall.push(wall[0] * dice.range(0.8, 1.2), wall[0] * dice.range(0.7, 1.3));

  const linear = new Float32Array(size * 3);
  let brightness = 0;
  let skin = 0;
  for (let i = 0; i < size; i += 1) {
    if (triangle[i] < 0) {
      for (let k = 0; k < 3; k += 1) linear[i * 3 + k] = wall[k] * 0.4;
      continue;
    }
    const [a, b, c] = mesh.faces[triangle[i]];
    const wb = second[i];
    const wc = third[i];
    const wa = 1 - wb - wc;
    const [pa, pb, pc] = [mesh.points[a], mesh.points[b], mesh.points[c]];
    const [na, nb, nc] = [normals[a], normals[b], normals[c]];
    // Where on the un-posed face this is, in centimetres, so a pore has a size of its own
    // and not one in pixels.
    const X = wa * pa[0] + wb * pb[0] + wc * pc[0];
    const Y = wa * pa[1] + wb * pb[1] + wc * pc[1];
    const cheek = Math.exp(-((Math.abs(X) - 4) ** 2) / 5 - (Y + 0.5) ** 2 / 9);
    const nose = Math.exp(-(X * X) / 1.6 - (Y + 0.5) ** 2 / 7);
    const brow = Math.exp(-(X * X) / 14 - (Y - 6) ** 2 / 6);

    // Texture: dents 0.7 to 2 mm across, deepest on the cheeks and nose. They tilt the
    // surface, so how much they show depends on the light, and they are a little darker.
    const depth = (0.04 + scene.texture * 0.96) * (0.35 + 0.65 * Math.min(1, cheek + nose));
    const fine = poreB(X * 16, Y * 16);
    const dent = 1 - depth * 0.16 * Math.max(0, poreA(X * 9, Y * 9) + fine * 0.7 + 0.1);
    let nx = wa * na[0] + wb * nb[0] + wc * nc[0];
    let ny = wa * na[1] + wb * nb[1] + wc * nc[1];
    let nz = wa * na[2] + wb * nb[2] + wc * nc[2];
    let length = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx = nx / length + tiltX(X * 11, Y * 11) * depth * 0.35;
    ny = ny / length + tiltY(X * 11, Y * 11) * depth * 0.35;
    nz = Math.abs(nz / length);
    length = Math.sqrt(nx * nx + ny * ny + nz * nz);
    nx /= length;
    ny /= length;
    nz /= length;

    // Colour: melanin and blood each take out their own part of the light.
    let brown = 0;
    let red = 0;
    for (const spot of scene.spots) {
      const away = ((X - spot.x) ** 2 + (Y - spot.y) ** 2) / (spot.r * spot.r);
      if (away > 9) continue;
      brown += spot.brown * Math.exp(-away);
      red += spot.red * Math.exp(-away);
    }
    const melanin = brown + scene.melanin * (1 + 0.12 * patches(X * 0.6, Y * 0.6)) + scene.freckles * Math.max(0, poreB(X * 5 + 40, Y * 5) - 0.28) * 2.4;
    const blood = red + 0.35 + 0.1 * tiltX(X * 0.8 + 9, Y * 0.8) + (scene.redness * 0.75 + scene.blush) * cheek + 0.15 * nose;
    const albedo = [
      0.72 * Math.exp(-0.42 * melanin - 0.05 * blood) * dent,
      0.6 * Math.exp(-0.85 * melanin - 0.45 * blood) * dent,
      0.5 * Math.exp(-1.35 * melanin - 0.36 * blood) * dent,
    ];
    const oil = (0.02 + scene.oil * 0.98) * Math.min(1, brow + nose * 1.1 + cheek * 0.22) * (0.75 + 0.5 * Math.max(0, fine + 0.5));

    const beard = scene.stubble * Math.exp(-((Y + 6) ** 2) / 5) * Math.max(0, poreA(X * 13, Y * 13) + 0.5);
    let cover = 0;
    let shade = 1;
    if (scene.fringe) {
      const line = scene.fringe.line + tiltX(X * 0.9 + 20, 3) * 1.2 + tiltY(X * 5, 7) * 0.7;
      const strand = tiltX(X * 7, Y * 0.5) + 0.5;
      if (Y > line && strand > scene.fringe.gaps) cover = 1;
      // Its shadow, for a finger's width below.
      else if (Y > line - 1.2) shade = 1 - 0.3 * Math.min(1, (Y - line + 1.2) / 1.2);
    }
    if (scene.sides && Math.abs(X) > scene.sides + tiltY(Y * 0.6, 11) * 1.4) cover = 1;
    if (cover) {
      const strands = 0.35 + 1.3 * (tiltX(X * 16, Y * 1.1) + 0.5) * (0.6 + 0.8 * (tiltY(X * 5, Y * 0.7) + 0.5));
      for (let k = 0; k < 3; k += 1) albedo[k] = scene.hair[k] * strands;
    } else if (beard) for (let k = 0; k < 3; k += 1) albedo[k] *= 1 - beard;
    if (scene.shadow) {
      const past = (X * Math.cos(scene.shadow.angle) + Y * Math.sin(scene.shadow.angle) - scene.shadow.at) / scene.shadow.soft;
      shade *= 1 - scene.shadow.depth * Math.min(1, Math.max(0, past + 0.5));
    }

    const around = scene.ambient * (1 + scene.ambientSlope * ny);
    const diffuse = [around * scene.ambientColor[0], around * scene.ambientColor[1], around * scene.ambientColor[2]];
    const shine = [diffuse[0] * 0.02, diffuse[1] * 0.02, diffuse[2] * 0.02];
    for (const light of lights) {
      const facing = nx * light.to[0] + ny * light.to[1] + nz * light.to[2];
      const lit = light.power * Math.max(0, (facing + light.wrap) / (1 + light.wrap)) * (1 - 0.2 * scene.ambient);
      let glint = 0;
      if (facing > 0) {
        const mirror = Math.max(0, (nx * light.to[0] + ny * light.to[1] + nz * (light.to[2] + 1)) / light.half);
        glint = light.power * (oil * 0.42 * ((1 - scene.haze) * mirror ** light.tight + scene.haze * mirror ** 7) + 0.03 * mirror ** 9);
      }
      for (let k = 0; k < 3; k += 1) {
        diffuse[k] += lit * light.color[k];
        shine[k] += glint * light.color[k];
      }
    }
    for (let k = 0; k < 3; k += 1) linear[i * 3 + k] = (albedo[k] * diffuse[k] + (cover ? shine[k] * 0.15 : shine[k])) * shade;
    brightness += 0.3 * linear[i * 3] + 0.59 * linear[i * 3 + 1] + 0.11 * linear[i * 3 + 2];
    skin += 1;
  }

  if (scene.glasses) brightness += wearGlasses(scene.glasses, mesh, { linear, triangle, second, third, lights, ambient: scene.ambient, tilt: [1.2 * sinYaw, -1.2 * sinPitch] });

  // The camera: exposure for the face, white balance, vignette, saturation, tone curve,
  // blur and sharpening, then noise and eight bits.
  const gain = scene.exposure / Math.max(1e-6, brightness / Math.max(1, skin));
  const pixels = new Float32Array(size * 3);
  for (let i = 0; i < size; i += 1) {
    const x = (i % width) / width - 0.5;
    const y = Math.floor(i / width) / height - 0.5;
    const exposed = gain * (1 - scene.vignette * 2 * (x * x + y * y));
    const red = linear[i * 3] * exposed * scene.wb[0];
    const green = linear[i * 3 + 1] * exposed * scene.wb[1];
    const blue = linear[i * 3 + 2] * exposed * scene.wb[2];
    const grey = 0.3 * red + 0.59 * green + 0.11 * blue;
    for (let k = 0; k < 3; k += 1) {
      const v = Math.max(0, grey + ((k === 0 ? red : k === 1 ? green : blue) - grey) * scene.saturation);
      const rolled = v < 0.75 ? v : 0.75 + 0.25 * (1 - Math.exp(-(v - 0.75) / 0.25));
      const flat = TO_SRGB[Math.min(4096, Math.max(0, Math.round(rolled * 4096)))];
      const shown = flat + scene.curve * (flat * flat * (3 - 2 * flat) - flat);
      pixels[i * 3 + k] = (0.5 + (shown - 0.5) * scene.contrast) * 255;
    }
  }
  lens(pixels, width, scene.blur, scene.sharpen);
  const data = new Uint8ClampedArray(size * 4);
  for (let k = 0; k < shot * 1000; k += 1) dice.next();
  for (let i = 0; i < size; i += 1) {
    const grain = dice.normal() * scene.noise;
    for (let k = 0; k < 3; k += 1) data[i * 4 + k] = pixels[i * 3 + k] + grain * 0.8 + (dice.next() - 0.5) * scene.noise * 1.4;
    data[i * 4 + 3] = 255;
  }
  return { data, width, height, landmarks: screen.map(([x, y, z]) => ({ x: x / width, y: y / height, z: -z / 100 })) };
}
