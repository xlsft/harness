import type { Software } from '~/gen/harness/cloud/v1/cloud_pb'
import docker from '~/assets/software/docker.svg?url'
import python from '~/assets/software/python.svg?url'
import typescript from '~/assets/software/typescript.svg?url'
import rust from '~/assets/software/rust.svg?url'
import go from '~/assets/software/go.svg?url'
import cplusplus from '~/assets/software/cplusplus.svg?url'
import java from '~/assets/software/java.svg?url'
import ruby from '~/assets/software/ruby.svg?url'
import php from '~/assets/software/php.svg?url'
import dotnetcore from '~/assets/software/dotnetcore.svg?url'
import postgresql from '~/assets/software/postgresql.svg?url'
import bash from '~/assets/software/bash.svg?url'
import { tt } from '~~/modules/locales/runtime'

/** Local flat marks keyed by the stable software IDs returned by CloudService. */
export const SOFTWARE_LOGOS = new Map([
  ['docker', docker, '90%'],
  ['python', python, '70%'],
  ['js', typescript, '70%'],
  ['rust', rust, '80%'],
  ['go', go, '100%'],
  ['cpp', cplusplus, '70%'],
  ['java', java, '80%'],
  ['ruby', ruby, '70%'],
  ['php', php, '100%'],
  ['dotnet', dotnetcore, '100%'],
  ['database', postgresql, '80%'],
  ['cli', bash, '80%']
].map(([id, logo, maskSize]) => [id, { maskImage: `url("${logo}")`, maskSize }]))

/**
 * @param item Catalog entry for the selected image.
 * @returns A localized category name or the product name from the server.
 */
export function resolveSoftwareName(item: Software) {
  if (item.id === 'database') return tt('Database clients')
  if (item.id === 'cli') return tt('Command line tools')
  return item.name
}
