import type { GitHubManifest } from '~/lib/vcs/types'

/**
 * Submit a GitHub App manifest in a new tab for the admin to review.
 * @param registration The server-provided destination and manifest payload.
 */
export function postGitHubManifest(registration: GitHubManifest) {
  const form = document.createElement('form')
  form.method = 'POST'
  form.action = registration.postUrl
  form.target = '_blank'
  const field = document.createElement('input')
  field.type = 'hidden'
  field.name = 'manifest'
  field.value = registration.manifest
  form.append(field)
  document.body.append(form)
  try {
    form.submit()
  } finally {
    form.remove()
  }
}
