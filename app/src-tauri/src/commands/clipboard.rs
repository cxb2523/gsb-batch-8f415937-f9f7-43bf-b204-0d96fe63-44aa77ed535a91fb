//! Copying exports to the system clipboard.
//!
//! Done here rather than with the webview's `ClipboardItem`, which works in
//! WebView2 but not reliably in WebKitGTK (Wayland in particular). The
//! webview renders the PNG as it does for a file export and sends its bytes.

#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod imp {
    use std::sync::Mutex;

    use arboard::{Clipboard, ImageData};
    use base64::{Engine, engine::general_purpose::STANDARD as BASE64};

    /// One clipboard for the app's lifetime. On Linux the app itself serves
    /// what it copied to whoever pastes, and only while its `Clipboard`
    /// lives: one dropped right after copying would take the image with it
    /// (unless a clipboard manager took a copy first).
    static CLIPBOARD: Mutex<Option<Clipboard>> = Mutex::new(None);

    fn with_clipboard<T>(f: impl FnOnce(&mut Clipboard) -> Result<T, arboard::Error>) -> Result<T, String> {
        let mut guard = CLIPBOARD.lock().map_err(|_| "The clipboard is unavailable.".to_string())?;
        if guard.is_none() {
            *guard = Some(Clipboard::new().map_err(|e| format!("The clipboard is unavailable: {e}"))?);
        }
        f(guard.as_mut().expect("set above")).map_err(|e| format!("Copying failed: {e}"))
    }

    pub fn copy_png(png_base64: &str) -> Result<(), String> {
        let bytes = BASE64
            .decode(png_base64)
            .map_err(|e| format!("Copying failed, the image is invalid: {e}"))?;
        let img = image::load_from_memory_with_format(&bytes, image::ImageFormat::Png)
            .map_err(|e| format!("Copying failed, the image is invalid: {e}"))?
            .into_rgba8();
        let (width, height) = img.dimensions();
        let data = ImageData {
            width: width as usize,
            height: height as usize,
            bytes: img.into_raw().into(),
        };
        with_clipboard(|c| c.set_image(data))
    }

    pub fn copy_text(text: String) -> Result<(), String> {
        with_clipboard(|c| c.set_text(text))
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
mod imp {
    pub fn copy_png(_: &str) -> Result<(), String> {
        Err("Copying images is not supported on this device yet.".into())
    }

    pub fn copy_text(_: String) -> Result<(), String> {
        Err("Copying is not supported on this device yet.".into())
    }
}

/// Puts a PNG image (base64) on the clipboard, as a bitmap other apps can
/// paste (Discord, Word, Anki...).
#[tauri::command]
#[specta::specta]
pub async fn copy_image(png_base64: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || imp::copy_png(&png_base64))
        .await
        .map_err(|e| e.to_string())?
}

/// Puts text on the clipboard (an SVG export's markup).
#[tauri::command]
#[specta::specta]
pub async fn copy_text(text: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || imp::copy_text(text))
        .await
        .map_err(|e| e.to_string())?
}
