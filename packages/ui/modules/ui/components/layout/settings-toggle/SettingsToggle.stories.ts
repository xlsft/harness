import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import { ref } from 'vue'
import UiSettingsToggle from './SettingsToggle.vue'

const meta = {
  title: 'Layout/SettingsToggle',
  component: UiSettingsToggle,
  args: { label: 'Notifications', description: 'Notify me when a task finishes.', modelValue: false },
  render: args => ({
    components: { UiSettingsToggle },
    setup: () => ({ args, enabled: ref(args.modelValue) }),
    template: '<UiSettingsToggle v-bind="args" v-model="enabled" />'
  })
} satisfies Meta<typeof UiSettingsToggle>

export default meta
type Story = StoryObj<typeof meta>

/** Use the visible setting label as the switch name. */
export const Default: Story = {}

/** Show a long description and a locked value. */
export const Managed: Story = {
  args: {
    label: 'Always notify me when background processing finishes',
    description: 'Your organization manages this setting for every device connected to your account.',
    modelValue: true, disabled: true
  }
}
