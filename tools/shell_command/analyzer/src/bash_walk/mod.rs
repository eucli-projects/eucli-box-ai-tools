#![allow(dead_code)] // Ported-from-reference interfaces, some not yet wired into the protocol; kept for later stages.
//! AST-based walker ported from Claude Code `utils/bash/ast.ts`
//! (parseForSecurityFromAst / walkProgram / collectCommands / walkCommand /
//! walkArgument / walkString / redirect walkers / variable tracking).
//!
//! Design property: FAIL-CLOSED. Any tree-sitter node type not explicitly
//! handled makes the whole command "too complex". This module answers one
//! question: "Can we produce a trustworthy argv[] for each simple command?"
//!
//! Port notes:
//! - tree-sitter node `text` spans are taken via utf8_text on the source.
//! - varScope is `HashMap<String,String>`; placeholders are the same strings
//!   as Claude (`__CMDSUB_OUTPUT__`, `__TRACKED_VAR__`).
//! - The walker works on u8 byte offsets directly (Rust &str slicing is safe
//!   because tree-sitter offsets are byte offsets on the same UTF-8 string).

mod expressions;
mod statements;

use std::collections::HashMap;

use once_cell::sync::Lazy;
use regex::Regex;
use tree_sitter::Node;

use crate::protocol::InternalCommand;

pub const CMDSUB_PLACEHOLDER: &str = "__CMDSUB_OUTPUT__";
pub const VAR_PLACEHOLDER: &str = "__TRACKED_VAR__";

pub(super) static BRACE_EXPANSION_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"\{[^{}\s]*(,|\.\.)[^{}\s]*\}").unwrap());
static CONTROL_CHAR_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"[\x00-\x08\x0B-\x1F\x7F]").unwrap());
static UNICODE_WHITESPACE_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"[\u00A0\u1680\u2000-\u200B\u2028\u2029\u202F\u205F\u3000\uFEFF]").unwrap()
});
static BACKSLASH_WHITESPACE_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"\\[ \t]|[^ \t\n\\]\\\n").unwrap());
static ZSH_TILDE_BRACKET_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"~\[").unwrap());
static ZSH_EQUALS_EXPANSION_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"(?:^|[\s;&|])=[a-zA-Z_]").unwrap());
static BRACE_WITH_QUOTE_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r#"\{[^}]*['\"]"#).unwrap());
pub(super) static BACKSLASH_ESCAPE_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"\\(.)").unwrap());

pub(super) fn contains_any_placeholder(value: &str) -> bool {
    value.contains(CMDSUB_PLACEHOLDER) || value.contains(VAR_PLACEHOLDER)
}

pub(super) fn strip_raw_string(text: &str) -> &str {
    &text[1..text.len().saturating_sub(1)]
}

#[derive(Debug)]
pub enum WalkError {
    TooComplex { reason: String },
}

impl WalkError {
    pub(super) fn too_complex(node: Node) -> Self {
        WalkError::TooComplex {
            reason: format!("Unhandled node type: {}", node.kind()),
        }
    }

    pub(super) fn with_reason(reason: impl Into<String>) -> Self {
        WalkError::TooComplex {
            reason: reason.into(),
        }
    }
}

pub type WalkResult<T> = Result<T, WalkError>;

pub(super) fn too_complex(node: Node, src: &str) -> WalkError {
    let _ = src;
    WalkError::too_complex(node)
}

pub(super) struct VarScope(pub(super) HashMap<String, String>);

impl VarScope {
    fn new() -> Self {
        VarScope(HashMap::new())
    }

    pub(super) fn clone_scope(&self) -> VarScope {
        VarScope(self.0.clone())
    }
}

/// Pre-checks from parseForSecurityFromAst. Returns Err(reason) when the
/// command contains a tree-sitter/bash differential.
pub fn precheck(command: &str) -> Result<(), String> {
    if CONTROL_CHAR_RE.is_match(command) {
        return Err("Contains control characters".into());
    }
    if UNICODE_WHITESPACE_RE.is_match(command) {
        return Err("Contains Unicode whitespace".into());
    }
    if BACKSLASH_WHITESPACE_RE.is_match(command) {
        return Err("Contains backslash-escaped whitespace".into());
    }
    if ZSH_TILDE_BRACKET_RE.is_match(command) {
        return Err("Contains zsh ~[ dynamic directory syntax".into());
    }
    if ZSH_EQUALS_EXPANSION_RE.is_match(command) {
        return Err("Contains zsh =cmd equals expansion".into());
    }
    if BRACE_WITH_QUOTE_RE.is_match(&mask_braces_in_quoted_contexts(command)) {
        return Err("Contains brace with quote character (expansion obfuscation)".into());
    }
    Ok(())
}

fn mask_braces_in_quoted_contexts(cmd: &str) -> String {
    if !cmd.contains('{') {
        return cmd.to_string();
    }
    let mut out: Vec<char> = Vec::with_capacity(cmd.len());
    let mut in_single = false;
    let mut in_double = false;
    let chars: Vec<char> = cmd.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if in_single {
            if c == '\'' {
                in_single = false;
            }
            out.push(if c == '{' { ' ' } else { c });
            i += 1;
        } else if in_double {
            if c == '\\' && i + 1 < chars.len() && (chars[i + 1] == '"' || chars[i + 1] == '\\') {
                out.push(c);
                out.push(chars[i + 1]);
                i += 2;
            } else {
                if c == '"' {
                    in_double = false;
                }
                out.push(if c == '{' { ' ' } else { c });
                i += 1;
            }
        } else if c == '\\' && i + 1 < chars.len() {
            out.push(c);
            out.push(chars[i + 1]);
            i += 2;
        } else {
            if c == '\'' {
                in_single = true;
            } else if c == '"' {
                in_double = true;
            }
            out.push(c);
            i += 1;
        }
    }
    out.into_iter().collect()
}

/// Walk a parsed tree and return a flat list of simple commands
/// (fail-closed). Returns Err(reason) on first too-complex hit.
pub fn parse_for_security(tree: &tree_sitter::Tree, src: &str) -> WalkResult<Vec<InternalCommand>> {
    let mut commands = Vec::new();
    let mut var_scope = VarScope::new();
    collect_commands(tree.root_node(), &mut commands, &mut var_scope, src)?;
    Ok(commands)
}

pub(super) fn collect_commands(
    node: Node,
    commands: &mut Vec<InternalCommand>,
    var_scope: &mut VarScope,
    src: &str,
) -> WalkResult<()> {
    if node.has_error() {
        return Err(WalkError::with_reason("Parse error"));
    }

    match node.kind() {
        "command" => {
            let result =
                expressions::walk_command(node, &mut Vec::new(), commands, var_scope, src)?;
            commands.extend(result);
            Ok(())
        }
        "redirected_statement" => {
            statements::walk_redirected_statement(node, commands, var_scope, src)
        }
        "comment" => Ok(()),
        kind if is_structural(kind) => {
            // Claude's scope discipline: `&&`/`;` chains share state; `||`,
            // `|`, `|&`, `&` reset to the entry snapshot; pipeline stages all
            // start from an entry copy so vars set in a stage never leak to
            // the caller or another stage.
            let is_pipeline = node.kind() == "pipeline";
            let mut needs_snapshot = false;
            if !is_pipeline {
                let mut cursor = node.walk();
                for c in node.children(&mut cursor) {
                    if c.kind() == "||" || c.kind() == "&" {
                        needs_snapshot = true;
                        break;
                    }
                }
            }
            let snapshot = if needs_snapshot {
                Some(var_scope.clone_scope())
            } else {
                None
            };
            let mut working = var_scope.clone_scope();
            let mut cursor = node.walk();
            let child_nodes: Vec<Node> = node.children(&mut cursor).collect();
            for child in child_nodes {
                if is_separator(child.kind()) {
                    if matches!(child.kind(), "||" | "|" | "|&" | "&") {
                        working = snapshot
                            .as_ref()
                            .map(|s| s.clone_scope())
                            .unwrap_or_else(|| var_scope.clone_scope());
                    }
                    continue;
                }
                collect_commands(child, commands, &mut working, src)?;
            }
            if !is_pipeline {
                *var_scope = working;
            }
            Ok(())
        }
        "negated_command" => {
            let mut cursor = node.walk();
            for child in node.children(&mut cursor) {
                if child.kind() == "!" {
                    continue;
                }
                return collect_commands(child, commands, var_scope, src);
            }
            Ok(())
        }
        "declaration_command" => {
            let argv: Vec<String> = Vec::new();
            statements::walk_declaration_command(node, argv, commands, var_scope, src)
        }
        "variable_assignment" => {
            let ev = expressions::walk_variable_assignment(node, commands, var_scope, src)?;
            expressions::apply_var_to_scope(var_scope, &ev.name, &ev.value, ev.is_append);
            Ok(())
        }
        "for_statement" => statements::walk_for_statement(node, commands, var_scope, src),
        "if_statement" | "while_statement" | "until_statement" => {
            statements::walk_if_while(node, commands, var_scope, src)
        }
        "subshell" => {
            let mut inner_scope = var_scope.clone_scope();
            let mut cursor = node.walk();
            for child in node.children(&mut cursor) {
                if child.kind() == "(" || child.kind() == ")" {
                    continue;
                }
                collect_commands(child, commands, &mut inner_scope, src)?;
            }
            Ok(())
        }
        "test_command" => statements::walk_test_command(node, commands, var_scope, src),
        "unset_command" => statements::walk_unset_command(node, commands, var_scope, src),
        _ => Err(too_complex(node, src)),
    }
}

fn is_structural(kind: &str) -> bool {
    matches!(kind, "program" | "list" | "pipeline" | "redirected_statement")
}

fn is_separator(kind: &str) -> bool {
    matches!(kind, "&&" | "||" | "|" | ";" | "&" | "|&" | "\n")
}

pub(super) fn child_text(node: Node, src: &str) -> String {
    node.utf8_text(src.as_bytes())
        .unwrap_or_default()
        .to_string()
}

pub(super) fn node_text(node: Node, src: &str) -> String {
    child_text(node, src)
}
