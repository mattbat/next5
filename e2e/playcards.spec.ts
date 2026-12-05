import { expect, test } from '@playwright/test';

test.describe('Play cards on iPhone', () => {
  test.use({ viewport: { width: 402, height: 874 } });

  test('opens play cards from Plan and Game Day, switches formations, animates stack, and persists per unique lineup', async ({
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

    // Move to Defense, switch to Box & 1, then Reset stays on Box & 1
    await dialog.getByRole('button', { name: 'Next ›' }).click();
    await expect(dialog.getByRole('heading', { name: 'Defense' })).toBeVisible();
    await dialog.getByRole('radio', { name: 'Box & 1' }).click();
    await expect(dialog.getByRole('radio', { name: 'Box & 1' })).toBeChecked();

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

    // Step through 1 -> 2 -> Play all -> Reset
    await dialog.getByRole('button', { name: 'Step 1→4' }).click();
    await expect(dialog.getByText(/1\..*Away from basket/)).toBeVisible();
    await dialog.getByRole('button', { name: '▶ Play all' }).click();
    await expect(dialog.getByRole('button', { name: '↺ Stack' })).toBeVisible();
    await dialog.getByRole('button', { name: '↺ Reset' }).click();
    await expect(dialog.getByRole('button', { name: '▶ Play all' })).toBeVisible();

    // Return to Plan screen via Done button at end of deck
    await dialog.getByRole('button', { name: 'Done' }).last().click();
    await expect(dialog).toBeHidden();

    // Start game and verify the exact same Q1 · 1 of 2 lineup still has Box & 1 and Left lane saved!
    await page.getByRole('button', { name: 'Start game' }).click();
    await expect(page.getByRole('heading', { name: 'Q1 · 1 of 2' })).toBeVisible();
    await page.getByRole('button', { name: 'Play cards' }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Next ›' }).click();
    await expect(dialog.getByRole('radio', { name: 'Box & 1' })).toBeChecked();
    await dialog.getByRole('button', { name: 'Next ›' }).click();
    await expect(dialog.getByRole('radio', { name: 'Left lane' })).toBeChecked();
    await dialog.getByRole('button', { name: 'Done' }).last().click();
    await expect(dialog).toBeHidden();
  });
});
