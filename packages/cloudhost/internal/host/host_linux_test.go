package host

import (
	"connectrpc.com/connect"
	pb "github.com/xlsft/harness/packages/cloudhost/gen/harness/cloudhost/v1"
	"testing"
)

func TestInvalidRequests(t *testing.T) {
	s := New(t.TempDir())
	for _, id := range []string{"", "..", "/etc", "foo/..", ".a", "--help", "foo\n"} {
		_, err := s.Delete(t.Context(), connect.NewRequest(&pb.DeleteRequest{InstanceId: id}))
		if connect.CodeOf(err) != connect.CodeInvalidArgument {
			t.Fatalf("unsafe ID %q: %v", id, err)
		}
	}
	for _, spec := range []*pb.EnsureRequest{{InstanceId: "ok", ImageId: "/etc/passwd", Vcpu: 1, RamGib: 1, DiskGib: 1}, {InstanceId: "ok", ImageId: "debian-12"}} {
		if _, err := s.Ensure(t.Context(), connect.NewRequest(spec)); connect.CodeOf(err) != connect.CodeInvalidArgument {
			t.Fatalf("invalid spec: %v", err)
		}
	}
	if _, err := s.Status(t.Context(), connect.NewRequest(&pb.StatusRequest{InstanceId: "missing"})); connect.CodeOf(err) != connect.CodeNotFound {
		t.Fatal(err)
	}
	if _, err := s.Delete(t.Context(), connect.NewRequest(&pb.DeleteRequest{InstanceId: "missing"})); err != nil {
		t.Fatal(err)
	}
}

func TestDeleteRejectsForeignTransfer(t *testing.T) {
	s := New(t.TempDir())
	requested := "transfer-1"
	req := connect.NewRequest(&pb.DeleteRequest{InstanceId: "guest", TransferId: &requested})
	if _, err := s.Delete(t.Context(), req); err != nil {
		t.Fatal(err)
	}
	dir := s.Root + "/guest"
	makeDisk(t, dir, "unrelated")
	if _, err := s.Delete(t.Context(), req); connect.CodeOf(err) != connect.CodeFailedPrecondition {
		t.Fatal(err)
	}
	expectDisk(t, dir, "unrelated")
	requested = ""
	if _, err := s.Delete(t.Context(), req); connect.CodeOf(err) != connect.CodeInvalidArgument {
		t.Fatal(err)
	}
	expectDisk(t, dir, "unrelated")
}
