import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// In Vitest (css: false), no app stylesheets are loaded, yet jsdom v30 still
// runs full css-tree + dom-selector UA-stylesheet matching on every
// getComputedStyle() call from Testing Library (getByRole / userEvent).
// A lightweight inline/attribute-aware implementation keeps visibility,
// hidden-attribute, and pointer-events semantics while eliminating that tax.
const NON_RENDERED_TAGS = new Set(['HEAD', 'LINK', 'META', 'NOSCRIPT', 'SCRIPT', 'STYLE', 'TEMPLATE', 'TITLE']);
const EMPTY_PSEUDO_STYLE = {
  content: 'none',
  display: 'none',
  visibility: 'visible',
  pointerEvents: 'auto',
  getPropertyValue: () => '',
} as unknown as CSSStyleDeclaration;

if (typeof window !== 'undefined') {
  window.scrollTo = () => {};
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  HTMLMediaElement.prototype.pause = () => {};

  const fastGetComputedStyle = (elt: Element, pseudoElt?: string | null): CSSStyleDeclaration => {
    if (pseudoElt) return EMPTY_PSEUDO_STYLE;
    const htmlEl = elt as HTMLElement;
    const style = htmlEl.style;
    const hidden = htmlEl.hasAttribute?.('hidden') || NON_RENDERED_TAGS.has(elt.tagName);
    const display = hidden ? 'none' : style?.display || '';
    const visibility = style?.visibility || 'visible';
    const pointerEvents = style?.pointerEvents || 'auto';
    return {
      display,
      visibility,
      pointerEvents,
      content: 'normal',
      getPropertyValue(prop: string) {
        if (prop === 'display') return display;
        if (prop === 'visibility') return visibility;
        if (prop === 'pointer-events') return pointerEvents;
        return style?.getPropertyValue?.(prop) ?? '';
      },
    } as unknown as CSSStyleDeclaration;
  };
  window.getComputedStyle = fastGetComputedStyle;
  globalThis.getComputedStyle = fastGetComputedStyle;
}

// Vitest globals are off, so Testing Library can't register this itself.
// Also reset location.hash between tests so dom files sharing a worker
// (isolate: false) never leak a live-game route into the next test file.
afterEach(() => {
  cleanup();
  if (typeof window !== 'undefined') window.location.hash = '';
});
