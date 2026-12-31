import { useLayoutEffect } from 'react';
import { syncThemeColor } from '../../lib/themeColor';

/** Paints the whole app, dialogs included, in a space's own colors (tokens.css) while it is open. */
export const useSpaceColors = (space: 'household' | null) => {
  useLayoutEffect(() => {
    if (!space) return;
    const { dataset } = document.documentElement;
    dataset.space = space;
    syncThemeColor();
    return () => {
      delete dataset.space;
      syncThemeColor();
    };
  }, [space]);
};
