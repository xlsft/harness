#import <AVFoundation/AVFoundation.h>

// The GPUI main thread owns one retained object, with no callbacks into Rust.
void *harness_playback_audio(const uint8_t *bytes, size_t length) {
    NSData *data = [NSData dataWithBytes:bytes length:length];
    AVAudioPlayer *player = [[AVAudioPlayer alloc] initWithData:data error:nil];
    if (![player play])
        return NULL;
    return (__bridge_retained void *)player;
}

void *harness_playback_speak(const uint8_t *bytes, size_t length, bool russian) {
    NSString *text = [[NSString alloc] initWithBytes:bytes length:length encoding:NSUTF8StringEncoding];
    if (text.length == 0)
        return NULL;
    AVSpeechUtterance *utterance = [AVSpeechUtterance speechUtteranceWithString:text];
    if (russian)
        utterance.voice = [AVSpeechSynthesisVoice voiceWithLanguage:@"ru-RU"];
    AVSpeechSynthesizer *speaker = [[AVSpeechSynthesizer alloc] init];
    [speaker speakUtterance:utterance];
    return (__bridge_retained void *)speaker;
}

bool harness_playback_active(void *handle) {
    id object = (__bridge id)handle;
    if ([object isKindOfClass:[AVAudioPlayer class]])
        return [(AVAudioPlayer *)object isPlaying];
    return [(AVSpeechSynthesizer *)object isSpeaking];
}

void harness_playback_stop(void *handle) {
    id object = (__bridge_transfer id)handle;
    if ([object isKindOfClass:[AVAudioPlayer class]])
        [(AVAudioPlayer *)object stop];
    else
        [(AVSpeechSynthesizer *)object stopSpeakingAtBoundary:AVSpeechBoundaryImmediate];
}
