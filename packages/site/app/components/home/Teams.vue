<script setup lang="ts">
const { tt } = useLanguage()
</script>

<template>
  <section id="teams" class="grid border-y border-line lg:grid-cols-2">
    <div class="gutter flex flex-col items-start justify-center gap-5 py-12">
      <h2 class="section-title">{{ tt('One server for the whole team.') }}</h2>
      <p class="max-w-xl leading-relaxed text-mutedcopy">
        {{ tt('Share projects, boards and knowledge. Add teammates without buying another seat.') }}
      </p>
      <a class="nav underline underline-offset-4" href="https://github.com/xlsft/harness/blob/main/deploy/README.md">
        {{ tt('Set up a team server') }}
      </a>
    </div>
    <ul class="divide-y divide-line border-line max-lg:border-t lg:border-l">
      <li
        v-for="feature in [
          { icon: 'i-lucide-lock-keyhole', text: tt('Single sign-on with OIDC or SAML') },
          { icon: 'i-lucide-users', text: tt('Group roles from LDAP or Active Directory') },
          { icon: 'i-lucide-key-round', text: tt('Shared models with server-side keys') },
          { icon: 'i-lucide-gauge', text: tt('Individual quotas and spending by model') }
        ]"
        :key="feature.icon"
        class="gutter flex items-center gap-4 py-6"
      >
        <UIcon :name="feature.icon" class="size-5 shrink-0 text-azure" />
        {{ feature.text }}
      </li>
    </ul>
  </section>
</template>
