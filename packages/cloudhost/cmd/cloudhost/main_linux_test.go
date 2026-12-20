package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestProtectedListener(t *testing.T) {
	if l, err := listen("", "127.0.0.1:0", "", "", ""); err == nil {
		l.Close()
		t.Fatal("unauthenticated listener")
	}
	name := filepath.Join(t.TempDir(), "host.sock")
	l, err := listen(name, "", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	st, err := os.Stat(name)
	if err != nil || st.Mode().Perm() != 0660 {
		t.Fatalf("socket: %v %v", st, err)
	}
	if _, err = listen(name, "", "", "", ""); err == nil {
		t.Fatal("replaced live socket")
	}
}
