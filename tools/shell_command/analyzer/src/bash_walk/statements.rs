use once_cell::sync::Lazy;
use regex::Regex;
use tree_sitter::Node;

use crate::protocol::{InternalCommand, InternalRedirect};

use super::expressions::{
    apply_var_to_scope, collect_command_substitution, walk_argument, walk_string,
    walk_variable_assignment,
};
use super::{
    child_text, collect_commands, contains_any_placeholder, node_text, strip_raw_string,
    too_complex, VarScope, WalkError, WalkResult, BACKSLASH_ESCAPE_RE, BRACE_EXPANSION_RE,
    VAR_PLACEHOLDER,
};

static NEWLINE_HASH_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"\n[ \t]*#").unwrap());
static DECLARE_FLAG_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"^-[a-zA-Z]*[niaA]").unwrap());
static ARRAY_SUBSCRIPT_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"^[^=]*\[").unwrap());
static IDENTIFIER_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"^[A-Za-z_][A-Za-z0-9_]*$").unwrap());

pub(super) fn walk_declaration_command(
    node: Node,
    mut argv: Vec<String>,
    commands: &mut Vec<InternalCommand>,
    var_scope: &mut VarScope,
    src: &str,
) -> WalkResult<()> {
    let mut cursor = node.walk();
    for child in node.named_children(&mut cursor) {
        match child.kind() {
            "export" | "local" | "readonly" | "declare" | "typeset" => {
                argv.push(child_text(child, src));
            }
            "word" | "number" | "raw_string" | "string" | "concatenation" => {
                let arg = walk_argument(child, commands, var_scope, src)?;
                if (argv.first().map(String::as_str) == Some("declare")
                    || argv.first().map(String::as_str) == Some("typeset")
                    || argv.first().map(String::as_str) == Some("local"))
                    && DECLARE_FLAG_RE.is_match(&arg)
                {
                    return Err(WalkError::with_reason(
                        "declare flag changes assignment semantics (nameref/integer/array)",
                    ));
                }
                if (argv.first().map(String::as_str) == Some("declare")
                    || argv.first().map(String::as_str) == Some("typeset")
                    || argv.first().map(String::as_str) == Some("local"))
                    && !arg.starts_with('-')
                    && ARRAY_SUBSCRIPT_RE.is_match(&arg)
                {
                    return Err(WalkError::with_reason(
                        "declare positional contains array subscript — bash evaluates $(cmd) in subscripts",
                    ));
                }
                argv.push(arg);
            }
            "variable_assignment" => {
                let ev = walk_variable_assignment(child, commands, var_scope, src)?;
                apply_var_to_scope(var_scope, &ev.name, &ev.value, ev.is_append);
                argv.push(format!("{}={}", ev.name, ev.value));
            }
            "variable_name" => {
                argv.push(child_text(child, src));
            }
            _ => return Err(too_complex(child, src)),
        }
    }
    commands.push(InternalCommand {
        argv,
        text: node_text(node, src),
        env_vars: Vec::new(),
        redirects: Vec::new(),
        dynamic: false,
    });
    Ok(())
}

pub(super) fn walk_for_statement(
    node: Node,
    commands: &mut Vec<InternalCommand>,
    var_scope: &mut VarScope,
    src: &str,
) -> WalkResult<()> {
    let mut loop_var: Option<String> = None;
    let mut do_group: Option<Node> = None;
    let mut cursor = node.walk();
    for child in node.named_children(&mut cursor) {
        match child.kind() {
            "variable_name" => loop_var = Some(child_text(child, src)),
            "do_group" => do_group = Some(child),
            "for" | "in" | "select" | ";" => continue,
            "command_substitution" => {
                collect_command_substitution(child, commands, var_scope, src)?;
            }
            _ => {
                walk_argument(child, commands, var_scope, src)?;
            }
        }
    }
    let (Some(loop_var), Some(do_group)) = (loop_var, do_group) else {
        return Err(too_complex(node, src));
    };
    if loop_var == "PS4" || loop_var == "IFS" {
        return Err(WalkError::with_reason(
            "variable as loop variable bypasses assignment validation",
        ));
    }
    var_scope
        .0
        .insert(loop_var.clone(), VAR_PLACEHOLDER.to_string());
    let mut body_scope = var_scope.clone_scope();
    let mut cursor = do_group.walk();
    for c in do_group.children(&mut cursor) {
        if matches!(c.kind(), "do" | "done" | ";") {
            continue;
        }
        collect_commands(c, commands, &mut body_scope, src)?;
    }
    Ok(())
}

pub(super) fn walk_if_while(
    node: Node,
    commands: &mut Vec<InternalCommand>,
    var_scope: &mut VarScope,
    src: &str,
) -> WalkResult<()> {
    let mut seen_then = false;
    let mut cursor = node.walk();
    for child in node.named_children(&mut cursor) {
        match child.kind() {
            "if" | "fi" | "else" | "elif" | "while" | "until" | ";" => continue,
            "then" => {
                seen_then = true;
                continue;
            }
            "do_group" => {
                let mut body_scope = var_scope.clone_scope();
                let mut c = child.walk();
                for cc in child.children(&mut c) {
                    if matches!(cc.kind(), "do" | "done" | ";") {
                        continue;
                    }
                    collect_commands(cc, commands, &mut body_scope, src)?;
                }
                continue;
            }
            "elif_clause" | "else_clause" => {
                let mut branch_scope = var_scope.clone_scope();
                let mut c = child.walk();
                for cc in child.children(&mut c) {
                    if matches!(cc.kind(), "elif" | "else" | "then" | ";") {
                        continue;
                    }
                    collect_commands(cc, commands, &mut branch_scope, src)?;
                }
                continue;
            }
            _ => {
                let mut target_scope;
                let scope: &mut VarScope = if seen_then {
                    target_scope = var_scope.clone_scope();
                    &mut target_scope
                } else {
                    var_scope
                };
                let before = commands.len();
                collect_commands(child, commands, scope, src)?;
                if !seen_then {
                    for c in commands.iter().skip(before) {
                        if c.argv.first().map(String::as_str) == Some("read") {
                            let mut read_vars: Vec<String> = Vec::new();
                            for a in c.argv.iter().skip(1) {
                                if !a.starts_with('-') && IDENTIFIER_RE.is_match(a) {
                                    read_vars.push(a.clone());
                                }
                            }
                            for a in read_vars {
                                if let Some(existing) = var_scope.0.get(&a.clone()) {
                                    if !contains_any_placeholder(existing) {
                                        return Err(WalkError::with_reason(
                                            "'read' in condition may not execute; cannot prove it overwrites tracked literal",
                                        ));
                                    }
                                }
                                var_scope.0.insert(a, VAR_PLACEHOLDER.to_string());
                            }
                        }
                    }
                }
            }
        }
    }
    Ok(())
}

pub(super) fn walk_test_command(
    node: Node,
    commands: &mut Vec<InternalCommand>,
    var_scope: &mut VarScope,
    src: &str,
) -> WalkResult<()> {
    let mut argv = vec!["[[".to_string()];
    let mut cursor = node.walk();
    for child in node.children(&mut cursor) {
        match child.kind() {
            "[[" | "]]" | "[" | "]" => continue,
            _ => walk_test_expr(child, &mut argv, commands, var_scope, src)?,
        }
    }
    commands.push(InternalCommand {
        argv,
        text: node_text(node, src),
        env_vars: Vec::new(),
        redirects: Vec::new(),
        dynamic: false,
    });
    Ok(())
}

fn walk_test_expr(
    node: Node,
    argv: &mut Vec<String>,
    commands: &mut Vec<InternalCommand>,
    var_scope: &mut VarScope,
    src: &str,
) -> WalkResult<()> {
    match node.kind() {
        "unary_expression" | "binary_expression" | "negated_expression"
        | "parenthesized_expression" => {
            let children: Vec<Node> = {
                let mut cursor = node.walk();
                node.children(&mut cursor).collect()
            };
            for c in children {
                walk_test_expr(c, argv, commands, var_scope, src)?;
            }
            Ok(())
        }
        "test_operator" | "!" | "(" | ")" | "&&" | "||" | "==" | "=" | "!=" | "<" | ">"
        | "=~" | "regex" | "extglob_pattern" => {
            argv.push(child_text(node, src));
            Ok(())
        }
        _ => {
            let arg = walk_argument(node, commands, var_scope, src)?;
            argv.push(arg);
            Ok(())
        }
    }
}

pub(super) fn walk_unset_command(
    node: Node,
    commands: &mut Vec<InternalCommand>,
    var_scope: &mut VarScope,
    src: &str,
) -> WalkResult<()> {
    let mut argv: Vec<String> = Vec::new();
    let mut cursor = node.walk();
    for child in node.named_children(&mut cursor) {
        match child.kind() {
            "unset" => argv.push(child_text(child, src)),
            "variable_name" => {
                let name = child_text(child, src);
                argv.push(name.clone());
                var_scope.0.remove(&name);
            }
            "word" => {
                let arg = walk_argument(child, commands, var_scope, src)?;
                argv.push(arg);
            }
            _ => return Err(too_complex(child, src)),
        }
    }
    commands.push(InternalCommand {
        argv,
        text: node_text(node, src),
        env_vars: Vec::new(),
        redirects: Vec::new(),
        dynamic: false,
    });
    Ok(())
}

pub(super) fn walk_redirected_statement(
    node: Node,
    commands: &mut Vec<InternalCommand>,
    var_scope: &mut VarScope,
    src: &str,
) -> WalkResult<()> {
    let mut redirects: Vec<InternalRedirect> = Vec::new();
    let mut inner_command: Option<Node> = None;
    let mut cursor = node.walk();
    for child in node.children(&mut cursor) {
        match child.kind() {
            "file_redirect" => {
                redirects.push(walk_file_redirect(child, commands, var_scope, src)?);
            }
            "heredoc_redirect" => {
                walk_heredoc_redirect(child, src)?;
            }
            "command" | "pipeline" | "list" | "negated_command" | "declaration_command"
            | "unset_command" => {
                inner_command = Some(child);
            }
            _ => return Err(too_complex(child, src)),
        }
    }

    let Some(inner_command) = inner_command else {
        commands.push(InternalCommand {
            argv: Vec::new(),
            text: node_text(node, src),
            env_vars: Vec::new(),
            redirects,
            dynamic: false,
        });
        return Ok(());
    };

    let before = commands.len();
    collect_commands(inner_command, commands, var_scope, src)?;
    if commands.len() > before && !redirects.is_empty() {
        if let Some(last) = commands.last_mut() {
            last.redirects.extend(redirects);
        }
    }
    Ok(())
}

pub(super) fn walk_file_redirect(
    node: Node,
    commands: &mut Vec<InternalCommand>,
    var_scope: &mut VarScope,
    src: &str,
) -> WalkResult<InternalRedirect> {
    let mut op: Option<String> = None;
    let mut target: Option<String> = None;
    let mut fd: Option<u32> = None;

    let mut cursor = node.walk();
    for child in node.children(&mut cursor) {
        match child.kind() {
            "file_descriptor" => {
                fd = child_text(child, src).parse().ok();
            }
            ">" | ">>" | "<" | ">&" | "<&" | ">|" | "&>" | "&>>" | "<<<" => {
                op = Some(child.kind().to_string());
            }
            "word" | "number" => {
                if child.named_child_count() > 0 {
                    return Err(WalkError::with_reason(
                        "Number node contains expansion (NN# arithmetic base syntax)",
                    ));
                }
                let text = child_text(child, src);
                if BRACE_EXPANSION_RE.is_match(&text) {
                    return Err(WalkError::with_reason(
                        "Redirect word contains brace expansion syntax",
                    ));
                }
                target = Some(BACKSLASH_ESCAPE_RE.replace_all(&text, "$1").into_owned());
            }
            "raw_string" => {
                target = Some(strip_raw_string(&child_text(child, src)).to_string());
            }
            "string" => {
                let s = walk_string(child, commands, var_scope, src)?;
                target = Some(s);
            }
            "concatenation" => {
                let s = walk_argument(child, commands, var_scope, src)?;
                target = Some(s);
            }
            _ => return Err(too_complex(child, src)),
        }
    }

    let (Some(op), Some(target)) = (op, target) else {
        return Err(WalkError::with_reason("Unrecognized redirect shape"));
    };
    Ok(InternalRedirect {
        op,
        target,
        fd,
        dynamic: false,
    })
}

pub(super) fn walk_heredoc_redirect(node: Node, src: &str) -> WalkResult<()> {
    let mut start_text: Option<String> = None;
    let mut body: Option<Node> = None;
    let mut cursor = node.walk();
    for child in node.children(&mut cursor) {
        match child.kind() {
            "heredoc_start" => start_text = Some(child_text(child, src)),
            "heredoc_body" => body = Some(child),
            "<<" | "<<-" | "heredoc_end" | "file_descriptor" => continue,
            _ => {
                return Err(WalkError::with_reason(
                    "Unsupported construct next to heredoc redirect",
                ))
            }
        }
    }

    let is_quoted = start_text.as_ref().is_some_and(|t| {
        (t.starts_with('\'') && t.ends_with('\''))
            || (t.starts_with('"') && t.ends_with('"'))
            || t.starts_with('\\')
    });
    if !is_quoted {
        return Err(WalkError::with_reason(
            "Heredoc with unquoted delimiter undergoes shell expansion",
        ));
    }

    if let Some(body) = body {
        // Verify the body is pure heredoc_content by checking children of the
        // program child inside heredoc_body (Claude's check via children).
        let mut cursor = body.walk();
        for c in body.named_children(&mut cursor) {
            if c.kind() != "heredoc_content" {
                return Err(WalkError::with_reason(
                    "Heredoc body contains non-content node",
                ));
            }
        }
    }
    Ok(())
}

pub(super) fn walk_herestring_redirect(
    node: Node,
    commands: &mut Vec<InternalCommand>,
    var_scope: &mut VarScope,
    src: &str,
) -> WalkResult<()> {
    let mut cursor = node.walk();
    for child in node.children(&mut cursor) {
        if child.kind() == "<<<" {
            continue;
        }
        let content = walk_argument(child, commands, var_scope, src)?;
        if NEWLINE_HASH_RE.is_match(&content) {
            return Err(WalkError::with_reason(
                "Newline followed by # inside a herestring",
            ));
        }
    }
    Ok(())
}
