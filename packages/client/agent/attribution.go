package agent

import "strings"

// commitAttribution combines repository policy with the user's synced contribution preference. The escaped backtick
// is intentional product text; the email is the confirmed GitHub account address, not a placeholder.
func commitAttribution(repository, modelDisplay string, disabled bool) string {
	lines := strings.TrimSpace(repository)
	if disabled {
		return lines
	}
	if modelDisplay == "" {
		modelDisplay = "unknown model"
	}
	generated := "Co-Authored-By: " + modelDisplay + " via xlsft\\`s harness <dev@xlsft.com>"
	if lines == "" {
		return generated
	}
	return lines + "\n" + generated
}
