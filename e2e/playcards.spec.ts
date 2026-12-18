import { expect, test } from '@playwright/test';

test.describe('Play cards on iPhone', () => {
  test.use({ viewport: { width: 402, height: 874 } });

  test('opens play cards from Plan and Game Day, switches formations, animates stack, and persists per segment', async ({
    page,
  }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Load demo team' }).click();
    await page.getByRole('radio', { name: 'Games' }).click();
    await page.getByRole('button', { name: '+ New game' }).click();
    await page.getByRole('button', { name: 'Generate plan' }).click();

    // Open Play Cards from Plan screen (Q1 · 1 of 2)
    await page.getByRole('button', { name: 'Play cards' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Offense' })).toBeVisible();
    await expect(dialog.locator('[data-player-token]')).toHaveCount(5);

    // Move to Defense: zones default to off, toggle on/off, test ball presets, then switch to Box & 1
    await dialog.getByRole('button', { name: 'Next ›' }).click();
    await expect(dialog.getByRole('heading', { name: 'Defense' })).toBeVisible();
    await expect(dialog.locator('[data-testid^="zone-area-"]')).toHaveCount(0);
    await expect(dialog.locator('[data-ball-token]')).toHaveCount(0);

    await dialog.getByRole('button', { name: 'Zones: Off' }).click();
    await expect(dialog.locator('[data-testid^="zone-area-"]')).toHaveCount(5);
    await expect(dialog.locator('[data-ball-token]')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Top', exact: true })).toHaveAttribute('aria-pressed', 'true');

    // Tap L Corner and check that the center shifts left and there is no horizontal page overflow
    const centerToken = dialog.locator('[data-zone-role="center"]');
    const centerBefore = await centerToken.evaluate((el) => parseFloat((el as HTMLElement).style.left));
    await dialog.getByRole('button', { name: 'L Corner', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'L Corner', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const centerAfter = await centerToken.evaluate((el) => parseFloat((el as HTMLElement).style.left));
    expect(centerAfter).toBeLessThan(centerBefore);
    const hasOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(hasOverflow).toBe(false);

    // Switch to Box & 1: 4 box zones + 1 stationary spy
    await dialog.getByRole('radio', { name: 'Box & 1' }).click();
    await expect(dialog.getByRole('radio', { name: 'Box & 1' })).toBeChecked();
    await expect(dialog.locator('[data-testid^="zone-area-"]')).toHaveCount(4);
    const spyToken = dialog.locator('[data-zone-role="spy"]');
    await expect(spyToken).toBeVisible();
    const spyBefore = await spyToken.evaluate((el) => (el as HTMLElement).style.left);
    await dialog.getByRole('button', { name: 'R Corner', exact: true }).click();
    const spyAfter = await spyToken.evaluate((el) => (el as HTMLElement).style.left);
    expect(spyAfter).toBe(spyBefore);

    await dialog.getByRole('button', { name: 'Zones: On' }).click();
    await expect(dialog.locator('[data-testid^="zone-area-"]')).toHaveCount(0);

    // Move to Inbounding Stack: arrows default to off, toggle on/off, left/right side, and step animation
    await dialog.getByRole('button', { name: 'Next ›' }).click();
    await expect(dialog.getByRole('heading', { name: 'Inbounding Stack' })).toBeVisible();
    await expect(dialog.locator('[data-testid^="stack-arrow-"]')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Arrows: Off' }).click();
    await expect(dialog.locator('[data-testid^="stack-arrow-"]')).toHaveCount(4);
    await expect(dialog.getByTestId('stack-arrow-3')).toBeVisible();
    await dialog.getByRole('button', { name: 'Arrows: On' }).click();
    await expect(dialog.locator('[data-testid^="stack-arrow-"]')).toHaveCount(0);

    await dialog.getByRole('radio', { name: 'Left lane' }).click();
    await expect(dialog.getByRole('radio', { name: 'Left lane' })).toBeChecked();

    // Step through 1 -> Play all -> Reset without showing step caption text
    await dialog.getByRole('button', { name: 'Step 1→4' }).click();
    await expect(dialog.getByRole('button', { name: 'Step 1/4 →' })).toBeVisible();
    await expect(dialog.getByText(/Away from basket/)).toHaveCount(0);
    await dialog.getByRole('button', { name: '▶ Play all' }).click();
    await expect(dialog.getByRole('button', { name: '↺ Stack' })).toBeVisible();
    await dialog.getByRole('button', { name: '↺ Reset' }).click();
    await expect(dialog.getByRole('button', { name: '▶ Play all' })).toBeVisible();

    // Sideline options work and can switch back to Left lane for persistence check
    await dialog.getByRole('radio', { name: 'Left side' }).click();
    await expect(dialog.getByRole('radio', { name: 'Left side' })).toBeChecked();
    await dialog.getByRole('radio', { name: 'Right side' }).click();
    await expect(dialog.getByRole('radio', { name: 'Right side' })).toBeChecked();
    await dialog.getByRole('radio', { name: 'Left lane' }).click();
    await expect(dialog.getByRole('radio', { name: 'Left lane' })).toBeChecked();

    // Return to Plan screen via Done button at end of deck
    await dialog.getByRole('button', { name: 'Done' }).last().click();
    await expect(dialog).toBeHidden();

    // Start game and verify Q1 · 1 of 2 still has Box & 1 and Left lane saved on segment 0!
    await page.getByRole('button', { name: 'Start game' }).click();
    await expect(page.getByRole('heading', { name: 'Q1 · 1 of 2' })).toBeVisible();
    await page.getByRole('button', { name: 'Play cards for Q1 · 1 of 2' }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Next ›' }).click();
    await expect(dialog.getByRole('radio', { name: 'Box & 1' })).toBeChecked();
    await dialog.getByRole('button', { name: 'Next ›' }).click();
    await expect(dialog.getByRole('radio', { name: 'Left lane' })).toBeChecked();
    await dialog.getByRole('button', { name: 'Done' }).last().click();
    await expect(dialog).toBeHidden();

    // Up next rotation also has its own Play cards button.
    await page.getByRole('button', { name: 'Play cards for Q1 · 2 of 2' }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Q1 · 2 of 2')).toBeVisible();
    await dialog.getByRole('button', { name: 'Done' }).first().click();
    await expect(dialog).toBeHidden();
  });

  test('keeps play cards independent across segments even when the exact same five players play both', async ({
    page,
  }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Load demo team' }).click();
    await page.getByRole('radio', { name: 'Games' }).click();
    await page.getByRole('button', { name: '+ New game' }).click();
    // Leave only 5 players attending (Avery, Blake, Casey, Devon, Logan) so every segment has the exact same five players.
    for (const player of ['Emery', 'Finley', 'Harper', 'Jordan', 'Kai']) {
      await page.locator('label', { hasText: player }).click();
    }
    await expect(page.getByRole('heading', { name: 'Attending (5)' })).toBeVisible();
    await page.getByRole('button', { name: 'Generate plan' }).click();

    // Edit Q1 · 1 of 2 to Box & 1 defense.
    await page.getByRole('button', { name: 'Play cards' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('tab', { name: 'Defense' }).click();
    await dialog.getByRole('radio', { name: 'Box & 1' }).click();
    await expect(dialog.getByRole('radio', { name: 'Box & 1' })).toBeChecked();
    await dialog.getByRole('button', { name: 'Done' }).first().click();
    await expect(dialog).toBeHidden();

    // Advance to Q1 · 2 of 2 (identical five players): should still default to 2-3 Zone and save 3-2 Zone independently.
    await page.getByRole('button', { name: 'Next segment' }).click();
    await expect(page.getByRole('heading', { name: 'Q1 · 2 of 2' })).toBeVisible();
    await page.getByRole('button', { name: 'Play cards' }).click();
    await dialog.getByRole('tab', { name: 'Defense' }).click();
    await expect(dialog.getByRole('radio', { name: '2-3 Zone' })).toBeChecked();
    await dialog.getByRole('radio', { name: '3-2 Zone' }).click();
    await expect(dialog.getByRole('radio', { name: '3-2 Zone' })).toBeChecked();
    await dialog.getByRole('button', { name: 'Done' }).first().click();

    // Return to Q1 · 1 of 2: Box & 1 is untouched.
    await page.getByRole('button', { name: 'Previous segment' }).click();
    await page.getByRole('button', { name: 'Play cards' }).click();
    await dialog.getByRole('tab', { name: 'Defense' }).click();
    await expect(dialog.getByRole('radio', { name: 'Box & 1' })).toBeChecked();
    await dialog.getByRole('button', { name: 'Done' }).first().click();
  });

  test('opens shared practice play cards from live drills, adapts generic circles, picks players, and carries across drills', async ({
    page,
  }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Load demo team' }).click();
    await page.getByRole('radio', { name: 'Practice' }).click();
    await page.getByRole('link', { name: 'Drill library' }).click();
    await page.getByRole('button', { name: 'Add starter drills' }).click();
    await page.getByRole('link', { name: 'Back' }).click();

    await page.getByRole('button', { name: '+ New practice' }).click();
    for (const drill of ['Closeouts', 'Scrimmage']) {
      await page.getByRole('button', { name: '+ Add drill' }).click();
      await page.getByRole('button', { name: `Add ${drill}` }).click();
    }
    await page.getByRole('button', { name: 'Balanced' }).click();
    await expect(page.getByRole('heading', { name: 'Team A (5)' })).toBeVisible();
    await page.getByRole('button', { name: 'Start practice' }).click();

    // Open Play cards from Drill 1 (Closeouts): starts with generic Guard/Forward/Center in 2-2-1.
    await page.getByRole('button', { name: 'Play cards for Closeouts' }).click();
    const dialog = page.getByRole('dialog', { name: /^Play cards:/ });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('[data-player-token]')).toHaveCount(5);
    await expect(dialog.getByText('Guard')).toHaveCount(2);
    await expect(dialog.getByText('Forward')).toHaveCount(2);
    await expect(dialog.getByText('Center')).toHaveCount(1);

    // Switching Offense to 1-2-2 adapts generic circles to 1G / 2F / 2C.
    await dialog.getByRole('radio', { name: '1-2-2' }).click();
    await expect(dialog.getByText('Guard')).toHaveCount(1);
    await expect(dialog.getByText('Center')).toHaveCount(2);

    // Pick Team A from Players sheet -> 5 real players replace generic labels.
    await dialog.getByRole('button', { name: 'Players' }).click();
    const sheet = page.getByRole('dialog', { name: 'Players on play cards' });
    await expect(sheet).toBeVisible();
    await sheet.getByRole('button', { name: 'Team A' }).click();
    await expect(sheet.getByText('5 of 5 chosen.')).toBeVisible();
    await sheet.getByRole('button', { name: 'Done' }).click();
    await expect(sheet).toBeHidden();
    await expect(dialog.getByRole('button', { name: 'Players (5/5)' })).toBeVisible();
    await expect(dialog.getByText('Guard')).toHaveCount(0);

    // Close Play cards, move to Drill 2 (Scrimmage), open Play cards -> same 5 players & 1-2-2 persist.
    await dialog.getByRole('button', { name: 'Done' }).first().click();
    await expect(dialog).toBeHidden();
    await page.getByRole('button', { name: 'Next' }).click();

    await page.getByRole('button', { name: 'Play cards for Scrimmage' }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('radio', { name: '1-2-2' })).toBeChecked();
    await expect(dialog.getByRole('button', { name: 'Players (5/5)' })).toBeVisible();

    // Clear back to generic positions.
    await dialog.getByRole('button', { name: 'Players (5/5)' }).click();
    await sheet.getByRole('button', { name: 'Use positions' }).click();
    await sheet.getByRole('button', { name: 'Done' }).click();
    await expect(dialog.getByRole('button', { name: 'Players' })).toBeVisible();
    await expect(dialog.getByText('Center')).toHaveCount(2);

    // Verify court size stays fixed across Offense, Defense (Zones Off & On), and all Stack options.
    const court = dialog.locator('.court-stage');
    const offenseBox = await court.boundingBox();
    expect(offenseBox).not.toBeNull();
    await dialog.getByRole('tab', { name: 'Defense' }).click();
    for (const action of [
      () => Promise.resolve(),
      () => dialog.getByRole('button', { name: 'Zones: Off' }).click(),
      () => dialog.getByRole('button', { name: 'L Corner', exact: true }).click(),
      () => dialog.getByRole('radio', { name: 'Box & 1' }).click(),
      () => dialog.getByRole('button', { name: 'Zones: On' }).click(),
    ]) {
      await action();
      const box = await court.boundingBox();
      expect(Math.round(box!.width)).toBe(Math.round(offenseBox!.width));
      expect(Math.round(box!.height)).toBe(Math.round(offenseBox!.height));
    }

    await dialog.getByRole('tab', { name: 'Inbounding Stack' }).click();
    for (const action of [
      () => Promise.resolve(),
      () => dialog.getByRole('radio', { name: 'Left side' }).click(),
      () => dialog.getByRole('radio', { name: 'Right side' }).click(),
      () => dialog.getByRole('button', { name: 'Arrows: Off' }).click(),
      () => dialog.getByRole('button', { name: 'Step 1→4' }).click(),
      () => dialog.getByRole('button', { name: '▶ Play all' }).click(),
      () => dialog.getByRole('button', { name: 'Stop' }).click(),
      () => dialog.getByRole('radio', { name: 'Left lane' }).click(),
    ]) {
      await action();
      const box = await court.boundingBox();
      expect(Math.round(box!.width)).toBe(Math.round(offenseBox!.width));
      expect(Math.round(box!.height)).toBe(Math.round(offenseBox!.height));
    }
    await expect(dialog.getByText(/Away from basket/)).toHaveCount(0);
  });
});
