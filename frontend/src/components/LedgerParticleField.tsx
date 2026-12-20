import { useEffect, useRef } from 'react';

export type LedgerScene = 'all' | 'matched' | 'review';

interface Particle {
  orbit: number;
  angle: number;
  shift: number;
  depth: number;
  wave: number;
  side: number;
}

const origins: Record<LedgerScene, number> = { all: 0, matched: 1, review: 2 };
const colors = [
  ['#ff4410', '#ff8a36', '#ff4b19', '#ffd1ae'],
  ['#e2956d', '#fff2dd', '#fbb883', '#ffe4c7'],
  ['#ea7850', '#ffd4bd', '#ff8e59', '#fff0d6'],
];
const tau = Math.PI * 2;

function populate(count: number): Particle[] {
  let seed = 12973;
  const next = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  return Array.from({ length: count }, () => ({
    orbit: Math.pow(next(), 0.66),
    angle: next() * tau,
    shift: next() - 0.5,
    depth: next(),
    wave: next() * tau,
    side: next() > 0.5 ? 1 : -1,
  }));
}

export function LedgerParticleField({ scene, paused, pulse }: { scene: LedgerScene; paused: boolean; pulse: number }) {
  const sendPulse = useRef<() => void>(() => {});
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const setScene = useRef<(selected: LedgerScene, stopped: boolean) => void>(() => {});

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    const hero = canvas?.parentElement;
    if (!canvas || !context || !hero) return;

    const main = hero.closest('main');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let width = 1;
    let height = 1;
    let points = populate(3600);
    let frame = 0;
    let last = 0;
    let time = 0;
    let stage = 0;
    let target = 0;
    let locked = false;
    let visible = false;
    let scroll = 0;
    let impulse = -1;
    const pointer = { x: 0.72, y: 0.48, pressure: 0, targetX: 0.72, targetY: 0.48, targetPressure: 0 };

    function draw() {
      if (!context) return;
      context.clearRect(0, 0, width, height);
      const mobile = width < 700;
      const centerX = width * 0.5;
      const centerY = height * (mobile ? 0.56 : 0.48) + scroll * height * 0.11;
      const scale = Math.min(width * (mobile ? 0.74 : 0.45), height * 0.69);
      const palette = colors[Math.round(stage)];
      const first = Math.min(1, stage);
      const second = Math.max(0, stage - 1);
      const radius = Math.min(width, height) * 0.36;
      const px = pointer.x * width;
      const py = pointer.y * height;

      if (impulse >= 0) {
        const ring = radius * impulse * 1.25;
        context.globalAlpha = (1 - impulse) * 0.36;
        context.strokeStyle = '#ffb98d';
        context.lineWidth = 1;
        context.beginPath();
        context.arc(px, py, ring, 0, tau);
        context.stroke();
      }

      for (let band = 0; band < 4; band += 1) {
        context.fillStyle = palette[band];
        context.globalAlpha = [0.31, 0.48, 0.65, 0.88][band];
        for (let i = band; i < points.length; i += 4) {
          const point = points[i];
          const { orbit, shift, depth, wave, side } = point;
          const angle = point.angle + time * (0.13 + (1 - orbit) * 0.15);
          const radiusAll = orbit * (depth > 0.89 ? 0.35 : 1);
          const spiral = radiusAll * 7.1 + (side > 0 ? Math.PI : 0) + shift * (0.66 + orbit);
          const turn = (depth < 0.73 ? spiral : angle + orbit * 3.4) + time * 0.48;
          const drift = Math.sin(time * 1.35 + wave) * 0.040;
          const xAll = Math.cos(turn) * radiusAll * (1.35 + depth * 0.11);
          const yAll = Math.sin(turn) * radiusAll * 0.58 + xAll * -0.22 + shift * 0.17;
          const xMatched = Math.cos(angle + depth) * orbit * 0.97 + side * orbit * 0.26;
          const yMatched = Math.sin(angle) * orbit * 0.31 + side * (0.10 + orbit * 0.10) - xMatched * 0.24;
          const xReview = Math.cos(turn) * orbit * (side > 0 ? 0.47 : 0.65) + (side > 0 ? 0.64 : -0.22);
          const yReview = Math.sin(turn) * orbit * (side > 0 ? 0.34 : 0.47) + (side > 0 ? -0.30 : 0.14);
          let x = centerX + (xAll + (xMatched - xAll) * first + (xReview - xMatched) * second + drift) * scale;
          let y = centerY + (yAll + (yMatched - yAll) * first + (yReview - yMatched) * second - drift * 0.67) * scale;

          if (pointer.pressure > 0.01 || impulse >= 0) {
            const dx = x - px;
            const dy = y - py;
            const distance = Math.hypot(dx, dy);
            if (distance < radius && distance > 1) {
              const force = Math.pow(1 - distance / radius, 2);
              const pulse = impulse < 0 ? 0 : Math.max(0, 1 - Math.abs(distance / radius - impulse * 1.35) * 5) * (1 - impulse);
              const push = (force * pointer.pressure * 72 + pulse * 94);
              x += dx / distance * push;
              y += dy / distance * push;
            }
          }
          const size = (0.59 + depth * 0.75 + band * 0.13) * (mobile ? 0.91 : 1);
          const streak = band === 3 && i % 28 === 3 ? (1 + Math.sin(time * 1.8 + wave)) * 1.5 : 0;
          context.fillRect(x, y, size + streak, size);
        }
      }
      context.globalAlpha = 1;
    }

    function loop(timestamp: number) {
      frame = 0;
      if (!last || timestamp - last >= 28) {
        const delta = last ? Math.min((timestamp - last) / 1000, 0.055) : 0.028;
        last = timestamp;
        time += delta;
        stage += (target - stage) * Math.min(1, delta * 8);
        pointer.x += (pointer.targetX - pointer.x) * Math.min(1, delta * 8);
        pointer.y += (pointer.targetY - pointer.y) * Math.min(1, delta * 8);
        pointer.pressure += (pointer.targetPressure - pointer.pressure) * Math.min(1, delta * 6);
        if (impulse >= 0) {
          impulse += delta * 1.1;
          if (impulse > 1) impulse = -1;
        }
        draw();
      }
      if (visible && !locked && !reduced.matches && !document.hidden) frame = requestAnimationFrame(loop);
    }

    function sync(redraw = false) {
      if (visible && !locked && !reduced.matches && !document.hidden) {
        if (!frame) {
          last = 0;
          frame = requestAnimationFrame(loop);
        }
      } else {
        cancelAnimationFrame(frame);
        frame = 0;
        if (redraw) {
          stage = target;
          pointer.pressure = 0;
          impulse = -1;
          draw();
        }
      }
    }

    function resize() {
      if (!canvas || !context || !hero) return;
      width = hero.clientWidth;
      height = hero.clientHeight;
      const resolution = Math.min(devicePixelRatio || 1, 1.5);
      canvas.width = Math.max(1, Math.round(width * resolution));
      canvas.height = Math.max(1, Math.round(height * resolution));
      context.setTransform(resolution, 0, 0, resolution, 0, 0);
      const count = width < 700 ? 1900 : Math.min(5100, Math.round(width * 3.4));
      if (count !== points.length) points = populate(count);
      draw();
    }

    function onPointer(event: PointerEvent) {
      if (locked || reduced.matches || !hero) return;
      const rect = hero.getBoundingClientRect();
      pointer.targetX = (event.clientX - rect.left) / width;
      pointer.targetY = (event.clientY - rect.top) / height - scroll * 0.68;
      pointer.targetPressure = 1;
    }

    function onPress(event: PointerEvent) {
      if (locked || reduced.matches || (event.target instanceof Element && event.target.closest('button, a'))) return;
      onPointer(event);
      pointer.x = pointer.targetX;
      pointer.y = pointer.targetY;
      impulse = 0;
      if (event.pointerType === 'touch') pointer.targetPressure = 0;
    }

    function onLeave() { pointer.targetPressure = 0; }
    function onScroll() {
      if (!hero || !main) return;
      const distance = window.innerHeight - hero.getBoundingClientRect().bottom;
      const progress = Math.max(0, Math.min(1, distance / window.innerHeight));
      scroll = locked || reduced.matches ? 0 : progress * progress * (3 - 2 * progress);
      main.style.setProperty('--handoff', String(scroll));
    }
    const visibility = new IntersectionObserver(([entry]) => { visible = Boolean(entry?.isIntersecting); sync(); });
    const dimensions = new ResizeObserver(resize);
    const preferenceChanged = () => { onScroll(); sync(true); };
    const visibilityChanged = () => sync();

    setScene.current = (selected, stopped) => {
      target = origins[selected];
      locked = stopped;
      onScroll();
      sync(true);
    };
    sendPulse.current = () => {
      if (locked || reduced.matches) return;
      pointer.x = pointer.targetX = 0.5;
      pointer.y = pointer.targetY = 0.49;
      impulse = 0;
    };
    resize();
    onScroll();
    visibility.observe(canvas);
    window.addEventListener('resize', onScroll);
    dimensions.observe(hero);
    hero.addEventListener('pointermove', onPointer, { passive: true });
    hero.addEventListener('pointerdown', onPress, { passive: true });
    hero.addEventListener('pointerleave', onLeave);
    hero.addEventListener('pointercancel', onLeave);
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('visibilitychange', visibilityChanged);
    reduced.addEventListener('change', preferenceChanged);

    return () => {
      cancelAnimationFrame(frame);
      visibility.disconnect();
      dimensions.disconnect();
      hero.removeEventListener('pointermove', onPointer);
      hero.removeEventListener('pointerdown', onPress);
      hero.removeEventListener('pointerleave', onLeave);
      hero.removeEventListener('pointercancel', onLeave);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      document.removeEventListener('visibilitychange', visibilityChanged);
      reduced.removeEventListener('change', preferenceChanged);
    };
  }, []);

  useEffect(() => { setScene.current(scene, paused); }, [scene, paused]);
  useEffect(() => { if (pulse > 0) sendPulse.current(); }, [pulse]);

  return <canvas className="ledger-particle-field" ref={canvasRef} aria-hidden="true" />;
}
