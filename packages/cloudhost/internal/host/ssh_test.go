package host

import (
	"bytes"
	"encoding/base64"
	"net"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"golang.org/x/crypto/ssh"
)

const testLeaseID = "1234567890abcdef1234567890abcdef"

func TestTransferCredential(t *testing.T) {
	now := time.Now().Truncate(time.Second)
	token, line, err := issueSSH(testLeaseID, time.Minute, now)
	if err != nil {
		t.Fatal(err)
	}
	signer, err := parseSSHKey(token)
	if err != nil {
		t.Fatal(err)
	}
	cert := signer.PublicKey().(*ssh.Certificate)
	key, _, opts, rest, err := ssh.ParseAuthorizedKey(line)
	if err != nil || len(rest) != 0 || !bytes.Equal(key.Marshal(), cert.SignatureKey.Marshal()) || bytes.Equal(key.Marshal(), cert.Key.Marshal()) {
		t.Fatal("expected a single CA, not the client key", err)
	}
	if !slices.Equal(opts, []string{"cert-authority", "restrict", `principals="` + testLeaseID + `"`, `command="` + commandFor(testLeaseID) + `"`}) {
		t.Fatal(opts)
	}
	if cert.CriticalOptions["force-command"] != commandFor(testLeaseID) || len(cert.Extensions) != 0 {
		t.Fatal(cert.Permissions)
	}
	checker := ssh.CertChecker{Clock: func() time.Time { return now }, SupportedCriticalOptions: []string{"force-command"}}
	if err := checker.CheckCert(testLeaseID, cert); err != nil {
		t.Fatal(err)
	}
	if checker.CheckCert("some-other-lease", cert) == nil {
		t.Fatal("unexpected principal accepted")
	}
	now = now.Add(time.Minute)
	if checker.CheckCert(testLeaseID, cert) == nil {
		t.Fatal("expired certificate accepted")
	}
	_, other, err := issueSSH(testLeaseID, time.Minute, now)
	if err != nil || bytes.Equal(other, line) {
		t.Fatal("reused CA", err)
	}
	parsed, _ := base64.RawStdEncoding.DecodeString(token)
	parsed[0] ^= 1
	for _, invalid := range []string{"", strings.Repeat("x", 4097), "!", token[:60], base64.RawStdEncoding.EncodeToString(parsed)} {
		if _, err := parseSSHKey(invalid); err == nil {
			t.Fatal("bad transfer credentials accepted")
		}
	}
}

func TestTransferLimits(t *testing.T) {
	for _, id := range []string{"abc", strings.Repeat("X", 32), testLeaseID + "\n"} {
		if _, _, err := issueSSH(id, time.Minute, time.Now()); err == nil {
			t.Fatal(id)
		}
	}
	for _, ttl := range []time.Duration{0, 500 * time.Millisecond, maxLease + time.Second} {
		if _, _, err := issueSSH(testLeaseID, ttl, time.Now()); err == nil {
			t.Fatal(ttl)
		}
	}
}

func TestTrustLifecycle(t *testing.T) {
	path := filepath.Join(t.TempDir(), "authorized_keys")
	_, entry, err := issueSSH(testLeaseID, time.Minute, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if err = installTrust(path, entry); err != nil {
		t.Fatal(err)
	}
	if err = installTrust(path, []byte("different")); err == nil {
		t.Fatal("replaced an existing file")
	}
	got, err := os.ReadFile(path)
	if err != nil || !bytes.Equal(got, entry) {
		t.Fatal("unexpected file contents", err)
	}
	if os.Geteuid() != 0 {
		if err = removeTrust(path, entry); err == nil {
			t.Fatal("removed untrusted file")
		}
		return
	}
	if err = removeTrust(path, []byte("another pending lease")); err != nil {
		t.Fatal(err)
	}
	if _, err = os.Stat(path); err != nil {
		t.Fatal(err)
	}
	if err = removeTrust(path, nil); err != nil {
		t.Fatal(err)
	}
	if _, err = os.Stat(path); !os.IsNotExist(err) {
		t.Fatal(err)
	}
	if err = installTrust(path, append(entry, entry...)); err != nil {
		t.Fatal(err)
	}
	if err = removeTrust(path, nil); err == nil {
		t.Fatal("removed unmanaged file")
	}
}

func TestSSHConfig(t *testing.T) {
	sample := "listenaddress [::]:2202\nlistenaddress 0.0.0.0:2202\nforcecommand none\npubkeyauthentication yes\nauthorizedkeysfile .ssh/authorized_keys\n"
	cfg, err := sshConfig(sample)
	if err != nil {
		t.Fatal(err)
	}
	candidates := []net.IP{net.ParseIP("192.0.2.5"), net.ParseIP("::1"), net.ParseIP("127.0.0.1"), net.ParseIP("169.254.0.1"), net.ParseIP("2001:db8::2")}
	port, ips, err := listenAddresses(cfg["listenaddress"], candidates)
	if err != nil || port != 2202 || len(ips) != 2 || !slices.Contains(ips, "192.0.2.5") || !slices.Contains(ips, "2001:db8::2") {
		t.Fatal(port, ips, err)
	}
	if _, _, err := listenAddresses([]string{"[::1]:22", "127.0.0.1:22"}, candidates); err == nil {
		t.Fatal("accepted loopback")
	}
	if _, _, err := listenAddresses([]string{"0.0.0.0:22", "[::]:2222"}, candidates); err == nil {
		t.Fatal("accepted ambiguous ports")
	}
	for _, bad := range []string{"none", "yes", ".ssh/authorized_keys"} {
		if _, err := sshConfig(strings.ReplaceAll(sample, bad, "invalid")); err == nil {
			t.Fatal(bad)
		}
	}
}
