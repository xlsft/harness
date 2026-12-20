package host

import (
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"errors"
	"io"
	"net"
	"strings"
	"testing"
	"time"

	pb "github.com/xlsft/harness/packages/cloudhost/gen/harness/cloudhost/v1"
	"golang.org/x/crypto/ssh"
)

func TestTransferStream(t *testing.T) {
	for _, mode := range []string{"probe", "disk", "wrong pin", "wrong ACK", "lost ACK"} {
		t.Run(mode, func(t *testing.T) {
			token, _, err := issueSSH(strings.Repeat("a", 32), time.Minute, time.Now())
			if err != nil {
				t.Fatal(err)
			}
			key, err := parseSSHKey(token)
			if err != nil {
				t.Fatal(err)
			}
			_, private, err := ed25519.GenerateKey(rand.Reader)
			if err != nil {
				t.Fatal(err)
			}
			host, err := ssh.NewSignerFromKey(private)
			if err != nil {
				t.Fatal(err)
			}
			config := &ssh.ServerConfig{PublicKeyCallback: func(conn ssh.ConnMetadata, k ssh.PublicKey) (*ssh.Permissions, error) {
				if conn.User() != transferUser || !bytes.Equal(k.Marshal(), key.PublicKey().Marshal()) {
					return nil, errors.New("unexpected identity")
				}
				return &ssh.Permissions{}, nil
			}}
			config.AddHostKey(host)
			listener, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			defer listener.Close()
			req := &pb.SendRequest{InstanceId: "vm-1", ProbeOnly: mode == "probe", Address: "127.0.0.1", Port: uint32(listener.Addr().(*net.TCPAddr).Port), Token: token, Fingerprint: ssh.FingerprintSHA256(host.PublicKey())}
			if mode == "wrong pin" {
				req.Fingerprint = "unexpected"
			}
			payload := bytes.Repeat([]byte("disk"), 16384)
			done := make(chan error, 1)
			go func() {
				done <- func() error {
					conn, err := listener.Accept()
					if err != nil {
						return err
					}
					defer conn.Close()
					conn.SetDeadline(time.Now().Add(8 * time.Second))
					server, channels, requests, err := ssh.NewServerConn(conn, config)
					if err != nil {
						return err
					}
					defer server.Close()
					go ssh.DiscardRequests(requests)
					next, ok := <-channels
					if !ok || next.ChannelType() != "session" {
						return errors.New("missing session")
					}
					ch, requests, err := next.Accept()
					if err != nil {
						return err
					}
					defer ch.Close()
					exec, ok := <-requests
					if !ok || exec.Type != "exec" {
						return errors.New("missing command")
					}
					if err := exec.Reply(true, nil); err != nil {
						return err
					}
					header := proof(token, req.InstanceId, req.ProbeOnly)
					input := make([]byte, len(header))
					if _, err = io.ReadFull(ch, input); err != nil || !bytes.Equal(input, header[:]) {
						return errors.New("invalid proof")
					}
					if !req.ProbeOnly {
						if _, err = ch.Write([]byte{1}); err != nil {
							return err
						}
					}
					data, err := io.ReadAll(ch)
					if err != nil {
						return err
					}
					if req.ProbeOnly && len(data) != 0 || !req.ProbeOnly && !bytes.Equal(data, payload) {
						return errors.New("unexpected payload")
					}
					if mode == "lost ACK" {
						return nil
					}
					code := byte(2)
					if mode == "wrong ACK" {
						code = 1
					}
					if _, err = ch.Write([]byte{code}); err != nil {
						return err
					}
					_, err = ch.SendRequest("exit-status", false, []byte{0, 0, 0, 0})
					return err
				}()
			}()
			var stream func(io.Writer) error
			written := false
			if !req.ProbeOnly {
				stream = func(w io.Writer) error { written = true; _, err := w.Write(payload); return err }
			}
			err = sendStream(t.Context(), req, stream)
			peerErr := <-done
			if mode == "wrong pin" {
				if err == nil || written || peerErr == nil {
					t.Fatal("accepted a mismatched host key")
				}
				return
			}
			if peerErr != nil {
				t.Fatal(peerErr)
			}
			if mode == "probe" || mode == "disk" {
				if err != nil {
					t.Fatal(err)
				}
			} else if err == nil {
				t.Fatal("accepted incomplete transfer")
			}
		})
	}
}

func TestProofScope(t *testing.T) {
	a := proof("token", "vm", true)
	if a == proof("token", "vm", false) || a == proof("token", "vm2", true) || a == proof("other", "vm", true) {
		t.Fatal("proof shared between distinct transfers")
	}
}
