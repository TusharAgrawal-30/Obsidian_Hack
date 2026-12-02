import { useGSAP } from '@gsap/react';
import { gsap } from 'gsap';

gsap.registerPlugin(useGSAP);

const SETTLE_MS = 2500;

export { useGSAP };

// People who ask their device for less movement get the finished state at once.
// A browser that is not drawing frames would leave content invisible, so each animation is also finished by a timer.
function withMotion(run: () => gsap.core.Animation): void {
  if (document.hidden) return;
  gsap.matchMedia().add('(prefers-reduced-motion: no-preference)', () => {
    const animation = run();
    const timer = setTimeout(() => animation.progress(1), SETTLE_MS);
    return () => clearTimeout(timer);
  });
}

export function enter(target: Element | null | undefined): void {
  if (!target) return;
  withMotion(() => gsap.from(target, { y: 14, autoAlpha: 0, duration: 0.45, ease: 'power3.out' }));
}

export function attention(target: Element | null | undefined): void {
  if (!target) return;
  withMotion(() => gsap.fromTo(target, { scale: 1.04 }, { scale: 1, duration: 0.5, ease: 'back.out(2.5)' }));
}

export function dealDigits(targets: Element[]): void {
  if (targets.length === 0) return;
  withMotion(() => gsap.from(targets, { yPercent: -45, autoAlpha: 0, duration: 0.5, stagger: 0.09, ease: 'back.out(1.8)' }));
}

// The one staged moment: the verdict arrives, the tag swings to rest on its eyelet, then the result is stamped.
export function hangCard(verdict: Element | null, tag: Element | null, stamp: Element | null): void {
  withMotion(() => {
    const line = gsap.timeline();
    if (verdict) line.from(verdict, { y: -18, autoAlpha: 0, duration: 0.4, ease: 'power3.out' });
    if (tag) {
      line.fromTo(
        tag,
        { rotation: -4, y: -26, autoAlpha: 0, transformOrigin: '50% 23px' },
        { rotation: 0, y: 0, autoAlpha: 1, duration: 1.1, ease: 'elastic.out(1, 0.55)' },
        '-=0.15',
      );
    }
    if (stamp) {
      line.fromTo(stamp, { scale: 2.4, autoAlpha: 0, rotation: -14 }, { scale: 1, autoAlpha: 1, rotation: -3, duration: 0.35, ease: 'power4.in' }, '-=0.6');
    }
    return line;
  });
}
