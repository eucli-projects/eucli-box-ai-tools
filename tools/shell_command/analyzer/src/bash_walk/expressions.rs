use std::collections::HashSet;

use once_cell::sync::Lazy;
use regex::Regex;
use tree_sitter::Node;

use crate::protocol::{InternalCommand, InternalRedirect};

use super::statements::{walk_file_redirect, walk_heredoc_redirect, walk_herestring_redirect};
use super::{
    child_text, collect_commands, contains_any_placeholder, node_text, strip_raw_string,
    too_complex, VarScope, WalkError, WalkResult, BRACE_EXPANSION_RE, CMDSUB_PLACEHOLDER,
    VAR_PLACEHOLDER,
};

static PROC_ENVIRON_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"/proc/.*/environ").unwrap());
static PS4_SAFE_CHARSET_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"^[A-Za-z0-9 _+:./=\[\]-]*$").unwrap());
static PS4_REF_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"\$\{[A-Za-z_][A-Za-z0-9_]*\}").unwrap());
static ARITH_LEAF_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(
        r"^(?:[0-9]+|0[xX][0-9a-fA-F]+|[0-9]+#[0-9a-zA-Z]+|[-+*/%^&|~!<>=?:(),]+|<<|>>|\*\*|&&|\|\||[<>=!]=|\$\(\(|\)\))$",
    )
    .unwrap()
});
static STRING_UNESCAPE_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r#"\\([$`"\\])"#).unwrap());

fn safe_env_vars() -> &'static HashSet<&'static str> {
    static SET: Lazy<HashSet<&'static str>> = Lazy::new(|| {
        [
            "HOME", "PWD", "OLDPWD", "USER", "LOGNAME", "SHELL", "PATH", "HOSTNAME", "UID",
            "EUID", "PPID", "RANDOM", "SECONDS", "LINENO", "TMPDIR", "BASH_VERSION", "BASHPID",
            "SHLVL", "HISTFILE", "IFS",
        ]
        .into_iter()
        .collect()
    });
    &SET
}

fn special_var_names() -> &'static HashSet<&'static str> {
    static SET: Lazy<HashSet<&'static str>> =
        Lazy::new(|| ["?", "$", "!", "#", "0", "-"].into_iter().collect());
    &SET
}

pub(super) struct VarAssign {
    pub(super) name: String,
    pub(super) value: String,
    pub(super) is_append: bool,
}

pub(super) fn walk_command(
    node: Node,
    extra_redirects: &mut [InternalRedirect],
    commands: &mut Vec<InternalCommand>,
    var_scope: &mut VarScope,
    src: &str,
) -> WalkResult<Vec<InternalCommand>> {
    let mut argv: Vec<String> = Vec::new();
    let mut env_vars: Vec<(String, String)> = Vec::new();
    let mut redirects: Vec<InternalRedirect> = extra_redirects.to_vec();

    let mut cursor = node.walk();
    for child in node.named_children(&mut cursor) {
        match child.kind() {
            "variable_assignment" => {
                let ev = walk_variable_assignment(child, commands, var_scope, src)?;
                env_vars.push((ev.name.clone(), ev.value.clone()));
                if ev.is_append {
                    return Err(WalkError::with_reason(
                        "Append assignment as env prefix cannot be statically modeled",
                    ));
                }
            }
            "command_name" => {
                let arg = walk_argument(
                    child.named_child(0).unwrap_or(child),
                    commands,
                    var_scope,
                    src,
                )?;
                argv.push(arg);
            }
            "word" | "number" | "raw_string" | "string" | "concatenation"
            | "arithmetic_expansion" => {
                let arg = walk_argument(child, commands, var_scope, src)?;
                argv.push(arg);
            }
            "simple_expansion" => {
                let v = resolve_simple_expansion(child, var_scope, false, src)?;
                argv.push(v);
            }
            "file_redirect" => {
                let r = walk_file_redirect(child, commands, var_scope, src)?;
                redirects.push(r);
            }
            "herestring_redirect" => {
                walk_herestring_redirect(child, commands, var_scope, src)?;
            }
            // NOTE: bare command_substitution as an argument is NOT handled
            // (Claude keeps it too-complex so paths can't be hidden).
            _ => return Err(too_complex(child, src)),
        }
    }

    let mut text = node_text(node, src);
    if Regex::new(r"\$[A-Za-z_]").unwrap().is_match(&text) || text.contains('\n') {
        text = argv
            .iter()
            .map(|a| {
                if a.is_empty()
                    || Regex::new(r#"["'\\ \t\n$`;|&<>(){}*?\[\]~#]"#)
                        .unwrap()
                        .is_match(a)
                {
                    format!("'{}'", a.replace('\'', "'\\''"))
                } else {
                    a.clone()
                }
            })
            .collect::<Vec<_>>()
            .join(" ");
    }

    let dynamic = argv
        .iter()
        .any(|a| contains_any_placeholder(a) || a.contains("$"));

    Ok(vec![InternalCommand {
        argv,
        text,
        env_vars,
        redirects,
        dynamic,
    }])
}

pub(super) fn walk_argument(
    node: Node,
    commands: &mut Vec<InternalCommand>,
    var_scope: &mut VarScope,
    src: &str,
) -> WalkResult<String> {
    match node.kind() {
        "word" => {
            let text = child_text(node, src);
            if BRACE_EXPANSION_RE.is_match(&text) {
                return Err(WalkError::with_reason(
                    "Word contains brace expansion syntax",
                ));
            }
            Ok(Regex::new(r"\\(.)")
                .unwrap()
                .replace_all(&text, "$1")
                .into_owned())
        }
        "number" => {
            if node.named_child_count() > 0 {
                return Err(WalkError::with_reason(
                    "Number node contains expansion (NN# arithmetic base syntax)",
                ));
            }
            Ok(child_text(node, src))
        }
        "raw_string" => Ok(strip_raw_string(&child_text(node, src)).to_string()),
        "string" => walk_string(node, commands, var_scope, src),
        "concatenation" => {
            let text = node_text(node, src);
            if BRACE_EXPANSION_RE.is_match(&text) {
                return Err(WalkError::with_reason("Brace expansion"));
            }
            let mut result = String::new();
            let mut cursor = node.walk();
            for child in node.named_children(&mut cursor) {
                result.push_str(&walk_argument(child, commands, var_scope, src)?);
            }
            Ok(result)
        }
        "arithmetic_expansion" => {
            walk_arithmetic(node, src)?;
            Ok(node_text(node, src))
        }
        "simple_expansion" | "expansion" if node.kind() == "simple_expansion" => {
            resolve_simple_expansion(node, var_scope, false, src)
        }
        _ => Err(too_complex(node, src)),
    }
}

pub(super) fn walk_string(
    node: Node,
    commands: &mut Vec<InternalCommand>,
    var_scope: &mut VarScope,
    src: &str,
) -> WalkResult<String> {
    let mut result = String::new();
    let mut cursor_byte: i64 = -1;
    let mut saw_dynamic = false;
    let mut saw_literal = false;

    let mut cursor = node.walk();
    for child in node.children(&mut cursor) {
        let start = child.start_byte() as i64;
        let end = child.end_byte() as i64;
        if cursor_byte != -1 && start > cursor_byte && child.kind() != "\"" {
            result.push_str(&"\n".repeat((start - cursor_byte) as usize));
            saw_literal = true;
        }
        cursor_byte = end;
        match child.kind() {
            "\"" => {
                cursor_byte = end;
            }
            "string_content" => {
                let text = child_text(child, src);
                result.push_str(&STRING_UNESCAPE_RE.replace_all(&text, "$1"));
                saw_literal = true;
            }
            "$" => {
                result.push('$');
                saw_literal = true;
            }
            "command_substitution" => {
                let heredoc_body = extract_safe_cat_heredoc(child, src);
                if heredoc_body.as_deref() == Some("DANGEROUS") {
                    return Err(WalkError::with_reason(
                        "Command substitution heredoc contains dangerous content",
                    ));
                }
                if let Some(body) = heredoc_body {
                    let trimmed = body.trim_end_matches('\n').to_string();
                    if trimmed.contains('\n') {
                        saw_literal = true;
                    } else {
                        result.push_str(&trimmed);
                        saw_literal = true;
                    }
                    continue;
                }
                collect_command_substitution(child, commands, var_scope, src)?;
                result.push_str(CMDSUB_PLACEHOLDER);
                saw_dynamic = true;
            }
            "simple_expansion" => {
                let v = resolve_simple_expansion(child, var_scope, true, src)?;
                if v == VAR_PLACEHOLDER {
                    saw_dynamic = true;
                } else {
                    saw_literal = true;
                }
                result.push_str(&v);
            }
            "arithmetic_expansion" => {
                walk_arithmetic(child, src)?;
                result.push_str(&node_text(child, src));
                saw_literal = true;
            }
            _ => {
                return Err(WalkError::with_reason(format!(
                    "expansion inside double quotes: {}",
                    child.kind()
                )));
            }
        }
    }

    if saw_dynamic && !saw_literal {
        return Err(WalkError::with_reason(
            "String consists solely of a dynamic placeholder",
        ));
    }
    let raw = node_text(node, src);
    if !saw_literal && !saw_dynamic && raw.len() > 2 {
        return Err(WalkError::with_reason(
            "Quoted whitespace-only string cannot be statically modeled",
        ));
    }
    Ok(result)
}

fn walk_arithmetic(node: Node, src: &str) -> WalkResult<()> {
    let mut cursor = node.walk();
    for child in node.named_children(&mut cursor) {
        if child.named_child_count() == 0 {
            let text = child_text(child, src);
            if !ARITH_LEAF_RE.is_match(&text) {
                return Err(WalkError::with_reason(
                    "Arithmetic expansion references variable or non-literal",
                ));
            }
            continue;
        }
        match child.kind() {
            "binary_expression" | "unary_expression" | "ternary_expression"
            | "parenthesized_expression" => walk_arithmetic(child, src)?,
            _ => return Err(WalkError::too_complex(child)),
        }
    }
    Ok(())
}

pub(super) fn walk_variable_assignment(
    node: Node,
    commands: &mut Vec<InternalCommand>,
    var_scope: &mut VarScope,
    src: &str,
) -> WalkResult<VarAssign> {
    let mut name: Option<String> = None;
    let mut value = String::new();
    let mut is_append = false;

    let mut cursor = node.walk();
    for child in node.named_children(&mut cursor) {
        match child.kind() {
            "variable_name" => name = Some(child_text(child, src)),
            "=" | "+=" => {
                is_append = child.kind() == "+=";
                continue;
            }
            "command_substitution" => {
                collect_command_substitution(child, commands, var_scope, src)?;
                value = CMDSUB_PLACEHOLDER.to_string();
            }
            "simple_expansion" => {
                let v = resolve_simple_expansion(child, var_scope, true, src)?;
                value = v;
            }
            _ => {
                value = walk_argument(child, commands, var_scope, src)?;
            }
        }
    }

    let Some(name) = name else {
        return Err(WalkError::with_reason("Variable assignment without name"));
    };
    if !Regex::new(r"^[A-Za-z_][A-Za-z0-9_]*$").unwrap().is_match(&name) {
        return Err(WalkError::with_reason(
            "Invalid variable name (bash treats as command)",
        ));
    }
    if name == "IFS" {
        return Err(WalkError::with_reason(
            "IFS assignment changes word-splitting — cannot model statically",
        ));
    }
    if name == "PS4" {
        if is_append {
            return Err(WalkError::with_reason(
                "PS4 += cannot be statically verified — combine into a single PS4= assignment",
            ));
        }
        if contains_any_placeholder(&value) {
            return Err(WalkError::with_reason(
                "PS4 value derived from cmdsub/variable — runtime unknowable",
            ));
        }
        let cleaned = PS4_REF_RE.replace_all(&value, "");
        if !PS4_SAFE_CHARSET_RE.is_match(&cleaned) {
            return Err(WalkError::with_reason("PS4 value outside safe charset"));
        }
    }
    if value.contains('~') {
        return Err(WalkError::with_reason(
            "Tilde in assignment value — bash may expand at assignment time",
        ));
    }
    Ok(VarAssign {
        name,
        value,
        is_append,
    })
}

pub(super) fn apply_var_to_scope(scope: &mut VarScope, name: &str, value: &str, is_append: bool) {
    let existing = scope.0.get(name).cloned().unwrap_or_default();
    let combined = if is_append {
        existing + value
    } else {
        value.to_string()
    };
    let stored = if contains_any_placeholder(&combined) {
        VAR_PLACEHOLDER.to_string()
    } else {
        combined
    };
    scope.0.insert(name.to_string(), stored);
}

fn resolve_simple_expansion(
    node: Node,
    var_scope: &mut VarScope,
    inside_string: bool,
    src: &str,
) -> WalkResult<String> {
    let mut var_name: Option<String> = None;
    let mut is_special = false;
    let mut cursor = node.walk();
    for c in node.named_children(&mut cursor) {
        match c.kind() {
            "variable_name" => {
                var_name = Some(child_text(c, src));
                break;
            }
            "special_variable_name" => {
                var_name = Some(child_text(c, src));
                is_special = true;
                break;
            }
            _ => {}
        }
    }
    let Some(var_name) = var_name else {
        return Err(WalkError::with_reason("Expansion without variable name"));
    };

    if let Some(tracked_value) = var_scope.0.get(&var_name).cloned() {
        if contains_any_placeholder(&tracked_value) {
            if !inside_string {
                return Err(WalkError::with_reason(
                    "Bare argument resolves to runtime-unknown variable",
                ));
            }
            return Ok(VAR_PLACEHOLDER.to_string());
        }
        if !inside_string {
            if tracked_value.is_empty() {
                return Err(WalkError::with_reason(
                    "Bare argument is empty expansion (word-splitting differential)",
                ));
            }
            if bare_var_unsafe(&tracked_value) {
                return Err(WalkError::with_reason(
                    "Bare argument value contains IFS/glob characters",
                ));
            }
        }
        return Ok(tracked_value);
    }

    if inside_string {
        if safe_env_vars().contains(var_name.as_str()) {
            return Ok(VAR_PLACEHOLDER.to_string());
        }
        if is_special
            && (special_var_names().contains(var_name.as_str())
                || var_name.chars().all(|c| c.is_ascii_digit()))
        {
            return Ok(VAR_PLACEHOLDER.to_string());
        }
    }
    Err(WalkError::with_reason(
        "Untracked variable expansion in bare argument position",
    ))
}

pub(super) fn collect_command_substitution(
    cs_node: Node,
    commands: &mut Vec<InternalCommand>,
    var_scope: &mut VarScope,
    src: &str,
) -> WalkResult<()> {
    let mut inner_scope = var_scope.clone_scope();
    let mut cursor = cs_node.walk();
    for child in cs_node.children(&mut cursor) {
        if matches!(child.kind(), "$(" | "`" | ")") {
            continue;
        }
        collect_commands(child, commands, &mut inner_scope, src)?;
    }
    Ok(())
}

fn extract_safe_cat_heredoc(sub_node: Node, src: &str) -> Option<String> {
    let mut stmt: Option<Node> = None;
    for idx in 0..sub_node.named_child_count() {
        let child = sub_node.named_child(idx)?;
        match child.kind() {
            "$(" | ")" => continue,
            "redirected_statement" if stmt.is_none() => stmt = Some(child),
            _ => return None,
        }
    }
    let stmt = stmt?;
    let mut saw_cat = false;
    let mut body: Option<String> = None;
    let mut cursor = stmt.walk();
    for child in stmt.named_children(&mut cursor) {
        match child.kind() {
            "command" => {
                if child.named_child_count() != 1 {
                    return None;
                }
                let name_node = child.named_child(0)?;
                if name_node.kind() != "command_name" || node_text(name_node, src) != "cat" {
                    return None;
                }
                saw_cat = true;
            }
            "heredoc_redirect" => {
                if walk_heredoc_redirect(child, src).is_err() {
                    return None;
                }
                let mut c = child.walk();
                for hc in child.children(&mut c) {
                    if hc.kind() == "heredoc_body" {
                        body = Some(node_text(hc, src));
                    }
                }
            }
            _ => return None,
        }
    }
    if !saw_cat {
        return None;
    }
    let body = body?;
    if PROC_ENVIRON_RE.is_match(&body) {
        return Some("DANGEROUS".to_string());
    }
    if Regex::new(r"\bsystem\s*\(").unwrap().is_match(&body) {
        return Some("DANGEROUS".to_string());
    }
    Some(body)
}

fn bare_var_unsafe(value: &str) -> bool {
    value
        .chars()
        .any(|c| matches!(c, ' ' | '\t' | '\n' | '*' | '?' | '['))
}
