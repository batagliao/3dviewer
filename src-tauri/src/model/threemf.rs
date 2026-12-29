//! Streaming 3MF project reader. Model parts are decoded on demand.
use super::Mesh;
use quick_xml::{
    events::{BytesStart, Event},
    Reader,
};
use std::{
    collections::{HashMap, HashSet},
    io::{BufRead, BufReader, Read, Seek},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};
use zip::ZipArchive;

const MAX_PART_BYTES: u64 = 512 * 1024 * 1024;
const MAX_DEPTH: usize = 128;
const PARSED_GEOMETRY_CACHE_BYTES: usize = 64 * 1024 * 1024;

#[derive(Debug, Clone, Copy)]
struct Transform([f32; 12]);

impl Transform {
    fn identity() -> Self {
        Self([1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0])
    }

    fn parse(value: Option<&str>) -> Self {
        let Some(value) = value else {
            return Self::identity();
        };
        let values: Vec<f32> = value
            .split_whitespace()
            .filter_map(|v| v.parse().ok())
            .collect();
        if values.len() != 12 || values.iter().any(|v| !v.is_finite()) {
            return Self::identity();
        }
        let mut matrix = [0.0; 12];
        matrix.copy_from_slice(&values);
        Self(matrix)
    }

    fn append(&self, source: &[f32], result: &mut Vec<f32>) {
        if self.0 == Self::identity().0 {
            result.extend_from_slice(source);
            return;
        }
        let t = self.0;
        result.reserve(source.len());
        for v in source.chunks_exact(3) {
            result.extend_from_slice(&[
                t[0] * v[0] + t[3] * v[1] + t[6] * v[2] + t[9],
                t[1] * v[0] + t[4] * v[1] + t[7] * v[2] + t[10],
                t[2] * v[0] + t[5] * v[1] + t[8] * v[2] + t[11],
            ]);
        }
    }
}

#[derive(Debug, Clone)]
struct Component {
    id: String,
    path: Option<String>,
    transform: Transform,
}

#[derive(Debug, Default, Clone)]
struct Object {
    mesh: Option<Arc<Geometry>>,
    components: Vec<Component>,
    default_pid: Option<u32>,
    default_pindex: u32,
    triangle_properties: Vec<Option<TriangleProperty>>,
}

#[derive(Debug, Default, Clone)]
struct Geometry {
    colors: Vec<f32>,
    positions: Vec<f32>,
    uvs: Option<Vec<f32>>,
}

#[derive(Debug, Clone)]
struct TriangleProperty {
    pid: u32,
    indices: [u32; 3],
}

#[derive(Debug, Clone)]
struct Instance {
    object_id: String,
    instance_id: String,
}

#[derive(Debug, Clone)]
struct BuildItem {
    id: String,
    transform: Transform,
}

#[derive(Debug, Clone)]
pub struct PlateInfo {
    pub id: String,
    pub name: String,
    instances: Vec<Instance>,
}

#[derive(Debug, Default)]
struct ModelFile {
    objects: HashMap<String, Object>,
    build: Vec<BuildItem>,
    geometry_bytes: usize,
    last_used: u64,
}

fn normalized_path(path: &str) -> String {
    path.trim_start_matches('/').to_ascii_lowercase()
}

fn root_relationship<R: BufRead>(input: R) -> Result<Option<String>, String> {
    let mut reader = Reader::from_reader(input);
    let mut buffer = Vec::new();
    loop {
        match reader
            .read_event_into(&mut buffer)
            .map_err(|e| format!("Invalid 3MF relationships: {e}"))?
        {
            Event::Start(element) | Event::Empty(element)
                if element
                    .local_name()
                    .as_ref()
                    .eq_ignore_ascii_case(b"relationship") =>
            {
                let a = attrs(&reader, &element)?;
                let is_model = a
                    .get("type")
                    .is_some_and(|value| value.to_ascii_lowercase().ends_with("/3dmodel"));
                let is_external = a
                    .get("targetmode")
                    .is_some_and(|value| value.eq_ignore_ascii_case("external"));
                if is_model && !is_external {
                    if let Some(target) = a.get("target") {
                        return Ok(Some(normalized_path(target)));
                    }
                }
            }
            Event::Eof => return Ok(None),
            _ => {}
        }
        buffer.clear();
    }
}

fn attrs<R: BufRead>(
    reader: &Reader<R>,
    element: &BytesStart<'_>,
) -> Result<HashMap<String, String>, String> {
    let mut result = HashMap::new();
    for attr in element.attributes().with_checks(false) {
        let attr = attr.map_err(|e| format!("Invalid XML attribute: {e}"))?;
        let key = String::from_utf8_lossy(attr.key.local_name().as_ref()).to_ascii_lowercase();
        let value = attr
            .decode_and_unescape_value(reader.decoder())
            .map_err(|e| format!("Invalid XML attribute value: {e}"))?;
        result.insert(key, value.into_owned());
    }
    Ok(result)
}

// Vertex/triangle tags dominate large projects. Keep their fixed attributes on
// the stack and borrow plain XML values instead of allocating a map per tag.
fn fixed_attrs<'a, R: BufRead, const N: usize>(
    reader: &Reader<R>,
    element: &'a BytesStart<'_>,
    names: [&[u8]; N],
) -> Result<[Option<std::borrow::Cow<'a, str>>; N], String> {
    let mut values = std::array::from_fn(|_| None);
    for attr in element.attributes().with_checks(false) {
        let attr = attr.map_err(|e| format!("Invalid XML attribute: {e}"))?;
        let value = attr
            .decode_and_unescape_value(reader.decoder())
            .map_err(|e| format!("Invalid XML attribute value: {e}"))?;
        if let Some(index) = names
            .iter()
            .position(|name| attr.key.local_name().as_ref().eq_ignore_ascii_case(name))
        {
            values[index] = Some(value);
        }
    }
    Ok(values)
}

fn number(value: Option<&str>, name: &str) -> Result<f32, String> {
    let value = value
        .ok_or_else(|| format!("Missing {name} attribute"))?
        .parse::<f32>()
        .map_err(|_| format!("Invalid {name} attribute"))?;
    if !value.is_finite() {
        return Err(format!("Non-finite {name} attribute"));
    }
    Ok(value)
}

fn parse_model<R: BufRead>(input: R, cancelled: &dyn Fn() -> bool) -> Result<ModelFile, String> {
    let mut reader = Reader::from_reader(input);
    let mut buffer = Vec::new();
    let mut file = ModelFile::default();
    let mut current: Option<(String, Object)> = None;
    let mut vertices: Vec<[f32; 3]> = Vec::new();
    let mut positions: Vec<f32> = Vec::new();
    let mut palettes: HashMap<u32, Vec<Option<[f32; 3]>>> = HashMap::new();
    let mut palette = None;
    let mut texture_groups: HashMap<u32, Vec<[f32; 2]>> = HashMap::new();
    let mut texture_group: Option<(u32, Vec<[f32; 2]>)> = None;
    let mut in_build = false;
    let mut event_count = 0usize;
    loop {
        event_count += 1;
        if event_count % 4096 == 0 && cancelled() {
            return Err("Model loading cancelled".into());
        }
        match reader
            .read_event_into(&mut buffer)
            .map_err(|e| format!("Invalid 3MF XML: {e}"))?
        {
            Event::Start(element) | Event::Empty(element) => {
                let tag = element.local_name().as_ref().to_ascii_lowercase();
                match tag.as_slice() {
                    b"object" if current.is_none() => {
                        let a = attrs(&reader, &element)?;
                        if let Some(id) = a.get("id") {
                            current = Some((
                                id.clone(),
                                Object {
                                    default_pid: a.get("pid").and_then(|v| v.parse().ok()),
                                    default_pindex: a
                                        .get("pindex")
                                        .and_then(|v| v.parse().ok())
                                        .unwrap_or(0),
                                    ..Object::default()
                                },
                            ));
                            vertices.clear();
                            positions.clear();
                        }
                    }
                    b"build" => in_build = true,
                    b"vertex" if current.is_some() => {
                        let [x, y, z] = fixed_attrs(&reader, &element, [b"x", b"y", b"z"])?;
                        vertices.push([
                            number(x.as_deref(), "x")?,
                            number(y.as_deref(), "y")?,
                            number(z.as_deref(), "z")?,
                        ]);
                    }
                    b"triangle" if current.is_some() => {
                        let [v1, v2, v3, pid, p1, p2, p3] = fixed_attrs(
                            &reader,
                            &element,
                            [b"v1", b"v2", b"v3", b"pid", b"p1", b"p2", b"p3"],
                        )?;
                        let previous_triangles = positions.len() / 9;
                        for value in [v1, v2, v3] {
                            let index: usize = value
                                .ok_or("Missing triangle index")?
                                .parse()
                                .map_err(|_| "Invalid triangle index")?;
                            positions.extend_from_slice(
                                vertices.get(index).ok_or("Triangle index out of bounds")?,
                            );
                        }
                        let object = &mut current.as_mut().unwrap().1;
                        let pid = pid.and_then(|v| v.parse().ok()).or(object.default_pid);
                        if let Some(pid) = pid {
                            let p1 = p1
                                .and_then(|v| v.parse().ok())
                                .unwrap_or(object.default_pindex);
                            let p2 = p2.and_then(|v| v.parse().ok()).unwrap_or(p1);
                            let p3 = p3.and_then(|v| v.parse().ok()).unwrap_or(p1);
                            object.triangle_properties.resize(previous_triangles, None);
                            object.triangle_properties.push(Some(TriangleProperty {
                                pid,
                                indices: [p1, p2, p3],
                            }));
                        } else if !object.triangle_properties.is_empty() {
                            object.triangle_properties.push(None);
                        }
                    }
                    b"basematerials" | b"colorgroup" => {
                        palette = attrs(&reader, &element)?
                            .get("id")
                            .and_then(|id| id.parse::<u32>().ok());
                    }
                    b"base" | b"color" => {
                        if let Some(id) = palette {
                            let a = attrs(&reader, &element)?;
                            let rgb = a
                                .get("displaycolor")
                                .or_else(|| a.get("color"))
                                .and_then(|s| s.strip_prefix('#')?.get(..6))
                                .and_then(|s| u32::from_str_radix(s, 16).ok())
                                .map(|value| {
                                    [16, 8, 0].map(|shift| {
                                        super::linear(((value >> shift) & 255u32) as f32 / 255.)
                                    })
                                });
                            palettes.entry(id).or_default().push(rgb);
                        }
                    }
                    b"texture2dgroup" => {
                        let a = attrs(&reader, &element)?;
                        texture_group = a
                            .get("id")
                            .and_then(|v| v.parse().ok())
                            .map(|id| (id, Vec::new()));
                    }
                    b"tex2coord" if texture_group.is_some() => {
                        let a = attrs(&reader, &element)?;
                        texture_group.as_mut().unwrap().1.push([
                            number(a.get("u").map(String::as_str), "u")?,
                            number(a.get("v").map(String::as_str), "v")?,
                        ]);
                    }
                    b"component" if current.is_some() => {
                        let a = attrs(&reader, &element)?;
                        if let Some(id) = a.get("objectid") {
                            current.as_mut().unwrap().1.components.push(Component {
                                id: id.clone(),
                                path: a.get("path").map(|p| normalized_path(p)),
                                transform: Transform::parse(a.get("transform").map(String::as_str)),
                            });
                        }
                    }
                    b"item" if in_build => {
                        let a = attrs(&reader, &element)?;
                        if let Some(id) = a.get("objectid") {
                            file.build.push(BuildItem {
                                id: id.clone(),
                                transform: Transform::parse(a.get("transform").map(String::as_str)),
                            });
                        }
                    }
                    _ => {}
                }
            }
            Event::End(element) => match element.local_name().as_ref() {
                b"object" => {
                    if let Some((id, mut object)) = current.take() {
                        if !positions.is_empty() {
                            object.mesh = Some(Arc::new(Geometry {
                                positions: std::mem::take(&mut positions),
                                uvs: None,
                                colors: Vec::new(),
                            }));
                        }
                        file.objects.insert(id, object);
                    }
                }
                b"basematerials" | b"colorgroup" => palette = None,
                b"build" => in_build = false,
                b"texture2dgroup" => {
                    if let Some((id, coords)) = texture_group.take() {
                        texture_groups.insert(id, coords);
                    }
                }
                _ => {}
            },
            Event::Eof => break,
            _ => {}
        }
        buffer.clear();
    }
    for object in file.objects.values_mut() {
        let Some(mesh) = object.mesh.as_mut() else {
            continue;
        };
        if object.triangle_properties.len() != mesh.positions.len() / 9 {
            object.triangle_properties.clear();
            object.triangle_properties.shrink_to_fit();
            continue;
        }
        if !palettes.is_empty() {
            let mut colors = Vec::new();
            for (i, property) in object.triangle_properties.iter().enumerate() {
                if let Some(property) = property {
                    if let Some(group) = palettes.get(&property.pid) {
                        for (corner, index) in property.indices.into_iter().enumerate() {
                            if let Some(Some(rgb)) = group.get(index as usize) {
                                super::append_colors(&mut colors, i * 9 + corner * 3, rgb);
                            }
                        }
                    }
                }
            }
            Arc::make_mut(mesh).colors = colors;
        }
        let mut uvs = Vec::with_capacity(mesh.positions.len() / 3 * 2);
        let mut complete = true;
        for property in &object.triangle_properties {
            let Some(property) = property else {
                complete = false;
                break;
            };
            let Some(group) = texture_groups.get(&property.pid) else {
                complete = false;
                break;
            };
            for index in property.indices {
                let Some(uv) = group.get(index as usize) else {
                    complete = false;
                    break;
                };
                uvs.extend_from_slice(uv);
            }
            if !complete {
                break;
            }
        }
        if complete && !uvs.is_empty() {
            Arc::make_mut(mesh).uvs = Some(uvs);
        }
        object.triangle_properties.clear();
        object.triangle_properties.shrink_to_fit();
    }
    file.geometry_bytes = file
        .objects
        .values()
        .filter_map(|object| object.mesh.as_ref())
        .map(|mesh| {
            (mesh.colors.capacity()
                + mesh.positions.capacity()
                + mesh.uvs.as_ref().map_or(0, Vec::capacity))
                * size_of::<f32>()
        })
        .sum();
    Ok(file)
}

fn parse_settings<R: BufRead>(
    input: R,
    cancelled: &AtomicBool,
) -> Result<(Vec<PlateInfo>, HashMap<(String, String), Transform>), String> {
    let mut reader = Reader::from_reader(input);
    let mut buffer = Vec::new();
    let mut plates = Vec::new();
    let mut plate: Option<PlateInfo> = None;
    let mut instance: Option<Instance> = None;
    let mut assembled = HashMap::new();
    loop {
        if cancelled.load(Ordering::Relaxed) {
            return Err("Model loading cancelled".into());
        }
        match reader
            .read_event_into(&mut buffer)
            .map_err(|e| format!("Invalid 3MF settings XML: {e}"))?
        {
            Event::Start(element) | Event::Empty(element) => {
                let tag = element.local_name().as_ref().to_ascii_lowercase();
                match tag.as_slice() {
                    b"plate" => {
                        plate = Some(PlateInfo {
                            id: String::new(),
                            name: String::new(),
                            instances: Vec::new(),
                        })
                    }
                    b"model_instance" if plate.is_some() => {
                        instance = Some(Instance {
                            object_id: String::new(),
                            instance_id: "0".into(),
                        })
                    }
                    b"metadata" if plate.is_some() => {
                        let a = attrs(&reader, &element)?;
                        let key = a.get("key").map(String::as_str).unwrap_or("");
                        let value = a.get("value").cloned().unwrap_or_default();
                        if let Some(inst) = instance.as_mut() {
                            match key {
                                "object_id" => inst.object_id = value,
                                "instance_id" => inst.instance_id = value,
                                _ => {}
                            }
                        } else if let Some(p) = plate.as_mut() {
                            match key {
                                "plater_id" => p.id = value,
                                "plater_name" => p.name = value,
                                _ => {}
                            }
                        }
                    }
                    b"assemble_item" => {
                        let a = attrs(&reader, &element)?;
                        if let Some(id) = a.get("object_id") {
                            let instance_id =
                                a.get("instance_id").cloned().unwrap_or_else(|| "0".into());
                            assembled.insert(
                                (id.clone(), instance_id),
                                Transform::parse(a.get("transform").map(String::as_str)),
                            );
                        }
                    }
                    _ => {}
                }
            }
            Event::End(element) => match element.local_name().as_ref() {
                b"model_instance" => {
                    if let Some(inst) = instance.take() {
                        if !inst.object_id.is_empty() {
                            if let Some(p) = plate.as_mut() {
                                p.instances.push(inst);
                            }
                        }
                    }
                }
                b"plate" => {
                    if let Some(mut p) = plate.take() {
                        if p.id.is_empty() {
                            p.id = (plates.len() + 1).to_string();
                        }
                        if p.name.is_empty() {
                            p.name = format!("Plate {}", p.id);
                        }
                        plates.push(p);
                    }
                }
                _ => {}
            },
            Event::Eof => break,
            _ => {}
        }
        buffer.clear();
    }
    Ok((plates, assembled))
}

/// A project keeps its ZIP open and caches only the model parts requested so far.
pub struct Project<R: Read + Seek> {
    archive: ZipArchive<R>,
    paths: HashMap<String, usize>,
    model_paths: Vec<String>,
    files: HashMap<String, ModelFile>,
    root: String,
    plates: Vec<PlateInfo>,
    assembled: HashMap<(String, String), Transform>,
    local_cache: HashMap<(String, String), Arc<Geometry>>,
    file_access: u64,
    cancelled: Arc<AtomicBool>,
}

impl<R: Read + Seek> Project<R> {
    pub fn open(input: R) -> Result<Self, String> {
        Self::open_cancellable(input, Arc::new(AtomicBool::new(false)))
    }

    pub fn open_cancellable(input: R, cancelled: Arc<AtomicBool>) -> Result<Self, String> {
        let mut archive =
            ZipArchive::new(input).map_err(|e| format!("Invalid 3MF archive: {e}"))?;
        let mut paths = HashMap::new();
        let mut model_paths = Vec::new();
        for index in 0..archive.len() {
            let entry = archive.by_index(index).map_err(|e| e.to_string())?;
            let path = normalized_path(entry.name());
            if path.ends_with(".model") {
                model_paths.push(path.clone());
            }
            paths.insert(path, index);
        }
        let related_root = if let Some(&index) = paths.get("_rels/.rels") {
            let entry = archive.by_index(index).map_err(|e| e.to_string())?;
            if entry.size() > MAX_PART_BYTES {
                return Err("3MF relationships file too large".into());
            }
            root_relationship(BufReader::new(entry))?
        } else {
            None
        };
        let root = if let Some(path) = related_root.filter(|path| paths.contains_key(path)) {
            path
        } else if paths.contains_key("3d/3dmodel.model") {
            "3d/3dmodel.model".to_string()
        } else {
            model_paths
                .iter()
                .find(|p| p.starts_with("3d/"))
                .or_else(|| model_paths.first())
                .cloned()
                .ok_or("No .model part found in 3MF")?
        };
        let (mut plates, assembled) =
            if let Some(&index) = paths.get("metadata/model_settings.config") {
                let entry = archive.by_index(index).map_err(|e| e.to_string())?;
                if entry.size() > MAX_PART_BYTES {
                    return Err("3MF settings file too large".into());
                }
                match parse_settings(BufReader::new(entry), &cancelled) {
                    Ok(settings) => settings,
                    Err(error) if cancelled.load(Ordering::Relaxed) => return Err(error),
                    // Match the previous loader's best-effort behavior when
                    // slicer metadata is malformed but the core model is valid.
                    Err(_) => (Vec::new(), HashMap::new()),
                }
            } else {
                (Vec::new(), HashMap::new())
            };
        // Slicers may retain metadata for empty plates.
        plates.retain(|plate| !plate.instances.is_empty());
        let mut project = Self {
            archive,
            paths,
            model_paths,
            files: HashMap::new(),
            root: root.clone(),
            plates,
            assembled,
            local_cache: HashMap::new(),
            file_access: 0,
            cancelled,
        };
        let cancelled = project.cancelled.clone();
        project.load_file(&root, &|| cancelled.load(Ordering::Relaxed))?;
        if project.plates.is_empty() {
            let mut counts: HashMap<&str, usize> = HashMap::new();
            let instances = project.files[&root]
                .build
                .iter()
                .map(|item| {
                    let index = counts.entry(item.id.as_str()).or_default();
                    let instance = Instance {
                        object_id: item.id.clone(),
                        instance_id: index.to_string(),
                    };
                    *index += 1;
                    instance
                })
                .collect();
            project.plates.push(PlateInfo {
                id: "1".into(),
                name: "Plate 1".into(),
                instances,
            });
        }
        Ok(project)
    }

    pub fn plates(&self) -> &[PlateInfo] {
        &self.plates
    }

    fn load_file(&mut self, path: &str, cancelled: &dyn Fn() -> bool) -> Result<(), String> {
        if cancelled() {
            return Err("Model loading cancelled".into());
        }
        self.file_access += 1;
        if let Some(file) = self.files.get_mut(path) {
            file.last_used = self.file_access;
            return Ok(());
        }
        let index = *self
            .paths
            .get(path)
            .ok_or_else(|| format!("Missing 3MF model part: {path}"))?;
        let entry = self.archive.by_index(index).map_err(|e| e.to_string())?;
        if entry.size() > MAX_PART_BYTES {
            return Err(format!("3MF model part too large: {path}"));
        }
        let mut file = parse_model(BufReader::new(entry), cancelled)?;
        file.last_used = self.file_access;
        self.files.insert(path.to_string(), file);
        Ok(())
    }

    fn trim_parsed_geometry(&mut self) {
        let mut bytes = self
            .files
            .values()
            .map(|file| file.geometry_bytes)
            .sum::<usize>();
        if bytes <= PARSED_GEOMETRY_CACHE_BYTES {
            return;
        }
        let mut parts: Vec<_> = self
            .files
            .iter()
            .filter(|(path, file)| **path != self.root && file.geometry_bytes != 0)
            .map(|(path, file)| (file.last_used, path.clone()))
            .collect();
        parts.sort_unstable();
        for (_, path) in parts {
            if bytes <= PARSED_GEOMETRY_CACHE_BYTES {
                break;
            }
            if let Some(file) = self.files.remove(&path) {
                bytes -= file.geometry_bytes;
            }
        }
    }

    fn find_object(
        &mut self,
        id: &str,
        hint: Option<&str>,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<Option<(String, Object)>, String> {
        let mut candidates = Vec::new();
        if let Some(hint) = hint {
            candidates.push(normalized_path(hint));
        } else {
            candidates.push(self.root.clone());
        }
        for path in &self.model_paths {
            if !candidates.contains(path) {
                candidates.push(path.clone());
            }
        }
        for path in candidates {
            if !self.paths.contains_key(&path) {
                continue;
            }
            self.load_file(&path, cancelled)?;
            if let Some(object) = self.files[&path].objects.get(id) {
                return Ok(Some((path, object.clone())));
            }
        }
        Ok(None)
    }

    fn resolve(
        &mut self,
        id: &str,
        hint: Option<&str>,
        seen: &mut HashSet<(String, String)>,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<Option<Arc<Geometry>>, String> {
        if cancelled() {
            return Err("Model loading cancelled".into());
        }
        if seen.len() >= MAX_DEPTH {
            return Err("3MF component nesting too deep".into());
        }
        let Some((path, object)) = self.find_object(id, hint, cancelled)? else {
            return Ok(None);
        };
        if object.components.is_empty() {
            return Ok(object.mesh);
        }
        let key = (path, id.to_string());
        if let Some(cached) = self.local_cache.get(&key) {
            return Ok(Some(cached.clone()));
        }
        if !seen.insert(key.clone()) {
            return Ok(None);
        }
        let mut geometry = object.mesh.as_deref().cloned().unwrap_or_default();
        let mut has_geometry = !geometry.positions.is_empty();
        let mut all_have_uvs = !has_geometry || geometry.uvs.is_some();
        let mut uvs = geometry.uvs.take().unwrap_or_default();
        for component in &object.components {
            if let Some(local) =
                self.resolve(&component.id, component.path.as_deref(), seen, cancelled)?
            {
                super::append_colors(
                    &mut geometry.colors,
                    geometry.positions.len(),
                    &local.colors,
                );
                component
                    .transform
                    .append(&local.positions, &mut geometry.positions);
                has_geometry = true;
                if let Some(local_uvs) = &local.uvs {
                    uvs.extend_from_slice(local_uvs);
                } else {
                    all_have_uvs = false;
                }
            }
        }
        seen.remove(&key);
        if !has_geometry {
            return Ok(None);
        }
        if all_have_uvs {
            geometry.uvs = Some(uvs);
        }
        let result = Arc::new(geometry);
        self.local_cache.insert(key, result.clone());
        Ok(Some(result))
    }

    pub fn load_plate(&mut self, index: usize) -> Result<Mesh, String> {
        self.load_plate_cancellable(index, || false)
    }

    pub(crate) fn load_plate_cancellable(
        &mut self,
        index: usize,
        request_cancelled: impl Fn() -> bool,
    ) -> Result<Mesh, String> {
        let session_cancelled = self.cancelled.clone();
        let cancelled = || session_cancelled.load(Ordering::Relaxed) || request_cancelled();
        let result = self.build_plate(index, &cancelled);
        // Resolved assemblies are temporary; keep only a bounded cache of the
        // original parsed parts between requests.
        self.local_cache.clear();
        self.trim_parsed_geometry();
        result
    }

    fn build_plate(&mut self, index: usize, cancelled: &dyn Fn() -> bool) -> Result<Mesh, String> {
        let plate = self
            .plates
            .get(index)
            .cloned()
            .ok_or("Plate index out of range")?;
        let mut colors = Vec::new();
        let mut positions = Vec::new();
        let mut uvs = Vec::new();
        let mut all_have_uvs = true;
        let root_build = self.files[&self.root].build.clone();
        for inst in &plate.instances {
            let Some(mesh) = self.resolve(&inst.object_id, None, &mut HashSet::new(), cancelled)?
            else {
                continue;
            };
            let transform = self
                .assembled
                .get(&(inst.object_id.clone(), inst.instance_id.clone()))
                .copied()
                .or_else(|| {
                    let candidates: Vec<_> = root_build
                        .iter()
                        .filter(|b| b.id == inst.object_id)
                        .collect();
                    let idx = inst.instance_id.parse::<usize>().unwrap_or(0);
                    candidates
                        .get(idx)
                        .or_else(|| candidates.first())
                        .map(|b| b.transform)
                })
                .unwrap_or_else(Transform::identity);
            super::append_colors(&mut colors, positions.len(), &mesh.colors);
            transform.append(&mesh.positions, &mut positions);
            if let Some(values) = &mesh.uvs {
                uvs.extend_from_slice(values);
            } else {
                all_have_uvs = false;
            }
        }
        if positions.is_empty() && self.plates.len() == 1 {
            for path in self.model_paths.clone() {
                self.load_file(&path, cancelled)?;
                for object in self.files[&path].objects.values() {
                    if let Some(mesh) = &object.mesh {
                        super::append_colors(&mut colors, positions.len(), &mesh.colors);
                        positions.extend_from_slice(&mesh.positions);
                        if let Some(values) = &mesh.uvs {
                            uvs.extend_from_slice(values);
                        } else {
                            all_have_uvs = false;
                        }
                    }
                }
            }
        }
        if cancelled() {
            return Err("Model loading cancelled".into());
        }
        Mesh::centered(positions, all_have_uvs.then_some(uvs)).map(|mesh| mesh.with_colors(colors))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Cursor, Write};
    use zip::{write::SimpleFileOptions, ZipWriter};

    fn project_bytes() -> Vec<u8> {
        let root = r#"<model xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06">
          <resources>
            <object id="1"><components><component objectid="10" p:path="/3D/Objects/a.model"/></components></object>
            <object id="2"><components><component objectid="20" p:path="/3D/Objects/b.model" transform="1 0 0 0 1 0 0 0 1 3 0 0"/></components></object>
          </resources>
          <build><item objectid="1"/><item objectid="2" transform="1 0 0 0 1 0 0 0 1 20 0 0"/></build>
        </model>"#;
        let part = |id: u8| {
            format!(
                r#"<model><resources><object id="{id}"><mesh><vertices>
          <vertex x="0" y="0" z="0"/><vertex x="10" y="0" z="0"/><vertex x="0" y="10" z="0"/>
          </vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object></resources></model>"#
            )
        };
        let settings = r#"<config>
          <plate><metadata key="plater_id" value="1"/><metadata key="plater_name" value="First &amp; best"/>
            <model_instance><metadata key="object_id" value="1"/><metadata key="instance_id" value="0"/></model_instance></plate>
          <plate><metadata key="plater_id" value="2"/>
            <model_instance><metadata key="object_id" value="2"/><metadata key="instance_id" value="0"/></model_instance></plate>
          <assemble><assemble_item object_id="1" instance_id="0" transform="1 0 0 0 1 0 0 0 1 5 0 0"/></assemble>
        </config>"#;
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        for (name, body) in [
            ("3D/3dmodel.model", root.to_string()),
            ("3D/Objects/a.model", part(10)),
            ("3D/Objects/b.model", part(20)),
            ("Metadata/model_settings.config", settings.to_string()),
        ] {
            zip.start_file(name, SimpleFileOptions::default()).unwrap();
            zip.write_all(body.as_bytes()).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }

    #[test]
    fn loads_plates_on_demand_and_centers_them() {
        let mut project = Project::open(Cursor::new(project_bytes())).unwrap();
        assert_eq!(project.plates().len(), 2);
        assert_eq!(project.plates()[0].name, "First & best");
        assert_eq!(project.plates()[1].name, "Plate 2");
        assert_eq!(project.files.len(), 1);
        let first = project.load_plate(0).unwrap();
        assert_eq!(project.files.len(), 2);
        assert_eq!(
            first.positions,
            [-5.0, -5.0, 0.0, 5.0, -5.0, 0.0, -5.0, 5.0, 0.0]
        );
        let second = project.load_plate(1).unwrap();
        assert_eq!(project.files.len(), 3);
        assert_eq!(second.positions, first.positions);
    }

    #[test]
    fn evicts_inactive_parts_without_losing_the_root_or_plate_metadata() {
        let mut project = Project::open(Cursor::new(project_bytes())).unwrap();
        let first = project.load_plate(0).unwrap();
        project
            .files
            .get_mut("3d/objects/a.model")
            .unwrap()
            .geometry_bytes = PARSED_GEOMETRY_CACHE_BYTES;
        project.load_plate(1).unwrap();
        assert!(!project.files.contains_key("3d/objects/a.model"));
        assert!(project.files.contains_key(&project.root));
        assert!(project.local_cache.is_empty());
        assert_eq!(project.load_plate(0).unwrap(), first);
    }

    #[test]
    fn rejects_invalid_input_and_bad_plate() {
        assert!(Project::open(Cursor::new(b"not zip")).is_err());
        let mut project = Project::open(Cursor::new(project_bytes())).unwrap();
        assert!(project.load_plate(2).is_err());
    }

    #[test]
    fn cancelled_project_does_not_continue_loading() {
        let cancelled = Arc::new(AtomicBool::new(false));
        let mut project =
            Project::open_cancellable(Cursor::new(project_bytes()), cancelled.clone()).unwrap();
        cancelled.store(true, Ordering::Relaxed);
        assert!(project.load_plate(0).unwrap_err().contains("cancelled"));
    }

    #[test]
    fn cancelling_a_prefetch_keeps_the_project_available_for_foreground_requests() {
        let mut project = Project::open(Cursor::new(project_bytes())).unwrap();
        assert!(project
            .load_plate_cancellable(0, || true)
            .unwrap_err()
            .contains("cancelled"));
        assert_eq!(project.files.len(), 1);
        assert!(project.local_cache.is_empty());
        assert_eq!(project.load_plate(1).unwrap().positions.len(), 9);
    }
    #[test]
    fn preserves_distinct_build_transforms_for_repeated_objects() {
        let model = r#"<model><resources><object id="1"><mesh><vertices>
          <vertex x="0" y="0" z="0"/><vertex x="2" y="0" z="0"/><vertex x="0" y="2" z="0"/>
          </vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object></resources>
          <build><item objectid="1"/><item objectid="1" transform="1 0 0 0 1 0 0 0 1 10 0 0"/></build></model>"#;
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        zip.start_file("3D/3dmodel.model", SimpleFileOptions::default())
            .unwrap();
        zip.write_all(model.as_bytes()).unwrap();
        let mut project = Project::open(Cursor::new(zip.finish().unwrap().into_inner())).unwrap();
        let mesh = project.load_plate(0).unwrap();
        assert_eq!(mesh.positions.len(), 18);
        assert_eq!(mesh.bbox_min[0], -6.0);
        assert_eq!(mesh.bbox_max[0], 6.0);
    }

    #[test]
    fn preserves_material_and_corner_colors_through_components() {
        let model = r##"<model xmlns:m="materials"><resources>
          <basematerials id="7"><base name="red" displaycolor="#FF0000FF"/></basematerials>
          <m:colorgroup id="8"><m:color color="#00FF00"/><m:color color="#0000FF"/></m:colorgroup>
          <object id="1" pid="7" pindex="0"><mesh><vertices>
          <vertex x="0" y="0" z="0"/><vertex x="2" y="0" z="0"/><vertex x="0" y="2" z="0"/>
          </vertices><triangles><triangle v1="0" v2="1" v3="2"/>
          <triangle v1="0" v2="2" v3="1" pid="8" p1="0" p2="1"/></triangles></mesh></object>
          <object id="2"><components><component objectid="1"/></components></object>
          </resources><build><item objectid="2"/></build></model>"##;
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        zip.start_file("3D/3dmodel.model", SimpleFileOptions::default())
            .unwrap();
        zip.write_all(model.as_bytes()).unwrap();
        let mut project = Project::open(zip.finish().unwrap()).unwrap();
        let mesh = project.load_plate(0).unwrap();
        assert_eq!(
            mesh.colors,
            [1., 0., 0., 1., 0., 0., 1., 0., 0., 0., 1., 0., 0., 0., 1., 0., 1., 0.]
        );
    }

    #[test]
    fn preserves_texture_coordinates_through_components() {
        let model = r#"<model xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02"><resources>
          <object id="1" pid="8"><mesh><vertices>
          <vertex x="0" y="0" z="0"/><vertex x="2" y="0" z="0"/><vertex x="0" y="2" z="0"/>
          </vertices><triangles><triangle v1="0" v2="1" v3="2" p1="0" p2="1" p3="2"/></triangles></mesh></object>
          <object id="2"><components><component objectid="1" transform="1 0 0 0 1 0 0 0 1 3 0 0"/></components></object>
          <m:texture2dgroup id="8" texid="7"><m:tex2coord u="0" v="0"/><m:tex2coord u="1" v="0"/><m:tex2coord u="0" v="1"/></m:texture2dgroup>
          </resources><build><item objectid="2"/></build></model>"#;
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        zip.start_file("3D/3dmodel.model", SimpleFileOptions::default())
            .unwrap();
        zip.write_all(model.as_bytes()).unwrap();
        let mut project = Project::open(Cursor::new(zip.finish().unwrap().into_inner())).unwrap();
        let mesh = project.load_plate(0).unwrap();
        assert_eq!(mesh.uvs.unwrap(), [0.0, 0.0, 1.0, 0.0, 0.0, 1.0]);
    }

    #[test]
    fn honors_package_root_relationship() {
        let model = |size| {
            format!(
                r#"<model><resources><object id="1"><mesh><vertices>
          <vertex x="0" y="0" z="0"/><vertex x="{size}" y="0" z="0"/><vertex x="0" y="{size}" z="0"/>
          </vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object></resources>
          <build><item objectid="1"/></build></model>"#
            )
        };
        let rels = r#"<Relationships><Relationship Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" Target="/3D/actual.model"/></Relationships>"#;
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        for (name, body) in [
            ("3D/3dmodel.model", model(10)),
            ("3D/actual.model", model(2)),
            ("_rels/.rels", rels.to_string()),
        ] {
            zip.start_file(name, SimpleFileOptions::default()).unwrap();
            zip.write_all(body.as_bytes()).unwrap();
        }
        let mut project = Project::open(Cursor::new(zip.finish().unwrap().into_inner())).unwrap();
        let mesh = project.load_plate(0).unwrap();
        assert_eq!(mesh.bbox_min, [-1.0, -1.0, 0.0]);
        assert_eq!(mesh.bbox_max, [1.0, 1.0, 0.0]);
    }

    #[test]
    fn ignores_empty_plates_in_project_settings() {
        let root = r#"<model><resources><object id="1"><mesh><vertices>
          <vertex x="0" y="0" z="0"/><vertex x="2" y="0" z="0"/><vertex x="0" y="2" z="0"/>
          </vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object></resources>
          <build><item objectid="1"/></build></model>"#;
        let settings = r#"<config><plate><metadata key="plater_id" value="1"/></plate>
          <plate><metadata key="plater_id" value="2"/><model_instance>
          <metadata key="object_id" value="1"/></model_instance></plate></config>"#;
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        for (name, body) in [
            ("3D/3dmodel.model", root),
            ("Metadata/model_settings.config", settings),
        ] {
            zip.start_file(name, SimpleFileOptions::default()).unwrap();
            zip.write_all(body.as_bytes()).unwrap();
        }
        let mut project = Project::open(Cursor::new(zip.finish().unwrap().into_inner())).unwrap();
        assert_eq!(project.plates().len(), 1);
        assert_eq!(project.plates()[0].id, "2");
        assert_eq!(project.load_plate(0).unwrap().positions.len(), 9);
    }

    #[test]
    #[ignore = "requires VIEWER_SAMPLE_3MF pointing to a local project"]
    fn loads_local_project_first_plate() {
        let path = std::env::var("VIEWER_SAMPLE_3MF").expect("set VIEWER_SAMPLE_3MF");
        let start = std::time::Instant::now();
        let mut project = Project::open(std::fs::File::open(path).unwrap()).unwrap();
        let opened = start.elapsed();
        let plates = project.plates().len();
        let mesh = project.load_plate(0).unwrap();
        eprintln!(
            "3MF: {plates} plates; first plate {} triangles; metadata {opened:?}; total {:?}",
            mesh.positions.len() / 9,
            start.elapsed()
        );
        assert!(!mesh.positions.is_empty());
        let mut triangles = mesh.positions.len() / 9;
        for index in 1..plates {
            let plate = project.load_plate(index).unwrap();
            eprintln!(
                "Plate {}: {} triangles, {:?}",
                index + 1,
                plate.positions.len() / 9,
                start.elapsed()
            );
            triangles += plate.positions.len() / 9;
        }
        eprintln!("3MF total: {triangles} triangles");
    }
}
