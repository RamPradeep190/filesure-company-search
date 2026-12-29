import { useEffect, useRef } from "react";
export default function Scout({ mood }: { mood: string }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let live = true;
    let stop: (() => void) | undefined;
    if (
      !matchMedia("(prefers-reduced-motion: reduce)").matches &&
      window.WebGL2RenderingContext
    )
      import("./scene.ts")
        .then(({ mount }) => {
          if (live) stop = mount(el);
        })
        .catch(() => {
          el.querySelector("canvas")?.remove();
        });
    return () => {
      live = false;
      stop?.();
    };
  }, []);
  return (
    <div className="scout" data-mood={mood} ref={root} aria-hidden>
      <img src="/scout.svg" alt="" />
    </div>
  );
}
