/**
 * Playwright a11y tests — focus indicator visibility (issue #972).
 *
 * Verifies that key interactive elements show a discernible focus indicator
 * when navigated to by keyboard in both light and dark themes.
 *
 * Run with:
 *   npx playwright test tests/a11y/focus-visible.spec.js --config=playwright.a11y.config.js
 */

const { test, expect } = require('@playwright/test');

// Elements to verify on the login page (publicly accessible)
const LOGIN_FOCUSABLE = [
  { name: 'email input',    selector: 'input[type="email"], input[name="email"], #email' },
  { name: 'password input', selector: 'input[type="password"], #password' },
  { name: 'submit button',  selector: 'button[type="submit"], .btn-primary' },
];

/**
 * Checks that an element has a CSS outline or box-shadow that is not "none" / 0px
 * when focused, indicating a visible focus ring.
 */
async function assertFocusVisible(page, selector) {
  const el = page.locator(selector).first();
  await el.focus();

  const outline = await el.evaluate((node) => {
    const style = window.getComputedStyle(node);
    return {
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      outlineColor: style.outlineColor,
      boxShadow:    style.boxShadow,
    };
  });

  const hasOutline =
    outline.outlineStyle !== 'none' &&
    outline.outlineStyle !== '' &&
    outline.outlineWidth !== '0px';

  const hasBoxShadow =
    outline.boxShadow &&
    outline.boxShadow !== 'none' &&
    outline.boxShadow !== '';

  expect(
    hasOutline || hasBoxShadow,
    `Expected visible focus indicator on "${selector}" but got outline: ${outline.outlineStyle} ${outline.outlineWidth}, box-shadow: ${outline.boxShadow}`
  ).toBeTruthy();
}

test.describe('Focus indicator visibility — login page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/login');
  });

  for (const { name, selector } of LOGIN_FOCUSABLE) {
    test(`${name} has visible focus ring (light theme)`, async ({ page }) => {
      await page.evaluate(() => {
        document.documentElement.setAttribute('data-theme', 'light');
        document.documentElement.classList.remove('dark');
        document.documentElement.classList.add('light');
      });
      await assertFocusVisible(page, selector);
    });

    test(`${name} has visible focus ring (dark theme)`, async ({ page }) => {
      await page.evaluate(() => {
        document.documentElement.setAttribute('data-theme', 'dark');
        document.documentElement.classList.remove('light');
        document.documentElement.classList.add('dark');
      });
      await assertFocusVisible(page, selector);
    });
  }
});

test.describe('Focus indicator — no outline:none without replacement', () => {
  test('login page has no bare outline:none on interactive elements', async ({ page }) => {
    await page.goto('/login');

    const violators = await page.evaluate(() => {
      const interactive = Array.from(
        document.querySelectorAll('a, button, input, select, textarea, [tabindex]:not([tabindex="-1"])')
      );
      return interactive
        .filter((el) => {
          const style = window.getComputedStyle(el);
          const outline = style.outline;
          // Flag elements where outline is explicitly "none" AND no box-shadow
          return (
            (outline === 'none' || outline === '0px none rgba(0, 0, 0, 0)') &&
            (style.boxShadow === 'none' || style.boxShadow === '')
          );
        })
        .map((el) => el.tagName + (el.id ? '#' + el.id : '') + (el.className ? '.' + el.className.split(' ')[0] : ''));
    });

    // We allow up to 0 bare outline:none violations
    expect(violators.length, `Elements with no focus indicator: ${violators.join(', ')}`).toBe(0);
  });
});
