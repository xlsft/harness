package session

import "testing"

func TestServerBindings(t *testing.T) {
	root := t.TempDir()
	added, err := BindServer(root, "a", "HTTPS://Work.Example/")
	if err != nil || !added {
		t.Fatalf("bind: %v %v", added, err)
	}
	if got := ReadServerBindings(root)["a"]; got != "https://work.example" {
		t.Fatalf("normalized binding %q", got)
	}
	// A session already bound stays where it was.
	if added, err := BindServer(root, "a", "https://hobby.example"); err != nil || added {
		t.Fatalf("rebind: %v %v", added, err)
	}

	bindings, n, err := BindUnboundSessions(root, "https://Hobby.Example/", []string{"a", "b", "b", ""})
	if err != nil || n != 1 {
		t.Fatalf("migrate: %d %v", n, err)
	}
	if bindings["a"] != "https://work.example" || bindings["b"] != "https://hobby.example" {
		t.Fatalf("bindings %v", bindings)
	}
}
