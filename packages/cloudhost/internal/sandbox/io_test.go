package sandbox

import (
	"os"
	"path/filepath"
	"testing"
)

func TestDiskLimits(t *testing.T) {
	dir := t.TempDir()
	c := controller(dir)
	lim := DiskLimits{IOPS: 500, BytesPerSecond: 100 << 20}
	if err := c.limitDisk(2, lim); err == nil {
		t.Fatal("accepted missing controller")
	}
	if err := os.WriteFile(filepath.Join(dir, "io.max"), nil, 0600); err != nil {
		t.Fatal(err)
	}
	if err := c.limitDisk(2, lim); err != nil {
		t.Fatal(err)
	}
	if err := c.verify("io.max", "7:2 rbps=104857600 wbps=104857600 riops=500 wiops=500"); err != nil {
		t.Fatal(err)
	}
	if err := c.limitDisk(2, DiskLimits{}); err == nil {
		t.Fatal("accepted zero limits")
	}
	for table, want := range map[string]bool{
		"7:20 riops=1 wiops=1":                              false,
		"7:2 riops=1 wiops=10":                              false,
		"7:2 riops=1\n7:3 wiops=1":                          false,
		"8:2 riops=1 wiops=1\n7:2 wiops=1 rbps=max riops=1": true,
	} {
		if matchesDiskLimits(table, "7:2", "riops=1 wiops=1") != want {
			t.Error(table)
		}
	}
}
