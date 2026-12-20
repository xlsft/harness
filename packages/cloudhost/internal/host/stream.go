package host

import (
	"context"
	"crypto/sha256"
	"errors"
	"io"
	"net"
	"strconv"
	"time"

	"connectrpc.com/connect"
	pb "github.com/xlsft/harness/packages/cloudhost/gen/harness/cloudhost/v1"
	"golang.org/x/crypto/ssh"
)

const (
	transferTimeout  = 2 * time.Hour
	handshakeTimeout = 4 * time.Second
)

// A local process with the transfer UID must also prove possession of the
// ephemeral credential. The private key never travels in the data stream.
func proof(token, id string, probe bool) [sha256.Size]byte {
	return sha256.Sum256([]byte("harness-transfer-v1\x00" + id + "\x00" + strconv.FormatBool(probe) + "\x00" + token))
}

func sendStream(ctx context.Context, m *pb.SendRequest, write func(io.Writer) error) error {
	signer, err := parseSSHKey(m.Token)
	if err != nil {
		return connect.NewError(connect.CodeInvalidArgument, errors.New("invalid SSH credential"))
	}
	addr := net.JoinHostPort(m.Address, strconv.Itoa(int(m.Port)))
	conn, err := (&net.Dialer{Timeout: handshakeTimeout}).DialContext(ctx, "tcp", addr)
	if err != nil {
		return err
	}
	defer conn.Close()
	stop := context.AfterFunc(ctx, func() { conn.Close() })
	defer stop()
	conn.SetDeadline(time.Now().Add(handshakeTimeout))
	config := &ssh.ClientConfig{
		User:              transferUser,
		Auth:              []ssh.AuthMethod{ssh.PublicKeys(signer)},
		HostKeyAlgorithms: []string{ssh.KeyAlgoED25519},
		HostKeyCallback: func(_ string, _ net.Addr, key ssh.PublicKey) error {
			if ssh.FingerprintSHA256(key) != m.Fingerprint {
				return errors.New("SSH host key mismatch")
			}
			return nil
		},
	}
	c, ch, reqs, err := ssh.NewClientConn(conn, addr, config)
	if err != nil {
		return err
	}
	client := ssh.NewClient(c, ch, reqs)
	defer client.Close()
	session, err := client.NewSession()
	if err != nil {
		return err
	}
	defer session.Close()
	input, err := session.StdinPipe()
	if err != nil {
		return err
	}
	output, err := session.StdoutPipe()
	if err != nil {
		return err
	}
	if err = session.Start("harness-transfer"); err != nil {
		return err
	}
	header := proof(m.Token, m.InstanceId, m.ProbeOnly)
	if _, err = input.Write(header[:]); err != nil {
		return err
	}
	if write != nil {
		conn.SetDeadline(time.Now().Add(transferTimeout))
		if err = ack(output, 1); err != nil {
			return err
		}
		if err = write(input); err != nil {
			return err
		}
	}
	if err = input.Close(); err != nil {
		return err
	}
	if err = ack(output, 2); err != nil {
		return err
	}
	return session.Wait()
}

func ack(r io.Reader, want byte) error {
	var got [1]byte
	if _, err := io.ReadFull(r, got[:]); err != nil {
		return err
	}
	if got[0] != want {
		return errors.New("unexpected transfer acknowledgement")
	}
	return nil
}
