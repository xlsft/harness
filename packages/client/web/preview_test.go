package web

import (
	"context"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"

	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
)

type previewTransport func(*http.Request) (*http.Response, error)

func (f previewTransport) RoundTrip(req *http.Request) (*http.Response, error) { return f(req) }

func TestPreviewLink(t *testing.T) {
	var paths []string
	client := &http.Client{Transport: previewTransport(func(req *http.Request) (*http.Response, error) {
		paths = append(paths, req.URL.Path)
		body, kind := "\x89PNG\r\n\x1a\n", "image/png"
		switch req.URL.Path {
		case "/docs/page":
			kind = "text/html; charset=utf-8"
			body = `<head><title>Fallback</title><meta content="Title &amp; More" property="og:title"><meta name="description" content="Fallback"><meta property="og:description" content="Summary"><meta property="og:image" content="card.png"><link rel="shortcut icon" href="/bad"></head>`
		case "/bad":
			body = "<html>"
		case "/huge":
			body += strings.Repeat("a", previewImageBytes)
		}
		return &http.Response{StatusCode: 200, Request: req, Header: http.Header{"Content-Type": {kind}}, Body: io.NopCloser(strings.NewReader(body))}, nil
	})}
	out, err := readPreview(t.Context(), client, &agentv1.PreviewLinkRequest{Url: "https://example.org/docs/page"})
	if err != nil || out.Title != "Title & More" || out.Description != "Summary" || out.ImageUrl != "https://example.org/docs/card.png" || out.IconDataUrl == "" || strings.Join(paths, ",") != "/docs/page,/bad,/favicon.ico" {
		t.Fatalf("%v %v %v", out, paths, err)
	}
	image, err := readPreview(t.Context(), client, &agentv1.PreviewLinkRequest{Url: out.ImageUrl, Image: true})
	if err != nil || !strings.HasPrefix(image.ImageDataUrl, "data:image/png;base64,") {
		t.Fatal(image, err)
	}
	if previewImage(context.Background(), client, "https://example.org/huge", previewImageBytes) != "" {
		t.Fatal("oversized image")
	}
}

func TestPreviewLinkGuard(t *testing.T) {
	for _, raw := range []string{"https://localhost", "http://169.254.169.254", "https://[::1]", "https://user:secret@example.org", "file:///foo", "http://example.org:1234", "http://192.168.1.1"} {
		u, err := url.Parse(raw)
		if err != nil || previewAllowed(u) || previewClient.CheckRedirect(&http.Request{URL: u}, nil) == nil {
			t.Fatal(raw)
		}
	}
}
