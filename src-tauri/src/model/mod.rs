mod obj;
mod stl;
pub mod step;
pub mod threemf;

/// Triangle geometry in the same non-indexed layout used by the viewport.
#[derive(Debug, Clone, PartialEq)]
pub struct Mesh {
    pub colors: Vec<f32>,
    pub positions: Vec<f32>,
    pub uvs: Option<Vec<f32>>,
    pub bbox_min: [f32; 3],
    pub bbox_max: [f32; 3],
}

// Three.js vertex attributes use linear RGB.
fn linear(value: f32) -> f32 {
    let c = value.clamp(0.0, 1.0);
    if c <= 0.04045 {
        c / 12.92
    } else {
        ((c + 0.055) / 1.055).powf(2.4)
    }
}

fn append_colors(colors: &mut Vec<f32>, offset: usize, source: &[f32]) {
    if !source.is_empty() || !colors.is_empty() {
        if colors.len() < offset {
            let orange = [246., 155., 73.].map(|v| linear(v / 255.));
            while colors.len() < offset {
                colors.extend_from_slice(&orange);
            }
        }
        colors.extend_from_slice(source);
    }
}

impl Mesh {
    pub fn geometry_bytes(&self) -> usize {
        (self.positions.len() + self.uvs.as_ref().map_or(0, Vec::len) + self.colors.len()) * 4
    }

    pub fn with_colors(mut self, mut colors: Vec<f32>) -> Self {
        if !colors.is_empty() {
            append_colors(&mut colors, self.positions.len(), &[]);
            self.colors = colors;
        }
        self
    }

    pub fn centered(mut positions: Vec<f32>, uvs: Option<Vec<f32>>) -> Result<Self, String> {
        if positions.is_empty() || positions.len() % 9 != 0 {
            return Err("No triangle mesh found".into());
        }
        if positions.iter().any(|v| !v.is_finite()) {
            return Err("Mesh contains non-finite coordinates".into());
        }
        if let Some(ref values) = uvs {
            if values.len() != positions.len() / 3 * 2 || values.iter().any(|v| !v.is_finite()) {
                return Err("Invalid mesh texture coordinates".into());
            }
        }
        let mut min = [f32::INFINITY; 3];
        let mut max = [f32::NEG_INFINITY; 3];
        for vertex in positions.chunks_exact(3) {
            for axis in 0..3 {
                min[axis] = min[axis].min(vertex[axis]);
                max[axis] = max[axis].max(vertex[axis]);
            }
        }
        let center =
            std::array::from_fn::<_, 3, _>(|axis| (min[axis] as f64 + max[axis] as f64) / 2.0);
        for vertex in positions.chunks_exact_mut(3) {
            for axis in 0..3 {
                vertex[axis] = (vertex[axis] as f64 - center[axis]) as f32;
            }
        }
        Ok(Self {
            colors: Vec::new(),
            positions,
            uvs,
            bbox_min: std::array::from_fn(|axis| (min[axis] as f64 - center[axis]) as f32),
            bbox_max: std::array::from_fn(|axis| (max[axis] as f64 - center[axis]) as f32),
        })
    }
}

pub fn parse_stl(bytes: &[u8]) -> Result<Mesh, String> {
    stl::parse(bytes)
}

pub fn parse_obj(bytes: &[u8], path: &std::path::Path) -> Result<Mesh, String> {
    obj::parse(bytes, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn centers_triangles_and_preserves_uvs() {
        let mesh = Mesh::centered(
            vec![100.0, 0.0, 0.0, 110.0, 0.0, 0.0, 100.0, 10.0, 0.0],
            Some(vec![0.0, 0.0, 1.0, 0.0, 0.0, 1.0]),
        )
        .unwrap();
        assert_eq!(
            mesh.positions,
            [-5.0, -5.0, 0.0, 5.0, -5.0, 0.0, -5.0, 5.0, 0.0]
        );
        assert_eq!(mesh.bbox_min, [-5.0, -5.0, 0.0]);
        assert_eq!(mesh.bbox_max, [5.0, 5.0, 0.0]);
        assert!(mesh.uvs.is_some());
    }

    #[test]
    fn rejects_invalid_geometry() {
        assert!(Mesh::centered(vec![], None).is_err());
        assert!(Mesh::centered(vec![f32::NAN; 9], None).is_err());
        assert!(Mesh::centered(vec![0.0; 9], Some(vec![0.0; 2])).is_err());
    }
}
