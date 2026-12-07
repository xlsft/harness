package browser

import (
	"testing"

	agentv1 "github.com/xlsft/harness/packages/client/gen/harness/agent/v1"
)

func TestPresetViewportScale(t *testing.T) {
	cases := []struct {
		name                  string
		preset                string
		width, height         int
		scale                 float64
		wantScale             float64
		wantWidth, wantHeight int
	}{
		{"custom follows the display", "custom", 900, 600, 2, 2, 900, 600},
		{"custom keeps 1 without a ratio", "custom", 900, 600, 0, 1, 900, 600},
		{"custom clamps below 1", "custom", 900, 600, 0.5, 1, 900, 600},
		{"custom clamps above the maximum", "custom", 900, 600, 9, maxRenderScale, 900, 600},
		{"desktop follows a fractional display", "desktop", 900, 600, 1.5, 1.5, 900, 600},
		{"desktop keeps its size without one", "desktop", 0, 0, 2, 2, 1280, 800},
		{"tablet keeps its device ratio", "tablet", 0, 0, 1, 2, 768, 1024},
		{"mobile keeps its device ratio", "mobile", 0, 0, 1, 3, 375, 812},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			v, err := PresetViewportScale(c.preset, c.width, c.height, c.scale)
			if err != nil {
				t.Fatalf("PresetViewportScale: %v", err)
			}
			if v.Scale != c.wantScale {
				t.Errorf("scale = %v, want %v", v.Scale, c.wantScale)
			}
			if v.Width != c.wantWidth || v.Height != c.wantHeight {
				t.Errorf("size = %d×%d, want %d×%d", v.Width, v.Height, c.wantWidth, c.wantHeight)
			}
		})
	}
}

func TestPresetViewportScaleChecksSize(t *testing.T) {
	if _, err := PresetViewportScale("custom", 50, 50, 2); err == nil {
		t.Fatal("tiny custom viewport accepted")
	}
}

func TestViewportFromProtoUsesDeviceScaleFactor(t *testing.T) {
	v, err := ViewportFromProto(&agentv1.BrowserViewport{
		Preset:            agentv1.BrowserViewport_PRESET_CUSTOM,
		Width:             900,
		Height:            600,
		DeviceScaleFactor: 2,
	})
	if err != nil {
		t.Fatalf("ViewportFromProto: %v", err)
	}
	if v.Scale != 2 {
		t.Fatalf("scale = %v, want 2", v.Scale)
	}
}

func TestScreencastLimits(t *testing.T) {
	w, h := screencastLimits(Viewport{Width: 900, Height: 600, Scale: 2})
	if w != 1800 || h != 1200 {
		t.Fatalf("2x limits = %d×%d, want 1800×1200", w, h)
	}
	w, h = screencastLimits(Viewport{Width: 4000, Height: 4000, Scale: 2})
	if w != maxScreencastEdge || h != maxScreencastEdge {
		t.Fatalf("wide limits = %d×%d, want %d×%d", w, h, maxScreencastEdge, maxScreencastEdge)
	}
}
