//! Read-only command verification ported from Claude Code:
//! - `utils/shell/readOnlyCommandValidation.ts`: flag tables (git/gh/docker/
//!   rg/pyright) + validateFlags generic walker + UNC path detection.
//! - `tools/BashTool/readOnlyValidation.ts`: COMMAND_ALLOWLIST entries for
//!   sed/xargs (and the flag-walker consumer semantics).
//! - `utils/shell/sedValidation.ts`: sed command allowlist.
//!
//! The verifier answers one question: "Is the whole command provably
//! read-only?" It is a per-command verifier: compounds are checked
//! command-by-command by the caller.

macro_rules! flags {
    ($($k:expr => $v:expr),* $(,)?) => {
        [$(($k, $v)),*]
    };
}

mod cli_rules;
mod git_rules;
mod sed;

use once_cell::sync::Lazy;
use regex::Regex;
use std::collections::HashMap;

static GIT_NUMERIC_FLAG_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"^-\d+$").unwrap());
static SHORT_FLAG_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"^-[a-zA-Z]").unwrap());

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FlagArgType {
    None,
    Number,
    String,
    Char,
    Literal,
    Eof,
}

#[derive(Debug, Clone)]
pub struct CommandConfig {
    pub safe_flags: HashMap<String, FlagArgType>,
    pub respects_double_dash: bool,
    pub callback: Option<fn(raw_command: &str, args: &[String]) -> bool>,
}

impl CommandConfig {
    pub(super) fn new(flags: &[(&'static str, FlagArgType)]) -> Self {
        CommandConfig {
            safe_flags: flags
                .iter()
                .map(|(k, v)| (k.to_string(), *v))
                .collect(),
            respects_double_dash: true,
            callback: None,
        }
    }

    pub(super) fn with_callback(
        flags: &[(&'static str, FlagArgType)],
        callback: fn(&str, &[String]) -> bool,
    ) -> Self {
        CommandConfig {
            respects_double_dash: true,
            callback: Some(callback),
            ..Self::new(flags)
        }
    }

    pub(super) fn no_double_dash(flags: &[(&'static str, FlagArgType)]) -> Self {
        CommandConfig {
            respects_double_dash: false,
            callback: None,
            ..Self::new(flags)
        }
    }
}

pub fn is_command_safe_via_flag_parsing(command: &str) -> bool {
    // Only single-command strings reach here (callers split compounds).
    let tokens = match shlex::split(command) {
        Some(t) if !t.is_empty() => t,
        _ => return false,
    };

    let mut allowlist: HashMap<String, CommandConfig> = git_rules::git_config_entries();
    allowlist.extend(cli_rules::gh_entries());
    allowlist.extend(cli_rules::docker_entries());
    allowlist.extend(cli_rules::rg_entries());
    allowlist.extend(cli_rules::pyright_entries());
    allowlist.extend(cli_rules::utility_entries());

    const SAFE_TARGET_COMMANDS_FOR_XARGS: &[&str] =
        &["echo", "printf", "wc", "grep", "head", "tail"];

    let mut command_config: Option<(CommandConfig, usize)> = None;
    for (cmd_pattern, cfg) in &allowlist {
        let cmd_tokens: Vec<&str> = cmd_pattern.split(' ').collect();
        if tokens.len() >= cmd_tokens.len()
            && tokens
                .iter()
                .zip(cmd_tokens.iter())
                .all(|(t, c)| t == c)
        {
            command_config = Some((cfg.clone(), cmd_tokens.len()));
            break;
        }
    }
    let Some((config, command_tokens)) = command_config else {
        return false;
    };

    if tokens[0] == "git" && tokens.get(1) == Some(&"ls-remote".to_string()) {
        for token in tokens.iter().skip(2) {
            if token.is_empty() || token.starts_with('-') {
                continue;
            }
            if token.contains("://") || token.contains("$") {
                return false;
            }
        }
    }

    for token in tokens.iter().skip(command_tokens) {
        if token.contains('$') {
            return false;
        }
        if token.contains('{') && (token.contains(',') || token.contains("..")) {
            return false;
        }
    }

    if !validate_flags(
        &tokens,
        command_tokens,
        &config,
        tokens.first().map(String::as_str).unwrap_or(""),
        tokens[0] == "xargs",
        SAFE_TARGET_COMMANDS_FOR_XARGS,
    ) {
        return false;
    }

    if let Some(callback) = config.callback {
        if callback(command, &tokens[command_tokens..]) {
            return false;
        }
    }

    true
}

fn validate_flag_argument(value: &str, arg_type: FlagArgType) -> bool {
    match arg_type {
        FlagArgType::None => false,
        FlagArgType::Number => !value.is_empty() && value.chars().all(|c| c.is_ascii_digit()),
        FlagArgType::String => true,
        FlagArgType::Char => value.chars().count() == 1,
        FlagArgType::Literal => value == "{}",
        FlagArgType::Eof => value == "EOF",
    }
}

fn validate_flags(
    tokens: &[String],
    start_index: usize,
    config: &CommandConfig,
    command_name: &str,
    xargs_mode: bool,
    xargs_target_commands: &[&str],
) -> bool {
    static FLAG_PATTERN: Lazy<Regex> = Lazy::new(|| Regex::new(r"^-[a-zA-Z0-9_-]").unwrap());

    let mut i = start_index;
    while i < tokens.len() {
        let token = tokens[i].clone();
        if token.is_empty() {
            i += 1;
            continue;
        }

        if xargs_mode && command_name == "xargs" && (!token.starts_with('-') || token == "--") {
            let mut cursor = i;
            if token == "--" && cursor + 1 < tokens.len() {
                cursor += 1;
            }
            if tokens
                .get(cursor)
                .is_some_and(|t| xargs_target_commands.contains(&t.as_str()))
            {
                break;
            }
            return false;
        }

        if token == "--" {
            if config.respects_double_dash {
                // Everything after -- is positional arguments.
                break;
            }
            i += 1;
            continue;
        }

        if token.starts_with('-') && token.len() > 1 && FLAG_PATTERN.is_match(&token) {
            let has_equals = token.contains('=');
            let (flag, inline_value) = match token.split_once('=') {
                Some((f, v)) => (f.to_string(), v.to_string()),
                None => (token.clone(), String::new()),
            };
            if flag.is_empty() {
                return false;
            }
            let flag_arg_type = config.safe_flags.get(&flag);

            let Some(flag_value) = flag_arg_type else {
                if command_name == "git" && GIT_NUMERIC_FLAG_RE.is_match(&flag) {
                    i += 1;
                    continue;
                }
                if (command_name == "grep" || command_name == "rg")
                    && flag.starts_with('-')
                    && !flag.starts_with("--")
                    && flag.len() > 2
                {
                    let potential_flag = &flag[..2];
                    let potential_value = &flag[2..];
                    if let Some(cfg_type) = config.safe_flags.get(potential_flag) {
                        if (matches!(cfg_type, FlagArgType::Number | FlagArgType::String))
                            && potential_value.chars().all(|c| c.is_ascii_digit())
                        {
                            i += 1;
                            continue;
                        }
                    }
                }
                if flag.starts_with('-') && !flag.starts_with("--") && flag.len() > 2 {
                    let mut valid = true;
                    for j in 1..flag.len() {
                        let single = format!("-{}", &flag[j..=j]);
                        match config.safe_flags.get(&single) {
                            Some(FlagArgType::None) => {}
                            _ => {
                                valid = false;
                                break;
                            }
                        }
                    }
                    if valid {
                        i += 1;
                        continue;
                    }
                    return false;
                }
                return false;
            };

            if matches!(flag_value, FlagArgType::None) {
                if has_equals {
                    return false;
                }
                i += 1;
            } else {
                let arg_value: String;
                if has_equals {
                    arg_value = inline_value;
                    i += 1;
                } else {
                    if i + 1 >= tokens.len()
                        || (tokens[i + 1].starts_with('-')
                            && tokens[i + 1].len() > 1
                            && FLAG_PATTERN.is_match(&tokens[i + 1]))
                    {
                        return false;
                    }
                    arg_value = tokens[i + 1].clone();
                    i += 2;
                }
                if matches!(flag_value, FlagArgType::String) && arg_value.starts_with('-') {
                    if flag == "--sort"
                        && command_name == "git"
                        && SHORT_FLAG_RE.is_match(&arg_value)
                    {
                        // reverse sort allowed
                    } else {
                        return false;
                    }
                }
                if !validate_flag_argument(&arg_value, *flag_value) {
                    return false;
                }
            }
        } else {
            i += 1;
        }
    }
    true
}

// ---------------------------------------------------------------------------
// UNC path detection (Claude's containsVulnerableUncPath)
// ---------------------------------------------------------------------------

pub fn contains_vulnerable_unc_path(path: &str) -> bool {
    if !cfg!(windows) {
        return false;
    }
    if Regex::new(r"\\\\[^\s\\/]+(?:@(?:\d+|ssl))?(?:[\\/]|$|\s)")
        .unwrap()
        .is_match(path)
    {
        return true;
    }
    if Regex::new(r"(?:^|[^:])\/\/[^\s\\/]+(?:@(?:\d+|ssl))?(?:[\\/]|$|\s)")
        .unwrap()
        .is_match(path)
    {
        return true;
    }
    if Regex::new(r"/\\{2,}[^\s\\/]").unwrap().is_match(path) {
        return true;
    }
    if Regex::new(r"\\{2,}/[^\s\\/]").unwrap().is_match(path) {
        return true;
    }
    if Regex::new(r"@SSL@\d+").unwrap().is_match(path)
        || Regex::new(r"@\d+@SSL").unwrap().is_match(path)
    {
        return true;
    }
    if Regex::new(r"DavWWWRoot").unwrap().is_match(path) {
        return true;
    }
    false
}
