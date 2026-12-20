package network

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestDockerPosition(t *testing.T) {
	const chain = "-N DOCKER-USER\n"
	const deny = "-A DOCKER-USER -s 10.0.0.0/8 -j DROP\n"
	const end = "-A DOCKER-USER -j RETURN\n"
	for input, want := range map[string]int{
		"-N OTHER\n": 0, chain: 1, chain + end: 1, chain + deny: 2, chain + deny + end: 2,
		chain + deny + end + deny: 4, chain + deny + "-A DOCKER-USER -i other -j RETURN\n": 3,
	} {
		if got := dockerPosition(input); got != want {
			t.Errorf("%s: got %d, want %d", input, got, want)
		}
	}
}

func TestDockerLifecycle(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("PATH", dir)
	t.Setenv("STATE", dir)
	p := addresses("demo")
	ctx := context.Background()
	if err := p.docker(ctx, true); err != nil {
		t.Fatal(err)
	}
	const script = `#!/bin/sh
set -eu
cd "$STATE"
shift 2
if [ "$1" = "-S" ]; then
 echo "-N DOCKER-USER"
 echo "-A DOCKER-USER -s 192.168.0.0/16 -j DROP"
 echo "-A DOCKER-USER -j RETURN"
 exit 0
fi
op=$1
[ "$2" = "DOCKER-USER" ] || exit 2
shift 2
if [ "$op" = "-I" ]; then
 echo "$op $*" >> changes
 shift
fi
case "$1" in
 -i) file=in ;;
 -o) file=out ;;
 *) exit 2 ;;
esac
case "$op" in
 -C) [ -s "$file" ] && read -r line < "$file" && [ "$line" = "$*" ] ;;
 -I) echo "$*" > "$file" ;;
 -D) echo "$op $*" >> changes; : > "$file" ;;
 *) exit 2 ;;
esac
`
	if err := os.WriteFile(filepath.Join(dir, "iptables"), []byte(script), 0700); err != nil {
		t.Fatal(err)
	}
	for _, install := range []bool{true, true, false, false} {
		if err := p.docker(ctx, install); err != nil {
			t.Fatal(err)
		}
	}
	log, err := os.ReadFile(filepath.Join(dir, "changes"))
	if err != nil {
		t.Fatal(err)
	}
	lines := strings.Split(strings.TrimSpace(string(log)), "\n")
	if len(lines) != 4 {
		t.Fatal(lines)
	}
	for i, match := range []string{
		"-i " + p.name + " -s " + p.guest + "/32 -m conntrack --ctstate NEW,ESTABLISHED,RELATED",
		"-o " + p.name + " -d " + p.guest + "/32 -m conntrack --ctstate ESTABLISHED,RELATED",
	} {
		rule := match + " -m comment --comment harness-cloud-" + p.name + " -j ACCEPT"
		if lines[i] != []string{"-I 2 ", "-I 3 "}[i]+rule || lines[i+2] != "-D "+rule {
			t.Fatal(lines)
		}
	}
}
