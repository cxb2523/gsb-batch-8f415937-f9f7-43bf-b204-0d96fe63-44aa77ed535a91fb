use crate::commands::*;
use crate::events;

use tauri_specta::{Builder, collect_commands, collect_events};
pub(crate) mod app_handle;
pub(crate) mod dialog;
mod display_error;
pub mod export_bindings;
mod handle_args;
mod handle_drag_drop;
pub(crate) mod paths;

pub(crate) use display_error::*;
pub(crate) use handle_args::*;
pub(crate) use handle_drag_drop::*;

pub(crate) fn get_builder() -> tauri_specta::Builder {
    Builder::<tauri::Wry>::new()
        .commands(collect_commands![
            ready,
            quit,
            open_in_new_window,
            open_linked_window,
            leave_linked_note,
            register_open_file,
            unregister_open_file,
            focus_file_window,
            get_defaults,
            list_jot_notes,
            open_notes_dialog,
            open_notes,
            new_note,
            save_note,
            save_note_to_storage,
            save_note_dialog,
            add_asset,
            copy_assets,
            search_notes,
            set_note_tags,
            close_asset_session,
            get_settings,
            set_settings,
            get_notebooks,
            set_jot_notes,
            export_file,
            export_files,
            copy_image,
            copy_text,
            is_library_note,
            share_note,
            pack_note_bytes,
            peek_note,
            open_embedded_note,
            get_recent_files,
            remove_recent_file,
            clear_recent_files,
            get_pinned_files,
            set_pinned_file,
            get_folder_orders,
            set_folder_order,
            trash_note_file,
            rename_note,
            move_note,
            duplicate_note,
            rename_folder,
            start_presenting,
            stop_presenting,
            list_versions,
            open_version_copy,
            restore_version,
            update_support,
            crate::plugins::list_plugins,
            crate::plugins::enabled_plugins,
            crate::plugins::safe_mode,
            crate::plugins::plugins_folder,
            crate::plugins::enable_plugin,
            crate::plugins::disable_plugin,
            crate::plugins::plugin_consent_request,
            crate::plugins::answer_plugin_consent,
        ])
        .events(collect_events![
            events::Open,
            events::SettingsUpdate,
            crate::plugins::PluginsChanged,
            events::DialogEvent,
            events::DragDropFileEvent,
            events::DroppedFiles,
            events::PresentEnded
        ])
        .typ::<common::structs::data::NoteData>()
        .typ::<common::structs::defaults::Defaults>()
        .typ::<crate::structs::Settings>()
}
