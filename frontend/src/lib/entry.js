import { useEffect } from 'react';

const GROW = { duration: 680, easing: 'cubic-bezier(0.6, 0, 0.16, 1)', fill: 'both' };
const LEAVE = { duration: 240, easing: 'ease-out', fill: 'both' };
const REVEAL_AT = 470;
const FADE = { duration: 300, easing: 'ease-in-out', fill: 'both' };
const LIFT_AT = 60;

const frames = (count) => new Promise((done) => {
  const next = () => (count-- > 0 ? requestAnimationFrame(next) : done());
  next();
});

export function useEntry(root, move, onDone) {
  useEffect(() => {
    if (!move) return;
    const leaving = move === 'out';
    const running = [];
    let live = true;
    const play = (node, keyframes, options) => {
      const back = leaving && { direction: 'reverse', delay: LIFT_AT + GROW.duration - options.duration };
      const animation = node.animate(keyframes, { ...options, ...back });
      running.push(animation);
      return animation.finished.catch(() => {});
    };

    const run = async () => {
      await frames(2);
      if (!live) return;
      const find = (name) => root.current.querySelector(name);
      const inset = ({ top, right, bottom, left }) => `inset(${top}px ${innerWidth - right}px ${Math.max(0, innerHeight - bottom)}px ${left}px)`;
      const sheet = find('.login-sheet').getBoundingClientRect();
      const side = document.querySelector('.sidebar').getBoundingClientRect();
      const beside = side.right < innerWidth;
      const page = { top: beside ? 0 : side.bottom, right: innerWidth, bottom: innerHeight, left: beside ? side.right : 0 };
      const color = getComputedStyle(document.documentElement).backgroundColor;
      const gone = [{ opacity: 1 }, { opacity: 0 }];

      play(find('.login-form'), [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-10px)' }], LEAVE);
      play(find('.login-pitch'), gone, LEAVE);
      play(find('.scene'), gone, { ...GROW, duration: 520 });
      play(find('.login-hero'), gone, { ...GROW, pseudoElement: '::after' });
      play(find('.login-hero'), [{ background: 'var(--side)' }, { background: getComputedStyle(document.querySelector('.sidebar')).backgroundColor }], GROW);
      play(find('.login-wash'), [{ clipPath: inset(sheet), background: '#fff', visibility: 'visible' }, { clipPath: inset(page), background: color, visibility: 'visible' }], GROW);

      const mark = find('.login-brand .brand-mark').getBoundingClientRect();
      const home = find('.login-brand').getBoundingClientRect();
      const target = document.querySelector('.sidebar .brand-mark').getBoundingClientRect();
      const scale = target.width / mark.width;
      const x = target.left - home.left;
      const y = target.top - home.top - (mark.top - home.top) * scale;
      play(find('.login-brand'), [{ transform: 'none' }, { transform: `translate(${x}px, ${y}px) scale(${scale})` }], GROW);

      if (leaving) {
        running.push(root.current.animate([{ opacity: 0 }, { opacity: 1 }], FADE));
        await Promise.all(running.map((animation) => animation.finished)).catch(() => {});
        if (live) onDone();
        return;
      }

      await new Promise((done) => setTimeout(done, REVEAL_AT));
      if (!live) return;
      document.documentElement.dataset.entry = 'play';
      await play(root.current, [{ opacity: 1 }, { opacity: 0 }], FADE);
      if (live) onDone();
    };

    if (matchMedia('(prefers-reduced-motion: reduce)').matches) onDone();
    else run().catch(onDone);
    return () => {
      live = false;
      running.forEach((animation) => animation.cancel());
    };
  }, [move]);
}
