package localmodels

import (
	"context"
	"net/url"
	"os"
	"slices"
	"strings"
	"time"

	"golang.org/x/oauth2"
)

const hfIssuer = "https://huggingface.co"

func huggingFaceClient(server string) string {
	if id := os.Getenv("HARNESS_HF_CLIENT_ID"); id != "" {
		return id
	}
	u, err := url.Parse(server)
	if err != nil || u.Scheme != "https" || u.Host == "" || u.User != nil {
		return ""
	}
	return u.Scheme + "://" + u.Host + "/.well-known/oauth-cimd"
}

func hfConfig(id string) oauth2.Config {
	return oauth2.Config{ClientID: id, Endpoint: oauth2.Endpoint{
		AuthURL: hfIssuer + "/oauth/authorize", TokenURL: hfIssuer + "/oauth/token", AuthStyle: oauth2.AuthStyleInParams,
	}}
}

func (p *Subscription) authorizeHF(ctx context.Context, reg *registration, launch func(string) error) error {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	cfg := hfConfig(p.hfClient)
	query := url.Values{"client_id": {cfg.ClientID}, "scope": {"openid profile inference-api"}}
	grant, err := p.browserGrant(ctx, hfIssuer, cfg.Endpoint.AuthURL, query, launch)
	if err != nil {
		return err
	}
	cfg.RedirectURL = grant.redirect
	token, err := cfg.Exchange(context.WithValue(ctx, oauth2.HTTPClient, planHTTP), grant.values.Get("code"), oauth2.VerifierOption(grant.verifier))
	if err != nil {
		return errPlan
	}
	reg.Client = cfg.ClientID
	return reg.saveHF(token)
}

func (reg *registration) saveHF(token *oauth2.Token) error {
	scope, _ := token.Extra("scope").(string)
	if scope != "" && !slices.Contains(strings.Fields(scope), "inference-api") {
		return errPlan
	}
	reg.Credentials = tokens{Access: token.AccessToken, Refresh: token.RefreshToken, Scope: scope}
	reg.Expires = token.Expiry
	return nil
}

func (p *Subscription) refreshHF(ctx context.Context) (registration, error) {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	var next registration
	err := p.update(ctx, func(current *registration) error {
		if p.Disabled() || current.Credentials.Access == "" {
			return errPlan
		}
		if !current.Expires.IsZero() && time.Until(current.Expires) < time.Minute {
			cfg := hfConfig(current.Client)
			if current.Credentials.Refresh == "" {
				return errPlan
			}
			t, err := cfg.TokenSource(context.WithValue(ctx, oauth2.HTTPClient, planHTTP), &oauth2.Token{RefreshToken: current.Credentials.Refresh}).Token()
			if err != nil {
				return errPlan
			}
			if err := current.saveHF(t); err != nil {
				return err
			}
		}
		next = *current
		return nil
	})
	return next, err
}
