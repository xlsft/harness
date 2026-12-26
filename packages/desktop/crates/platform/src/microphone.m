#import <AVFoundation/AVFoundation.h>
#import <math.h>

// A bare development executable has no privacy declaration. Do not trigger TCC there.
int harness_microphone_access(bool request) {
    if (![NSBundle.mainBundle objectForInfoDictionaryKey:@"NSMicrophoneUsageDescription"])
        return -2;
    switch ([AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeAudio]) {
        case AVAuthorizationStatusAuthorized:
            return 1;
        case AVAuthorizationStatusNotDetermined:
            if (request) {
                // Approval can outlive the draft. Only the live owner's next meter read may start capture.
                [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio completionHandler:^(BOOL granted) { (void)granted; }];
            }
            return 0;
        default:
            return -1;
    }
}

void *harness_microphone_begin(const char *path, double duration) {
    NSURL *url = [NSURL fileURLWithFileSystemRepresentation:path isDirectory:NO relativeToURL:nil];
    NSDictionary *format = @{
        AVFormatIDKey: @(kAudioFormatLinearPCM),
        AVSampleRateKey: @16000,
        AVNumberOfChannelsKey: @1,
        AVLinearPCMBitDepthKey: @16,
        AVLinearPCMIsFloatKey: @NO,
        AVLinearPCMIsBigEndianKey: @NO
    };
    AVAudioRecorder *recorder = [[AVAudioRecorder alloc] initWithURL:url settings:format error:nil];
    recorder.meteringEnabled = YES;
    if (![recorder recordForDuration:duration])
        return NULL;
    return (__bridge_retained void *)recorder;
}

float harness_microphone_level(void *handle) {
    AVAudioRecorder *recorder = (__bridge AVAudioRecorder *)handle;
    if (!recorder.recording)
        return NAN;
    [recorder updateMeters];
    return powf(10.f, [recorder averagePowerForChannel:0] / 20.f);
}

void harness_microphone_end(void *handle) {
    AVAudioRecorder *recorder = (__bridge_transfer AVAudioRecorder *)handle;
    [recorder stop];
}
