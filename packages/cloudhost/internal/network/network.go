// Package network manages one private Linux network namespace per gVisor instance.
package network

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"net/netip"
	"os"
	"os/exec"
	"strings"
	"sync"
	"time"
)

var lock sync.Mutex

type pair struct {
	name, gateway, guest string
}

func addresses(id string) pair {
	h := sha256.Sum256([]byte(id))
	// One /30 in shared address space. Refuse collisions rather than hijacking a route.
	prefix := fmt.Sprintf("100.%d.%d.", 64+h[7]%64, h[8])
	return pair{fmt.Sprintf("hc%x", h[:6]), prefix + fmt.Sprint(h[9]&252+1), prefix + fmt.Sprint(h[9]&252+2)}
}

func run(ctx context.Context, input string, command string, args ...string) ([]byte, error) {
	cmd := exec.CommandContext(ctx, command, args...)
	cmd.Stdin = strings.NewReader(input)
	out, err := cmd.Output()
	if err != nil {
		var exit *exec.ExitError
		if errors.As(err, &exit) {
			return nil, fmt.Errorf("%s: %w: %s", command, err, strings.TrimSpace(string(exit.Stderr)))
		}
		return nil, err
	}
	return out, nil
}

func (p pair) rules(local []string) string {
	denied := []string{"0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/4", "240.0.0.0/4", "168.63.129.16"}
	// Replace only this instance's table in one nft transaction. Filter both before
	// and after DNAT so a published service cannot bypass the destination checks.
	return fmt.Sprintf(`add table inet %[1]s
delete table inet %[1]s
table inet %[1]s {
 set denied {
  type ipv4_addr
  flags interval
  auto-merge
  elements = { %[3]s }
 }
 chain early {
  type filter hook prerouting priority -310; policy accept;
  iifname "%[1]s" meta nfproto != ipv4 drop
  iifname "%[1]s" ip saddr != %[2]s drop
  iifname "%[1]s" ip daddr @denied drop
  iifname "%[1]s" fib daddr type local drop
 }
 chain inbound {
  type filter hook input priority -10; policy accept;
  iifname "%[1]s" drop
 }
 chain transit {
  type filter hook forward priority -10; policy accept;
  iifname "%[1]s" ip daddr @denied drop
  iifname "%[1]s" oifname "hc*" drop
  oifname "%[1]s" ct state established,related accept
  oifname "%[1]s" drop
 }
 chain outbound {
  type nat hook postrouting priority srcnat; policy accept;
  iifname "%[1]s" ip saddr %[2]s masquerade
 }
}
`, p.name, p.guest, strings.Join(append(denied, local...), ", "))
}

func (p pair) routes(data []byte) ([]string, error) {
	var rows []struct{ Dst, Dev, Scope string }
	if err := json.Unmarshal(data, &rows); err != nil {
		return nil, err
	}
	var local []string
	for _, r := range rows {
		if r.Dev == p.name || r.Dst == "default" || r.Dst == "0.0.0.0/0" {
			continue
		}
		prefix, err := netip.ParsePrefix(r.Dst)
		if err != nil {
			addr, err := netip.ParseAddr(r.Dst)
			if err != nil || !addr.Is4() {
				return nil, fmt.Errorf("invalid IPv4 route %q", r.Dst)
			}
			prefix = netip.PrefixFrom(addr, 32)
		}
		if prefix.Contains(netip.MustParseAddr(p.guest)) || prefix.Contains(netip.MustParseAddr(p.gateway)) {
			return nil, fmt.Errorf("address conflict with route %s", r.Dst)
		}
		if r.Scope == "link" {
			local = append(local, prefix.Masked().String())
		}
	}
	return local, nil
}

func exists(path string) (bool, error) {
	_, err := os.Stat(path)
	if errors.Is(err, os.ErrNotExist) {
		return false, nil
	}
	return err == nil, err
}

// SetInternet replaces only the instance firewall. A live sandbox owns its
// interface addresses, so reconfiguring the namespace would disrupt traffic.
func SetInternet(ctx context.Context, id string, allowInternet bool) error {
	lock.Lock()
	defer lock.Unlock()
	if id == "" {
		return errors.New("empty instance ID")
	}
	return addresses(id).apply(ctx, allowInternet)
}

func (p pair) apply(ctx context.Context, allowInternet bool) error {
	// Closing access must not depend on route discovery or NAT availability.
	if !allowInternet {
		_, err := run(ctx, p.offline(), "nft", "-f", "-")
		return err
	}
	local, err := p.localRoutes(ctx)
	if err != nil {
		return err
	}
	_, err = run(ctx, p.rules(local), "nft", "-f", "-")
	return err
}

func (p pair) localRoutes(ctx context.Context) ([]string, error) {
	data, err := run(ctx, "", "ip", "-j", "-4", "route", "show", "table", "all")
	if err != nil {
		return nil, err
	}
	return p.routes(data)
}

func (p pair) offline() string {
	return fmt.Sprintf(`add table inet %[1]s
delete table inet %[1]s
table inet %[1]s {
 chain early {
  type filter hook prerouting priority -310; policy accept;
  iifname "%[1]s" drop
 }
 chain transit {
  type filter hook forward priority -10; policy accept;
  oifname "%[1]s" drop
 }
}
`, p.name)
}

// Ensure returns the network namespace path after applying isolation and NAT.
// Call before start, never while runsc owns the interface.
// IPv4 forwarding must already be enabled by the host administrator.
func Ensure(ctx context.Context, id string, allowInternet bool) (string, error) {
	lock.Lock()
	defer lock.Unlock()
	if id == "" {
		return "", errors.New("empty instance ID")
	}
	f, err := os.ReadFile("/proc/sys/net/ipv4/ip_forward")
	if err != nil {
		return "", err
	}
	if strings.TrimSpace(string(f)) != "1" {
		return "", errors.New("host requires net.ipv4.ip_forward=1")
	}
	p := addresses(id)
	path := "/run/netns/" + p.name
	ns, err := exists(path)
	if err != nil {
		return "", err
	}
	link, err := exists("/sys/class/net/" + p.name)
	if err != nil {
		return "", err
	}
	if link && !ns {
		return "", errors.New("orphaned host network interface")
	}
	if !allowInternet {
		if _, err := p.localRoutes(ctx); err != nil {
			return "", err
		}
	}
	if err := p.apply(ctx, allowInternet); err != nil {
		return "", err
	}
	// Restore addressing on restart: runsc can take addresses out of the
	// namespace while its userspace network stack owns the interface.
	var steps []string
	if !ns {
		steps = append(steps, "netns add "+p.name)
	}
	if !link {
		steps = append(steps, "link add "+p.name+" type veth peer name eth0 netns "+p.name)
	}
	guest := "-n " + p.name + " "
	steps = append(steps,
		"addr replace "+p.gateway+"/30 dev "+p.name,
		guest+"addr replace "+p.guest+"/30 dev eth0",
		"link set "+p.name+" up",
		guest+"link set lo up",
		guest+"link set eth0 up",
		guest+"route replace default via "+p.gateway)
	for _, step := range steps {
		if _, err := run(ctx, "", "ip", strings.Fields(step)...); err != nil {
			cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
			defer cancel()
			return "", errors.Join(err, p.remove(cleanup))
		}
	}
	if err := p.docker(ctx, true); err != nil {
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
		defer cancel()
		return "", errors.Join(err, p.remove(cleanup))
	}
	return path, nil
}

// Remove tears down the veth before removing the packet filter. Safe to repeat.
func Remove(ctx context.Context, id string) error {
	lock.Lock()
	defer lock.Unlock()
	if id == "" {
		return errors.New("empty instance ID")
	}
	return addresses(id).remove(ctx)
}

func (p pair) remove(ctx context.Context) error {
	link, err := exists("/sys/class/net/" + p.name)
	if err != nil {
		return err
	}
	if link {
		if _, err := run(ctx, "", "ip", "link", "delete", "dev", p.name); err != nil {
			return err
		}
	}
	ns, err := exists("/run/netns/" + p.name)
	if err != nil {
		return err
	}
	if ns {
		if _, err := run(ctx, "", "ip", "netns", "delete", p.name); err != nil {
			return err
		}
	}
	dockerErr := p.docker(ctx, false)
	_, err = run(ctx, fmt.Sprintf("add table inet %s\ndelete table inet %s\n", p.name, p.name), "nft", "-f", "-")
	return errors.Join(dockerErr, err)
}
