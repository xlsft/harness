<script setup lang="ts">
const { tt } = useLanguage()

function resolveGroups() {
  return [
    {
      id: 'developers',
      title: tt('For developers'),
      features: [
        {
          icon: 'i-lucide-cpu',
          title: tt('Use the model you want'),
          text: tt('Bring a ChatGPT subscription, connect a provider with an API key or run a local model with Ollama.')
        },
        {
          icon: 'i-lucide-git-fork',
          title: tt('Work on several tasks at once'),
          text: tt('Let one agent fix a bug while another writes tests. Each can work in its own copy of the repo.')
        },
        {
          icon: 'i-lucide-message-square-code',
          title: tt('Review changes line by line'),
          text: tt('Comment directly on a diff to ask for a revision. Rewind the session or branch off to try another approach.')
        },
        {
          icon: 'i-lucide-monitor-smartphone',
          title: tt('Keep work going across devices'),
          text: tt('Start a task on a machine that stays online. Check progress and guide the agent from another device.')
        }
      ]
    },
    {
      id: 'enterprise',
      title: tt('For companies'),
      features: [
        {
          icon: 'i-lucide-server',
          title: tt('Decide where work happens'),
          text: tt('Keep sessions, files and history on your servers. Run models inside your network for private projects.')
        },
        {
          icon: 'i-lucide-users',
          title: tt('Use your company directory'),
          text: tt('Let people sign in with Active Directory or OpenLDAP. Map existing groups to Harness roles.')
        },
        {
          icon: 'i-lucide-key-round',
          title: tt('Share access without sharing keys'),
          text: tt('Connect a provider once. Your team can use its models while the API key stays encrypted on the server.')
        },
        {
          icon: 'i-lucide-chart-no-axes-combined',
          title: tt('See what each model costs'),
          text: tt('Set individual quotas and track usage and costs by person and model. Harness has no per-seat fee.')
        }
      ]
    }
  ]
}
</script>

<template>
  <div class="grid bg-ink text-white lg:grid-cols-2">
    <section
      v-for="group in resolveGroups()"
      :id="group.id"
      :key="group.id"
      class="border-zinc-700 pt-12 lg:row-span-5 lg:grid lg:grid-rows-subgrid last:border-t lg:pt-16 lg:last:border-t-0 lg:last:border-l"
    >
      <h2 class="gutter pb-10 text-3xl font-medium tracking-tighter xl:text-5xl">
        {{ group.title }}
      </h2>
      <ul class="lg:row-span-4 lg:grid lg:grid-rows-subgrid">
        <li v-for="item in group.features" :key="item.icon" class="gutter flex gap-4 border-t border-zinc-800 py-7">
          <UIcon :name="item.icon" class="mt-1 size-5 shrink-0 text-blue-400" />
          <div>
            <h3 class="text-lg font-medium tracking-tight">{{ item.title }}</h3>
            <p class="mt-2 max-w-2xl text-base leading-relaxed text-zinc-400">{{ item.text }}</p>
          </div>
        </li>
      </ul>
    </section>
  </div>
</template>
