import type { Preview } from '@storybook-vue/nuxt'
import UIProvider from '@nuxt/ui/components/App.vue'
import { DEFAULT_THEME, themeById, themeVars } from '../app/themes'

export default {
  parameters: { layout: 'centered', backgrounds: { disable: true } },
  globalTypes: {
    theme: {
      toolbar: {
        title: 'Theme',
        dynamicTitle: true,
        items: [
          { value: 'light', title: 'Light', icon: 'sun' },
          { value: 'dark', title: 'Dark', icon: 'moon' }
        ]
      }
    }
  },
  initialGlobals: { theme: 'light' },
  decorators: [
    (story, context) => {
      const theme = context.globals.theme === 'dark' ? 'dark' : 'light'
      const root = document.documentElement
      root.classList.toggle('dark', theme === 'dark')
      root.classList.toggle('light', theme === 'light')
      for (const [name, value] of Object.entries(themeVars(themeById(DEFAULT_THEME[theme], theme)))) {
        root.style.setProperty(name, value)
      }
      return {
        components: { UIProvider, Story: story() },
        template: '<UIProvider><Story /></UIProvider>'
      }
    }
  ]
} satisfies Preview
