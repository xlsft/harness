package host

import (
	"context"
	"errors"
	"io"
	"net"
	"os"
	"os/user"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
)

const transferSocketDir = "/run/harness-transfer"

func socketPath(dir, id string) (string, error) {
	if !leaseID.MatchString(id) {
		return "", errors.New("invalid transfer ID")
	}
	return filepath.Join(dir, id+".sock"), nil
}

type transferListener struct {
	*net.UnixListener
	uid int
}

func verifyPeer(c *net.UnixConn, uid int) error {
	raw, err := c.SyscallConn()
	if err != nil {
		return err
	}
	var cred *syscall.Ucred
	var cause error
	if err := raw.Control(func(fd uintptr) {
		cred, cause = syscall.GetsockoptUcred(int(fd), syscall.SOL_SOCKET, syscall.SO_PEERCRED)
	}); err != nil {
		return err
	}
	if cause != nil {
		return cause
	}
	if cred == nil || int(cred.Uid) != uid {
		return errors.New("unexpected transfer socket peer")
	}
	return nil
}

func (l *transferListener) Accept() (net.Conn, error) {
	conn, err := l.AcceptUnix()
	if err != nil {
		return nil, err
	}
	if err := verifyPeer(conn, l.uid); err != nil {
		conn.Close()
		return nil, err
	}
	return conn, nil
}

func listenTransfer(id string, uid int) (net.Listener, error) {
	if uid <= 0 || uint64(uid) >= 1<<32-1 {
		return nil, errors.New("invalid transfer UID")
	}
	path, err := socketPath(transferSocketDir, id)
	if err != nil {
		return nil, err
	}
	// The SSH account can traverse the directory, but cannot enumerate,
	// replace or unlink leases. Never relax access to the API socket.
	if err := os.Mkdir(transferSocketDir, 0711); err != nil && !errors.Is(err, os.ErrExist) {
		return nil, err
	}
	if err := checkTransferDir(); err != nil {
		return nil, err
	}
	if err := os.Chmod(transferSocketDir, 0711); err != nil {
		return nil, err
	}
	return openTransferSocket(path, uid)
}

func checkTransferDir() error {
	var st syscall.Stat_t
	if err := syscall.Lstat(transferSocketDir, &st); err != nil {
		return err
	}
	if st.Uid != 0 || st.Mode&syscall.S_IFMT != syscall.S_IFDIR || st.Mode&0022 != 0 {
		return errors.New("unsafe transfer directory")
	}
	return nil
}

// CleanupTransferSockets removes stale SSH forwarding sockets before the
// daemon begins issuing leases. Other entries must be left untouched.
func CleanupTransferSockets() error {
	if err := checkTransferDir(); errors.Is(err, os.ErrNotExist) {
		return nil
	} else if err != nil {
		return err
	}
	return removeTransferSockets(transferSocketDir)
}

func removeTransferSockets(dir string) error {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		id, ok := strings.CutSuffix(entry.Name(), ".sock")
		if !ok || !leaseID.MatchString(id) || entry.Type()&os.ModeSocket == 0 {
			continue
		}
		if err := os.Remove(filepath.Join(dir, entry.Name())); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	return nil
}

func openTransferSocket(path string, uid int) (net.Listener, error) {
	l, err := net.ListenUnix("unix", &net.UnixAddr{Name: path, Net: "unix"})
	if err != nil {
		return nil, err
	}
	if err := os.Chmod(path, 0600); err != nil {
		l.Close()
		return nil, err
	}
	if err := os.Chown(path, uid, -1); err != nil {
		l.Close()
		return nil, err
	}
	return &transferListener{UnixListener: l, uid: uid}, nil
}

// Transfer runs the unprivileged SSH forced command. The lease ID comes
// from the forced command, never from SSH_ORIGINAL_COMMAND or the network.
func Transfer(ctx context.Context, id string) error {
	path, err := socketPath(transferSocketDir, id)
	if err != nil {
		return err
	}
	account, err := user.Lookup(transferUser)
	if err != nil || os.Getuid() == 0 || os.Getuid() != os.Geteuid() || account.Uid != strconv.Itoa(os.Getuid()) {
		return errors.New("transfer requires the harness-transfer account")
	}
	ctx, cancel := context.WithTimeout(ctx, transferTimeout)
	defer cancel()
	d := net.Dialer{Timeout: 5 * time.Second}
	conn, err := d.DialContext(ctx, "unix", path)
	if err != nil {
		return err
	}
	defer conn.Close()
	socket := conn.(*net.UnixConn)
	if err := verifyPeer(socket, 0); err != nil {
		return err
	}
	return forwardTransfer(ctx, socket, os.Stdin, os.Stdout)
}

// The forced command exits immediately when the receiver closes its output.
// A peer may wait for the initial handshake before sending any input.
func forwardTransfer(ctx context.Context, socket *net.UnixConn, stdin io.Reader, stdout io.Writer) error {
	defer socket.Close()
	input := make(chan error, 1)
	output := make(chan error, 1)
	go func() {
		_, err := io.Copy(socket, stdin)
		if err == nil {
			err = socket.CloseWrite()
		}
		input <- err
	}()
	go func() {
		_, err := io.Copy(stdout, socket)
		output <- err
	}()
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case err := <-input:
			if err != nil {
				return err
			}
		case err := <-output:
			return err
		}
	}
}
