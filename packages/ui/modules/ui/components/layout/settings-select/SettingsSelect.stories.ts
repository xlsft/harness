import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import { ref } from 'vue'
import UiButton from '../../element/button/Button.vue'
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

/** A companion action remains available when the selection is locked. */
export const WithAction: Story = {
  args: { wide: true, disabled: true },
  render: args => ({
    components: { UiSettingsSelect, UiButton },
    setup: () => ({ args, preview: ref(false) }),
    template: `<UiSettingsSelect v-bind="args">
      <template #actions><UiButton @click="preview = !preview">{{ preview ? 'Close' : 'Preview' }}</UiButton></template>
    </UiSettingsSelect>`
  })
}
