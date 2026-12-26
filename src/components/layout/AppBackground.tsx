import { useEffect, useRef } from "react";
import type { BackgroundStyle } from "../../../shared/types";
import { backgroundUrl } from "../../lib/background";

/**
 * Decorative backdrop that sits behind the whole app.
 *
 * Every variant is purely visual: no data is fetched except the owner's own
 * uploaded image, which is streamed from `/api/background` with the HttpOnly
 * session cookie. Nothing here can read or write application data.
 */

interface Props {
  style: BackgroundStyle;
  version: string | null;
  enabled: boolean;
}

export function AppBackground({ style, version, enabled }: Props) {
  if (!enabled) return null;

  if (style === "custom" && version) {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        <img
          src={backgroundUrl(version)}
          alt=""
          className="h-full w-full scale-105 object-cover opacity-45 blur-[1px]"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-ink-950/70 via-ink-950/55 to-ink-950/85" />
      </div>
    );
  }

  if (style === "aurora") {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-ink-950"
      >
        <div className="akto-aurora-blob akto-aurora-a" />
        <div className="akto-aurora-blob akto-aurora-b" />
        <div className="akto-aurora-blob akto-aurora-c" />
        <div className="absolute inset-0 bg-ink-950/35" />
      </div>
    );
  }

  if (style === "nebula") {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-ink-950"
      >
        <div className="akto-nebula-glow akto-nebula-left" />
        <div className="akto-nebula-glow akto-nebula-right" />
        <StarField />
      </div>
    );
  }

  if (style === "oled") {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-black"
      />
    );
  }

  return null;
}

/**
 * Drifting depth field. Small, dependency-free canvas so the bundle stays
 * light and the animation still respects `prefers-reduced-motion`.
 */
function StarField() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let width = 0;
    let height = 0;
    let frame = 0;
    let stars: { x: number; y: number; z: number; r: number; hue: number }[] = [];

    const paint = () => {
      context.clearRect(0, 0, width, height);
      for (const star of stars) {
        const alpha = 0.18 + star.z * 0.6;
        context.beginPath();
        context.fillStyle = `hsla(${star.hue}, 88%, ${64 + star.z * 16}%, ${alpha})`;
        context.arc(star.x, star.y, star.r * (0.55 + star.z), 0, Math.PI * 2);
        context.fill();
      }
    };

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);

      const count = Math.round(
        Math.min(210, Math.max(70, (width * height) / 11_000)),
      );
      stars = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        z: Math.random(),
        r: 0.6 + Math.random() * 1.6,
        hue: 198 + Math.random() * 96,
      }));
      paint();
    };

    const tick = () => {
      for (const star of stars) {
        star.y -= 0.1 + star.z * 0.55;
        star.x += Math.sin((star.y + star.z * 120) / 150) * 0.16;
        if (star.y < -6) {
          star.y = height + 6;
          star.x = Math.random() * width;
        }
        if (star.x < -6) star.x = width + 6;
        if (star.x > width + 6) star.x = -6;
      }
      paint();
      frame = window.requestAnimationFrame(tick);
    };

    resize();
    window.addEventListener("resize", resize);
    if (!reduced) frame = window.requestAnimationFrame(tick);

    return () => {
      window.removeEventListener("resize", resize);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return <canvas ref={canvasRef} className="h-full w-full" />;
}
