import { expect, test } from '@playwright/test';

/**
 * The Game Day screen must show the five players on court, every IN/OUT
 * pair, and the Next button without any scrolling, at every phone size we
 * support (REQUIREMENTS.md §9). Sizes are the visible area in CSS pixels.
 *
 * Runs in WebKit (Safari's engine) both locally and on CI. Setup happens once
 * and all five iPhone viewport sizes are verified in sequence.
 */
const SIZES = [
  { name: 'iPhone 16 Pro / 17, Home Screen app', width: 402, height: 874 },
  { name: 'iPhone 16 Pro / 17 in Safari with toolbars', width: 402, height: 680 },
  { name: 'iPhone Pro Max, Home Screen app', width: 440, height: 956 },
  { name: 'iPhone SE, Home Screen app', width: 375, height: 667 },
  { name: 'iPhone SE in Safari with toolbars', width: 375, height: 548 },
];

test('Game Day fits on one screen when all five players change across all phone sizes', async ({ page }) => {
  await page.setViewportSize({ width: SIZES[0]!.width, height: SIZES[0]!.height });
  await page.goto('./');
  await page.getByRole('button', { name: 'Load demo team' }).click();
  await page.getByRole('radio', { name: 'Games' }).click();
  await page.getByRole('button', { name: '+ New game' }).click();
  await page.getByRole('button', { name: 'Generate plan' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(page.getByRole('heading', { name: 'Q1 · 1 of 2' })).toBeVisible();

  // The demo team has 10 players, so all five change at the first sub: the worst case for space.
  await expect(page.getByRole('region', { name: 'On court now' }).getByRole('listitem')).toHaveCount(5);
  await expect(page.getByRole('region', { name: 'Next change' }).getByRole('listitem')).toHaveCount(5);

  const measureGameDay = () =>
    page.evaluate(() => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const fullyVisible = (el: Element | null) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.top >= -0.5 && r.left >= -0.5 && r.bottom <= vh + 0.5 && r.right <= vw + 0.5;
      };
      const court = [...document.querySelectorAll('[aria-label="On court now"] li')];
      const nextChange = [...document.querySelectorAll('[aria-label="Next change"] li')];
      const buttons = [...document.querySelectorAll('button')];
      const nextBtn = buttons.find((b) => b.textContent?.trim() === 'Next') ?? null;
      const undoBtn = buttons.find((b) => b.textContent?.trim() === '↶ Undo') ?? null;
      const playBtn = document.querySelector('button[aria-label="Play cards for Q1 · 2 of 2"]');
      const nextRect = nextBtn?.getBoundingClientRect() ?? null;
      const rowRect = court[0]?.getBoundingClientRect() ?? null;
      return {
        vh,
        courtCount: court.length,
        subsCount: nextChange.length,
        allCourtVisible: court.every(fullyVisible),
        allSubsVisible: nextChange.every(fullyVisible),
        nextVisible: fullyVisible(nextBtn),
        undoVisible: fullyVisible(undoBtn),
        playCardsVisible: fullyVisible(playBtn),
        verticalScroll: document.documentElement.scrollHeight - vh,
        horizontalScroll: document.documentElement.scrollWidth - vw,
        nextHeight: nextRect?.height ?? 0,
        spaceBelowNext: nextRect ? vh - (nextRect.y + nextRect.height) : Infinity,
        rowHeight: rowRect?.height ?? 0,
      };
    });

  for (const size of SIZES) {
    await test.step(`${size.name} (${size.width}×${size.height})`, async () => {
      await page.setViewportSize({ width: size.width, height: size.height });

      // Wait for WebKit to apply the new viewport height and settle layout.
      await expect
        .poll(
          async () => {
            const layout = await measureGameDay();
            return (
              layout.vh === size.height &&
              layout.courtCount === 5 &&
              layout.subsCount === 5 &&
              layout.allCourtVisible &&
              layout.allSubsVisible &&
              layout.nextVisible &&
              layout.undoVisible &&
              layout.playCardsVisible &&
              layout.verticalScroll <= 0 &&
              layout.horizontalScroll <= 0
            );
          },
          { message: `${size.name}: Game Day fits in viewport without scrolling` },
        )
        .toBe(true);

      const layout = await measureGameDay();
      // Tap targets stay comfortably large even on the smallest screen.
      expect(layout.nextHeight, `${size.name}: Next button height`).toBeGreaterThanOrEqual(56);
      // Next sits at the bottom of the screen, with no empty band below it.
      expect(layout.spaceBelowNext, `${size.name}: space below Next`).toBeLessThanOrEqual(16);
      // Rows may shrink to fit, but names must stay readable.
      expect(layout.rowHeight, `${size.name}: row height`).toBeGreaterThanOrEqual(28);

      // Peeking an upcoming segment (with the peek banner shown) also fits on one screen.
      await page.getByRole('button', { name: 'Q3 · 1 of 2' }).click();
      const returnBtn = page.getByRole('button', { name: 'Return to live (Q1 · 1 of 2)' });
      await expect(returnBtn).toBeVisible();
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const vw = window.innerWidth;
              const vh = window.innerHeight;
              const btn = [...document.querySelectorAll('button')].find(
                (b) => b.textContent?.trim() === 'Return to live (Q1 · 1 of 2)',
              );
              const r = btn?.getBoundingClientRect();
              return (
                !!r &&
                r.top >= -0.5 &&
                r.bottom <= vh + 0.5 &&
                r.left >= -0.5 &&
                r.right <= vw + 0.5 &&
                document.documentElement.scrollHeight - vh <= 0 &&
                document.documentElement.scrollWidth - vw <= 0
              );
            }),
          { message: `${size.name}: peek mode fits without scrolling` },
        )
        .toBe(true);
      await returnBtn.click();
    });
  }
});
