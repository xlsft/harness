import type { StorybookConfig } from '@storybook-vue/nuxt'

export default {
  features: { docgenServer: false },
  addons: ['@storybook/addon-a11y'],
  framework: '@storybook-vue/nuxt',
  stories: ['../modules/ui/components/**/*.stories.ts']
} satisfies StorybookConfig
