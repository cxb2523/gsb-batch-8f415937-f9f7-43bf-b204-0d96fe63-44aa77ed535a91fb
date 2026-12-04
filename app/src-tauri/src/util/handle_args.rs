use std::path::{Path, PathBuf};

use tauri::AppHandle;
use thiserror::Error;

use crate::{commands::open_and_emit, structs::Result};

#[derive(Debug, Error)]
pub enum ArgsError {
    #[error("Cannot use path as string: '{0}'")]
    InvalidPath(PathBuf), // carries the offending path now too
}

pub(crate) fn handle_args(
    app: &AppHandle,
    args: Option<Vec<String>>,
    cwd: Option<PathBuf>,
) -> Result<()> {
    let args = args.unwrap_or_else(|| std::env::args().collect());

    if args.len() <= 1 {
        return Ok(());
    }

    let base = cwd
        .or_else(|| std::env::current_dir().ok())
        .unwrap_or_default();

    let mut paths = Vec::new();
    for arg in args.iter().skip(1) {
        // Ignore CLI flags (e.g. OS/launcher flags like `--...` or `-psn_...`).
        if arg.starts_with('-') {
            continue;
        }
        let path = resolve_arg_path(arg, &base);
        if path.to_str().is_none() {
            return Err(ArgsError::InvalidPath(path).into());
        }
        paths.push(path);
    }

    if !paths.is_empty() {
        open_and_emit(app, &paths);
    }

    Ok(())
}

/// Resolves a CLI path argument, decoding `file://` URIs that Linux desktop
/// launchers (`%U`) may pass for "Open with".
fn resolve_arg_path(arg: &str, base: &Path) -> PathBuf {
    let decoded = decode_file_uri(arg);
    let candidate = decoded.as_deref().unwrap_or(arg);
    let args_path = Path::new(candidate);
    if args_path.is_absolute() {
        args_path.to_path_buf()
    } else {
        base.join(args_path)
    }
}

fn decode_file_uri(arg: &str) -> Option<String> {
    let rest = arg
        .strip_prefix("file://localhost")
        .or_else(|| arg.strip_prefix("file://"))?;
    // Anything but `/` here is a host (`file://server/share/x.rnpf`). Windows
    // reaches it as a UNC path; elsewhere it cannot be opened as a file.
    #[cfg(windows)]
    let unc = !rest.starts_with('/');
    #[cfg(not(windows))]
    if !rest.starts_with('/') {
        return None;
    }
    let mut bytes = Vec::with_capacity(rest.len());
    let raw = rest.as_bytes();
    let mut i = 0;
    while i < raw.len() {
        if raw[i] == b'%'
            && i + 2 < raw.len()
            && let (Some(hi), Some(lo)) = (hex_val(raw[i + 1]), hex_val(raw[i + 2]))
        {
            bytes.push((hi << 4) | lo);
            i += 3;
            continue;
        }
        bytes.push(raw[i]);
        i += 1;
    }
    let path = String::from_utf8(bytes).ok()?;
    // On Windows, `file:///C:/foo` has a leading slash before the drive letter.
    #[cfg(windows)]
    let path = if unc {
        format!(r"\\{}", path.replace('/', r"\"))
    } else if path.as_bytes().first() == Some(&b'/')
        && path.as_bytes().get(2) == Some(&b':')
    {
        path[1..].to_string()
    } else {
        path
    };
    Some(path)
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_file_uris_with_spaces() {
        assert_eq!(
            decode_file_uri("file:///home/user/My%20Notes/lecture%201.rnpf").as_deref(),
            Some("/home/user/My Notes/lecture 1.rnpf")
        );
        assert_eq!(
            decode_file_uri("file://localhost/tmp/test.rnpf").as_deref(),
            Some("/tmp/test.rnpf")
        );
        assert_eq!(decode_file_uri("/plain/path.rnpf"), None);
    }

    #[test]
    fn file_uris_with_a_host() {
        let decoded = decode_file_uri("file://server/share/My%20Notes.rnpf");
        #[cfg(windows)]
        assert_eq!(decoded.as_deref(), Some(r"\\server\share\My Notes.rnpf"));
        #[cfg(not(windows))]
        assert_eq!(decoded, None);
    }
}
