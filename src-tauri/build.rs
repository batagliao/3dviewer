fn main() {
    println!(
        "cargo:rustc-env=LIGHTQUBE_TARGET={}",
        std::env::var("TARGET").unwrap()
    );
    tauri_build::build()
}
