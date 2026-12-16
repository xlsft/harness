import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import UiLevelSlider from './LevelSlider.vue'

const meta = {
  title: 'Form/LevelSlider',
  component: UiLevelSlider,
  args: {
    label: 'Quality',
    levels: [{ id: 'draft', label: 'Draft' }, { id: 'normal', label: 'Normal' }, { id: 'best', label: 'Best' }],
    modelValue: 'normal'
  },
  render: args => ({
    components: { UiLevelSlider },
    setup: () => ({ args }),
    data: () => ({ choice: args.modelValue }),
    template: '<UiLevelSlider v-bind="args" v-model="choice" />'
  })
} satisfies Meta<typeof UiLevelSlider>

export default meta
type Story = StoryObj<typeof meta>

/** Choose from a caller-defined sequence with the pointer or arrow keys. */
export const Default: Story = {}

/** Highlight the recommended tick and announce it when selected. */
export const Recommended: Story = { args: { recommended: 'normal' } }
