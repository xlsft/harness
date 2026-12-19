package localmodels

import (
	"context"
	"crypto/rand"
	_ "embed"
	"encoding/json"
	"errors"
	"html/template"
	"io"
	"net"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"golang.org/x/oauth2"
)

const dynamicClient = "dynamic_agent_client"

//go:embed callback.html
var callbackHTML string

var callbackPage = template.Must(template.New("callback").Parse(callbackHTML))

func denied(q url.Values, expectedIssuer string) bool {
	return q.Get("error") != "" || q.Get("code") == "" || (q.Has("iss") && q.Get("iss") != expectedIssuer)
}

type callback struct {
	values                    url.Values
	redirect, nonce, verifier string
}

func (p *Subscription) browserGrant(ctx context.Context, expectedIssuer, endpoint string, query url.Values, launch func(string) error) (callback, error) {
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return callback{}, err
	}
	redirect := "http://" + listener.Addr().String() + "/auth/callback"
	state, nonce, verifier := rand.Text(), rand.Text(), oauth2.GenerateVerifier()
	query.Set("response_type", "code")
	query.Set("redirect_uri", redirect)
	query.Set("state", state)
	query.Set("nonce", nonce)
	query.Set("code_challenge_method", "S256")
	query.Set("code_challenge", oauth2.S256ChallengeFromVerifier(verifier))
	// Fetch alongside browser sign-in so opening the provider never waits for branding.
	brand := sync.OnceValue(func() callbackBrand {
		if p.branding == nil {
			return resolveBrand(nil)
		}
		load, cancel := context.WithTimeout(ctx, 2*time.Second)
		defer cancel()
		return resolveBrand(p.branding(load))
	})
	go brand()
	result := make(chan url.Values, 1)
	server := http.Server{ReadHeaderTimeout: 5 * time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if r.Method != "GET" || r.Host != listener.Addr().String() || r.URL.Path != "/auth/callback" || q.Get("state") != state {
			http.Error(w, "Invalid callback", 400)
			return
		}
		pageNonce := rand.Text()
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; img-src data:; base-uri 'none'; frame-ancestors 'none'; script-src 'nonce-"+pageNonce+"'; style-src 'nonce-"+pageNonce+"'")
		var page strings.Builder
		if err := callbackPage.Execute(&page, struct {
			callbackBrand
			Theme    string
			Nonce    string
			Declined bool
		}{brand(), p.theme, pageNonce, denied(q, expectedIssuer)}); err != nil {
			http.Error(w, "Return to Harness", http.StatusInternalServerError)
		} else {
			// The receiver closes the listener immediately, so finish the response before sending the grant.
			w.Header().Set("Content-Length", strconv.Itoa(page.Len()))
			_, _ = io.WriteString(w, page.String())
		}
		_ = http.NewResponseController(w).Flush()
		select {
		case result <- q:
		default:
		}
	})}
	defer listener.Close()
	defer server.Close()
	stopped := make(chan error, 1)
	go func() { stopped <- server.Serve(listener) }()
	if err := launch(endpoint + "?" + query.Encode()); err != nil {
		return callback{}, err
	}
	select {
	case <-ctx.Done():
		return callback{}, ctx.Err()
	case err := <-stopped:
		return callback{}, err
	case q := <-result:
		if denied(q, expectedIssuer) {
			return callback{}, errors.New("sign-in declined")
		}
		return callback{q, redirect, nonce, verifier}, nil
	}
}

func (p *Subscription) authorize(ctx context.Context, reg *registration, launch func(string) error) (string, error) {
	query := url.Values{"client_id": {reg.Client}, "ext_agent_host_id": {reg.Host},
		"scope": {"openid profile email offline_access resource.invoke chatgpt.tokens.use.direct"}, "resource": {resource}}
	if reg.Client == "" {
		query.Set("client_id", dynamicClient)
		query.Set("agent_name_hint", "Harness")
	}
	grant, err := p.browserGrant(ctx, issuer, issuer+"/api/accounts/authorize", query, launch)
	if err != nil {
		return "", err
	}
	q := grant.values
	client := q.Get("client_id")
	if reg.Client == "" {
		reg.Client = client
	}
	if reg.Client == "" || reg.Client == dynamicClient || (client != "" && client != reg.Client) {
		return "", errors.New("invalid ChatGPT registration")
	}
	reg.Credentials = tokens{}
	return grant.nonce, reg.exchange(ctx, url.Values{"grant_type": {"authorization_code"}, "code": {q.Get("code")}, "code_verifier": {grant.verifier}, "redirect_uri": {grant.redirect}})
}

func oauthPost(ctx context.Context, path string, form url.Values) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, issuer+"/api/accounts/oauth/"+path, strings.NewReader(form.Encode()))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	return planHTTP.Do(req)
}

func (reg *registration) exchange(ctx context.Context, form url.Values) error {
	form.Set("client_id", reg.Client)
	form.Set("resource", resource)
	res, err := oauthPost(ctx, "token", form)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	var t tokens
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&t) != nil || t.Access == "" || t.Lifetime <= 0 {
		return reconnect
	}
	if form.Get("grant_type") == "refresh_token" {
		if t.Refresh == "" {
			t.Refresh = reg.Credentials.Refresh
		}
		if t.Scope == "" {
			t.Scope = reg.Credentials.Scope
		}
		t.ID = reg.Credentials.ID
	}
	grants := strings.Fields(t.Scope)
	if !slices.Contains(grants, "resource.invoke") || !slices.Contains(grants, "chatgpt.tokens.use.direct") || t.Refresh == "" {
		return errors.New("ChatGPT plan access was not granted")
	}
	reg.Credentials = t
	reg.Expires = time.Now().Add(time.Duration(t.Lifetime) * time.Second)
	return nil
}

// Connect completes browser consent, verifies identity and discovers models before publishing the account.
func (p *Subscription) Connect(ctx context.Context, launch func(string) error) error {
	if p.Disabled() {
		return ErrDisabledByPolicy
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	reg, err := p.prepare(ctx)
	if err != nil {
		return err
	}
	before := reg
	nonce, err := p.authorize(ctx, &reg, launch)
	if err != nil {
		return err
	}
	ctx = oidc.ClientContext(ctx, planHTTP)
	provider, err := oidc.NewProvider(ctx, issuer)
	if err != nil {
		return err
	}
	id, err := provider.Verifier(&oidc.Config{ClientID: reg.Client}).Verify(ctx, reg.Credentials.ID)
	if err != nil || id.Nonce != nonce || id.Subject == "" || (reg.Subject != "" && reg.Subject != id.Subject) {
		return errors.New("ChatGPT identity verification failed")
	}
	reg.Subject = id.Subject
	if err := reg.discover(ctx); err != nil {
		return err
	}
	return p.update(ctx, func(current *registration) error {
		if p.Disabled() || current.Client != before.Client || current.Credentials.Access != before.Credentials.Access {
			return reconnect
		}
		*current = reg
		return nil
	})
}

// Disconnect clears credentials even when remote revocation cannot be confirmed.
func (p *Subscription) Disconnect(ctx context.Context) (bool, error) {
	confirmed := false
	err := p.update(ctx, func(reg *registration) error {
		ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
		defer cancel()
		if token := reg.Credentials.Refresh; token != "" {
			for attempt := 0; attempt < 2; attempt++ {
				res, err := oauthPost(ctx, "revoke", url.Values{"client_id": {reg.Client}, "token": {token}, "token_type_hint": {"refresh_token"}})
				if err == nil {
					res.Body.Close()
					confirmed = res.StatusCode == 200
					if res.StatusCode < 500 {
						break
					}
				}
				if attempt == 0 {
					select {
					case <-ctx.Done():
					case <-time.After(300 * time.Millisecond):
					}
				}
			}
		} else {
			confirmed = true
		}
		*reg = registration{Host: reg.Host, Client: reg.Client, Subject: reg.Subject}
		return nil
	})
	return confirmed, err
}
