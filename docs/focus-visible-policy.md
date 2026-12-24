# Focus-Visible Policy

## Purpose

Every interactive element in the application must display a visible focus indicator when focused via keyboard or other non-pointer input. This policy documents the token-level styling rules, the design requirements for both light and dark themes, and the prohibition on removing focus without a visible replacement.

## Design Requirements

- **Minimum contrast**: The focus indicator must achieve a 3:1 contrast ratio against adjacent colours in both light and dark themes (WCAG 2.1 Success Criterion 1.4.11 Non-text Contrast).
- **Minimum area**: The focus indicator must have an offset of at least 2 px and a ring width of at least 2 px.
- **Both themes**: Every component must be tested in both light (`html.light` / `[data-theme="light"]`) and dark (`html.dark` / `[data-theme="dark"]`) themes.

## Token-Level Styling

All focus styles use a single set of CSS custom properties so that a single theme change updates focus rings everywhere:

| Token | Light value | Dark value | Purpose |
|---|---|---|---|
| `--focus-ring-color` | `#059669` (accent green) | `#34d399` (lighter green) | Ring colour |
| `--focus-ring-width` | `2px` | `2px` | Ring width |
| `--focus-ring-offset` | `2px` | `2px` | Offset from element edge |
| `--focus-ring-shadow` | `0 0 0 4px rgba(5,150,105,0.25)` | `0 0 0 4px rgba(52,211,153,0.3)` | Soft outer glow |

The canonical focus style applied to all interactive elements:

```css
:focus-visible {
  outline: var(--focus-ring-width) solid var(--focus-ring-color);
  outline-offset: var(--focus-ring-offset);
  box-shadow: var(--focus-ring-shadow);
}
```

## Rules

1. **Never use `outline: none` or `outline: 0` without an equivalent replacement.**  
   If the browser default outline is removed (e.g., for custom button styling), a replacement focus style using the tokens above must be added on the `:focus-visible` pseudo-class.

2. **Use `:focus-visible`, not `:focus`.**  
   This prevents the focus ring from appearing on mouse click while still showing it for keyboard navigation and assistive technology.

3. **Icon-only actions and segmented controls** must add an explicit `:focus-visible` block even if they appear visually distinct, because their small size makes the browser default insufficient.

4. **Custom components that forward `ref`** must pass through any `className` or `style` props that could carry focus styles, and must not apply `outline: none` in their own inline styles.

## Verification

Each interactive element type (button, link, input, select, textarea, toggle, pagination button, icon action, segmented control) must be verified in:

- Light theme via Chrome/Firefox
- Dark theme via Chrome/Firefox  
- Keyboard-only navigation (Tab, Shift+Tab)
- Playwright accessibility test via `playwright.a11y.config.js`
