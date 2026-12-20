package sandbox

import (
	"errors"
	"fmt"
	"slices"
	"strings"
)

// DiskLimits bounds block requests per second and bytes per second in each direction.
type DiskLimits struct {
	IOPS           uint64
	BytesPerSecond uint64
}

// LimitDisk applies limits to an instance's dedicated loop device.
func LimitDisk(id string, minor uint32, limits DiskLimits) error {
	if !validID.MatchString(id) {
		return errors.New("invalid sandbox ID")
	}
	return controller("/sys/fs/cgroup/harness-cloudhost-"+id).limitDisk(minor, limits)
}

func (c controller) limitDisk(minor uint32, limits DiskLimits) error {
	if limits.IOPS == 0 || limits.BytesPerSecond == 0 {
		return errors.New("disk limits must be positive")
	}
	// Linux loop devices use block major 7. Do not throttle the whole host disk.
	device := fmt.Sprintf("7:%d", minor)
	values := fmt.Sprintf("rbps=%[1]d wbps=%[1]d riops=%[2]d wiops=%[2]d", limits.BytesPerSecond, limits.IOPS)
	if err := c.write("io.max", device+" "+values); err != nil {
		return err
	}
	actual, err := c.read("io.max")
	if err != nil {
		return err
	}
	if !matchesDiskLimits(actual, device, values) {
		return fmt.Errorf("io.max did not retain limits on %s", device)
	}
	return nil
}

func matchesDiskLimits(table, device, values string) bool {
	for line := range strings.SplitSeq(table, "\n") {
		fields := strings.Fields(line)
		if len(fields) == 0 || fields[0] != device {
			continue
		}
		for _, want := range strings.Fields(values) {
			if !slices.Contains(fields[1:], want) {
				return false
			}
		}
		return true
	}
	return false
}
