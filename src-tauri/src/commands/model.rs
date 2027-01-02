use crate::model::{self, threemf::Project, Mesh};
use serde::Serialize;
use std::{
    collections::HashMap,
    fs::{self, File},
    path::Path,
    sync::{
        atomic::{AtomicBool, AtomicU32, Ordering},
        Arc, Mutex,
    },
};
use tauri::{ipc::Response, State};
#[path = "model_benchmark.rs"]
mod benchmark;

const MAX_FILE_BYTES: u64 = 500 * 1024 * 1024;
#[derive(Default)]
struct ModelSession {
    cancelled: Arc<AtomicBool>,
    cancelled_prefetch: AtomicU32,
    project: Mutex<Option<Project<File>>>,
}

#[derive(Default)]
pub struct ModelSessions(Arc<Mutex<HashMap<String, Arc<ModelSession>>>>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PlateDescriptor {
    id: String,
    name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MeshHeader {
    source_format: String,
    file_size: u64,
    bbox_min: [f32; 3],
    bbox_max: [f32; 3],
    positions_length: usize,
    uvs_length: usize,
    colors_length: usize,
    plates: Vec<PlateDescriptor>,
}

/// A little-endian header length, JSON metadata, padding, then f32 arrays.
fn encode_mesh(
    mesh: Mesh,
    format: &str,
    size: u64,
    plates: Vec<PlateDescriptor>,
) -> Result<Response, String> {
    let header = MeshHeader {
        source_format: format.into(),
        file_size: size,
        bbox_min: mesh.bbox_min,
        bbox_max: mesh.bbox_max,
        positions_length: mesh.positions.len(),
        colors_length: mesh.colors.len(),
        uvs_length: mesh.uvs.as_ref().map_or(0, Vec::len),
        plates,
    };
    let json = serde_json::to_vec(&header).map_err(|e| e.to_string())?;
    let json_len = u32::try_from(json.len()).map_err(|_| "Mesh metadata too large")?;
    let offset = (4 + json.len() + 3) & !3;
    let mut data = Vec::with_capacity(
        offset + (header.positions_length + header.uvs_length + header.colors_length) * 4,
    );
    data.extend_from_slice(&json_len.to_le_bytes());
    data.extend_from_slice(&json);
    data.resize(offset, 0);
    for value in mesh
        .positions
        .iter()
        .chain(mesh.uvs.iter().flatten())
        .chain(&mesh.colors)
    {
        data.extend_from_slice(&value.to_le_bytes());
    }
    Ok(Response::new(data))
}

#[tauri::command]
pub async fn begin_model_load(
    path: String,
    session_id: String,
    sessions: State<'_, ModelSessions>,
) -> Result<Response, String> {
    let session = Arc::new(ModelSession::default());
    sessions
        .0
        .lock()
        .map_err(|_| "Model session lock poisoned")?
        .insert(session_id.clone(), session.clone());
    let worker_session = session.clone();
    let measurement_session = session_id.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let mut measurement = benchmark::Measurement::new();
        let size = fs::metadata(&path).map_err(|e| e.to_string())?.len();
        if size > MAX_FILE_BYTES {
            return Err("File too large (>500MB)".into());
        }
        let ext = Path::new(&path)
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        match ext.as_str() {
            "stl" | "obj" | "step" | "stp" => {
                let mesh = if matches!(ext.as_str(), "step" | "stp") {
                    model::step::parse(Path::new(&path))?
                } else {
                    let bytes = fs::read(&path).map_err(|e| e.to_string())?;
                    measurement.stage("readMs");
                    if ext == "stl" {
                        model::parse_stl(&bytes)?
                    } else {
                        model::parse_obj(&bytes, Path::new(&path))?
                    }
                };
                measurement.stage("parseMs");
                if worker_session.cancelled.load(Ordering::Relaxed) {
                    return Err("Model loading cancelled".into());
                }
                let triangles = mesh.positions.len() / 9;
                let geometry_bytes = mesh.geometry_bytes();
                let response = encode_mesh(mesh, &ext, size, Vec::new())?;
                measurement.stage("encodeMs");
                measurement.finish(&measurement_session, 0, triangles, geometry_bytes);
                Ok((response, false))
            }
            "3mf" => {
                let file = File::open(&path).map_err(|e| e.to_string())?;
                let mut project =
                    Project::open_cancellable(file, worker_session.cancelled.clone())?;
                measurement.stage("openProjectMs");
                let plates = project
                    .plates()
                    .iter()
                    .map(|p| PlateDescriptor {
                        id: p.id.clone(),
                        name: p.name.clone(),
                    })
                    .collect::<Vec<_>>();
                let mesh = project.load_plate(0)?;
                measurement.stage("parseMs");
                if worker_session.cancelled.load(Ordering::Relaxed) {
                    return Err("Model loading cancelled".into());
                }
                let keep_session = plates.len() > 1;
                let triangles = mesh.positions.len() / 9;
                let geometry_bytes = mesh.geometry_bytes();
                let response = encode_mesh(mesh, "3mf", size, plates)?;
                measurement.stage("encodeMs");
                if keep_session {
                    *worker_session
                        .project
                        .lock()
                        .map_err(|_| "Model project lock poisoned")? = Some(project);
                }
                measurement.finish(&measurement_session, 0, triangles, geometry_bytes);
                Ok((response, keep_session))
            }
            _ => Err(format!("Unsupported extension: {ext}")),
        }
    })
    .await
    .map_err(|e| format!("Model loading task failed: {e}"))
    .and_then(|result| result);
    let keep = result.as_ref().map(|(_, keep)| *keep).unwrap_or(false);
    if !keep {
        let mut map = sessions
            .0
            .lock()
            .map_err(|_| "Model session lock poisoned")?;
        if map
            .get(&session_id)
            .is_some_and(|entry| Arc::ptr_eq(entry, &session))
        {
            map.remove(&session_id);
        }
    }
    result.map(|(response, _)| response)
}

#[tauri::command]
pub async fn load_model_plate(
    session_id: String,
    index: usize,
    prefetch: Option<Prefetch>,
    sessions: State<'_, ModelSessions>,
) -> Result<Response, String> {
    let session = sessions
        .0
        .lock()
        .map_err(|_| "Model session lock poisoned")?
        .get(&session_id)
        .cloned()
        .ok_or("Model session is no longer available")?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut measurement = benchmark::Measurement::new();
        let superseded = || {
            prefetch.as_ref().is_some_and(|request| {
                session.cancelled_prefetch.load(Ordering::Relaxed) >= request.id
            })
        };
        if session.cancelled.load(Ordering::Relaxed) || superseded() {
            return Err("Model loading cancelled".into());
        }
        let mesh = session
            .project
            .lock()
            .map_err(|_| "Model project lock poisoned")?
            .as_mut()
            .ok_or("Model session is not ready")?
            .load_plate_cancellable(index, superseded)?;
        measurement.stage("parseMs");
        if session.cancelled.load(Ordering::Relaxed) || superseded() {
            return Err("Model loading cancelled".into());
        }
        let triangles = mesh.positions.len() / 9;
        let geometry_bytes = mesh.geometry_bytes();
        // Also reserve space for the client-side normals and the packet header.
        if prefetch.as_ref().is_some_and(|request| {
            geometry_bytes + mesh.positions.len() * 4 + 4096 > request.budget_bytes
        }) {
            return Err("Plate exceeds prefetch budget".into());
        }
        let response = encode_mesh(mesh, "3mf", 0, Vec::new())?;
        measurement.stage("encodeMs");
        if session.cancelled.load(Ordering::Relaxed) || superseded() {
            return Err("Model loading cancelled".into());
        }
        measurement.finish(&session_id, index, triangles, geometry_bytes);
        Ok(response)
    })
    .await
    .map_err(|e| format!("Plate loading task failed: {e}"))?
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Prefetch {
    id: u32,
    budget_bytes: usize,
}

#[tauri::command]
pub fn cancel_model_prefetch(
    session_id: String,
    id: u32,
    sessions: State<'_, ModelSessions>,
) -> Result<(), String> {
    if let Some(session) = sessions
        .0
        .lock()
        .map_err(|_| "Model session lock poisoned")?
        .get(&session_id)
    {
        // Also covers cancel arriving before its load command.
        session.cancelled_prefetch.fetch_max(id, Ordering::Relaxed);
    }
    Ok(())
}

#[tauri::command]
pub fn close_model_session(
    session_id: String,
    sessions: State<'_, ModelSessions>,
) -> Result<(), String> {
    let removed = sessions
        .0
        .lock()
        .map_err(|_| "Model session lock poisoned")?
        .remove(&session_id);
    if let Some(session) = removed {
        session.cancelled.store(true, Ordering::Relaxed);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::ipc::{InvokeResponseBody, IpcResponse};

    #[test]
    fn binary_packet_contains_aligned_header_and_float_arrays() {
        let mesh = Mesh::centered(
            vec![0.0, 0.0, 0.0, 2.0, 0.0, 0.0, 0.0, 2.0, 0.0],
            Some(vec![0.0, 0.0, 1.0, 0.0, 0.0, 1.0]),
        )
        .unwrap();
        let expected = mesh.positions.clone();
        let response = encode_mesh(mesh, "obj", 123, Vec::new()).unwrap();
        let InvokeResponseBody::Raw(bytes) = response.body().unwrap() else {
            panic!("expected raw response")
        };
        let size = u32::from_le_bytes(bytes[..4].try_into().unwrap()) as usize;
        let header: serde_json::Value = serde_json::from_slice(&bytes[4..4 + size]).unwrap();
        assert_eq!(header["sourceFormat"], "obj");
        assert_eq!(header["fileSize"], 123);
        assert_eq!(header["positionsLength"], 9);
        assert_eq!(header["uvsLength"], 6);
        let start = (4 + size + 3) & !3;
        let floats: Vec<f32> = bytes[start..]
            .chunks_exact(4)
            .map(|chunk| f32::from_le_bytes(chunk.try_into().unwrap()))
            .collect();
        assert_eq!(&floats[..9], &expected);
        assert_eq!(floats.len(), 15);
    }
}
