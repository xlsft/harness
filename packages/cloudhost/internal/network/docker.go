package network

import (
	"context"
	"errors"
	"os/exec"
	"strconv"
	"strings"
)

// Docker can set FORWARD to DROP. Keep all operator rules ahead of ours and
// insert immediately before Docker's trailing RETURN, or append if absent.
func dockerPosition(list string) int {
	found := false
	position := 1
	last := ""
	for _, line := range strings.Split(list, "\n") {
		switch {
		case line == "-N DOCKER-USER":
			found = true
		case strings.HasPrefix(line, "-A DOCKER-USER "):
			last = line
			position++
		}
	}
	if !found {
		return 0
	}
	if last == "-A DOCKER-USER -j RETURN" {
		position--
	}
	return position
}

func (p pair) docker(ctx context.Context, install bool) error {
	path, err := exec.LookPath("iptables")
	if errors.Is(err, exec.ErrNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	list, err := run(ctx, "", path, "-w", "5", "-S")
	if err != nil {
		return err
	}
	pos := dockerPosition(string(list))
	if pos == 0 {
		return nil
	}
	for _, match := range [][]string{
		{"-i", p.name, "-s", p.guest + "/32", "-m", "conntrack", "--ctstate", "NEW,ESTABLISHED,RELATED"},
		{"-o", p.name, "-d", p.guest + "/32", "-m", "conntrack", "--ctstate", "ESTABLISHED,RELATED"},
	} {
		rule := append(match, "-m", "comment", "--comment", "harness-cloud-"+p.name, "-j", "ACCEPT")
		_, err := run(ctx, "", path, append([]string{"-w", "5", "-C", "DOCKER-USER"}, rule...)...)
		if err != nil {
			var exit *exec.ExitError
			if !errors.As(err, &exit) || exit.ExitCode() != 1 {
				return err
			}
		}
		if install == (err == nil) {
			continue
		}
		args := []string{"-w", "5", "-D", "DOCKER-USER"}
		if install {
			args = []string{"-w", "5", "-I", "DOCKER-USER", strconv.Itoa(pos)}
			pos++
		}
		if _, err := run(ctx, "", path, append(args, rule...)...); err != nil {
			return err
		}
	}
	return nil
}
