// The workbench switches card arrangements at 740. Only the outer content
// frame gets desktop gutters. The window, safe area and modal host stay full size.
export const DESKTOP_FRAME_MIN_WIDTH = 1024;
export const CONTENT_LAYOUT = Object.freeze({
  desktopMaxWidth: 1280,
  desktopWidthRatio: 0.88,
});

export function isWideLayout(availableWidth: number) {
  return availableWidth >= 740;
}

export function resolveContentWidth(windowWidth: number) {
  if (windowWidth < DESKTOP_FRAME_MIN_WIDTH) return windowWidth;
  return Math.min(windowWidth * CONTENT_LAYOUT.desktopWidthRatio, CONTENT_LAYOUT.desktopMaxWidth);
}
