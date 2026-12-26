//! Benchmark-only command. Prepare in one call, then move the ready packet
//! into the same raw Tauri response used for model geometry in the timed call.
use std::sync::Mutex;
use tauri::ipc::Response;

static PACKET: Mutex<Option<Vec<u8>>> = Mutex::new(None);
const MAX_PACKET_BYTES: usize = 44_050_860; // Largest sample plate, including header.
const PACKET_BYTE: u8 = 0xa5;

#[tauri::command]
pub async fn benchmark_ipc_packet(prepare_bytes: Option<usize>) -> Result<Response, String> {
    let mut packet = PACKET
        .lock()
        .map_err(|_| "Benchmark packet lock poisoned")?;
    if let Some(bytes) = prepare_bytes {
        if bytes > MAX_PACKET_BYTES {
            return Err("Benchmark packet exceeds size limit".into());
        }
        *packet = Some(vec![PACKET_BYTE; bytes]);
        return Ok(Response::new(Vec::new()));
    }
    Ok(Response::new(
        packet.take().ok_or("Benchmark packet is not prepared")?,
    ))
}
