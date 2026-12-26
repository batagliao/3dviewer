use super::Mesh;
use std::io::Cursor;

pub fn parse(bytes: &[u8]) -> Result<Mesh, String> {
    let mesh =
        stl_io::read_stl(&mut Cursor::new(bytes)).map_err(|e| format!("Invalid STL: {e}"))?;
    let mut positions = Vec::with_capacity(mesh.faces.len().saturating_mul(9));
    for face in mesh.faces {
        for index in face.vertices {
            let vertex = mesh.vertices.get(index).ok_or("Invalid STL vertex index")?;
            positions.extend_from_slice(&vertex.0);
        }
    }
    Mesh::centered(positions, None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_and_centers_ascii_stl() {
        let bytes = b"solid sample\nfacet normal 0 0 1\nouter loop\nvertex 100 0 0\nvertex 110 0 0\nvertex 100 10 0\nendloop\nendfacet\nendsolid sample\n";
        let mesh = parse(bytes).unwrap();
        assert_eq!(
            mesh.positions,
            [-5.0, -5.0, 0.0, 5.0, -5.0, 0.0, -5.0, 5.0, 0.0]
        );
    }

    #[test]
    fn rejects_garbage() {
        assert!(parse(b"not an STL").is_err());
    }

    #[test]
    fn parses_binary_stl() {
        let mut bytes = vec![0u8; 84 + 50];
        bytes[80..84].copy_from_slice(&1u32.to_le_bytes());
        for (index, value) in [0.0f32, 0.0, 0.0, 2.0, 0.0, 0.0, 0.0, 2.0, 0.0]
            .iter()
            .enumerate()
        {
            let offset = 84 + 12 + index * 4;
            bytes[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
        }
        let mesh = parse(&bytes).unwrap();
        assert_eq!(mesh.positions.len(), 9);
        assert_eq!(mesh.bbox_min, [-1.0, -1.0, 0.0]);
        assert_eq!(mesh.bbox_max, [1.0, 1.0, 0.0]);
    }
}
