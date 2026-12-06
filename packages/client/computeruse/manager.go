package computeruse

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
)

// Manager is computer use on this client: the driver, the device-local switch and a Controller per session. The switch
// lives in Dir/settings.json under HARNESS_HOME, next to the other choices of this machine, and never reaches the
// server: it is off until the user turns it on here. Grants are held in memory and end with the session.
type Manager struct {
	// Driver overrides the platform's driver (tests).
	Driver Driver
	// Dir holds the settings file; empty keeps the switch in memory.
	Dir string
	// OnState receives each change of a session's state, for the frontends.
	OnState func(sessionID string, st State)
	// OnStop runs for a session when the user stops it from the indicator on the machine (not from a frontend): the
	// server interrupts its turn.
	OnStop func(sessionID string)
	// OnOpen runs for a session when the user asks the indicator to open it in the client.
	OnOpen func(sessionID string)
	// OnRecording receives each change of a session's demo recording (recording.go); OnRecorded a recording that ended
	// and was kept, for the agent to turn into a skill.
	OnRecording func(sessionID string, st RecordingState)
	OnRecorded  func(sessionID string, f RecordingFile)
	Logger      *slog.Logger

	once sync.Once
	d    Driver

	mu            sync.Mutex
	loaded        bool
	enabled       bool
	activeProfile string
	custom        Profile
	sessions      map[string]*Controller
	// active are the sessions controlling the machine, with what they are doing, for the indicator.
	active       map[string]string
	lastActive   string
	paused       bool
	indicatorSet func(string)
	indicatorEnd func()

	// input serializes actions across sessions: there is one mouse and one keyboard.
	input chan struct{}
	// rec is the demo recording running on this machine (one at a time).
	rec *recording
}

// settingsFile is Dir/settings.json. It is read once, when first needed: an edit of the file does nothing to a running
// client, and the file is a protected path for the model's tools (SettingsGuard).
type settingsFile struct {
	Enabled bool `json:"enabled"`
	// Active is the id of the active profile; Custom the profile the user edits.
	Active string   `json:"active_profile,omitempty"`
	Custom *Profile `json:"custom_profile,omitempty"`
}

func (m *Manager) driver() Driver {
	m.once.Do(func() {
		m.d = m.Driver
		if m.d == nil {
			m.d = NewDriver()
		}
		m.input = make(chan struct{}, 1)
	})
	return m.d
}

func (m *Manager) log() *slog.Logger {
	if m.Logger != nil {
		return m.Logger
	}
	return slog.Default()
}

// RequestPermission asks the OS for permission id, which on macOS adds the app to that permission's list. A driver that
// cannot ask returns ErrNotSupported.
func (m *Manager) RequestPermission(ctx context.Context, id string) error {
	r, ok := m.driver().(PermissionRequester)
	if !ok || !m.driver().Info().Supported {
		return ErrNotSupported
	}
	return r.RequestPermission(ctx, id)
}

// Info describes the driver of this platform.
func (m *Manager) Info() Info { return m.driver().Info() }

// Permissions asks the driver what the OS allows. It never prompts.
func (m *Manager) Permissions(ctx context.Context) (Permissions, error) {
	if !m.driver().Info().Supported {
		return Permissions{}, nil
	}
	return m.driver().Permissions(ctx)
}

func (m *Manager) settingsPath() string {
	if m.Dir == "" {
		return ""
	}
	return filepath.Join(m.Dir, "settings.json")
}

// Enabled reports the switch. A settings file that cannot be read means off.
func (m *Manager) Enabled() bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.loadLocked()
	return m.enabled
}

func (m *Manager) loadLocked() {
	if m.loaded {
		return
	}
	m.loaded = true
	m.activeProfile, m.custom = ProfileStrict, defaultCustom()
	p := m.settingsPath()
	if p == "" {
		return
	}
	data, err := os.ReadFile(p)
	if err != nil {
		return
	}
	var f settingsFile
	if json.Unmarshal(data, &f) != nil {
		return
	}
	m.enabled = f.Enabled
	if f.Custom != nil {
		m.custom = f.Custom.normalized()
	}
	if profileKnown(f.Active) {
		m.activeProfile = f.Active
	}
}

func profileKnown(id string) bool {
	switch id {
	case ProfileStrict, ProfileStandard, ProfileFull, ProfileCustom:
		return true
	}
	return false
}

// saveLocked writes the settings file.
func (m *Manager) saveLocked(f settingsFile) error {
	p := m.settingsPath()
	if p == "" {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
		return err
	}
	data, err := json.MarshalIndent(f, "", "  ")
	if err != nil {
		return err
	}
	tmp := p + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, p)
}

func (m *Manager) fileLocked(enabled bool, active string, custom Profile) settingsFile {
	return settingsFile{Enabled: enabled, Active: active, Custom: &custom}
}

// Profile returns the active profile.
func (m *Manager) Profile() Profile {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.loadLocked()
	return m.activeLocked()
}

func (m *Manager) activeLocked() Profile {
	switch m.activeProfile {
	case ProfileStandard:
		return StandardProfile()
	case ProfileFull:
		return FullProfile()
	case ProfileCustom:
		return m.custom
	}
	return StrictProfile()
}

// Profiles returns every profile the user can pick, and the id of the active one.
func (m *Manager) Profiles() ([]Profile, string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.loadLocked()
	return []Profile{StrictProfile(), StandardProfile(), FullProfile(), m.custom}, m.activeProfile
}

// SetProfile makes a profile active and, when custom is given, replaces the custom profile. Only the user reaches this,
// through Settings: there is no tool for it. Sessions see the change from their next action.
func (m *Manager) SetProfile(active string, custom *Profile) error {
	if !profileKnown(active) {
		return fmt.Errorf("unknown profile %q", active)
	}
	m.mu.Lock()
	m.loadLocked()
	c := m.custom
	if custom != nil {
		c = custom.normalized()
	}
	if err := m.saveLocked(m.fileLocked(m.enabled, active, c)); err != nil {
		m.mu.Unlock()
		return err
	}
	m.activeProfile, m.custom = active, c
	all := make([]*Controller, 0, len(m.sessions))
	for _, s := range m.sessions {
		all = append(all, s)
	}
	m.mu.Unlock()
	for _, s := range all {
		s.notify()
	}
	return nil
}

// Apps lists the machine's apps for the profile editor, without Harness, which no profile reaches.
func (m *Manager) Apps(ctx context.Context) ([]App, error) {
	if !m.driver().Info().Supported {
		return nil, nil
	}
	apps, err := m.driver().Apps(ctx, true)
	if err != nil {
		return nil, err
	}
	return slices.DeleteFunc(apps, isHarness), nil
}

// SettingsGuard says what the permission check protects: the directory of the settings, and whether the active profile
// keeps writes to it behind the user-only prompt.
func (m *Manager) SettingsGuard() (dir string, protected bool) {
	return m.Dir, !m.Profile().AllowSettingsEdit
}

// SetEnabled changes the switch. Turning it off also stops every session.
func (m *Manager) SetEnabled(on bool) error {
	m.mu.Lock()
	m.loadLocked()
	if err := m.saveLocked(m.fileLocked(on, m.activeProfile, m.custom)); err != nil {
		m.mu.Unlock()
		return err
	}
	m.enabled = on
	var all []*Controller
	rec := m.rec
	if !on {
		for _, c := range m.sessions {
			all = append(all, c)
		}
	}
	m.mu.Unlock()
	for _, c := range all {
		c.Stop()
	}
	if !on && rec != nil {
		m.StopSessionRecording(rec.file.SessionID)
	}
	return nil
}

// Session returns the session's Controller, creating it.
func (m *Manager) Session(id string) *Controller {
	m.driver()
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.sessions == nil {
		m.sessions = map[string]*Controller{}
	}
	c := m.sessions[id]
	if c == nil {
		c = newController(m, id)
		m.sessions[id] = c
	}
	return c
}

// Lookup returns the session's Controller if it has one.
func (m *Manager) Lookup(id string) *Controller {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.sessions[id]
}

// CloseSession ends a session's computer use: its grants go with it.
func (m *Manager) CloseSession(id string) {
	m.mu.Lock()
	c := m.sessions[id]
	delete(m.sessions, id)
	m.mu.Unlock()
	if c != nil {
		c.Stop()
	}
	m.StopSessionRecording(id)
}

// StopAll stops every session (the client is shutting down).
func (m *Manager) StopAll() {
	m.mu.Lock()
	var all []*Controller
	for _, c := range m.sessions {
		all = append(all, c)
	}
	rec := m.rec
	m.mu.Unlock()
	for _, c := range all {
		c.Stop()
	}
	if rec != nil {
		m.StopSessionRecording(rec.file.SessionID)
	}
}

// acquire takes the machine's input for one action.
func (m *Manager) acquire(ctx context.Context) (func(), error) {
	select {
	case m.input <- struct{}{}:
		return func() { <-m.input }, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// stateChanged is called by Controllers; it drives the frontends' indicator and the one on the machine.
func (m *Manager) stateChanged(sessionID string, st State) {
	if m.OnState != nil {
		m.OnState(sessionID, st)
	}
	m.updateIndicator(sessionID, st)
}

func (m *Manager) updateIndicator(sessionID string, st State) {
	ind, ok := m.driver().(Indicator)
	if !ok {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.active == nil {
		m.active = map[string]string{}
	}
	if st.Controlling {
		m.active[sessionID] = st.Action
		m.lastActive = sessionID
	} else {
		delete(m.active, sessionID)
		if m.lastActive == sessionID {
			m.lastActive = ""
			for id := range m.active {
				m.lastActive = id
				break
			}
		}
	}
	if len(m.active) == 0 {
		if m.indicatorEnd != nil {
			m.indicatorEnd()
			m.indicatorSet, m.indicatorEnd = nil, nil
		}
		return
	}
	label := m.indicatorLabelLocked()
	if m.indicatorEnd != nil {
		m.indicatorSet(label)
		return
	}
	set, hide, err := ind.ShowIndicator(label, m.indicatorCommand)
	if err != nil {
		m.log().Warn("computer use: cannot show the indicator", "error", err)
		return
	}
	m.indicatorSet, m.indicatorEnd = set, hide
}

func (m *Manager) indicatorLabelLocked() string {
	if m.paused {
		return "Paused: the agent is not acting"
	}
	for _, a := range m.active {
		if a = strings.TrimSpace(a); a != "" {
			return "Harness: " + a
		}
	}
	return "Harness is controlling this machine"
}

// indicatorCommand is what the pill on the machine asks for: stop everything, pause or resume the control, or open
// the session in the client.
func (m *Manager) indicatorCommand(command string) {
	switch command {
	case "stop":
		m.stopFromIndicator()
	case "pause":
		m.setPaused(true)
	case "resume":
		m.setPaused(false)
	case "open":
		m.openFromIndicator()
	}
}

// Paused reports whether the user stopped the agent's input from the pill without ending the control.
func (m *Manager) Paused() bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.paused
}

func (m *Manager) setPaused(on bool) {
	m.mu.Lock()
	if m.paused == on {
		m.mu.Unlock()
		return
	}
	m.paused = on
	set := m.indicatorSet
	label := ""
	if set != nil {
		label = m.indicatorLabelLocked()
	}
	m.mu.Unlock()
	if set != nil {
		set(label)
	}
}

func (m *Manager) openFromIndicator() {
	m.mu.Lock()
	id, open := m.lastActive, m.OnOpen
	m.mu.Unlock()
	if id != "" && open != nil {
		open(id)
	}
}

// stopFromIndicator stops every session that is controlling the machine.
func (m *Manager) stopFromIndicator() {
	m.mu.Lock()
	var ids []string
	for id := range m.active {
		ids = append(ids, id)
	}
	m.mu.Unlock()
	for _, id := range ids {
		if c := m.Lookup(id); c != nil {
			c.Stop()
		}
		if m.OnStop != nil {
			m.OnStop(id)
		}
	}
}

// ErrUnsupportedPlatform is what the stub drivers report.
var ErrUnsupportedPlatform = errors.New("computer use is not supported on this platform yet")
