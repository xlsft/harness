fn main() {
    #[cfg(target_os = "macos")]
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/microphone.m");
        println!("cargo:rerun-if-changed=src/playback.m");
        cc::Build::new()
            .file("src/microphone.m")
            .file("src/playback.m")
            .flag("-fobjc-arc")
            .flag("-fblocks")
            .compile("audio");
        println!("cargo:rustc-link-lib=framework=Foundation");
        println!("cargo:rustc-link-lib=framework=AVFoundation");
    }
}
