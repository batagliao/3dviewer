use super::Mesh;
use std::io::{BufReader, Cursor};

pub fn parse(bytes: &[u8]) -> Result<Mesh, String> {
    let options = tobj::LoadOptions {
        triangulate: true,
        single_index: false,
        ..Default::default()
    };
    let (models, _) = tobj::load_obj_buf(&mut BufReader::new(Cursor::new(bytes)), &options, |_| {
        Ok((Vec::new(), Default::default()))
    })
    .map_err(|e| format!("Invalid OBJ: {e}"))?;
    let mut positions = Vec::new();
    let mut uvs = Vec::new();
    let mut all_have_uvs = true;
    for model in models {
        let mesh = model.mesh;
        if mesh.indices.is_empty() {
            continue;
        }
        let has_uvs = mesh.texcoord_indices.len() == mesh.indices.len();
        all_have_uvs &= has_uvs;
        for (i, &index) in mesh.indices.iter().enumerate() {
            let offset = index as usize * 3;
            positions.extend_from_slice(
                mesh.positions
                    .get(offset..offset + 3)
                    .ok_or("Invalid OBJ vertex index")?,
            );
            if has_uvs {
                let offset = mesh.texcoord_indices[i] as usize * 2;
                uvs.extend_from_slice(
                    mesh.texcoords
                        .get(offset..offset + 2)
                        .ok_or("Invalid OBJ texture index")?,
                );
            }
        }
    }
    Mesh::centered(positions, all_have_uvs.then_some(uvs))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn triangulates_and_preserves_uvs() {
        let obj = b"v 0 0 0\nv 2 0 0\nv 2 2 0\nv 0 2 0\nvt 0 0\nvt 1 0\nvt 1 1\nvt 0 1\nf 1/1 2/2 3/3 4/4\n";
        let mesh = parse(obj).unwrap();
        assert_eq!(mesh.positions.len(), 18);
        assert_eq!(mesh.uvs.unwrap().len(), 12);
        assert_eq!(mesh.bbox_min, [-1.0, -1.0, 0.0]);
        assert_eq!(mesh.bbox_max, [1.0, 1.0, 0.0]);
    }

    #[test]
    fn supports_negative_indices_and_missing_uvs() {
        let mesh = parse(b"v 0 0 0\nv 1 0 0\nv 0 1 0\nf -3 -2 -1\n").unwrap();
        assert_eq!(mesh.positions.len(), 9);
        assert!(mesh.uvs.is_none());
    }
}
