import { commands } from '~/utils/docs.commands'

interface Guide {
  group: string
  path: string
  title: string
  intro: string
  sections: {
    id: string
    title: string
    body: string[]
    command?: string
    link?: { to: string, label: string }
  }[]
}

/** Returns the ordered documentation translated for the current language. */
export function useDocs() {
  const { tt } = useLanguage()
  return computed<Guide[]>(() => [
    {
      group: tt('Getting started'),
      path: '/docs',
      title: tt('Quickstart'),
      intro: tt('Run Harness on your machine and open your first session. If your team already runs a server, skip to sign-in.'),
      sections: [
        {
          id: 'server',
          title: tt('Start the server'),
          body: [
            tt('Start Docker and run this command once. It serves Harness only on this computer. The harness-data volume keeps your accounts, settings and session history when you replace the container.'),
            tt('Wait for the sign-in page. On an empty server, the first account becomes the administrator. Create it before giving anyone else access.')
          ],
          command: commands.local,
          link: { to: 'http://localhost:3000', label: tt('Open local server') }
        },
        {
          id: 'signin',
          title: tt('Sign in from the app'),
          body: [
            tt('Install the macOS beta for Apple silicon or Intel. Move Harness to Applications, open it and enter http://localhost:3000 or the address your administrator gave you. Approve the sign-in in your browser.')
          ],
          link: { to: 'https://github.com/xlsft/harness/releases/latest', label: tt('Download the macOS beta') }
        },
        {
          id: 'first-session',
          title: tt('Try a first session'),
          body: [
            tt('In Settings → Models, connect a provider or use one your admin shared. Start a session in a project folder, select a model and ask how to run the tests without editing files. Check that the answer cites files from that folder.')
          ]
        }
      ]
    },
    {
      group: tt('Getting started'),
      path: '/docs/deployment',
      title: tt('Server deployment'),
      intro: tt('Use Docker Compose for a stable address that teammates and other devices can reach. This example uses a reverse proxy on the same host.'),
      sections: [
        {
          id: 'config',
          title: tt('Prepare compose.yml'),
          body: [
            tt('Point a domain at the host. Replace the URL and admin email below. In a private .env file next to compose.yml set HARNESS_ADMIN_PASSWORD and HARNESS_SECRET. Generate the latter once with openssl rand -base64 48 and keep it for restores. Never commit .env.')
          ],
          command: commands.compose
        },
        {
          id: 'proxy',
          title: tt('Connect the proxy'),
          body: [
            tt('Serve HTTPS at the root of the domain. Forward requests to 127.0.0.1:3000, preserve the host and original protocol, disable response buffering and allow long streams. HARNESS_PUBLIC_URL must match the address users open, including the scheme and port.')
          ],
          command: commands.up
        },
        {
          id: 'verify',
          title: tt('Check the deployment'),
          body: [
            tt('Open /api/health on the public address, then sign in from a second device. Check that a model response streams as it arrives. Keep the same volume and secret across upgrades.')
          ],
          link: { to: 'https://github.com/xlsft/harness/blob/main/deploy/README.md#environment', label: tt('Server environment variables') }
        }
      ]
    },
    {
      group: tt('Getting started'),
      path: '/docs/models',
      title: tt('Models and providers'),
      intro: tt('Harness provides the workspace. You choose where model requests go and pay the provider directly when applicable.'),
      sections: [
        {
          id: 'subscription',
          title: tt('Use a subscription'),
          body: [
            tt('In Settings → Models → Add provider → Subscriptions choose Continue with ChatGPT. Approve access in the browser on this computer, then pick a model in the composer. The connection belongs to your account on this device. Your admin must allow personal providers.'),
            tt('For Kimi Code, choose the region that issued the key. GLM Coding Plan, MiniMax Token Plan and Ollama Cloud also accept their own subscription keys. Seeing models in a public catalog does not verify a key.')
          ]
        },
        {
          id: 'api',
          title: tt('Connect an API'),
          body: [
            tt('Select the provider that matches your key, for example Anthropic, OpenAI or Gemini. Use the matching API format for a custom endpoint. Save the connection and send a short test message. Provider billing applies to this request.')
          ]
        },
        {
          id: 'local',
          title: tt('Run a local model'),
          body: [
            tt('Start Ollama, download a model and check its name with ollama list. Add the Ollama connection using an address reachable from the machine making the request. In a container, localhost points to the container itself.')
          ]
        },
        {
          id: 'acp',
          title: tt('Use an ACP agent'),
          body: [
            tt('Open the ACP registry, install an agent and follow its sign-in steps. For GitHub Copilot, use Set up in ACP. The connected agent manages its own tools and authentication. Check its plan limits separately.')
          ]
        }
      ]
    },
    {
      group: tt('Working with agents'),
      path: '/docs/sessions',
      title: tt('Sessions and review'),
      intro: tt('Start with one task and a way to check the result. The selected folder determines which files the agent sees.'),
      sections: [
        {
          id: 'context',
          title: tt('Set the context'),
          body: [
            tt('Choose a folder and a model. Harness reads AGENTS.md and CLAUDE.md directly. To bring over existing Claude Code sessions and settings, open Settings → Import and review the proposed changes.')
          ]
        },
        {
          id: 'plan',
          title: tt('Plan before editing'),
          body: [
            tt('Use plan mode to investigate. For a slow checkout, ask which requests repeat, where to measure latency and what test would catch a regression. Review the plan before allowing changes.')
          ]
        },
        {
          id: 'review',
          title: tt('Review the diff'),
          body: [
            tt('Open Changes and choose the base for comparison. Comment on a line to send feedback to the agent. Ask it to run the relevant tests and inspect the output. Fork to explore a different approach without changing the original conversation.')
          ]
        },
        {
          id: 'parallel',
          title: tt('Separate parallel edits'),
          body: [
            tt('For independent changes in one repository, start each session in its own Git worktree. Review and merge each branch separately. A fork of a conversation alone does not isolate files.')
          ]
        }
      ]
    },
    {
      group: tt('Working with agents'),
      path: '/docs/tools',
      title: tt('Tools and permissions'),
      intro: tt('Decide which operations an agent may perform on the machine running the session.'),
      sections: [
        {
          id: 'access',
          title: tt('Review a request'),
          body: [
            tt('Read, Glob and Grep inspect the workspace. Write and Edit change files. Bash runs commands. Check the path, command and destination before approving. Grant a one-time permission when the scope is uncertain.')
          ]
        },
        {
          id: 'rules',
          title: tt('Set boundaries'),
          body: [
            tt('Keep rules narrow. Auto mode uses a configured classifier to assess requests. The command sandbox restricts operating system access separately. If an operation fails, check both the permission decision and sandbox output before changing a rule.')
          ]
        },
        {
          id: 'mcp',
          title: tt('Connect an MCP server'),
          body: [
            tt('Add the server under MCP, enter its URL or local launch command and complete OAuth if prompted. Check the tools it exposes. Try a read-only lookup before granting write access. Local commands run on the session host.')
          ]
        }
      ]
    },
    {
      group: tt('Working with agents'),
      path: '/docs/cloud',
      title: tt('Cloud sessions'),
      intro: tt('Use a hosted workspace when the work should live on your infrastructure independently of your laptop.'),
      sections: [
        {
          id: 'connect',
          title: tt('Open a workspace'),
          body: [
            tt('Choose an available cloud environment for a new session and select the repository. Open that session from another device signed in to the same account. Local files on your laptop are not automatically available there.')
          ]
        },
        {
          id: 'runner',
          title: tt('Prepare a runner'),
          body: [
            tt('Admins need a machine with Docker or Podman. From the repository root, build the agent image with the tools your tasks need. Keep credentials out of the image.')
          ],
          command: commands.image
        },
        {
          id: 'register',
          title: tt('Register the runner'),
          body: [
            tt('In Settings → Always-on hosts → Cloud runners, add a node. Set the image, allowed group, concurrency and resource limits. Save the one-time token in deploy/runner-token with permissions 600. From deploy, run the command below with your own server address.'),
            tt('Each session runs in a separate container. Idle containers can be reclaimed. Commit important changes and verify the network allowlist if dependencies fail to install.')
          ],
          command: commands.runner,
          link: { to: 'https://github.com/xlsft/harness/blob/main/deploy/README.md#cloud-sessions', label: tt('Runner isolation and limits') }
        }
      ]
    },
    {
      group: tt('Working with agents'),
      path: '/docs/remote',
      title: tt('Remote control'),
      intro: tt('Control your own running session from another device. The original computer still executes the tools.'),
      sections: [
        {
          id: 'host',
          title: tt('Keep the host online'),
          body: [
            tt('Start a local session in the desktop app. Keep the app connected and the computer awake. On your phone, open the same server URL and sign in with the same account. A localhost address only works on the original machine.')
          ]
        },
        {
          id: 'resume',
          title: tt('Send instructions'),
          body: [
            tt('Open the running session. Check its latest event and send a follow-up, for example a request to add p95 to a report. Verify the update on the host. A visible history alone does not mean the host is online.')
          ]
        },
        {
          id: 'offline',
          title: tt('When control stops'),
          body: [
            tt('Check the host connection, account and server address. Reconnect the original device and inspect the last event before repeating a command. For work independent of that device, start a cloud session instead.')
          ]
        }
      ]
    },
    {
      group: tt('Working with agents'),
      path: '/docs/artifacts',
      title: tt('Artifacts'),
      intro: tt('Turn a session result into a report, dashboard or small app you can reopen and share.'),
      sections: [
        {
          id: 'create',
          title: tt('Create and refine'),
          body: [
            tt('Ask the agent for an interactive HTML report comparing two sets of measurements. Open the preview. Select a sentence and use Ask Agent to request a change in context. Check the revised numbers against the original data.')
          ]
        },
        {
          id: 'state',
          title: tt('Keep shared state'),
          body: [
            tt('For a checklist, ask the agent to store completed items in the artifact database. Tick an item and reload to check persistence. Test from another authorized account before distributing a shared checklist.')
          ]
        },
        {
          id: 'share',
          title: tt('Choose who can open it'),
          body: [
            tt('In the actions menu, choose Private for yourself, Organisation for signed-in users of your server, or Public for anyone with the link. Check the data before sharing, then copy the link. Public search indexing is a separate setting.')
          ]
        }
      ]
    },
    {
      group: tt('Working with agents'),
      path: '/docs/issues',
      title: tt('Issue tracker'),
      intro: tt('Connect a board to an external tracker and use an issue as the starting point for a session.'),
      sections: [
        {
          id: 'input',
          title: tt('Import issues'),
          body: [
            tt('Add a tracker connection with access to the relevant issues. In the board settings choose an input connection and a query. Test the query with a small set before setting the polling interval.')
          ]
        },
        {
          id: 'task',
          title: tt('Work from an issue'),
          body: [
            tt('Open an issue, check the description and start a session from it. Select the working directory and model. Include acceptance criteria and ask for a test that demonstrates the fix.')
          ]
        },
        {
          id: 'output',
          title: tt('Sync status changes'),
          body: [
            tt('Configure the output connection and map board columns to tracker fields. Move one test card and confirm its status in the original tracker. Check write access and field values if only incoming changes work.')
          ]
        }
      ]
    },
    {
      group: tt('Working with agents'),
      path: '/docs/knowledge',
      title: tt('Knowledge base'),
      intro: tt('Give agents a reference library of notes and the documents your team already maintains.'),
      sections: [
        {
          id: 'notes',
          title: tt('Add a document'),
          body: [
            tt('Choose Add a document in Knowledge, enter a descriptive title and add the text. Choose Only you for personal notes or Everyone for shared material. Check visibility before including internal details.')
          ]
        },
        {
          id: 'sources',
          title: tt('Look up a source'),
          body: [
            tt('Connect a supported source such as Confluence, Linear or YouTrack. Ask which document defines the mobile p95 target and request a link. KnowledgeSearch treats documents as references. Connected pages are read from the source, so the connection needs current read access.')
          ]
        }
      ]
    },
    {
      group: tt('Working with agents'),
      path: '/docs/automation',
      title: tt('Scheduled tasks'),
      intro: tt('Run a repeatable task on a chosen machine and inspect its results in a session.'),
      sections: [
        {
          id: 'trigger',
          title: tt('Choose a trigger'),
          body: [
            tt('Create a scheduled task and describe one run. Start with a read-only summary of recent commits. Choose a single run, interval, cron, file changes or a webhook. Check the time zone and target folder.')
          ]
        },
        {
          id: 'run',
          title: tt('Check the first run'),
          body: [
            tt('The client on the selected machine must be running. Check the resulting session for approval prompts and model usage. Disable the trigger before changing an automation that writes files.')
          ]
        }
      ]
    },
    {
      group: tt('Administration'),
      path: '/docs/team',
      title: tt('Users and roles'),
      intro: tt('Give people access to the same server while keeping individual accounts and sessions separate.'),
      sections: [
        {
          id: 'accounts',
          title: tt('Add an account'),
          body: [
            tt('After the first admin signs in, registration closes by default. Create accounts in Settings → Users or connect your identity provider. Share the server URL. Each user signs in on their own devices.')
          ]
        },
        {
          id: 'roles',
          title: tt('Choose a role'),
          body: [
            tt('User has no administrative access. Auditor can inspect accounts, sign-in settings, quotas and logs without changing them. Billing can view usage and set quotas. Admin manages all settings. Give admin access only to people operating the server.')
          ]
        },
        {
          id: 'managed',
          title: tt('Manage devices'),
          body: [
            tt('Set organisation rules in Settings → Managed policy. These take precedence over local preferences. Verify changes on a test device first. Offline clients retain the last policy they received.')
          ],
          link: { to: 'https://github.com/xlsft/harness/blob/main/docs/enterprise.md', label: tt('Managed installation and updates') }
        }
      ]
    },
    {
      group: tt('Administration'),
      path: '/docs/identity',
      title: tt('SSO and directories'),
      intro: tt('Test identity settings with a non-admin account before rolling them out. Keep a working administrator login during setup.'),
      sections: [
        {
          id: 'oidc',
          title: tt('OIDC and SAML'),
          body: [
            tt('In Settings → SSO add the provider and run Test. For OIDC use the HTTPS issuer and client credentials. For SAML enter the sign-in URL and signing certificate. Save, then register the redirect URI or the ACS URL and entity ID with the provider.'),
            tt('Run Test again to inspect the returned identity and role before enabling access. Start SAML sign-in from Harness.')
          ]
        },
        {
          id: 'directory',
          title: tt('LDAP and Active Directory'),
          body: [
            tt('In Settings → LDAP configure the directory URL, search account, base DN and user filter. Run Test connection and Test user lookup before enabling. Verify the resulting group roles with a test user.')
          ]
        },
        {
          id: 'scim',
          title: tt('Provision users with SCIM'),
          body: [
            tt('Copy the base URL and one-time bearer token from Settings → Provisioning into your identity provider. Test one group. Deactivating a user signs them out everywhere. Deleting a user also removes their data.')
          ]
        },
        {
          id: 'mfa',
          title: tt('Require a second factor'),
          body: [
            tt('Set up an authenticator under Settings → Account and store the recovery codes safely. Then use Settings → SSO → Two-factor sign-in to require it for selected roles or everyone.')
          ]
        }
      ]
    },
    {
      group: tt('Administration'),
      path: '/docs/usage',
      title: tt('Shared models and limits'),
      intro: tt('Control spending on server-managed providers and review usage by person and model.'),
      sections: [
        {
          id: 'keys',
          title: tt('Share a provider'),
          body: [
            tt('Add a shared provider in the model settings. The server holds the key and forwards requests. Check with a regular account that the intended model is available. Personal connections have separate credentials and billing.')
          ]
        },
        {
          id: 'limits',
          title: tt('Apply quotas'),
          body: [
            tt('In Settings → Users set a personal, group or role limit. A personal limit takes priority. Otherwise the strictest group limit applies, then the role limit. A session budget caps one session. Personal provider spending does not count toward these quotas.')
          ]
        },
        {
          id: 'cost',
          title: tt('Check reported costs'),
          body: [
            tt('Compare token counts and configured model prices with the provider invoice. Set manual prices for custom models. HARNESS_MODEL_PRICES=off disables automatic price retrieval.')
          ]
        }
      ]
    },
    {
      group: tt('Administration'),
      path: '/docs/operations',
      title: tt('Backups and upgrades'),
      intro: tt('Plan a maintenance window. Preserve the database, server files, object data and encryption secret together.'),
      sections: [
        {
          id: 'backup',
          title: tt('Back up the server'),
          body: [
            tt('For the bundled services, back up PostgreSQL first, then core files and the object store close together. Keep the original HARNESS_SECRET or the generated /data/core/secret. Back up an external S3 bucket separately. A database dump alone cannot restore attachments.')
          ],
          link: { to: 'https://github.com/xlsft/harness/blob/main/deploy/README.md#backups', label: tt('Backup and restore commands') }
        },
        {
          id: 'upgrade',
          title: tt('Upgrade with Compose'),
          body: [
            tt('Test the restore on a separate instance. Read the release notes and choose the target image tag in compose.yml. Keep the volume and secrets unchanged. Run these commands from the Compose directory.'),
            tt('Wait for migrations to finish. Check /api/health, sign in and open an existing session and attachment. Update the desktop app in Settings → About.')
          ],
          command: commands.upgrade
        }
      ]
    },
    {
      group: tt('Administration'),
      path: '/docs/troubleshooting',
      title: tt('Troubleshooting'),
      intro: tt('Locate the failure before changing configuration. Start with the server, then the connection and finally the session host.'),
      sections: [
        {
          id: 'startup',
          title: tt('Server does not open'),
          body: [
            tt('Check the container and the last startup messages. If the name harness is already taken, inspect that container before creating another. For a stopped installation use docker start harness. Keep the data volume.')
          ],
          command: commands.logs
        },
        {
          id: 'login',
          title: tt('Sign-in loops or replies stall'),
          body: [
            tt('Compare the browser address with HARNESS_PUBLIC_URL. Check the proxy host and protocol headers. If messages arrive all at once, disable response buffering and increase the proxy read timeout.')
          ]
        },
        {
          id: 'model',
          title: tt('Model missing or rejected'),
          body: [
            tt('Check the account, key region, model access and remaining quota. Test the endpoint from the machine sending the request. When filing an issue, include versions, steps and a redacted error. Remove tokens, prompts and private paths.')
          ],
          link: { to: 'https://github.com/xlsft/harness/issues', label: tt('Report a problem') }
        }
      ]
    }
  ])
}
