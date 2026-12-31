/** Gives the phone's status bar the current theme's color. */
export const syncThemeColor = () =>
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute(
      'content',
      getComputedStyle(document.documentElement).getPropertyValue('--theme-color').trim(),
    );
