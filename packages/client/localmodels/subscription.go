package localmodels

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/gofrs/flock"
	"github.com/google/uuid"
	"github.com/xlsft/harness/packages/client/config"
	"github.com/xlsft/harness/packages/client/gateway"
	authv1 "github.com/xlsft/harness/packages/client/gen/harness/auth/v1"
	"github.com/xlsft/harness/packages/client/llm"
	"github.com/zalando/go-keyring"
)

const chatGPT = "chatgpt"
const resource = "https://api.openai.com/v1"
const issuer = "https://auth.openai.com"

var planHTTP = &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
var reconnect = &llm.APIError{Type: "authentication", Message: "Reconnect ChatGPT in Settings > Models > Subscriptions"}

// Subscription belongs to one Harness identity on one installation.
type Subscription struct {
	theme    string
	branding func(context.Context) *authv1.ServerBranding
	path     string
	provider string
	hfClient string
	registry *Registry
}

const catalogVersion = 1

type registration struct {
	CatalogVersion        int
	Host, Client, Subject string
	Key                   string
	Credentials           tokens
	Expires               time.Time
	Models                []CatalogModel
}

type tokens struct {
	Access   string `json:"access_token"`
	Refresh  string `json:"refresh_token"`
	ID       string `json:"id_token"`
	Scope    string `json:"scope"`
	Lifetime int64  `json:"expires_in"`
}

// WrapPersonal adds device providers and isolates subscription credentials by server and user.
func WrapPersonal(core gateway.Gateway, server, user string) gateway.Gateway {
	gw := Wrap(core)
	if r, ok := gw.(*Router); ok && server != "" && user != "" {
		owner := fmt.Sprintf("%x.json", sha256.Sum256([]byte(server+"\x00"+user)))
		r.Plan = &Subscription{path: filepath.Join(config.Home(), "subscriptions", owner), registry: r.Local, provider: chatGPT, hfClient: huggingFaceClient(server)}
	}
	return gw
}

// SetSubscriptionDisabled applies personal provider policy independently of local endpoints.
func (r *Registry) SetSubscriptionDisabled(off bool) { r.subscriptionOff.Store(off) }

// Disabled checks policy on every request, including existing sessions.
func (p *Subscription) Disabled() bool {
	return p == nil || Disabled() || p.registry.PolicyDisabled() || p.registry.subscriptionOff.Load() || !p.registry.planAllowed(p.provider)
}

func (p *Subscription) metadata() (registration, error) {
	var reg registration
	data, err := os.ReadFile(p.path)
	if errors.Is(err, os.ErrNotExist) {
		return reg, nil
	}
	if err != nil {
		return reg, err
	}
	err = json.Unmarshal(data, &reg)
	return reg, err
}

func (p *Subscription) load() (registration, error) {
	reg, err := p.metadata()
	if err != nil || reg.Key == "" {
		return reg, err
	}
	raw, err := keyring.Get(keyringService, reg.Key)
	if err != nil {
		return registration{}, err
	}
	err = json.Unmarshal([]byte(raw), &reg.Credentials)
	return reg, err
}

func (reg registration) connected() bool { return reg.Key != "" || reg.Credentials.Access != "" }

// update serializes rotating refresh tokens across client processes. Readers see only complete records.
func (p *Subscription) update(ctx context.Context, edit func(*registration) error) error {
	dir := filepath.Dir(p.path)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	lock := flock.New(p.path + ".lock")
	ok, err := lock.TryLockContext(ctx, 50*time.Millisecond)
	if err != nil {
		return err
	}
	if !ok {
		return errors.New("subscription in use")
	}
	defer lock.Unlock()
	reg, err := p.load()
	if err != nil {
		return err
	}
	before := reg
	if err = edit(&reg); err != nil {
		return err
	}
	// A fresh key per rotation keeps the previous record usable until the atomic rename.
	if reg.Credentials != before.Credentials {
		reg.Key = ""
		if reg.Credentials.Access != "" && os.Getenv("HARNESS_KEYRING") != "0" {
			key := p.provider + ":" + uuid.NewString()
			raw, err := json.Marshal(reg.Credentials)
			if err != nil {
				return err
			}
			// A missing OS keychain uses the owner-only registration file.
			if keyring.Set(keyringService, key, string(raw)) == nil {
				reg.Key = key
			}
		}
	}
	if reg.Key != "" {
		reg.Credentials = tokens{}
	}
	err = p.save(reg)
	if err != nil {
		if reg.Key != "" && reg.Key != before.Key {
			_ = keyring.Delete(keyringService, reg.Key)
		}
		return err
	}
	if before.Key != "" && before.Key != reg.Key {
		_ = keyring.Delete(keyringService, before.Key)
	}
	return nil
}

func (p *Subscription) save(reg registration) error {
	dir := filepath.Dir(p.path)
	data, err := json.Marshal(reg)
	if err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, ".registration-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(data)
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(f.Name(), p.path)
}

// Connected reports whether a personal registration has credentials.
func (p *Subscription) Connected() (bool, error) {
	if p == nil {
		return false, nil
	}
	reg, err := p.metadata()
	return reg.connected(), err
}

// models upgrades registrations saved before discovery retained effort metadata.
// Refresh rotating grants separately so a failed model list cannot roll them back.
func (p *Subscription) models(ctx context.Context) []CatalogModel {
	if p.Disabled() {
		return nil
	}
	reg, err := p.metadata()
	if err != nil || !reg.connected() {
		return nil
	}
	if reg.CatalogVersion >= catalogVersion {
		return reg.Models
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	if p.provider == chatGPT {
		_, err = p.access(ctx)
	} else if p.provider == huggingFace && reg.Client != "" && !reg.Expires.IsZero() && time.Until(reg.Expires) < time.Minute {
		_, err = p.refreshHF(ctx)
	}
	if err != nil {
		return p.catalog()
	}
	// Read the persisted snapshot on both success and failure, including concurrent disconnects.
	_ = p.update(ctx, func(current *registration) error {
		if p.Disabled() || !current.connected() {
			return reconnect
		}
		if current.CatalogVersion >= catalogVersion {
			return nil
		}
		if p.provider == chatGPT {
			return current.discover(ctx)
		}
		plan, ok := findPlan(p.provider)
		if !ok {
			return errPlan
		}
		return current.discoverPlan(ctx, plan)
	})
	return p.catalog()
}

func (p *Subscription) catalog() []CatalogModel {
	if p.Disabled() {
		return nil
	}
	reg, err := p.metadata()
	if err != nil || !reg.connected() {
		return nil
	}
	return reg.Models
}

// Lookup resolves only models offered by the connected account.
func (p *Subscription) Lookup(id string) (CatalogModel, error) {
	if p.Disabled() {
		return CatalogModel{}, ErrDisabledByPolicy
	}
	for _, m := range p.catalog() {
		if m.ID == id {
			return m, nil
		}
	}
	return CatalogModel{}, reconnect
}

func (p *Subscription) access(ctx context.Context) (string, error) {
	reg, err := p.load()
	if err != nil {
		return "", err
	}
	if time.Until(reg.Expires) > time.Minute {
		return reg.Credentials.Access, nil
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	var access string
	err = p.update(ctx, func(current *registration) error {
		if current.Client != reg.Client || current.Credentials.Refresh == "" || p.Disabled() {
			return reconnect
		}
		if time.Until(current.Expires) <= time.Minute {
			if err := current.exchange(ctx, map[string][]string{"grant_type": {"refresh_token"}, "refresh_token": {current.Credentials.Refresh}}); err != nil {
				return err
			}
		}
		access = current.Credentials.Access
		return nil
	})
	return access, err
}

func (p *Subscription) prepare(ctx context.Context) (registration, error) {
	var reg registration
	err := p.update(ctx, func(current *registration) error {
		if current.Host == "" {
			current.Host = uuid.New().URN()
		} else if id, err := uuid.Parse(current.Host); err == nil {
			// Earlier builds persisted a bare UUID before the first authorization attempt.
			current.Host = id.URN()
		}
		reg = *current
		return nil
	})
	return reg, err
}
