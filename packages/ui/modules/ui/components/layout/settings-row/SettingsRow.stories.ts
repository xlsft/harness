import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import UiSettingsRow from './SettingsRow.vue'
import UiToggle from '../../form/toggle/Toggle.vue'

const meta = {
  title: 'Layout/SettingsRow',
  component: UiSettingsRow,
  args: { label: 'Send notifications', description: 'Notify me when a task finishes.' },
  render: args => ({
    components: { UiSettingsRow, UiToggle },
    setup: () => ({ args }),
    template: '<UiSettingsRow v-bind="args"><UiToggle :label="args.label" /></UiSettingsRow>'
  })
} satisfies Meta<typeof UiSettingsRow>

export default meta
type Story = StoryObj<typeof meta>

/** Use a control with its own accessible name. */
export const Toggle: Story = {}

/** Associate the row label with a native form field by ID. */
export const Field: Story = {
  args: { label: 'Display name', description: 'Shown to other team members.', for: 'display-name' },
  render: args => ({
    components: { UiSettingsRow },
    setup: () => ({ args }),
    template: '<UiSettingsRow v-bind="args"><input id="display-name" class="border px-2 py-1" value="Alex"></UiSettingsRow>'
  })
}

/** Place formatted help and a read-only value in a wide row. */
export const ReadOnly: Story = {
  args: { label: 'Configuration file', variant: 'wide' },
  render: args => ({
    components: { UiSettingsRow },
    setup: () => ({ args }),
    template: '<UiSettingsRow v-bind="args"><template #description><span class="set-desc">Loaded from <code>settings.json</code></span></template>Read only</UiSettingsRow>'
  })
}
