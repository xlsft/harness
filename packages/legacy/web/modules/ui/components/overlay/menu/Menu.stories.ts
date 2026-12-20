import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import { ref } from 'vue'
import UiMenu from './Menu.vue'
import UiMenuItem from '../menu-item/MenuItem.vue'

const meta = {
  title: 'Overlay/Menu',
  component: UiMenu,
  args: { label: 'View settings' },
  render: args => ({
    components: { UiMenu, UiMenuItem },
    setup: () => ({ args, checked: ref(false), open: ref(false) }),
    template: `<UiMenu v-bind="args" v-model:open="open">
      <UiMenuItem role="menuitemcheckbox" :checked="checked" @click="checked = !checked">Wrap lines</UiMenuItem>
      <UiMenuItem disabled>Unavailable</UiMenuItem>
      <UiMenuItem @click="open = false">Done</UiMenuItem>
    </UiMenu>`
  })
} satisfies Meta<typeof UiMenu>

export default meta
type Story = StoryObj<typeof meta>

/** Use the default overflow trigger. */
export const Default: Story = {}
/** Anchor to a dedicated settings action. */
export const Settings: Story = { args: { icon: 'settings', align: 'start' } }

/** Position a compact menu above a custom trigger in a dialog. */
export const CustomTrigger: Story = {
  args: { side: 'top', align: 'center', size: 'sm', portal: false },
  render: args => ({
    components: { UiMenu, UiMenuItem },
    setup: () => ({ args, open: ref(false) }),
    template: `<UiMenu v-bind="args" v-model:open="open">
      <template #trigger><button>Options</button></template>
      <UiMenuItem @click="open = false">Done</UiMenuItem>
    </UiMenu>`
  })
}

/** Hover or press ArrowRight to open commands beside their parent. */
export const Submenu: Story = {
  render: args => ({
    components: { UiMenu, UiMenuItem },
    setup: () => ({ args, open: ref(false) }),
    template: `<UiMenu v-bind="args" v-model:open="open">
      <UiMenuItem>Copy selection</UiMenuItem>
      <UiMenu label="Message actions" :submenu="{ icon: 'more' }">
        <UiMenuItem @click="open = false">Copy Markdown</UiMenuItem>
        <UiMenuItem @click="open = false">Read aloud</UiMenuItem>
      </UiMenu>
    </UiMenu>`
  })
}
