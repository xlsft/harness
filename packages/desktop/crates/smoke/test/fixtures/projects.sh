# Create real local transcripts so the desktop discovers these folders after startup.
seed_project() (
  mkdir -p "$work/projects/$1"
  cd "$work/projects/$1"
  "$work/harness-client" -p "$2" >/dev/null
)

seed_project docs-site "Review the installation guide"
seed_project design-system "Check keyboard navigation"
seed_project storefront "Plan the checkout flow"
