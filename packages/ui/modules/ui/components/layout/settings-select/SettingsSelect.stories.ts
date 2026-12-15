import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import { ref } from 'vue'
import UiSettingsSelect from './SettingsSelect.vue'

const meta = {
  title: 'Layout/SettingsSelect',
  component: UiSettingsSelect,
  args: {
    label: 'Mode',
    selectLabel: 'Appearance mode',
    description: 'Match the system or choose a theme.',
    modelValue: 'system',
    options: [{ value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]
  },
  render: args => ({
    components: { UiSettingsSelect },
    setup: () => ({ args, value: ref(args.modelValue) }),
    template: '<UiSettingsSelect v-bind="args" v-model="value" />'
  })
} satisfies Meta<typeof UiSettingsSelect>

export default meta
type Story = StoryObj<typeof meta>

/** A single choice with an explicit accessible name. */
export const Default: Story = {}

/** A compact disabled choice with longer explanatory text. */
export const Locked: Story = {
  args: { compact: true, disabled: true, description: 'Your administrator has chosen to follow the system theme on this device.' }
}
