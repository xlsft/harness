package host

import (
	"testing"

	"connectrpc.com/connect"
	pb "github.com/xlsft/harness/packages/cloudhost/gen/harness/cloudhost/v1"
)

func TestWorkspacePreconditions(t *testing.T) {
	s := New(t.TempDir())
	request := connect.NewRequest(&pb.EnsureUserRequest{InstanceId: "guest", UserId: "account", Login: "root"})
	if _, err := s.EnsureUser(t.Context(), request); connect.CodeOf(err) != connect.CodeInvalidArgument {
		t.Fatal(err)
	}
	request.Msg.Login = "dev"
	if _, err := s.EnsureUser(t.Context(), request); connect.CodeOf(err) != connect.CodeNotFound {
		t.Fatal(err)
	}
	if _, err := s.Stop(t.Context(), connect.NewRequest(&pb.StopRequest{InstanceId: "absent"})); err != nil {
		t.Fatal(err)
	}
	spec := &pb.EnsureRequest{InstanceId: "guest", ImageId: "debian-12", Vcpu: 1, RamGib: 1, DiskGib: 2, SoftwareIds: []string{"podman"}}
	if err := validateTarget(spec); connect.CodeOf(err) != connect.CodeInvalidArgument {
		t.Fatal(err)
	}
	spec.ImageId = "debian-13"
	if err := validateTarget(spec); err != nil {
		t.Fatal(err)
	}
}
