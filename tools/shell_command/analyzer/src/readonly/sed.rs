use regex::Regex;

pub(super) fn sed_is_dangerous(raw: &str, _args: &[String]) -> bool {
    !sed_command_allowed(raw)
}

fn sed_command_allowed(command: &str) -> bool {
    // Port of Claude's sedCommandIsAllowedByAllowlist (read-only mode).
    let Some((_cmd, rest)) = command.trim().split_once(' ') else {
        return false;
    };
    // Reject dangerous flag combinations -ew/-eW/-ee/-we.
    if Regex::new(r"-e[wWe]").unwrap().is_match(rest)
        || Regex::new(r"-w[eE]").unwrap().is_match(rest)
    {
        return false;
    }
    let tokens = match shlex::split(rest) {
        Some(t) => t,
        None => return false,
    };
    let expressions = match extract_sed_expressions(&tokens) {
        Some(e) => e,
        None => return false,
    };
    let has_file_args = sed_has_file_args(&tokens);

    let allowed_flags = [
        "-n", "--quiet", "--silent", "-E", "--regexp-extended", "-r", "-z",
        "--zero-terminated", "--posix",
    ];
    let flags_ok = tokens.iter().all(|t| {
        if t.starts_with('-') && t != "--" {
            if t.starts_with("--") {
                allowed_flags.contains(&t.as_str())
            } else {
                t[1..]
                    .chars()
                    .all(|c| allowed_flags.contains(&format!("-{c}").as_str()))
            }
        } else {
            true
        }
    });
    if !flags_ok {
        return false;
    }

    // Pattern 1: line printing with -n.
    let has_n_flag = tokens.iter().any(|t| {
        matches!(t.as_str(), "-n" | "--quiet" | "--silent")
            || (t.starts_with('-') && !t.starts_with("--") && t.contains('n'))
    });
    let pattern1 = if has_n_flag && !expressions.is_empty() {
        expressions.iter().all(|expr| {
            expr.split(';').all(|c| {
                let c = c.trim();
                Regex::new(r"^(?:\d+|\d+,\d+)?p$").unwrap().is_match(c)
            })
        })
    } else {
        false
    };

    // Pattern 2: single substitution s/a/b/flags.
    let mut pattern2 = false;
    if expressions.len() == 1 && !has_file_args {
        let expr = expressions[0].trim();
        if expr.starts_with('s') {
            // Claude strips the `s/` prefix (`/^s\/(.*?)$/`), so the delimiter
            // scan runs on the pattern/replacement body only.
            let rest = expr
                .strip_prefix("s/")
                .unwrap_or_else(|| expr.strip_prefix('s').unwrap());
            let mut delimiter_count = 0;
            let mut last_delimiter = None;
            let mut i = 0;
            let bytes: Vec<char> = rest.chars().collect();
            while i < bytes.len() {
                if bytes[i] == '\\' {
                    i += 2;
                    continue;
                }
                if bytes[i] == '/' {
                    delimiter_count += 1;
                    last_delimiter = Some(i);
                }
                i += 1;
            }

            if delimiter_count == 2 {
                let expr_flags: String = bytes[last_delimiter.unwrap() + 1..].iter().collect();
                let allowed_flag_chars = Regex::new(r"^[gpimIM]*[1-9]?[gpimIM]*$").unwrap();
                pattern2 = allowed_flag_chars.is_match(&expr_flags)
                    && expr.starts_with('s')
                    && expr.as_bytes().get(1) == Some(&b'/');
            }
        }
    }

    if !pattern1 && !pattern2 {
        return false;
    }
    if pattern2 && expressions.iter().any(|e| e.contains(';')) {
        return false;
    }
    if expressions.iter().any(|e| sed_contains_dangerous_operations(e)) {
        return false;
    }
    true
}

fn extract_sed_expressions(tokens: &[String]) -> Option<Vec<String>> {
    let mut expressions: Vec<String> = Vec::new();
    let mut found_e_flag = false;
    let mut found_expression = false;
    let mut i = 0;
    while i < tokens.len() {
        let arg = tokens[i].clone();
        if arg == "-e" || arg == "--expression" {
            if i + 1 >= tokens.len() {
                return None;
            }
            found_e_flag = true;
            expressions.push(tokens[i + 1].clone());
            i += 2;
            continue;
        }
        if let Some(v) = arg.strip_prefix("--expression=") {
            found_e_flag = true;
            expressions.push(v.to_string());
            i += 1;
            continue;
        }
        if let Some(v) = arg.strip_prefix("-e=") {
            found_e_flag = true;
            expressions.push(v.to_string());
            i += 1;
            continue;
        }
        if arg.starts_with('-') {
            i += 1;
            continue;
        }
        if !found_e_flag && !found_expression {
            expressions.push(arg);
            found_expression = true;
            i += 1;
            continue;
        }
        break;
    }
    Some(expressions)
}

fn sed_has_file_args(tokens: &[String]) -> bool {
    // Port of Claude's hasFileArgs: returns true when filenames are present.
    let mut arg_count = 0;
    let mut has_e_flag = false;
    let mut i = 0;
    while i < tokens.len() {
        let arg = tokens[i].clone();
        if arg == "-e" || arg == "--expression" {
            has_e_flag = true;
            i += 2;
            continue;
        }
        if arg.starts_with("--expression=") || arg.starts_with("-e=") {
            has_e_flag = true;
            i += 1;
            continue;
        }
        if arg.starts_with('-') {
            i += 1;
            continue;
        }
        arg_count += 1;
        if has_e_flag {
            return true;
        }
        if arg_count > 1 {
            return true;
        }
        i += 1;
    }
    false
}

fn sed_contains_dangerous_operations(expression: &str) -> bool {
    let cmd = expression.trim();
    if cmd.is_empty() {
        return false;
    }
    if !cmd.is_ascii() {
        return true;
    }
    if cmd.contains('{') || cmd.contains('}') || cmd.contains('\n') {
        return true;
    }
    let hash_index = cmd.find('#');
    if let Some(hash_index) = hash_index {
        if !(hash_index > 0 && cmd.as_bytes()[hash_index - 1] == b's') {
            return true;
        }
    }
    if Regex::new(r"^!").unwrap().is_match(cmd)
        || Regex::new(r"[/\d$]!").unwrap().is_match(cmd)
    {
        return true;
    }
    if Regex::new(r"\d\s*~\s*\d|,\s*~\s*\d|\$\s*~\s*\d")
        .unwrap()
        .is_match(cmd)
    {
        return true;
    }
    if cmd.starts_with(',') {
        return true;
    }
    if Regex::new(r",\s*[+-]").unwrap().is_match(cmd) {
        return true;
    }
    if Regex::new(r"s\\").unwrap().is_match(cmd)
        || Regex::new(r"\\[|#%@]").unwrap().is_match(cmd)
    {
        return true;
    }
    if Regex::new(r"\\\/.*[wW]").unwrap().is_match(cmd) {
        return true;
    }
    false
}
