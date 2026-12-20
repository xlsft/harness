package host

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"connectrpc.com/connect"
	pb "github.com/xlsft/harness/packages/cloudhost/gen/harness/cloudhost/v1"
)

func TestTransferReceipt(t *testing.T) {
	root := t.TempDir()
	s := New(root)
	dir := filepath.Join(root, "sample")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	target := &pb.EnsureRequest{InstanceId: "sample", ImageId: "debian-12", Vcpu: 2, RamGib: 4, DiskGib: 1}
	data, err := json.Marshal(manifest{Image: target.ImageId, CPU: 2, RAM: 4, Disk: 1})
	if err != nil {
		t.Fatal(err)
	}
	for name, content := range map[string][]byte{"instance.json": data, "disk.img": nil, "transfer.id": []byte("move-1")} {
		if err := os.WriteFile(filepath.Join(dir, name), content, 0600); err != nil {
			t.Fatal(err)
		}
	}
	req := connect.NewRequest(&pb.ReceiveRequest{OperationId: "move-1", Target: target})
	if _, err := s.Receive(t.Context(), req); connect.CodeOf(err) != connect.CodeFailedPrecondition {
		t.Fatal("empty destination was accepted", err)
	}
	if err := os.Truncate(filepath.Join(dir, "disk.img"), 1<<30); err != nil {
		t.Fatal(err)
	}
	response, err := s.Receive(t.Context(), req)
	if err != nil || !response.Msg.Complete || response.Msg.Token != "" {
		t.Fatal("retry failed", err)
	}
	offline := false
	target.AllowInternet = &offline
	if _, err := s.Receive(t.Context(), req); connect.CodeOf(err) != connect.CodeFailedPrecondition {
		t.Fatal("changed internet policy was accepted", err)
	}
	target.AllowInternet = nil
	target.RamGib++
	if _, err := s.Receive(t.Context(), req); connect.CodeOf(err) != connect.CodeFailedPrecondition {
		t.Fatal("changed spec was accepted", err)
	}
	req.Msg.OperationId = "move-2"
	if _, err := s.Receive(t.Context(), req); connect.CodeOf(err) != connect.CodeAlreadyExists {
		t.Fatal("foreign receipt was accepted", err)
	}
}

func TestTransferCancelScope(t *testing.T) {
	s := New(t.TempDir())
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	op := "move"
	in := &incoming{id: "sample", op: op, ctx: ctx, cancel: cancel, active: true}
	s.transfers.incoming = in
	other := "other"
	s.cancelTransfer(in.id, &other)
	s.cancelTransfer("another", &op)
	if ctx.Err() != nil {
		t.Fatal("cancelled unrelated operation")
	}
	s.cancelTransfer(in.id, &op)
	if ctx.Err() == nil || s.transfers.incoming != nil {
		t.Fatal("receiver not cancelled")
	}
}
