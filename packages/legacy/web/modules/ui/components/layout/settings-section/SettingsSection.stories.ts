import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import UiSettingsSection from './SettingsSection.vue'
import UiSettingsRow from '../settings-row/SettingsRow.vue'
import UiToggle from '../../form/toggle/Toggle.vue'

const meta = {
  title: 'Layout/SettingsSection',
  component: UiSettingsSection,
  args: { title: 'Notifications' },
  render: args => ({
    components: { UiSettingsSection, UiSettingsRow, UiToggle },
    setup: () => ({ args }),
    template: `
      <UiSettingsSection v-bind="args">
        <UiSettingsRow label="Task completed">
          <UiToggle label="Task completed" />
        </UiSettingsRow>
        <UiSettingsRow label="Needs approval">
          <UiToggle label="Needs approval" />
        </UiSettingsRow>
      </UiSettingsSection>
    `
  })
} satisfies Meta<typeof UiSettingsSection>

export default meta
type Story = StoryObj<typeof meta>

/** Show a heading immediately above the first row. */
export const Rows: Story = {}

/** Explain the scope shared by multiple settings. */
export const Description: Story = {
  args: { description: 'These notifications apply to this device.' }
}

/** Render inline markup within the description. */
export const Formatted: Story = {
  args: { title: 'Configuration' },
  render: args => ({
    components: { UiSettingsSection, UiSettingsRow },
    setup: () => ({ args }),
    template: `
      <UiSettingsSection v-bind="args">
        <template #description>Read from <code>settings.json</code>.</template>
        <UiSettingsRow label="Last updated">Yesterday</UiSettingsRow>
      </UiSettingsSection>
    `
  })
}
