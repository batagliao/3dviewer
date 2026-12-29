use super::Mesh;
use std::io::{BufReader, Cursor};
use std::path::Path;

pub fn parse(bytes: &[u8], path: &Path) -> Result<Mesh, String> {
    let options = tobj::LoadOptions {
        triangulate: true,
        single_index: false,
        ..Default::default()
    };
    let (models, materials) =
        tobj::load_obj_buf(&mut BufReader::new(Cursor::new(bytes)), &options, |name| {
            // Only read sibling material libraries, never arbitrary paths from a model.
            if name.file_name() == Some(name.as_os_str())
                && name
                    .extension()
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("mtl"))
            {
                let library = path.with_file_name(name);
                if library
                    .symlink_metadata()
                    .is_ok_and(|m| m.is_file() && m.len() <= 16 * 1024 * 1024)
                {
                    return tobj::load_mtl(library);
                }
            }
            Ok((Vec::new(), Default::default()))
        })
        .map_err(|e| format!("Invalid OBJ: {e}"))?;
    let materials = materials.unwrap_or_default();
    let mut colors = Vec::new();
    let mut positions = Vec::new();
    let mut uvs = Vec::new();
    let mut all_have_uvs = true;
    for model in models {
        let mesh = model.mesh;
        if mesh.indices.is_empty() {
            continue;
        }
        let diffuse = mesh
            .material_id
            .and_then(|id| materials.get(id))
            .and_then(|m| m.diffuse)
            .map(|rgb| rgb.map(super::linear));
        let has_uvs = mesh.texcoord_indices.len() == mesh.indices.len();
        all_have_uvs &= has_uvs;
        for (i, &index) in mesh.indices.iter().enumerate() {
            let offset = index as usize * 3;
            if let Some(rgb) = mesh.vertex_color.get(offset..offset + 3) {
                super::append_colors(
                    &mut colors,
                    positions.len(),
                    &[
                        super::linear(rgb[0]),
                        super::linear(rgb[1]),
                        super::linear(rgb[2]),
                    ],
                );
            } else if let Some(rgb) = diffuse {
                super::append_colors(&mut colors, positions.len(), &rgb);
            }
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
    Mesh::centered(positions, all_have_uvs.then_some(uvs)).map(|mesh| mesh.with_colors(colors))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loads_vertex_colors_and_sibling_materials() {
        let dir = std::env::temp_dir().join(format!("viewer-obj-{}", std::process::id()));
        std::fs::create_dir(&dir).unwrap();
        let library = dir.join("paint.mtl");
        std::fs::write(&library, "newmtl red\nKd 1 0 0\n").unwrap();
        let path = dir.join("model.obj");
        let mesh = parse(
            b"mtllib paint.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nusemtl red\nf 1 2 3\n",
            &path,
        )
        .unwrap();
        std::fs::remove_file(library).unwrap();
        std::fs::remove_dir(dir).unwrap();
        assert_eq!(mesh.colors, [1., 0., 0.].repeat(3));
        let mesh = parse(
            b"v 0 0 0 1 0 0\nv 1 0 0 0 1 0\nv 0 1 0 0 0 1\nf 1 2 3\n",
            &path,
        )
        .unwrap();
        assert_eq!(mesh.colors, [1., 0., 0., 0., 1., 0., 0., 0., 1.]);
    }

    #[test]
    fn triangulates_and_preserves_uvs() {
        let obj = b"v 0 0 0\nv 2 0 0\nv 2 2 0\nv 0 2 0\nvt 0 0\nvt 1 0\nvt 1 1\nvt 0 1\nf 1/1 2/2 3/3 4/4\n";
        let mesh = parse(obj, Path::new("test.obj")).unwrap();
        assert_eq!(mesh.positions.len(), 18);
        assert_eq!(mesh.uvs.unwrap().len(), 12);
        assert_eq!(mesh.bbox_min, [-1.0, -1.0, 0.0]);
        assert_eq!(mesh.bbox_max, [1.0, 1.0, 0.0]);
    }

    #[test]
    fn supports_negative_indices_and_missing_uvs() {
        let mesh = parse(
            b"v 0 0 0\nv 1 0 0\nv 0 1 0\nf -3 -2 -1\n",
            Path::new("test.obj"),
        )
        .unwrap();
        assert_eq!(mesh.positions.len(), 9);
        assert!(mesh.uvs.is_none());
    }
}
