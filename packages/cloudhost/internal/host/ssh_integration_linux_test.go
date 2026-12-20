//go:build linux && amd64

package host

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"testing"
	"time"

	"connectrpc.com/connect"
	pb "github.com/xlsft/harness/packages/cloudhost/gen/harness/cloudhost/v1"
	"github.com/xlsft/harness/packages/cloudhost/gen/harness/cloudhost/v1/cloudhostv1connect"
)

func startTransferHost(t *testing.T, root string) cloudhostv1connect.HostServiceClient {
	t.Helper()
	socket := filepath.Join(root, "api.sock")
	cmd := exec.CommandContext(t.Context(), "/usr/local/bin/harness-cloudhost", "-root", root, "-socket", socket)
	cmd.Stderr = os.Stderr
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
	})
	transport := &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "unix", socket)
	}}
	t.Cleanup(transport.CloseIdleConnections)
	client := cloudhostv1connect.NewHostServiceClient(&http.Client{Transport: transport, Timeout: 20 * time.Second}, "http://localhost")
	for n := 0; n < 100; n++ {
		if _, err := client.Inspect(t.Context(), connect.NewRequest(&pb.InspectRequest{})); err == nil {
			return client
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatal("HostService did not start")
	return nil
}

// TestSSHTransferIntegration runs only in a disposable container with sshd,
// the transfer account, the current cloudhost binary and an empty runsc list.
// Both independent HostService processes share only the container's SSH daemon.
func TestSSHTransferIntegration(t *testing.T) {
	if os.Getenv("HARNESS_TEST_SSH_TRANSFER") != "1" {
		t.Skip("requires a disposable OpenSSH container")
	}
	if _, err := os.Stat("/.dockerenv"); err != nil {
		t.Fatal("must run inside Docker")
	}
	from, to := t.TempDir(), t.TempDir()
	source, destination := startTransferHost(t, from), startTransferHost(t, to)
	ctx := t.Context()
	target := &pb.EnsureRequest{InstanceId: "disk1", ImageId: diskSpec.Image, Vcpu: diskSpec.CPU, RamGib: diskSpec.RAM, DiskGib: diskSpec.Disk}
	src, dst := filepath.Join(from, target.InstanceId), filepath.Join(to, target.InstanceId)
	send := func(probe bool, op string) {
		t.Helper()
		req := connect.NewRequest(&pb.ReceiveRequest{Target: target, OperationId: op, ProbeOnly: probe})
		lease, err := destination.Receive(ctx, req)
		if err != nil {
			t.Fatal(err)
		}
		if lease.Msg.Complete || len(lease.Msg.Addresses) == 0 || lease.Msg.Token == "" {
			t.Fatal("missing SSH lease")
		}
		input := &pb.SendRequest{InstanceId: target.InstanceId, Address: lease.Msg.Addresses[0], Port: lease.Msg.Port, Token: lease.Msg.Token, ProbeOnly: probe, Fingerprint: "wrong"}
		if _, err := source.Send(ctx, connect.NewRequest(input)); err == nil {
			t.Fatal("accepted mismatched host key")
		}
		input.Fingerprint = lease.Msg.Fingerprint
		if _, err := source.Send(ctx, connect.NewRequest(input)); err != nil {
			t.Fatal(err)
		}
		if _, err := os.Stat(transferKeys); !errors.Is(err, os.ErrNotExist) {
			t.Fatal("transfer trust was not revoked")
		}
		if _, err := source.Send(ctx, connect.NewRequest(input)); err == nil {
			t.Fatal("replayed consumed SSH credential")
		}
	}
	send(true, "probe")
	if _, err := os.Stat(dst); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("probe created instance")
	}
	if err := os.Mkdir(src, 0700); err != nil {
		t.Fatal(err)
	}
	metadata, err := json.Marshal(diskSpec)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(src, "instance.json"), metadata, 0600); err != nil {
		t.Fatal(err)
	}
	f, err := os.Create(filepath.Join(src, "disk.img"))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	const size = 1 << 30
	if err := f.Truncate(size); err != nil {
		t.Fatal(err)
	}
	payload := bytes.Repeat([]byte("cloudhost"), 1<<16)
	for _, offset := range []int64{0, size - int64(len(payload))} {
		if _, err := f.WriteAt(payload, offset); err != nil {
			t.Fatal(err)
		}
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}
	send(false, "move")
	done, err := destination.Receive(ctx, connect.NewRequest(&pb.ReceiveRequest{Target: target, OperationId: "move"}))
	if err != nil || !done.Msg.Complete || done.Msg.Token != "" {
		t.Fatalf("receipt replay failed: %v", err)
	}
	if _, err := destination.Receive(ctx, connect.NewRequest(&pb.ReceiveRequest{Target: target, OperationId: "another"})); connect.CodeOf(err) != connect.CodeAlreadyExists {
		t.Fatalf("unexpected collision result: %v", err)
	}
	for _, root := range []string{src, dst} {
		disk, err := os.Open(filepath.Join(root, "disk.img"))
		if err != nil {
			t.Fatal(err)
		}
		defer disk.Close()
		stat, err := disk.Stat()
		if err != nil || stat.Size() != size || stat.Sys().(*syscall.Stat_t).Blocks*512 > 8<<20 {
			t.Fatalf("invalid sparse layout in %s", root)
		}
		for _, offset := range []int64{0, size / 2, size - int64(len(payload))} {
			buf := make([]byte, len(payload))
			if _, err := disk.ReadAt(buf, offset); err != nil {
				t.Fatal(err)
			}
			want := payload
			if offset == size/2 {
				want = make([]byte, len(payload))
			}
			if !bytes.Equal(buf, want) {
				t.Fatalf("disk mismatch at %d in %s", offset, root)
			}
		}
	}
}
