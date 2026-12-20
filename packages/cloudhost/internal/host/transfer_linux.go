package host

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"connectrpc.com/connect"
	pb "github.com/xlsft/harness/packages/cloudhost/gen/harness/cloudhost/v1"
	"github.com/xlsft/harness/packages/cloudhost/internal/sandbox"
)

const (
	probeTTL    = 30 * time.Second
	transferTTL = 2 * time.Minute
)

type transferState struct {
	sync.Mutex
	incoming   *incoming
	sending    string
	cancelSend context.CancelFunc
}

type incoming struct {
	id, op   string
	spec     manifest
	listener net.Listener
	lease    *sshLease
	probe    bool
	active   bool
	ctx      context.Context
	cancel   context.CancelFunc
}

func (s *Service) cancelTransfer(id string, operation *string) {
	t := &s.transfers
	t.Lock()
	defer t.Unlock()
	if in := t.incoming; in != nil && in.id == id && (operation == nil || *operation == in.op) {
		in.cancel()
		if !in.active {
			in.close()
		}
		t.incoming = nil
	}
	if operation == nil && t.cancelSend != nil && t.sending == id {
		t.cancelSend()
	}
}

func loadDiskManifest(dir string) (manifest, error) {
	var m manifest
	b, err := os.ReadFile(filepath.Join(dir, "instance.json"))
	if err != nil {
		return m, err
	}
	err = json.Unmarshal(b, &m)
	return m, err
}

// An ACK can be lost after atomic publication. Never acknowledge a same-name
// disk unless both the durable operation receipt and its contents agree.
func published(dir, op string, spec manifest) (bool, error) {
	if _, err := os.Lstat(dir); errors.Is(err, os.ErrNotExist) {
		return false, nil
	} else if err != nil {
		return false, err
	}
	receipt, err := os.ReadFile(filepath.Join(dir, "transfer.id"))
	if err != nil || string(receipt) != op {
		return false, connect.NewError(connect.CodeAlreadyExists, errors.New("another instance occupies the destination"))
	}
	current, err := loadDiskManifest(dir)
	if err != nil {
		return false, err
	}
	fi, err := os.Lstat(filepath.Join(dir, "disk.img"))
	if err != nil {
		return false, err
	}
	if current != spec || !fi.Mode().IsRegular() || fi.Size() != int64(spec.Disk)<<30 {
		return false, connect.NewError(connect.CodeFailedPrecondition, errors.New("transferred instance changed"))
	}
	return true, nil
}

// Receive prepares a one-use SSH destination. Probes never acquire the
// instance lifecycle gate or read, mount or modify an instance disk.
func (s *Service) Receive(ctx context.Context, req *connect.Request[pb.ReceiveRequest]) (*connect.Response[pb.ReceiveResponse], error) {
	op, m := req.Msg.OperationId, req.Msg.Target
	if op == "" || len(op) > 256 || m == nil || !validID.MatchString(m.InstanceId) {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("invalid transfer request"))
	}
	spec := targetManifest(m, manifest{})
	if req.Msg.ProbeOnly {
		response, err := s.prepareTransfer(ctx, m.InstanceId, op, spec, true)
		if err != nil {
			return nil, failure(err)
		}
		return connect.NewResponse(response), nil
	}
	if err := validateTarget(m); err != nil {
		return nil, err
	}
	var out *pb.ReceiveResponse
	err := s.with(ctx, m.InstanceId, func(dir string) error {
		done, err := published(dir, op, spec)
		if err != nil {
			return err
		}
		if done {
			out = &pb.ReceiveResponse{Complete: true}
			return nil
		}
		live, err := sandbox.Running(ctx, m.InstanceId)
		if err != nil {
			return err
		}
		if live {
			return connect.NewError(connect.CodeFailedPrecondition, errors.New("destination busy"))
		}
		out, err = s.prepareTransfer(ctx, m.InstanceId, op, spec, false)
		return err
	})
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(out), nil
}

func (in *incoming) response() *pb.ReceiveResponse {
	return &pb.ReceiveResponse{Port: in.lease.port, Fingerprint: in.lease.fingerprint, Token: in.lease.token, Addresses: in.lease.addresses}
}

func (s *Service) prepareTransfer(ctx context.Context, id, op string, spec manifest, probe bool) (*pb.ReceiveResponse, error) {
	t := &s.transfers
	t.Lock()
	defer t.Unlock()
	if in := t.incoming; in != nil {
		if !in.active && in.id == id && in.op == op && in.spec == spec && in.probe == probe {
			return in.response(), nil
		}
		return nil, connect.NewError(connect.CodeResourceExhausted, errors.New("transfer already pending"))
	}
	ttl := transferTTL
	if probe {
		ttl = probeTTL
	}
	var nonce [16]byte
	rand.Read(nonce[:])
	key := hex.EncodeToString(nonce[:])
	lease, err := prepareSSH(ctx, key, ttl)
	if err != nil {
		return nil, err
	}
	listener, err := listenTransfer(key, lease.uid)
	if err != nil {
		return nil, errors.Join(err, lease.Close())
	}
	// The request returns before the source connects. Delete, lease expiration
	// and stream completion each terminate the independently owned receiver.
	life, cancel := context.WithTimeout(context.Background(), ttl+transferTimeout)
	in := &incoming{id: id, op: op, spec: spec, probe: probe, listener: listener, lease: lease, ctx: life, cancel: cancel}
	t.incoming = in
	go s.acceptTransfer(in, ttl)
	return in.response(), nil
}

func (in *incoming) close() error {
	in.listener.Close()
	if err := in.lease.Close(); err != nil {
		log.Print("could not close SSH transfer lease")
		return err
	}
	return nil
}

func (s *Service) acceptTransfer(in *incoming, ttl time.Duration) {
	t := &s.transfers
	defer func() {
		t.Lock()
		defer t.Unlock()
		in.cancel()
		if t.incoming == in {
			if !in.active {
				in.close()
			}
			t.incoming = nil
		}
	}()
	timer := time.AfterFunc(ttl, func() {
		t.Lock()
		defer t.Unlock()
		if t.incoming == in && !in.active {
			in.cancel()
			in.close()
			t.incoming = nil
		}
	})
	defer timer.Stop()
	conn, err := in.listener.Accept()
	if err != nil {
		return
	}
	defer conn.Close()
	stop := context.AfterFunc(in.ctx, func() { conn.Close() })
	defer stop()
	conn.SetDeadline(time.Now().Add(handshakeTimeout))
	expected := proof(in.lease.token, in.id, in.probe)
	var got [sha256.Size]byte
	if _, err := io.ReadFull(conn, got[:]); err != nil || subtle.ConstantTimeCompare(got[:], expected[:]) != 1 {
		return
	}
	t.Lock()
	if t.incoming != in || in.ctx.Err() != nil {
		t.Unlock()
		return
	}
	in.active = true
	err = in.close()
	t.Unlock()
	if err != nil {
		return
	}
	if in.probe {
		var extra [1]byte
		if n, err := conn.Read(extra[:]); n != 0 || err != io.EOF {
			return
		}
	} else {
		conn.SetDeadline(time.Now().Add(transferTimeout))
		err = s.with(in.ctx, in.id, func(dir string) error {
			if err := in.ctx.Err(); err != nil {
				return err
			}
			if _, err := conn.Write([]byte{1}); err != nil {
				return err
			}
			return receiveDisk(in.ctx, dir, in.spec, in.op, conn)
		})
		if err != nil {
			return
		}
	}
	t.Lock()
	if t.incoming == in {
		t.incoming = nil
	}
	t.Unlock()
	conn.Write([]byte{2})
}

// Send performs a credentialed preflight or streams a stopped instance. The
// caller retains the source until the destination confirms disk publication.
func (s *Service) Send(ctx context.Context, req *connect.Request[pb.SendRequest]) (*connect.Response[pb.SendResponse], error) {
	m := req.Msg
	if !validID.MatchString(m.InstanceId) || m.Port == 0 || m.Port > 65535 || m.Address == "" || len(m.Address) > 253 || strings.ContainsAny(m.Address, " /\t\n\r[]") || m.Fingerprint == "" || m.Token == "" {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("invalid transfer address or credential"))
	}
	if m.ProbeOnly {
		if err := sendStream(ctx, m, nil); err != nil {
			return nil, connect.NewError(connect.CodeUnavailable, errors.New("SSH transfer probe failed"))
		}
	} else {
		err := s.with(ctx, m.InstanceId, func(dir string) error {
			ctx, cancel := context.WithTimeout(ctx, transferTimeout)
			t := &s.transfers
			t.Lock()
			t.sending = m.InstanceId
			t.cancelSend = cancel
			t.Unlock()
			defer func() {
				cancel()
				t.Lock()
				t.sending = ""
				t.cancelSend = nil
				t.Unlock()
			}()
			spec, err := loadDiskManifest(dir)
			if err != nil {
				return err
			}
			if err := sendStream(ctx, m, func(w io.Writer) error { return sendDisk(ctx, dir, spec, w) }); err != nil {
				return connect.NewError(connect.CodeUnavailable, errors.New("SSH disk transfer failed"))
			}
			return nil
		})
		if err != nil {
			return nil, err
		}
	}
	return connect.NewResponse(&pb.SendResponse{}), nil
}
