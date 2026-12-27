#import <AppKit/AppKit.h>
#include <stdbool.h>

bool harness_reduce_motion(void) {
    return NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceMotion;
}
