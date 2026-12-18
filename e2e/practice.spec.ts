import { expect, test, type Page } from '@playwright/test';

/**
 * Practice planning on an iPhone-sized screen (PR1–PR10): starter drills, a
 * plan with stations, balanced teams, the timer and the review. Also checks
 * every practice screen fits a narrow phone with a wide font, like
 * wide-font.spec.ts does for the rest of the app.
 */

const WIDE_FONT = 'body, button, a, input, textarea { font-family: Verdana, "DejaVu Sans", sans-serif !important; }';

async function expectFits(page: Page, screen: string) {
  const offenders = await page.evaluate(() => {
    const width = window.innerWidth;
    if (document.documentElement.scrollWidth <= width) return [];
    return [...document.querySelectorAll('body *')]
      .filter((el) => el.getBoundingClientRect().right > width + 0.5 && !el.closest('.grid-scroll, .tag-picker.scroll'))
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${el.className} → ${Math.round(el.getBoundingClientRect().right)}px`);
  });
  expect(offenders, `${screen}: elements wider than the screen`).toEqual([]);
}

test.use({ viewport: { width: 375, height: 667 } });

test('plans, runs and reviews a practice on a narrow phone', async ({ page }) => {
  // A long walk through every practice screen; the default 30 s is too tight on a slow machine.
  test.setTimeout(60_000);
  await page.addInitScript((css) => {
    const inject = () => {
      if (document.getElementById('e2e-wide-font')) return;
      const style = document.createElement('style');
      style.id = 'e2e-wide-font';
      style.textContent = css;
      document.head.appendChild(style);
    };
    if (document.head) inject();
    else document.addEventListener('DOMContentLoaded', inject, { once: true });
  }, WIDE_FONT);
  await page.goto('./');
  await page.getByRole('button', { name: 'Load demo team' }).click();
  await page.getByRole('radio', { name: 'Practice' }).click();
  await expectFits(page, 'Team: Practice (empty)');

  await page.getByRole('link', { name: 'Drill library' }).click();
  await page.getByRole('button', { name: 'Add starter drills' }).click();
  await expect(page.getByRole('status')).toContainText('starter drills');
  await expectFits(page, 'Drill library');
  await page.getByRole('button', { name: /Shell drill/ }).click();
  await expectFits(page, 'Drill editor');
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('link', { name: 'Back' }).click();

  await page.getByRole('button', { name: '+ New practice' }).click();
  await expectFits(page, 'New practice (empty)');
  const [date, time] = await Promise.all(
    ['input[type="date"]', 'input[type="time"]'].map((s) => page.locator(s).evaluate((el) => el.getBoundingClientRect().height)),
  );
  expect(time, 'Date and Start are the same height').toBe(date);
  for (const drill of ['Dynamic warm-up', 'Closeouts', 'Scrimmage']) {
    await page.getByRole('button', { name: '+ Add drill' }).click();
    if (drill === 'Dynamic warm-up') await expectFits(page, 'Drill picker');
    await page.getByRole('button', { name: `Add ${drill}` }).click();
  }
  // Drag the scrimmage by its handle to the top of the plan, then back to the end. Done while each
  // block is one drill, so the handle and the top of the plan fit on the screen together.
  const dragTo = async (name: string, target: string) => {
    const handle = await page.getByRole('button', { name: `Drag ${name} to reorder` }).boundingBox();
    const goal = await page.getByRole('listitem', { name: target }).boundingBox();
    await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + handle!.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle!.x + 10, goal!.y + 10, { steps: 4 });
    await page.mouse.up();
  };
  // Middle block in the middle of the screen, so no handle is under the fixed footer.
  await page.getByRole('listitem', { name: 'Block 2' }).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await dragTo('Scrimmage', 'Block 1');
  await expect(page.getByRole('listitem', { name: 'Block 1' })).toContainText('Scrimmage');
  await expect(page.getByRole('listitem', { name: 'Block 2' })).toContainText('Dynamic warm-up');
  await page.getByRole('button', { name: 'Drag Scrimmage to reorder' }).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('listitem', { name: 'Block 3' })).toContainText('Scrimmage');

  const second = page.getByRole('listitem', { name: 'Block 2' });
  await second.getByRole('button', { name: '+ Station' }).click();
  await page.getByRole('button', { name: 'Add Form shooting' }).click();
  await second.getByLabel('Coach for Form shooting').fill('Coach Alexandria');
  await second.getByLabel('Coach for Closeouts').fill('Coach Sam');
  await page.getByRole('button', { name: 'Balanced' }).click();
  await expect(page.getByRole('heading', { name: 'Team A (5)' })).toBeVisible();
  await expect(page.getByText('31 of 75 min')).toBeVisible();
  await expectFits(page, 'Practice plan');

  // Rotating stations (PR4b): the switch and its note fit, then back to parallel.
  const mode = second.getByRole('radiogroup', { name: 'How the stations run' });
  await mode.getByRole('radio', { name: 'Rotate' }).click();
  await expect(second).toContainText('Groups move to the next station every 4:00');
  await expectFits(page, 'Rotating stations');
  await mode.getByRole('radio', { name: 'Parallel' }).click();
  await expect(second).not.toContainText('Groups move to the next station');

  // A custom group: the coach box, All/A/B/Custom and the picked players each fit (PR4).
  await second.getByRole('radiogroup', { name: 'Group for Closeouts' }).getByRole('radio', { name: 'Custom' }).click();
  const sheet = page.getByRole('dialog', { name: 'Players for Closeouts' });
  // The tick shows once it's saved, so click the row and wait rather than check().
  await sheet.locator('label.list-item').first().click();
  await expect(sheet.getByRole('checkbox').first()).toBeChecked();
  await expectFits(page, 'Custom players sheet');
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(second.getByRole('button', { name: 'Choose players for Closeouts' })).toContainText('1 player:');
  const cramped = await second.evaluate((block) =>
    [...block.querySelectorAll('.station-edit, .station-edit *')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1 || (el.matches('.coach-input') && el.clientWidth < 200))
      .map((el) => `${el.tagName.toLowerCase()}.${el.className} ${el.clientWidth}/${el.scrollWidth}px`),
  );
  expect(cramped, 'Practice plan: station controls cut off').toEqual([]);

  await page.getByRole('button', { name: 'Start practice' }).click();
  await expect(page.getByRole('heading', { name: 'Block 1 of 3' })).toBeVisible();
  await expect(page.getByRole('timer')).toHaveText(/^(8:00|7:5\d)$/);
  await expectFits(page, 'Run practice');

  // Peek at an upcoming practice block via the scrubber, verify fit, then return to live.
  await page.getByRole('navigation', { name: 'Blocks (1 of 3)' }).getByRole('button', { name: /^Block 2:/ }).click();
  await expect(page.getByRole('heading', { name: 'Block 2 of 3' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Peeking · Block 2 of 3');
  await expect(page.getByText('Coach Alexandria · Everyone · Half court')).toBeVisible();
  await expectFits(page, 'Run practice: peeking');
  await page.getByRole('button', { name: 'Return to live (Block 1)' }).click();
  await expect(page.getByRole('heading', { name: 'Block 1 of 3' })).toBeVisible();

  await page.getByRole('button', { name: 'Went well' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: 'Block 2 of 3' })).toBeVisible();
  await expect(page.getByText('Coach Alexandria · Everyone · Half court')).toBeVisible();
  await expectFits(page, 'Run practice: stations');

  // The timer keeps going if the app is closed and reopened.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Block 2 of 3' })).toBeVisible();
  await expect(page.getByRole('timer')).toHaveText(/^7:\d\d$/);

  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'End' }).click();
  await expect(page.getByRole('heading', { name: 'Practice review' })).toBeVisible();
  await page.getByLabel('What went well').fill('Sharp closeouts');
  await expectFits(page, 'Practice review');

  await page.getByRole('link', { name: 'Back' }).click();
  await expect(page.getByRole('table', { name: 'Time by drill' })).toBeVisible();
  await expectFits(page, 'Team: Practice (with stats)');
  await page.getByRole('radio', { name: 'Settings' }).click();
  await expect(page.getByLabel('Always bring')).toBeVisible();
  await expectFits(page, 'Team: Settings');
});
