package web

import (
	"context"
	"encoding/base64"
	"errors"
	"io"
	"mime"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
	"github.com/xlsft/harness/packages/client/netguard"
	"golang.org/x/net/html"
	"golang.org/x/net/html/charset"
)

const (
	previewHeadBytes  = 256 << 10
	previewIconBytes  = 128 << 10
	previewImageBytes = 2 << 20
)

var previewSlots = make(chan struct{}, 6)
var previewClient = &http.Client{
	Transport: &http.Transport{
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			return dialPublic(ctx, netguard.Default, &net.Dialer{}, network, addr)
		},
		MaxResponseHeaderBytes: 64 << 10,
		IdleConnTimeout:        30 * time.Second,
	},
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		req.Header.Del("Referer")
		if len(via) >= 4 || !previewAllowed(req.URL) {
			return http.ErrUseLastResponse
		}
		return nil
	},
}

func previewAllowed(u *url.URL) bool {
	return u.User == nil && u.Hostname() != "" && !netguard.IsPrivateLiteral(u.Hostname()) &&
		((u.Scheme == "https" && (u.Port() == "" || u.Port() == "443")) || (u.Scheme == "http" && (u.Port() == "" || u.Port() == "80")))
}

func previewURL(base *url.URL, raw string) string {
	if raw == "" || len(raw) > MaxURLLength {
		return ""
	}
	u, err := base.Parse(raw)
	if err != nil || !previewAllowed(u) {
		return ""
	}
	return u.String()
}

// PreviewLink reads anonymous public metadata or a bounded image without browser cookies.
func PreviewLink(ctx context.Context, req *agentv1.PreviewLinkRequest) (*agentv1.PreviewLinkResponse, error) {
	ctx, cancel := context.WithTimeout(ctx, 6*time.Second)
	defer cancel()
	select {
	case previewSlots <- struct{}{}:
		defer func() { <-previewSlots }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	return readPreview(ctx, previewClient, req)
}

func previewGet(ctx context.Context, client *http.Client, raw string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, raw, nil)
	if err != nil || len(raw) > MaxURLLength || !previewAllowed(req.URL) {
		return nil, errors.New("invalid preview URL")
	}
	res, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	if res.StatusCode != http.StatusOK {
		res.Body.Close()
		return nil, errors.New("unavailable preview")
	}
	return res, nil
}

func readPreview(ctx context.Context, client *http.Client, req *agentv1.PreviewLinkRequest) (*agentv1.PreviewLinkResponse, error) {
	out := new(agentv1.PreviewLinkResponse)
	if req.Image {
		out.ImageDataUrl = previewImage(ctx, client, req.Url, previewImageBytes)
		return out, nil
	}
	res, err := previewGet(ctx, client, req.Url)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	base := res.Request.URL
	icon := ""
	content := res.Header.Get("Content-Type")
	if media, _, _ := mime.ParseMediaType(content); media == "text/html" || media == "application/xhtml+xml" {
		if reader, err := charset.NewReader(io.LimitReader(res.Body, previewHeadBytes), content); err == nil {
			icon = parsePreview(reader, base, out)
		}
	}
	if !req.SkipIcon {
		iconCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
		defer cancel()
		fallback := previewURL(base, "/favicon.ico")
		if icon != "" {
			out.IconDataUrl = previewImage(iconCtx, client, icon, previewIconBytes)
		}
		if out.IconDataUrl == "" && icon != fallback {
			out.IconDataUrl = previewImage(iconCtx, client, fallback, previewIconBytes)
		}
	}
	return out, nil
}

func parsePreview(reader io.Reader, base *url.URL, out *agentv1.PreviewLinkResponse) string {
	z := html.NewTokenizer(reader)
	var icon, title, description string
	for {
		kind := z.Next()
		token := z.Token()
		if kind == html.ErrorToken || kind == html.EndTagToken && token.Data == "head" || kind == html.StartTagToken && token.Data == "body" {
			break
		}
		if kind != html.StartTagToken && kind != html.SelfClosingTagToken {
			continue
		}
		attrs := map[string]string{}
		for _, attr := range token.Attr {
			attrs[attr.Key] = strings.TrimSpace(attr.Val)
		}
		switch token.Data {
		case "title":
			if z.Next() == html.TextToken {
				title = string(z.Text())
			}
		case "link":
			if icon == "" && strings.Contains(" "+strings.ToLower(attrs["rel"])+" ", " icon ") {
				icon = previewURL(base, attrs["href"])
			}
		case "meta":
			key := attrs["property"]
			if key == "" {
				key = attrs["name"]
			}
			value := attrs["content"]
			switch strings.ToLower(key) {
			case "og:title":
				out.Title = value
			case "description":
				description = value
			case "og:description":
				out.Description = value
			case "og:image", "og:image:url", "og:image:secure_url":
				if out.ImageUrl == "" {
					out.ImageUrl = previewURL(base, value)
				}
			}
		}
	}
	if out.Title == "" {
		out.Title = title
	}
	if out.Description == "" {
		out.Description = description
	}
	out.Title = previewText(out.Title, 256)
	out.Description = previewText(out.Description, 640)
	return icon
}

func previewText(value string, limit int) string {
	chars := []rune(strings.Join(strings.Fields(value), " "))
	return string(chars[:min(len(chars), limit)])
}

func previewImage(ctx context.Context, client *http.Client, raw string, limit int64) string {
	res, err := previewGet(ctx, client, raw)
	if err != nil {
		return ""
	}
	defer res.Body.Close()
	data, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err != nil || int64(len(data)) > limit {
		return ""
	}
	media := http.DetectContentType(data)
	switch media {
	case "image/png", "image/jpeg", "image/webp", "image/gif", "image/x-icon", "image/bmp":
	default:
		if declared, _, _ := mime.ParseMediaType(res.Header.Get("Content-Type")); declared != "image/svg+xml" {
			return ""
		}
		media = "image/svg+xml"
	}
	return "data:" + media + ";base64," + base64.StdEncoding.EncodeToString(data)
}
