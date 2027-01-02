use super::Mesh;
use std::{
    fs::File,
    path::Path,
    process::{Command, Stdio},
};

pub fn parse(path: &Path) -> Result<Mesh, String> {
    let executable = std::env::current_exe().map_err(|e| e.to_string())?;
    let reader =
        executable.with_file_name(format!("lightqube-step{}", std::env::consts::EXE_SUFFIX));
    #[cfg(debug_assertions)]
    let reader = {
        // Standard `tauri dev` does not stage binaries from the release overlay.
        let dev_reader = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("binaries")
            .join(format!(
                "lightqube-step-{}{}",
                env!("LIGHTQUBE_TARGET"),
                std::env::consts::EXE_SUFFIX
            ));
        if dev_reader.is_file() {
            dev_reader
        } else {
            reader
        }
    };
    let file = File::open(path).map_err(|e| e.to_string())?;
    if !reader.is_file() {
        #[cfg(debug_assertions)]
        return Err("STEP reader missing. Start the app with npm run tauri:dev.".into());
        #[cfg(not(debug_assertions))]
        return Err("STEP reader missing from this LightQube installation.".into());
    }
    let mut command = Command::new(reader);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    let output = command
        .stdin(Stdio::from(file))
        .output()
        .map_err(|e| format!("Could not start the STEP reader: {e}"))?;
    if !output.status.success() {
        let message = String::from_utf8_lossy(&output.stderr);
        return Err(if message.trim().is_empty() {
            format!("STEP reader stopped ({})", output.status)
        } else {
            message.trim().to_owned()
        });
    }
    if output.stdout.len() % 36 != 0 {
        return Err("STEP reader returned invalid triangle data".into());
    }
    let positions = output
        .stdout
        .chunks_exact(4)
        .map(|bytes| f32::from_le_bytes(bytes.try_into().unwrap()))
        .collect();
    Mesh::centered(positions, None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "requires the native reader and VIEWER_SAMPLE_STEP"]
    fn loads_local_step_model() {
        let path = std::env::var_os("VIEWER_SAMPLE_STEP").expect("set VIEWER_SAMPLE_STEP");
        let mesh = parse(Path::new(&path)).expect("open a real STEP model");
        assert!(!mesh.positions.is_empty());
        assert!(mesh
            .bbox_max
            .iter()
            .zip(mesh.bbox_min)
            .all(|(max, min)| *max > min));
    }
}
