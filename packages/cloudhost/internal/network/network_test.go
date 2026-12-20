package network

import (
	"context"
	"fmt"
	"net/netip"
	"os"
	"regexp"
	"strings"
	"testing"
)

func TestAddresses(t *testing.T) {
	for _, id := range []string{"instance-1", "../escape", "; delete table inet filter", strings.Repeat("x", 1024)} {
		p := addresses(id)
		if p != addresses(id) || !regexp.MustCompile("^hc[0-9a-f]{12}$").MatchString(p.name) {
			t.Fatal(p)
		}
		gateway := netip.MustParseAddr(p.gateway)
		if !netip.MustParsePrefix("100.64.0.0/10").Contains(gateway) || gateway.Next().String() != p.guest || gateway.As4()[3]%4 != 1 {
			t.Fatal(p)
		}
	}
}

func TestRouteOwnership(t *testing.T) {
	p := addresses("sample")
	data := fmt.Sprintf(`[{"dst":"default"},{"dst":"%s/30","dev":"%s","scope":"link"},{"dst":"example"}]`, p.gateway, p.name)
	if _, err := p.routes([]byte(data)); err == nil {
		t.Fatal("invalid route accepted")
	}
	data = strings.Replace(data, `"dst":"example"`, `"dst":"8.8.8.0/24","scope":"link"`, 1)
	routes, err := p.routes([]byte(data))
	if err != nil || len(routes) != 1 || routes[0] != "8.8.8.0/24" {
		t.Fatal(routes, err)
	}
	for _, dst := range []string{"100.64.0.0/10", p.guest, p.gateway} {
		if _, err := p.routes([]byte(fmt.Sprintf(`[{"dst":"%s","dev":"other"}]`, dst))); err == nil {
			t.Fatal("conflict accepted", dst)
		}
	}
}

func TestRules(t *testing.T) {
	p := addresses("sample")
	rules := p.rules([]string{"8.8.8.0/24"})
	for _, s := range []string{"8.8.8.0/24", "169.254.0.0/16", "10.0.0.0/8", "100.64.0.0/10", "192.168.0.0/16", "172.16.0.0/12", "168.63.129.16", "meta nfproto != ipv4 drop", "fib daddr type local drop", "ip saddr != " + p.guest + " drop", `iifname "` + p.name + `" drop`, `oifname "` + p.name + `" drop`, "ct state established,related accept", "ip saddr " + p.guest + " masquerade"} {
		if !strings.Contains(rules, s) {
			t.Errorf("missing %q", s)
		}
	}
	if strings.Count(rules, "ip daddr @denied drop") != 2 || strings.Contains(rules, "flush ruleset") {
		t.Fatal(rules)
	}
}

func TestOfflineRules(t *testing.T) {
	p := addresses("sample")
	rules := p.offline()
	for _, match := range []string{"hook prerouting", "hook forward", "iifname " + fmt.Sprintf("%q", p.name) + " drop", "oifname " + fmt.Sprintf("%q", p.name) + " drop"} {
		if !strings.Contains(rules, match) {
			t.Errorf("missing %q", match)
		}
	}
	for _, forbidden := range []string{"masquerade", "established", "flush ruleset", "hc*"} {
		if strings.Contains(rules, forbidden) {
			t.Error(rules)
		}
	}
	if SetInternet(t.Context(), "", false) == nil {
		t.Fatal("empty instance ID accepted")
	}
}

func TestLinuxNetwork(t *testing.T) {
	if os.Getenv("HARNESS_NETWORK_TEST") != "1" {
		t.Skip("requires disposable Linux host with ip, nft and forwarding enabled")
	}
	ctx := context.Background()
	id := fmt.Sprintf("network-test-%d", os.Getpid())
	t.Cleanup(func() {
		if err := Remove(ctx, id); err != nil {
			t.Error(err)
		}
	})
	for range 2 {
		if _, err := Ensure(ctx, id, true); err != nil {
			t.Fatal(err)
		}
	}
	p := addresses(id)
	if _, err := run(ctx, "", "ip", "netns", "exec", p.name, "ping", "-c", "1", "-W", "2", "1.1.1.1"); err != nil {
		t.Fatal(err)
	}
	if _, err := run(ctx, "", "ip", "netns", "exec", p.name, "ping", "-c", "1", "-W", "1", p.gateway); err == nil {
		t.Fatal("host exposed")
	}
	for _, allow := range []bool{false, false, true} {
		if err := SetInternet(ctx, id, allow); err != nil {
			t.Fatal(err)
		}
		_, err := run(ctx, "", "ip", "netns", "exec", p.name, "ping", "-c", "1", "-W", "2", "1.1.1.1")
		if (err == nil) != allow {
			t.Fatalf("allow=%v ping error=%v", allow, err)
		}
	}
	if err := Remove(ctx, id); err != nil {
		t.Fatal(err)
	}
}
