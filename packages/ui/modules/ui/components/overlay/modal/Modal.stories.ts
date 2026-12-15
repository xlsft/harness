import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import { ref } from 'vue'
import UiButton from '../../element/button/Button.vue'
import UiModal from './Modal.vue'

const meta = {
  title: 'Overlay/Modal',
  component: UiModal,
  args: { label: 'Project settings', open: false },
  render: args => ({
    components: { UiModal, UiButton },
    setup: () => ({ args, open: ref(args.open) }),
    template: `<UiButton @click="open = true">Open dialog</UiButton>
      <UiModal v-bind="args" :open="open" class="w-full max-w-md gap-4 bg-default p-5" @dismiss="open = false">
        <h2>{{ args.label }}</h2>
        <UiButton @click="open = false">Close</UiButton>
      </UiModal>`
  })
} satisfies Meta<typeof UiModal>

export default meta
type Story = StoryObj<typeof meta>

/** Center a dialog over the current screen. */
export const Default: Story = {}

/** Reserve space below the dialog for search results. */
export const Top: Story = { args: { placement: 'top' } }

/** Preview the full-window surface used by image viewers. */
export const Fullscreen: Story = {
  args: { placement: 'fullscreen', label: 'Image preview' },
  render: args => ({
    components: { UiModal, UiButton },
    setup: () => ({ args, open: ref(false) }),
    template: `<UiButton @click="open = true">Preview</UiButton>
      <UiModal v-bind="args" :open="open" @dismiss="open = false">
        <div class="flex flex-1 items-center justify-center" @click.self="open = false">
          <div class="bg-surface p-6">Image preview</div>
        </div>
        <UiButton class="self-center" @click="open = false">Close</UiButton>
      </UiModal>`
  })
}
