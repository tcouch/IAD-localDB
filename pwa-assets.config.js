// Icons for the installable app, generated from public/icon.svg at build time
// by vite-plugin-pwa (pwaAssets option in vite.config.js). Nothing generated
// is committed: edit the SVG and rebuild.
import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config'

// The icon's background colour, used to fill the padding around the emblem on
// maskable (Android adaptive) and Apple touch icons, so no edges show.
export const ICON_BG = '#6e1423'

export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    ...minimal2023Preset,
    maskable: {
      ...minimal2023Preset.maskable,
      // The preset's 0.3 suits edge-to-edge logos; the wreath already sits
      // inside Android's safe zone (central 80% circle), so less is needed.
      padding: 0.1,
      resizeOptions: { background: ICON_BG },
    },
    apple: {
      ...minimal2023Preset.apple,
      padding: 0.1,
      resizeOptions: { background: ICON_BG },
    },
  },
  images: ['public/icon.svg'],
})
