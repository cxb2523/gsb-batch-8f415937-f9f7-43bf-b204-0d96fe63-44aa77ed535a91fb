use serde::{Deserialize, Serialize};
use specta::Type;

#[derive(Clone, Debug, Deserialize, Serialize, Type)]
pub enum EntryType {
    File(super::index::File),
    Folder {
        content: Vec<EntryType>,
        name: String,
    },
}

impl EntryType {
    pub fn create_folder(name: String) -> Self {
        EntryType::Folder {
            content: vec![],
            name,
        }
    }

    pub fn from_index(files: Vec<super::index::File>) -> Self {
        let mut root_content: Vec<EntryType> = vec![];

        for file in files {
            if let Some(folder) = file.folder.clone() {
                let segments: Vec<&str> = folder.split('/').filter(|s| !s.is_empty()).collect();
                if segments.is_empty() {
                    root_content.push(Self::File(file));
                } else {
                    Self::insert_at(&mut root_content, &segments, file);
                }
            } else {
                root_content.push(Self::File(file))
            }
        }

        Self::sort(&mut root_content);
        Self::Folder {
            content: root_content,
            name: "root".into(),
        }
    }

    /// A stable order instead of `read_dir`'s: folders first, by name, then
    /// notebooks by title (ties by path). The dashboard sorts again by what
    /// the user picked; this keeps everything else (search, quick open) from
    /// changing order between scans.
    fn sort(content: &mut [EntryType]) {
        content.sort_by(|a, b| match (a, b) {
            (EntryType::Folder { name: x, .. }, EntryType::Folder { name: y, .. }) => {
                x.to_lowercase().cmp(&y.to_lowercase()).then_with(|| x.cmp(y))
            }
            (EntryType::Folder { .. }, EntryType::File(_)) => std::cmp::Ordering::Less,
            (EntryType::File(_), EntryType::Folder { .. }) => std::cmp::Ordering::Greater,
            (EntryType::File(x), EntryType::File(y)) => x
                .title
                .to_lowercase()
                .cmp(&y.title.to_lowercase())
                .then_with(|| x.path.cmp(&y.path)),
        });
        for e in content.iter_mut() {
            if let EntryType::Folder { content, .. } = e {
                Self::sort(content);
            }
        }
    }

    // This part has been made with some help of Claude Sonnet 4.6
    fn insert_at(content: &mut Vec<EntryType>, path: &[&str], file: super::index::File) {
        if path.is_empty() {
            content.push(EntryType::File(file));
            return;
        }

        let segment = path[0];

        let folder = content
            .iter_mut()
            .find(|e| matches!(e, EntryType::Folder { name, .. } if name == segment));

        if let Some(EntryType::Folder { content: inner, .. }) = folder {
            Self::insert_at(inner, &path[1..], file);
        } else {
            let mut new_folder = Self::create_folder(segment.to_string());
            if let EntryType::Folder { content: inner, .. } = &mut new_folder {
                Self::insert_at(inner, &path[1..], file);
            }
            content.push(new_folder);
        }
    }
}
