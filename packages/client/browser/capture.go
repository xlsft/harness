package browser

import (
	"context"
	"sync"
	"time"
)

// captureSession is the browser previews use: no session's tabs or cookies, kept apart from every session's browser.
const captureSession = "_capture"

const (
	// CaptureTimeout bounds one preview: start, load and a screenshot.
	CaptureTimeout = 25 * time.Second
	// captureSettle lets the page's own scripts and fonts lay out before the picture is taken.
	captureSettle = 350 * time.Millisecond
)

// captureMu keeps captures from steering one browser into each other's page.
var captureMu sync.Mutex

// Capture renders u in a browser of its own and returns a JPEG of the top of the page (1280×800 CSS px). The page
// runs in that browser, never in the app's origin, and sees none of a session's cookies.
func (m *Manager) Capture(ctx context.Context, rawURL string) (Image, error) {
	u, err := NormalizeURL(rawURL)
	if err != nil {
		return Image{}, err
	}
	captureMu.Lock()
	defer captureMu.Unlock()

	b, err := m.Session(captureSession)
	if err != nil {
		return Image{}, err
	}
	nctx, cancel := context.WithTimeout(ctx, CaptureTimeout)
	defer cancel()
	if err := b.Ensure(nctx); err != nil {
		return Image{}, err
	}
	if _, err := b.Navigate(nctx, u, true); err != nil {
		return Image{}, err
	}
	select {
	case <-time.After(captureSettle):
	case <-nctx.Done():
		return Image{}, nctx.Err()
	}
	return b.Screenshot(nctx, ScreenshotOptions{JPEG: true})
}
