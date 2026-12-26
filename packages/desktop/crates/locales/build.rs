//! Copy the web catalogs into the native build without tracking a second copy.

use std::{env, fs, path::Path};

fn main() -> std::io::Result<()> {
    let source = Path::new("../../../legacy/web/app/i18n/locales");
    let output = env::var_os("OUT_DIR").expect("Cargo sets OUT_DIR");
    println!("cargo::rerun-if-changed={}", source.display());
    for file in fs::read_dir(source)? {
        let file = file?;
        if file.path().extension().is_some_and(|ext| ext == "json") {
            fs::copy(file.path(), Path::new(&output).join(file.file_name()))?;
        }
    }
    Ok(())
}
