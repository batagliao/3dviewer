//! Opt-in diagnostics; set VIEWER3D_BENCHMARK_LOG to a JSONL output path.
use serde_json::json;
use std::{fs::OpenOptions, io::Write, time::Instant};

pub(super) struct Measurement {
    output: Option<String>,
    start: Instant,
    stage: Instant,
    stages: serde_json::Map<String, serde_json::Value>,
}

impl Measurement {
    pub(super) fn new() -> Self {
        let now = Instant::now();
        Self {
            output: std::env::var("VIEWER3D_BENCHMARK_LOG").ok(),
            start: now,
            stage: now,
            stages: Default::default(),
        }
    }

    pub(super) fn stage(&mut self, name: &str) {
        let now = Instant::now();
        if self.output.is_some() {
            self.stages.insert(
                name.into(),
                json!((now - self.stage).as_secs_f64() * 1000.0),
            );
        }
        self.stage = now;
    }

    pub(super) fn finish(
        self,
        session: &str,
        plate: usize,
        triangles: usize,
        payload_bytes: usize,
    ) {
        let Some(path) = self.output else { return };
        let record = json!({
            "session": session,
            "plate": plate,
            "triangles": triangles,
            "geometryBytes": payload_bytes,
            "workerMs": self.start.elapsed().as_secs_f64() * 1000.0,
            "stages": self.stages,
        });
        if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
            let _ = writeln!(file, "{record}");
        }
    }
}
