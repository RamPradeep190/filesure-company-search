import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
export function mount(root: HTMLElement) {
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-300, 300, 150, -150, 1, 1200);
  camera.position.z = 600;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(600, 300, false);
  const key = new T.DirectionalLight(0xfffaff, 2.05),
    rim = new T.DirectionalLight(0xbadfff, 2.5);
  key.position.set(-3, 5, 4);
  rim.position.set(4, 2, -3);
  scene.add(key, rim, new T.HemisphereLight(0xffffff, 0xb2cbff, 1.75));
  function group(parent: T.Object3D, x = 0, y = 0) {
    const o = new T.Group();
    parent.add(o);
    o.position.set(x, y, 0);
    return o;
  }
  const head = group(scene, -10, 19),
    blue = 0x1557ef,
    ink = 0x081938;
  function mesh(
    p: T.Object3D,
    geo: T.BufferGeometry,
    c: number,
    x: number,
    y: number,
    z: number,
  ) {
    const o = new T.Mesh(
      geo,
      new T.MeshPhongMaterial({
        color: c,
        shininess: 65,
        specular: c === ink ? 0x353854 : 0x898989,
      }),
    );
    p.add(o);
    o.position.set(x, y, z);
    return o;
  }
  function ball(
    p: T.Object3D,
    c: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h = w,
    d = w,
  ) {
    const o = mesh(p, new T.SphereGeometry(1, 40, 24), c, x, y, z);
    o.scale.set(w, h, d);
    return o;
  }
  function box(
    p: T.Object3D,
    c: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r = 3,
  ) {
    return mesh(p, new RoundedBoxGeometry(w, h, d, 4, r), c, x, y, z);
  }
  function ring(r: number, t: number, c: number, z: number) {
    return mesh(head, new T.TorusGeometry(r, t, 34, 112), c, 0, 0, z);
  }
  ring(88, 14, 0x0b39ba, -9);
  ring(88, 13, blue, 5);
  ring(75, 2, 0x76bbff, 6);
  const lens = ball(head, 0xa8dcff, 0, 0, 0, 83, 83, 15);
  if (!Array.isArray(lens.material)) {
    lens.material.transparent = true;
    lens.material.opacity = 0.7;
  }
  const grip = group(head);
  grip.rotation.z = 0.83;
  box(grip, blue, 0, -145, -4, 40, 101, 40, 19);
  box(grip, 0xb6dcff, 0, -108, -4, 39, 16, 39, 6);
  box(grip, 0x133caf, 0, -118, -4, 40, 5, 40, 2);
  function arc(points: readonly (readonly [number, number, number])[], radius: number, c: number) {
    return mesh(
      head,
      new T.TubeGeometry(
        new T.CatmullRomCurve3(
          points.map(([x, y, z]) => new T.Vector3(x, y, z)),
        ),
        30,
        radius,
        10,
        false,
      ),
      c,
      0,
      0,
      0,
    );
  }
  arc(
    [
      [-13, -23, 20],
      [0, -30, 20],
      [13, -23, 20],
    ],
    3,
    ink,
  );
  arc(
    [
      [-61, 19, 12],
      [-53, 36, 12],
      [-40, 50, 12],
    ],
    2,
    0xffffff,
  );
  const eyes = [-1, 1].map((s) => {
    const e = group(head, s * 29, 5);
    ball(e, ink, 0, 0, 20, 12, 18, 10);
    ball(e, 0xffffff, -4, 7, 29, 4);
    ball(e, 0xc1eaff, 4, -6, 29, 1.9);
    ball(head, 0xff9aa9, s * 46, -15, 15, 10, 5, 3);
    ball(head, ink, s * 13, -23, 20, 3);
    const brow = ball(head, ink, s * 32, 35, 16, 12, 3, 3);
    brow.rotation.z = -s * 0.21;
    return { s, e, brow };
  });
  const paper = group(scene, -208, 0),
    office = group(scene, 211, 0);
  paper.rotation.set(0.18, -0.37, 0.32);
  office.rotation.set(0.28, -0.5, -0.18);
  box(paper, 0x649eff, 0, 0, -6, 68, 86, 13, 6);
  box(paper, 0xe2efff, 4, 3, 2, 67, 85, 9, 5);
  for (let i = 0; i < 4; i++)
    box(
      paper,
      i ? 0x78aaff : blue,
      i ? 1 : -7,
      27 - i * 15,
      7,
      i ? 42 : 26,
      6,
      4,
    );
  box(office, 0x99c4ff, 0, 0, 0, 54, 86, 44, 6);
  box(office, blue, 35, -17, 10, 29, 54, 40, 5);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 4; j++)
      box(office, 0x245de4, 14 * i - 14, 29 - 16 * j, 22, 8, 10, 4, 2);
  for (let i = 0; i < 3; i++)
    box(office, 0xd1edff, 36, -1 - i * 13, 30, 13, 6, 4);
  for (const [x, y, r] of [
    [-155, 93, 7],
    [-147, -64, 4],
    [157, 71, 6],
    [178, -56, 8],
    [-276, 24, 4],
  ] as const)
    ball(scene, 0x71adff, x, y, 0, r);
  const bar = document.querySelector<HTMLInputElement>(".bar input");
  const ctx = document.createElement("canvas").getContext("2d");
  let px = 0,
    py = 0,
    last = -5000,
    mood = "",
    since = 0,
    id = 0,
    active = false,
    typed = 0;
  function pointer(e: PointerEvent) {
    px = e.clientX;
    py = e.clientY;
    last = performance.now();
  }
  function typing() {
    typed = performance.now();
  }
  bar?.addEventListener("input", typing);
  window.addEventListener("pointermove", pointer);
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  function draw(now: number) {
    const t = now / 1000,
      rect = root.getBoundingClientRect(),
      focus = bar !== null && document.activeElement === bar,
      near = root.matches(":hover");
    if (mood !== (root.dataset.mood ?? "")) {
      mood = root.dataset.mood ?? "";
      since = now;
    }
    let dx = px,
      dy = py;
    if (bar && ctx && (focus || bar.matches(":hover"))) {
      const b = bar.getBoundingClientRect();
      ctx.font = getComputedStyle(bar).font;
      dx =
        b.x +
        ctx.measureText(bar.value.slice(0, bar.selectionStart ?? 0)).width -
        bar.scrollLeft;
      dy = b.y + b.height / 2;
    }
    const idle = !focus && now - last > 3200,
      x = idle
        ? 0.32 * Math.sin(t * 1.6)
        : clamp((dx - rect.x - rect.width / 2) / 220),
      y = idle ? 0.15 : clamp((rect.y + rect.height / 2 - dy) / 140);
    const age = now - since,
      bounce =
        mood === "found" && age < 480
          ? 12 * Math.sin((age * Math.PI) / 480)
          : 0;
    head.position.y =
      19 + 4 * Math.sin(t * 2) + bounce + 2 * Math.exp((typed - now) / 150);
    head.rotation.y += (-0.16 + x * 0.22 - head.rotation.y) * 0.1;
    head.rotation.x += (-y * 0.13 - head.rotation.x) * 0.1;
    head.rotation.z +=
      ((mood === "empty" ? -0.26 : focus ? 0.15 : 0.065) +
        x * 0.06 -
        head.rotation.z) *
      0.09;
    head.scale.setScalar(
      head.scale.x + ((near ? 1.06 : 1) - head.scale.x) * 0.1,
    );
    for (const { s, e, brow } of eyes) {
      e.position.x += (s * 29 + x * 6 - e.position.x) * 0.15;
      e.position.y += (5 + y * 5 - e.position.y) * 0.15;
      e.scale.y =
        Math.max(0.055, Math.min(1, Math.abs((t % 4.7) - 4.5) * 12)) *
        (bounce ? 0.8 : 1);
      brow.position.y +=
        ((mood === "verify" || near
          ? 41
          : mood === "old" && age < 1500 && s === 1
            ? 45
            : 35) -
          brow.position.y) *
        0.12;
    }
    office.position.y = 27 + 6 * Math.sin(t * 1.7);
    paper.position.y = -4 + 7 * Math.cos(t * 1.7);
    renderer.render(scene, camera);
    if (active) id = requestAnimationFrame(draw);
  }
  draw(performance.now());
  root.append(renderer.domElement);
  const img = root.querySelector("img");
  if (img) img.hidden = true;
  const obs = new IntersectionObserver(([entry]) => {
    active = !!entry?.isIntersecting;
    cancelAnimationFrame(id);
    if (active) id = requestAnimationFrame(draw);
  });
  obs.observe(root);
  renderer.domElement.addEventListener("webglcontextlost", () => {
    if (img) img.hidden = false;
    renderer.domElement.hidden = true;
    obs.disconnect();
    cancelAnimationFrame(id);
  });
  return () => {
    obs.disconnect();
    cancelAnimationFrame(id);
    bar?.removeEventListener("input", typing);
    window.removeEventListener("pointermove", pointer);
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
    if (img) img.hidden = false;
  };
}
