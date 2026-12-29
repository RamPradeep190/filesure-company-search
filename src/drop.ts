import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
export function mount(el: HTMLElement, city: boolean) {
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setSize(620, 540, false);
  renderer.setPixelRatio(Math.min(1.6, devicePixelRatio));
  const scene = new T.Scene(),
    cam = new T.OrthographicCamera(-310, 310, 270, -270, 1, 1800);
  cam.position.z = 900;
  const world = new T.Group();
  scene.add(world);
  const key = new T.DirectionalLight(0xffffff, 2.2),
    rim = new T.DirectionalLight(0x8eeaff, 3);
  key.position.set(-4, 6, 5);
  rim.position.set(3, 3, -4);
  scene.add(key, rim, new T.HemisphereLight(0xffffff, 0x8fa3ee, 1.65));
  const blue = 0x1655e9,
    ice = 0xb5dcff,
    white = 0xf7fbff,
    mint = 0x37eac4;
  const parts: { g: T.Group; y: number; delay: number; tilt: number }[] = [];
  function piece(x: number, y: number, z: number, delay: number, tilt = 0) {
    const g = new T.Group();
    world.add(g);
    g.position.set(x, y, z);
    parts.push({ g, y, delay, tilt });
    return g;
  }
  function shape(
    g: T.Group,
    geo: T.BufferGeometry,
    c: number,
    x: number,
    y: number,
    z: number,
  ) {
    const o = new T.Mesh(
      geo,
      new T.MeshStandardMaterial({
        color: c,
        roughness: 0.28,
        metalness: 0.09,
      }),
    );
    o.position.set(x, y, z);
    g.add(o);
    return o;
  }
  function box(
    g: T.Group,
    c: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r = 5,
  ) {
    return shape(g, new RoundedBoxGeometry(w, h, d, 3, r), c, x, y, z);
  }
  function coin(g: T.Group, c: number, r: number) {
    shape(g, new T.CylinderGeometry(r, r, 16, 56), c, 0, 0, 0).rotation.x =
      Math.PI / 2;
    box(g, white, -r * 0.23, -r * 0.07, 9, r * 0.49, r * 0.14, 6).rotation.z =
      -0.78;
    box(g, white, r * 0.12, r * 0.05, 9, r * 0.87, r * 0.14, 6).rotation.z =
      0.82;
  }
  if (!city) {
    const folder = piece(0, -48, 0, 0, -0.07);
    box(folder, 0x1641bc, 0, 0, -44, 302, 188, 20, 10);
    box(folder, 0x1641bc, -87, 92, -44, 128, 60, 20, 10);
    const pageColors = [0x76bbff, ice, white] as const;
    for (let i = 0; i < 3; i++) {
      const page = piece(
        -37 + i * 38,
        39 - i * 18,
        -25 + i * 24,
        140 + i * 135,
        0.21 - i * 0.19,
      );
      box(page, pageColors[i] ?? white, 0, 0, 0, 200, 235, 12, 6);
      box(page, blue, -52, 87, 7, 55, 12, 4);
      for (let j = 0; j < 4; j++)
        box(page, 0x92bfff, -6, 56 - j * 22, 7, 145, 7, 4);
    }
    const cover = piece(0, -69, 70, 40, -0.07);
    box(cover, blue, 0, 0, 0, 314, 155, 24, 12);
    box(cover, 0x80caff, 0, 28, 13, 65, 10, 5);
    coin(piece(145, -84, 104, 620, 0.08), 0x05b994, 44);
  } else {
    const base = piece(0, -144, 0, 0);
    box(base, 0x2449be, 0, -12, 0, 385, 40, 192, 16);
    box(base, ice, 0, 7, 0, 376, 13, 187, 6);
    for (const side of [-1, 1]) {
      const floors = side === 1 ? 3 : 5;
      for (let j = 0; j < floors; j++) {
        const floor = piece(
          side * 83,
          -99 + 53 * j,
          0,
          120 + 105 * j + (side + 1) * 75,
        );
        box(floor, side === 1 ? blue : white, 0, 0, 0, 128, 52, 119, 6);
        for (let k = -1; k <= 1; k++) {
          box(floor, side === 1 ? ice : blue, k * 34, 1, 60, 21, 30, 4);
          box(floor, side === 1 ? ice : blue, 64, 1, k * 31, 4, 30, 18);
        }
        if (j === floors - 1) {
          box(floor, side === 1 ? ice : blue, 0, 30, 0, 137, 12, 126);
          box(floor, 0x79aaff, 0, 44, -12, 58, 20, 50);
        }
      }
    }
    coin(piece(119, 121, 0, 730, -0.13), mint, 39);
  }
  for (const [i, [x, y, r]] of (
    [
      [-208, 100, 13],
      [210, -44, 11],
      [-193, -102, 7],
      [176, 159, 8],
    ] as const
  ).entries()) {
    const p = piece(x, y, 50, 300 + 100 * i);
    shape(p, new T.SphereGeometry(r, 25, 18), i % 2 ? mint : 0x519bff, 0, 0, 0);
  }
  const hoop = piece(city ? -190 : 190, city ? 160 : 87, 50, 500, 0.5);
  shape(
    hoop,
    new T.TorusGeometry(27, 8, 18, 60),
    city ? 0x68bfff : blue,
    0,
    0,
    0,
  ).rotation.y = 0.75;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let start = 0,
    id = 0,
    visible = false,
    x = 0,
    y = 0;
  function frame(now: number) {
    const t = reduced.matches ? 5000 : now - start;
    world.rotation.y +=
      ((city ? -0.5 : -0.32) + x * 0.34 - world.rotation.y) * 0.09;
    world.rotation.x +=
      ((city ? 0.32 : 0.16) + y * 0.23 - world.rotation.x) * 0.09;
    for (const { g, y: rest, tilt, delay } of parts) {
      const f = Math.max(0, (t - delay) / 490);
      const lift =
        f < 1
          ? 410 * (1 - f * f)
          : Math.abs(Math.sin((f - 1) * 9)) * 65 * Math.exp(-(f - 1) * 5);
      g.position.y =
        rest + lift + (reduced.matches ? 0 : Math.sin(now * 0.0017) * 4);
      g.rotation.z = tilt + 0.38 * Math.max(0, 1 - f);
    }
    renderer.render(scene, cam);
    if (visible && !reduced.matches) id = requestAnimationFrame(frame);
  }
  function play() {
    cancelAnimationFrame(id);
    start = performance.now();
    frame(start);
  }
  function move(e: PointerEvent) {
    const b = el.getBoundingClientRect();
    x = ((e.clientX - b.left) / b.width) * 2 - 1;
    y = ((e.clientY - b.top) / b.height) * 2 - 1;
  }
  function reset() {
    x = y = 0;
  }
  const observer = new IntersectionObserver(
    ([e]) => {
      visible = !!e?.isIntersecting;
      if (visible) play();
      else cancelAnimationFrame(id);
    },
    { threshold: 0.24 },
  );
  world.rotation.set(city ? 0.32 : 0.16, city ? -0.5 : -0.32, 0);
  renderer.domElement.setAttribute("aria-hidden", "true");
  el.append(renderer.domElement);
  observer.observe(el);
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerleave", reset);
  reduced.addEventListener("change", play);
  return () => {
    observer.disconnect();
    cancelAnimationFrame(id);
    el.removeEventListener("pointermove", move);
    el.removeEventListener("pointerleave", reset);
    reduced.removeEventListener("change", play);
    scene.traverse((o) => {
      if (o instanceof T.Mesh) {
        o.geometry.dispose();
        if (Array.isArray(o.material)) {
          for (const m of o.material) m.dispose();
        } else {
          o.material.dispose();
        }
      }
    });
    renderer.dispose();
    renderer.domElement.remove();
  };
}
