import { useEffect } from 'react';

const GROW = { duration: 680, easing: 'cubic-bezier(0.6, 0, 0.16, 1)', fill: 'both' };
const REVEAL_AT = 470;

const frames = (count) => new Promise((done) => {
  const next = () => (count-- > 0 ? requestAnimationFrame(next) : done());
  next();
});

export function useEntry(root, ready, onEntered) {
  useEffect(() => {
    if (!ready) return;
    const running = [];
    let live = true;
    const play = (node, keyframes, options) => {
      const animation = node.animate(keyframes, options);
      running.push(animation);
      return animation.finished.catch(() => {});
    };

    const run = async () => {
      await frames(2);
      if (!live) return;
      const find = (name) => root.current.querySelector(name);
      const sheet = find('.login-sheet').getBoundingClientRect();
      const from = `inset(${sheet.top}px ${innerWidth - sheet.right}px ${Math.max(0, innerHeight - sheet.bottom)}px ${sheet.left}px)`;

      play(find('.login-form'), [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-10px)' }], { duration: 240, easing: 'ease-out', fill: 'both' });
      play(find('.login-wash'), [{ clipPath: from, background: '#fff', visibility: 'visible' }, { clipPath: 'inset(0px 0px 0px 0px)', background: '#f7f7f8', visibility: 'visible' }], GROW);
      play(find('.scene'), [{ transform: 'none' }, { transform: 'translateX(-56px)' }], GROW);

      const target = document.querySelector('.sidebar .brand-mark')?.getBoundingClientRect();
      if (target?.width) {
        const mark = find('.login-hero .brand-mark').getBoundingClientRect();
        const scale = target.width / mark.width;
        const home = find('.login-hero .login-brand').getBoundingClientRect();
        const x = target.left - home.left;
        const y = target.top - home.top - (mark.top - home.top) * scale;
        for (const brand of root.current.querySelectorAll('.login-brand')) {
          play(brand, [{ transform: 'none' }, { transform: `translate(${x}px, ${y}px) scale(${scale})` }], GROW);
        }
      }

      await new Promise((done) => setTimeout(done, REVEAL_AT));
      if (!live) return;
      document.documentElement.dataset.entry = 'play';
      await play(root.current, [{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-in-out', fill: 'both' });
      if (live) onEntered();
    };

    if (matchMedia('(prefers-reduced-motion: reduce)').matches) onEntered();
    else run().catch(onEntered);
    return () => {
      live = false;
      running.forEach((animation) => animation.cancel());
    };
  }, [ready]);
}
