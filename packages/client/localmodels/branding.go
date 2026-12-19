package localmodels

import (
	"context"
	"encoding/base64"
	"html/template"
	"strings"

	authv1 "github.com/xlsft/harness/packages/client/gen/harness/auth/v1"
)

// WithCallbackBranding scopes the server identity and UI theme to one connection attempt.
func (p *Subscription) WithCallbackBranding(load func(context.Context) *authv1.ServerBranding, theme string) *Subscription {
	if p == nil {
		return nil
	}
	child := *p
	child.branding = load
	if len(theme) <= 2048 {
		child.theme = theme
	}
	return &child
}

type callbackBrand struct {
	Name   string
	Height uint32
	Logos  map[string]callbackLogo
}

type callbackLogo struct {
	Image template.URL
	Long  bool
}

func resolveBrand(b *authv1.ServerBranding) callbackBrand {
	height := b.GetLogoHeight()
	if height < 12 || height > 32 {
		height = 16
	}
	logo := func(long, short string) callbackLogo {
		for i, data := range []string{long, short, b.GetLogoDataUrl()} {
			header, payload, ok := strings.Cut(data, ",")
			if !ok || (header != "data:image/png;base64" && header != "data:image/jpeg;base64" && header != "data:image/webp;base64") {
				continue
			}
			if raw, err := base64.StdEncoding.DecodeString(payload); err == nil && len(raw) > 0 && len(raw) <= 200*1024 {
				// Only inline raster data is allowed in the callback document.
				return callbackLogo{template.URL(data), i == 0}
			}
		}
		return callbackLogo{}
	}
	return callbackBrand{
		Name: b.GetName(), Height: height,
		Logos: map[string]callbackLogo{
			"light": logo(b.GetLightLongLogo(), b.GetLightShortLogo()),
			"dark":  logo(b.GetDarkLongLogo(), b.GetDarkShortLogo()),
		},
	}
}
