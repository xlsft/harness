package host

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"net"
	"os"
	"os/exec"
	"os/user"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"golang.org/x/crypto/ssh"
)

const (
	transferUser = "harness-transfer"
	transferHome = "/var/lib/harness-transfer"
	transferKeys = transferHome + "/.ssh/authorized_keys"
	maxLease     = 2 * time.Minute
)

var leaseID = regexp.MustCompile(`^[a-f0-9]{32}$`)
var trustLock sync.Mutex

type sshLease struct {
	token, fingerprint string
	port               uint32
	addresses          []string
	uid                int
	trust              []byte
}

func commandFor(id string) string { return "/usr/local/bin/harness-cloudhost transfer " + id }

func trustEntry(id string, key ssh.PublicKey) []byte {
	options := fmt.Sprintf(`cert-authority,restrict,principals="%s",command="%s" `, id, commandFor(id))
	return append([]byte(options), ssh.MarshalAuthorizedKey(key)...)
}

func issueSSH(id string, ttl time.Duration, now time.Time) (string, []byte, error) {
	if !leaseID.MatchString(id) || ttl < time.Second || ttl > maxLease {
		return "", nil, errors.New("invalid SSH transfer lease")
	}
	_, caKey, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return "", nil, err
	}
	ca, err := ssh.NewSignerFromKey(caKey)
	if err != nil {
		return "", nil, err
	}
	_, session, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return "", nil, err
	}
	signer, err := ssh.NewSignerFromKey(session)
	if err != nil {
		return "", nil, err
	}
	cert := &ssh.Certificate{
		Key: signer.PublicKey(), CertType: ssh.UserCert, KeyId: id, ValidPrincipals: []string{id},
		ValidAfter: uint64(now.Unix()), ValidBefore: uint64(now.Add(ttl).Unix()),
		Permissions: ssh.Permissions{CriticalOptions: map[string]string{"force-command": commandFor(id)}},
	}
	if err = cert.SignCert(rand.Reader, ca); err != nil {
		return "", nil, err
	}
	// Only the single-use client seed and its signed certificate cross the private RPC.
	token := base64.RawStdEncoding.EncodeToString(append(session.Seed(), cert.Marshal()...))
	return token, trustEntry(id, ca.PublicKey()), nil
}

func parseSSHKey(token string) (ssh.Signer, error) {
	invalid := errors.New("invalid SSH transfer credential")
	if len(token) > 4096 {
		return nil, invalid
	}
	data, err := base64.RawStdEncoding.DecodeString(token)
	if err != nil || len(data) <= ed25519.SeedSize {
		return nil, invalid
	}
	key, err := ssh.ParsePublicKey(data[ed25519.SeedSize:])
	if err != nil {
		return nil, invalid
	}
	cert, ok := key.(*ssh.Certificate)
	if !ok || cert.CertType != ssh.UserCert || cert.SignatureKey.Type() != ssh.KeyAlgoED25519 ||
		!leaseID.MatchString(cert.KeyId) || !slices.Equal(cert.ValidPrincipals, []string{cert.KeyId}) ||
		cert.ValidBefore <= cert.ValidAfter || cert.ValidBefore-cert.ValidAfter > uint64(maxLease/time.Second) ||
		len(cert.Extensions) != 0 || len(cert.CriticalOptions) != 1 || cert.CriticalOptions["force-command"] != commandFor(cert.KeyId) {
		return nil, invalid
	}
	// The receiving sshd enforces the expiry using its own clock.
	checker := ssh.CertChecker{SupportedCriticalOptions: []string{"force-command"}, Clock: func() time.Time { return time.Unix(int64(cert.ValidAfter), 0) }}
	if checker.CheckCert(cert.KeyId, cert) != nil {
		return nil, invalid
	}
	signer, err := ssh.NewSignerFromKey(ed25519.NewKeyFromSeed(data[:ed25519.SeedSize]))
	if err != nil {
		return nil, invalid
	}
	return ssh.NewCertSigner(cert, signer)
}

func checkRootPath(path string, dir bool) error {
	fi, err := os.Lstat(path)
	if err != nil {
		return err
	}
	st, ok := fi.Sys().(*syscall.Stat_t)
	if !ok || st.Uid != 0 || fi.Mode().Perm()&0022 != 0 || fi.IsDir() != dir || (!dir && !fi.Mode().IsRegular()) {
		return errors.New("unsafe SSH transfer permissions")
	}
	return nil
}

func checkHome() error {
	for _, path := range []string{"/var/lib", transferHome, filepath.Dir(transferKeys)} {
		if err := checkRootPath(path, true); err != nil {
			return err
		}
	}
	return nil
}

func removeTrust(path string, expected []byte) error {
	if err := checkRootPath(path, false); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	entry, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	key, _, options, _, err := ssh.ParseAuthorizedKey(entry)
	if err != nil || key.Type() != ssh.KeyAlgoED25519 || len(options) != 4 {
		return errors.New("unmanaged SSH transfer keys")
	}
	id := strings.TrimSuffix(strings.TrimPrefix(options[2], `principals="`), `"`)
	if !leaseID.MatchString(id) || !bytes.Equal(entry, trustEntry(id, key)) {
		return errors.New("unmanaged SSH transfer keys")
	}
	if expected != nil && !bytes.Equal(expected, entry) {
		return nil
	}
	return os.Remove(path)
}

// CleanupSSH removes only the exact service-generated CA from a previous process.
func CleanupSSH() error {
	trustLock.Lock()
	defer trustLock.Unlock()
	if err := checkHome(); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	return errors.Join(removeTrust(transferKeys, nil), removeTrust(transferKeys+".cloudhost-tmp", nil))
}

func (lease *sshLease) Close() error {
	trustLock.Lock()
	defer trustLock.Unlock()
	if err := checkHome(); err != nil {
		return err
	}
	return removeTrust(transferKeys, lease.trust)
}

func installTrust(path string, entry []byte) error {
	// Publish the complete line in one operation. Never overwrite another file.
	tmp := path + ".cloudhost-tmp"
	f, err := os.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	defer os.Remove(tmp)
	_, writeErr := f.Write(entry)
	if err = errors.Join(writeErr, f.Chmod(0644), f.Sync(), f.Close()); err != nil {
		return err
	}
	return os.Link(tmp, path)
}

func sshConfig(data string) (map[string][]string, error) {
	settings := make(map[string][]string)
	for line := range strings.SplitSeq(data, "\n") {
		fields := strings.Fields(line)
		if len(fields) >= 2 {
			settings[fields[0]] = append(settings[fields[0]], fields[1:]...)
		}
	}
	if !slices.Contains(settings["pubkeyauthentication"], "yes") || !slices.Contains(settings["forcecommand"], "none") {
		return nil, errors.New("sshd does not allow certificate commands")
	}
	for _, name := range settings["authorizedkeysfile"] {
		switch name {
		case ".ssh/authorized_keys", "%h/.ssh/authorized_keys", transferKeys:
			return settings, nil
		}
	}
	return nil, errors.New("sshd does not read the transfer account authorized_keys")
}

func hostFingerprint(paths []string) (string, error) {
	for _, path := range paths {
		if !filepath.IsAbs(path) {
			continue
		}
		data, err := os.ReadFile(path + ".pub")
		if err != nil {
			continue
		}
		key, _, _, _, err := ssh.ParseAuthorizedKey(data)
		if err == nil && key.Type() == ssh.KeyAlgoED25519 {
			return ssh.FingerprintSHA256(key), nil
		}
	}
	return "", errors.New("sshd requires a readable Ed25519 host public key")
}

func listenAddresses(bind []string, ips []net.IP) (uint32, []string, error) {
	var port uint32
	var addresses []string
	for _, addr := range bind {
		host, p, err := net.SplitHostPort(addr)
		if err != nil {
			continue
		}
		n, err := strconv.ParseUint(p, 10, 16)
		if err != nil || n == 0 {
			continue
		}
		ip := net.ParseIP(host)
		if ip == nil {
			continue
		}
		for _, candidate := range ips {
			if !candidate.IsGlobalUnicast() || (!ip.Equal(candidate) && !(ip.IsUnspecified() && (ip.To4() == nil) == (candidate.To4() == nil))) {
				continue
			}
			if port != 0 && port != uint32(n) {
				return 0, nil, errors.New("ambiguous sshd listen ports")
			}
			port = uint32(n)
			if !slices.Contains(addresses, candidate.String()) {
				addresses = append(addresses, candidate.String())
			}
		}
	}
	if len(addresses) == 0 {
		return 0, nil, errors.New("no reachable SSH listen address")
	}
	return port, addresses, nil
}

func hostIPs() ([]net.IP, error) {
	interfaces, err := net.Interfaces()
	if err != nil {
		return nil, err
	}
	var ips []net.IP
	for _, nic := range interfaces {
		if nic.Flags&net.FlagUp == 0 || nic.Flags&net.FlagLoopback != 0 || strings.HasPrefix(nic.Name, "hc") || strings.HasPrefix(nic.Name, "docker") || strings.HasPrefix(nic.Name, "br-") || strings.HasPrefix(nic.Name, "veth") {
			continue
		}
		addrs, err := nic.Addrs()
		if err != nil {
			return nil, err
		}
		for _, addr := range addrs {
			if ip, ok := addr.(*net.IPNet); ok {
				ips = append(ips, ip.IP)
			}
		}
	}
	return ips, nil
}

func prepareSSH(ctx context.Context, id string, ttl time.Duration) (*sshLease, error) {
	account, err := user.Lookup(transferUser)
	if err != nil {
		return nil, err
	}
	uid, err := strconv.Atoi(account.Uid)
	if err != nil || uid <= 0 || account.HomeDir != transferHome {
		return nil, errors.New("invalid transfer account")
	}
	data, err := exec.CommandContext(ctx, "/usr/sbin/sshd", "-T", "-C", "user="+transferUser+",host=localhost,addr=127.0.0.1").Output()
	if err != nil {
		return nil, fmt.Errorf("inspect sshd: %w", err)
	}
	cfg, err := sshConfig(string(data))
	if err != nil {
		return nil, err
	}
	fp, err := hostFingerprint(cfg["hostkey"])
	if err != nil {
		return nil, err
	}
	ips, err := hostIPs()
	if err != nil {
		return nil, err
	}
	port, addresses, err := listenAddresses(cfg["listenaddress"], ips)
	if err != nil {
		return nil, err
	}
	trustLock.Lock()
	defer trustLock.Unlock()
	if err = checkHome(); err != nil {
		return nil, err
	}
	if err = ctx.Err(); err != nil {
		return nil, err
	}
	token, trust, err := issueSSH(id, ttl, time.Now())
	if err != nil {
		return nil, err
	}
	if err = installTrust(transferKeys, trust); err != nil {
		return nil, err
	}
	return &sshLease{token: token, fingerprint: fp, port: port, addresses: addresses, uid: uid, trust: trust}, nil
}
