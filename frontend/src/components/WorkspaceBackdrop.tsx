import { useEffect, useRef } from 'react';

const contours = Array.from({ length: 22 }, (_, index) => (
  <path key={index} d={`M -120 ${160 + index * 7}
    C 320 ${-80 + index * 14}, 450 ${425 - index * 6}, 805 ${135 + index * 3}
    S 1260 ${70 + index * 8}, 1630 ${-40 + index * 11}`} />
));

export function WorkspaceBackdrop() {
  const backdrop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const layer = backdrop.current;
    if (!layer) return;
    const motion = window.matchMedia('(prefers-reduced-motion: no-preference) and (min-width: 761px)');
    let frame = 0;
    let x = 0;
    let y = 0;

    function update() {
      if (!motion.matches || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const shift = Math.sin(window.scrollY / 450) * 65;
        layer?.style.setProperty('--drift-x', (x * 70 + shift) + 'px');
        layer?.style.setProperty('--drift-y', (y * 46 - shift * 0.8) + 'px');
      });
    }

    function follow(event: PointerEvent) {
      if (event.pointerType === 'touch') return;
      x = event.clientX / window.innerWidth - 0.5;
      y = event.clientY / window.innerHeight - 0.5;
      update();
    }

    update();
    window.addEventListener('pointermove', follow, { passive: true });
    window.addEventListener('scroll', update, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', follow);
      window.removeEventListener('scroll', update);
    };
  }, []);

  return (
    <div ref={backdrop} aria-hidden="true" className="workspace-backdrop">
      <svg viewBox="0 0 1440 360" preserveAspectRatio="none">{contours}</svg>
      <svg viewBox="0 0 1440 360" preserveAspectRatio="none">{contours}</svg>
    </div>
  );
}
