let active: Promise<void> | undefined;

async function rockIcon() {
  const sizes = [16, 32, 48];
  const paths = Object.fromEntries(sizes.map(size => [size, `icons/icon-${size}.png`]));
  const blob = await (await fetch(chrome.runtime.getURL("icons/icon-128.png"))).blob();
  const mark = await createImageBitmap(blob);
  try {
    for (const angle of [-7, 5, -2]) {
      const frames: Record<number, ImageData> = {};
      for (const size of sizes) {
        const ctx = new OffscreenCanvas(size, size).getContext("2d");
        if (!ctx) return;
        ctx.translate(size / 2, size / 2);
        ctx.rotate(angle * Math.PI / 180);
        ctx.drawImage(mark, -size / 2, -size / 2, size, size);
        frames[size] = ctx.getImageData(0, 0, size, size);
      }
      await chrome.action.setIcon({ imageData: frames });
      await new Promise(resolve => setTimeout(resolve, 90));
    }
  } finally {
    mark.close();
    await chrome.action.setIcon({ path: paths });
  }
}

export function nudgeToolbarIcon() {
  active ??= rockIcon().catch(() => {}).finally(() => { active = undefined; });
  return active;
}
