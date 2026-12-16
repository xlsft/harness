import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import { ref } from 'vue'
import UiButton from '../../element/button/Button.vue'
import UiNotice from './Notice.vue'

const meta = {
  title: 'Feedback/Notice',
  component: UiNotice,
  render: args => ({
    components: { UiNotice },
    setup: () => ({ args }),
    template: '<UiNotice v-bind="args">Changes will appear after the next sync.</UiNotice>'
  })
} satisfies Meta<typeof UiNotice>

export default meta
type Story = StoryObj<typeof meta>

/** Announce a non-urgent status. */
export const Default: Story = {}

/** Bring attention to a failed operation without opening a dialog. */
export const Error: Story = {
  args: { variant: 'error', appearance: 'outline' },
  render: args => ({
    components: { UiNotice },
    setup: () => ({ args }),
    template: '<UiNotice v-bind="args">Could not save changes. <button type="button" class="underline">Retry</button></UiNotice>'
  })
}

/** Display a warning within a form. */
export const Warning: Story = {
  args: { variant: 'warning', appearance: 'plain' },
  render: args => ({
    components: { UiNotice },
    setup: () => ({ args }),
    template: '<UiNotice v-bind="args">Some sources are unavailable.</UiNotice>'
  })
}

/** Let the caller decide when to dismiss or restore the error. */
export const Dismissible: Story = {
  args: { variant: 'error', appearance: 'outline', dismissLabel: 'Dismiss' },
  render: args => ({
    components: { UiNotice },
    setup: () => ({ args, visible: ref<boolean>(true) }),
    template: `
      <UiNotice v-if="visible" v-bind="args" @dismiss="visible = false">Connection failed.</UiNotice>
      <button v-else type="button" @click="visible = true">Show notice</button>
    `
  })
}

/** Keep a retry action next to a panel status while its owner handles recovery. */
export const PanelBar: Story = {
  args: { variant: 'error', appearance: 'bar' },
  render: args => ({
    components: { UiNotice, UiButton },
    setup: () => ({ args, connected: ref<boolean>(false) }),
    template: `
      <UiNotice v-if="!connected" v-bind="args">
        Could not connect to the browser.
        <template #actions>
          <UiButton @click="connected = true">Try again</UiButton>
        </template>
      </UiNotice>
      <UiNotice v-else appearance="bar">
        Connected.
        <template #actions>
          <UiButton @click="connected = false">Disconnect</UiButton>
        </template>
      </UiNotice>
    `
  })
}
