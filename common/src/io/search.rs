//! Search across notes. Each saved note carries a small `text` entry (see
//! `Rnpf::create_from_data`) with what is searchable per page: its name,
//! section, typed text and the text of an imported PDF page. Searching reads
//! only that (and `meta`), never the strokes; files from before it existed
//! are read from their data instead.

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::structs::data::{Block, Content, Meta};

/// What search sees of one page.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct PageText {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub section: Option<String>,
    /// Typed text blocks and the PDF page's text, one per line.
    #[serde(default)]
    pub text: String,
}

/// What search sees of one note: its pages, in order.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct NoteText {
    pub pages: Vec<PageText>,
}

impl NoteText {
    pub fn from_content(content: &Content) -> Self {
        let pages = content
            .pages
            .iter()
            .map(|p| {
                let mut lines: Vec<&str> = Vec::new();
                for layer in &p.layers {
                    for block in &layer.blocks {
                        if let Block::Text(t) = block {
                            lines.push(&t.text);
                        }
                    }
                }
                if let Some(pdf) = &p.background_text {
                    lines.push(pdf);
                }
                PageText {
                    id: p.id.clone(),
                    name: p.name.clone(),
                    section: p.section.as_ref().map(|s| s.name.clone()),
                    text: lines.join("\n"),
                }
            })
            .collect();
        Self { pages }
    }
}

/// One search result: a note, and the page the match is on (none when only
/// the note's title, folder or tags matched).
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq)]
pub struct SearchHit {
    pub path: String,
    pub title: String,
    pub folder: Option<String>,
    /// Index of the page, in the note's order.
    pub page: Option<u32>,
    pub page_name: Option<String>,
    /// The text around the first match, on one line.
    pub snippet: Option<String>,
}

fn push_folded(c: char, out: &mut String) {
    for lc in c.to_lowercase() {
        match lc {
            'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' | 'ā' => out.push('a'),
            'ç' | 'ć' | 'č' => out.push('c'),
            'è' | 'é' | 'ê' | 'ë' | 'ē' | 'ę' | 'ě' => out.push('e'),
            'ì' | 'í' | 'î' | 'ï' | 'ī' => out.push('i'),
            'ñ' | 'ń' | 'ň' => out.push('n'),
            'ò' | 'ó' | 'ô' | 'õ' | 'ö' | 'ø' | 'ō' => out.push('o'),
            'ù' | 'ú' | 'û' | 'ü' | 'ū' | 'ů' => out.push('u'),
            'ý' | 'ÿ' => out.push('y'),
            'ś' | 'š' => out.push('s'),
            'ź' | 'ż' | 'ž' => out.push('z'),
            'ł' => out.push('l'),
            'ř' => out.push('r'),
            'ß' => out.push_str("ss"),
            _ => out.push(lc),
        }
    }
}

/// Lowercase without accents, so "Uber" finds "Über" and "francais" "Français".
/// Covers the Latin letters notes are written in; others pass through.
pub fn fold(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        push_folded(c, &mut out);
    }
    out
}

/// Characters of context on each side of a match in a snippet.
const SNIPPET_CONTEXT: usize = 40;

/// The text around the first place `word` (folded) occurs in `text`, or none.
fn snippet(text: &str, word: &str) -> Option<String> {
    let chars: Vec<char> = text.chars().collect();
    // The folded text, remembering where each original character starts in
    // it, so a match found there maps back to the original.
    let mut joined = String::with_capacity(text.len());
    let mut starts = Vec::with_capacity(chars.len());
    for &c in &chars {
        starts.push(joined.len());
        push_folded(c, &mut joined);
    }
    let at = joined.find(word)?;
    let i = starts.partition_point(|&s| s <= at).saturating_sub(1);
    let from = i.saturating_sub(SNIPPET_CONTEXT);
    let to = (i + word.chars().count() + SNIPPET_CONTEXT).min(chars.len());
    let mut s = chars[from..to]
        .iter()
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    if from > 0 {
        s.insert(0, '…');
    }
    if to < chars.len() {
        s.push('…');
    }
    Some(s)
}

/// A note as search sees it.
pub struct Searchable<'a> {
    pub path: &'a str,
    pub meta: &'a Meta,
    pub text: &'a NoteText,
}

/// Searches `notes` for every word of `query`: notes whose title, folder or
/// tags hold them all come first, then pages that hold them all (the note's
/// title counting for each of its pages, as long as one word is on the page
/// itself). At most `limit` hits.
pub fn search(notes: &[Searchable], query: &str, limit: usize) -> Vec<SearchHit> {
    let words: Vec<String> = fold(query).split_whitespace().map(str::to_string).collect();
    if words.is_empty() || limit == 0 {
        return Vec::new();
    }

    let mut by_note = Vec::new();
    let mut by_page = Vec::new();
    for n in notes {
        let about = fold(&format!(
            "{} {} {}",
            n.meta.title,
            n.meta.folder.as_deref().unwrap_or(""),
            n.meta.tags.join(" ")
        ));
        let hit = |page: Option<(usize, &PageText)>, snippet: Option<String>| SearchHit {
            path: n.path.to_string(),
            title: n.meta.title.clone(),
            folder: n.meta.folder.clone(),
            page: page.map(|(i, _)| i as u32),
            page_name: page.map(|(_, p)| p.name.clone()),
            snippet,
        };
        if words.iter().all(|w| about.contains(w.as_str())) {
            by_note.push(hit(None, None));
            if by_note.len() >= limit {
                break;
            }
        }
        if by_page.len() >= limit {
            continue;
        }
        for (i, p) in n.text.pages.iter().enumerate() {
            let header = fold(&format!("{} {}", p.name, p.section.as_deref().unwrap_or("")));
            let body = fold(&p.text);
            let on_page = words.iter().any(|w| header.contains(w.as_str()) || body.contains(w.as_str()));
            if on_page
                && words
                    .iter()
                    .all(|w| header.contains(w.as_str()) || body.contains(w.as_str()) || about.contains(w.as_str()))
            {
                let first = words.iter().find(|w| body.contains(w.as_str()));
                by_page.push(hit(Some((i, p)), first.and_then(|w| snippet(&p.text, w))));
                if by_page.len() >= limit {
                    break;
                }
            }
        }
    }
    by_note.into_iter().chain(by_page).take(limit).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn note(title: &str, pages: &[(&str, &str)]) -> (Meta, NoteText) {
        let meta = Meta {
            title: title.into(),
            ..Meta::default()
        };
        let text = NoteText {
            pages: pages
                .iter()
                .enumerate()
                .map(|(i, (name, text))| PageText {
                    id: format!("p{i}"),
                    name: name.to_string(),
                    section: None,
                    text: text.to_string(),
                })
                .collect(),
        };
        (meta, text)
    }

    fn run(notes: &[(Meta, NoteText)], q: &str) -> Vec<SearchHit> {
        let list: Vec<Searchable> = notes
            .iter()
            .map(|(meta, text)| Searchable { path: "x.rnpf", meta, text })
            .collect();
        search(&list, q, 50)
    }

    #[test]
    fn folds_case_and_accents() {
        assert_eq!(fold("Über Straße"), "uber strasse");
        assert_eq!(fold("Français"), "francais");
    }

    #[test]
    fn finds_titles_then_pages_with_snippets() {
        let notes = [
            note("Deutsch", &[("Page 1", "Kritik am Sprachwandel, ein Freund der Sprache")]),
            note("Sprachwandel Notizen", &[("Page 1", "nothing here")]),
        ];
        let hits = run(&notes, "sprachwandel");
        assert_eq!(hits.len(), 2);
        assert_eq!(hits[0].title, "Sprachwandel Notizen");
        assert_eq!(hits[0].page, None);
        assert_eq!(hits[1].page, Some(0));
        assert!(hits[1].snippet.as_deref().unwrap().contains("Sprachwandel"));
    }

    #[test]
    fn needs_every_word_and_counts_the_title_for_its_pages() {
        let notes = [note("Mathe", &[("Page 1", "Integral von x"), ("Page 2", "Ableitung")])];
        assert_eq!(run(&notes, "mathe integral").len(), 1);
        assert_eq!(run(&notes, "integral ableitung").len(), 0);
        assert!(run(&notes, "   ").is_empty());
    }

    #[test]
    fn snippets_trim_long_text_and_keep_accents() {
        let long = format!("{} Prüfung {}", "a ".repeat(100), "b ".repeat(100));
        let s = snippet(&long, "prufung").unwrap();
        assert!(s.starts_with('…') && s.ends_with('…'));
        assert!(s.contains("Prüfung"));
        assert!(s.chars().count() < 100);
    }
}
