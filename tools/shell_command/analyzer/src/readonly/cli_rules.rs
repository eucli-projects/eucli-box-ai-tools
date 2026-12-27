use std::collections::HashMap;

use super::sed::sed_is_dangerous;
use super::{CommandConfig, FlagArgType};

fn gh_is_dangerous(_raw: &str, args: &[String]) -> bool {
    for token in args {
        if token.is_empty() {
            continue;
        }
        let mut value = token.as_str();
        if let Some(stripped) = token.strip_prefix('-') {
            let Some(eq_idx) = stripped.find('=') else {
                continue;
            };
            value = &stripped[eq_idx + 1..];
            if value.is_empty() {
                continue;
            }
        }
        if !value.contains('/') && !value.contains("://") && !value.contains('@') {
            continue;
        }
        if value.contains("://") || value.contains('@') {
            return true;
        }
        if value.matches('/').count() >= 2 {
            return true;
        }
    }
    false
}

pub(super) fn gh_entries() -> HashMap<String, CommandConfig> {
    let mut m = HashMap::new();
    let entries: Vec<(&'static str, &'static [(&'static str, FlagArgType)])> = vec![
        ("gh pr view", &[
            ("--json", FlagArgType::String), ("--comments", FlagArgType::None),
            ("--repo", FlagArgType::String), ("-R", FlagArgType::String),
        ]),
        ("gh pr list", &[
            ("--state", FlagArgType::String), ("-s", FlagArgType::String),
            ("--author", FlagArgType::String), ("--assignee", FlagArgType::String),
            ("--label", FlagArgType::String), ("--limit", FlagArgType::Number),
            ("-L", FlagArgType::Number), ("--base", FlagArgType::String),
            ("--head", FlagArgType::String), ("--search", FlagArgType::String),
            ("--json", FlagArgType::String), ("--draft", FlagArgType::None),
            ("--app", FlagArgType::String), ("--repo", FlagArgType::String),
            ("-R", FlagArgType::String),
        ]),
        ("gh pr diff", &[
            ("--color", FlagArgType::String), ("--name-only", FlagArgType::None),
            ("--patch", FlagArgType::None), ("--repo", FlagArgType::String),
            ("-R", FlagArgType::String),
        ]),
        ("gh pr checks", &[
            ("--watch", FlagArgType::None), ("--required", FlagArgType::None),
            ("--fail-fast", FlagArgType::None), ("--json", FlagArgType::String),
            ("--interval", FlagArgType::Number), ("--repo", FlagArgType::String),
            ("-R", FlagArgType::String),
        ]),
        ("gh issue view", &[
            ("--json", FlagArgType::String), ("--comments", FlagArgType::None),
            ("--repo", FlagArgType::String), ("-R", FlagArgType::String),
        ]),
        ("gh issue list", &[
            ("--state", FlagArgType::String), ("-s", FlagArgType::String),
            ("--assignee", FlagArgType::String), ("--author", FlagArgType::String),
            ("--label", FlagArgType::String), ("--limit", FlagArgType::Number),
            ("-L", FlagArgType::Number), ("--milestone", FlagArgType::String),
            ("--search", FlagArgType::String), ("--json", FlagArgType::String),
            ("--app", FlagArgType::String), ("--repo", FlagArgType::String),
            ("-R", FlagArgType::String),
        ]),
        ("gh repo view", &[("--json", FlagArgType::String)]),
        ("gh run list", &[
            ("--branch", FlagArgType::String), ("-b", FlagArgType::String),
            ("--status", FlagArgType::String), ("-s", FlagArgType::String),
            ("--workflow", FlagArgType::String), ("-w", FlagArgType::String),
            ("--limit", FlagArgType::Number), ("-L", FlagArgType::Number),
            ("--json", FlagArgType::String), ("--repo", FlagArgType::String),
            ("-R", FlagArgType::String), ("--event", FlagArgType::String),
            ("-e", FlagArgType::String), ("--user", FlagArgType::String),
            ("-u", FlagArgType::String), ("--created", FlagArgType::String),
            ("--commit", FlagArgType::String), ("-c", FlagArgType::String),
        ]),
        ("gh run view", &[
            ("--log", FlagArgType::None), ("--log-failed", FlagArgType::None),
            ("--exit-status", FlagArgType::None), ("--verbose", FlagArgType::None),
            ("-v", FlagArgType::None), ("--json", FlagArgType::String),
            ("--repo", FlagArgType::String), ("-R", FlagArgType::String),
            ("--job", FlagArgType::String), ("-j", FlagArgType::String),
            ("--attempt", FlagArgType::Number), ("-a", FlagArgType::Number),
        ]),
        ("gh auth status", &[
            ("--active", FlagArgType::None), ("-a", FlagArgType::None),
            ("--hostname", FlagArgType::String), ("-h", FlagArgType::String),
            ("--json", FlagArgType::String),
        ]),
        ("gh pr status", &[
            ("--conflict-status", FlagArgType::None), ("-c", FlagArgType::None),
            ("--json", FlagArgType::String), ("--repo", FlagArgType::String),
            ("-R", FlagArgType::String),
        ]),
        ("gh issue status", &[
            ("--json", FlagArgType::String), ("--repo", FlagArgType::String),
            ("-R", FlagArgType::String),
        ]),
        ("gh release list", &[
            ("--exclude-drafts", FlagArgType::None), ("--exclude-pre-releases", FlagArgType::None),
            ("--json", FlagArgType::String), ("--limit", FlagArgType::Number),
            ("-L", FlagArgType::Number), ("--order", FlagArgType::String),
            ("-O", FlagArgType::String), ("--repo", FlagArgType::String),
            ("-R", FlagArgType::String),
        ]),
        ("gh release view", &[
            ("--json", FlagArgType::String), ("--repo", FlagArgType::String),
            ("-R", FlagArgType::String),
        ]),
        ("gh workflow list", &[
            ("--all", FlagArgType::None), ("-a", FlagArgType::None),
            ("--json", FlagArgType::String), ("--limit", FlagArgType::Number),
            ("-L", FlagArgType::Number), ("--repo", FlagArgType::String),
            ("-R", FlagArgType::String),
        ]),
        ("gh workflow view", &[
            ("--ref", FlagArgType::String), ("-r", FlagArgType::String),
            ("--yaml", FlagArgType::None), ("-y", FlagArgType::None),
            ("--repo", FlagArgType::String), ("-R", FlagArgType::String),
        ]),
        ("gh label list", &[
            ("--json", FlagArgType::String), ("--limit", FlagArgType::Number),
            ("-L", FlagArgType::Number), ("--order", FlagArgType::String),
            ("--search", FlagArgType::String), ("-S", FlagArgType::String),
            ("--sort", FlagArgType::String), ("--repo", FlagArgType::String),
            ("-R", FlagArgType::String),
        ]),
        ("gh search repos", &[
            ("--archived", FlagArgType::None), ("--created", FlagArgType::String),
            ("--followers", FlagArgType::String), ("--forks", FlagArgType::String),
            ("--good-first-issues", FlagArgType::String), ("--help-wanted-issues", FlagArgType::String),
            ("--include-forks", FlagArgType::String), ("--json", FlagArgType::String),
            ("--language", FlagArgType::String), ("--license", FlagArgType::String),
            ("--limit", FlagArgType::Number), ("-L", FlagArgType::Number),
            ("--match", FlagArgType::String), ("--number-topics", FlagArgType::String),
            ("--order", FlagArgType::String), ("--owner", FlagArgType::String),
            ("--size", FlagArgType::String), ("--sort", FlagArgType::String),
            ("--stars", FlagArgType::String), ("--topic", FlagArgType::String),
            ("--updated", FlagArgType::String), ("--visibility", FlagArgType::String),
        ]),
        ("gh search issues", &[
            ("--app", FlagArgType::String), ("--assignee", FlagArgType::String),
            ("--author", FlagArgType::String), ("--closed", FlagArgType::String),
            ("--commenter", FlagArgType::String), ("--comments", FlagArgType::String),
            ("--created", FlagArgType::String), ("--include-prs", FlagArgType::None),
            ("--interactions", FlagArgType::String), ("--involves", FlagArgType::String),
            ("--json", FlagArgType::String), ("--label", FlagArgType::String),
            ("--language", FlagArgType::String), ("--limit", FlagArgType::Number),
            ("-L", FlagArgType::Number), ("--locked", FlagArgType::None),
            ("--match", FlagArgType::String), ("--mentions", FlagArgType::String),
            ("--milestone", FlagArgType::String), ("--no-assignee", FlagArgType::None),
            ("--no-label", FlagArgType::None), ("--no-milestone", FlagArgType::None),
            ("--no-project", FlagArgType::None), ("--order", FlagArgType::String),
            ("--owner", FlagArgType::String), ("--project", FlagArgType::String),
            ("--reactions", FlagArgType::String), ("--repo", FlagArgType::String),
            ("-R", FlagArgType::String), ("--sort", FlagArgType::String),
            ("--state", FlagArgType::String), ("--team-mentions", FlagArgType::String),
            ("--updated", FlagArgType::String), ("--visibility", FlagArgType::String),
        ]),
        ("gh search prs", &[
            ("--app", FlagArgType::String), ("--assignee", FlagArgType::String),
            ("--author", FlagArgType::String), ("--base", FlagArgType::String),
            ("-B", FlagArgType::String), ("--checks", FlagArgType::String),
            ("--closed", FlagArgType::String), ("--commenter", FlagArgType::String),
            ("--comments", FlagArgType::String), ("--created", FlagArgType::String),
            ("--draft", FlagArgType::None), ("--head", FlagArgType::String),
            ("-H", FlagArgType::String), ("--interactions", FlagArgType::String),
            ("--involves", FlagArgType::String), ("--json", FlagArgType::String),
            ("--label", FlagArgType::String), ("--language", FlagArgType::String),
            ("--limit", FlagArgType::Number), ("-L", FlagArgType::Number),
            ("--locked", FlagArgType::None), ("--match", FlagArgType::String),
            ("--mentions", FlagArgType::String), ("--merged", FlagArgType::None),
            ("--merged-at", FlagArgType::String), ("--milestone", FlagArgType::String),
            ("--no-assignee", FlagArgType::None), ("--no-label", FlagArgType::None),
            ("--no-milestone", FlagArgType::None), ("--no-project", FlagArgType::None),
            ("--order", FlagArgType::String), ("--owner", FlagArgType::String),
            ("--project", FlagArgType::String), ("--reactions", FlagArgType::String),
            ("--repo", FlagArgType::String), ("-R", FlagArgType::String),
            ("--review", FlagArgType::String), ("--review-requested", FlagArgType::String),
            ("--reviewed-by", FlagArgType::String), ("--sort", FlagArgType::String),
            ("--state", FlagArgType::String), ("--team-mentions", FlagArgType::String),
            ("--updated", FlagArgType::String), ("--visibility", FlagArgType::String),
        ]),
        ("gh search commits", &[
            ("--author", FlagArgType::String), ("--author-date", FlagArgType::String),
            ("--author-email", FlagArgType::String), ("--author-name", FlagArgType::String),
            ("--committer", FlagArgType::String), ("--committer-date", FlagArgType::String),
            ("--committer-email", FlagArgType::String), ("--committer-name", FlagArgType::String),
            ("--hash", FlagArgType::String), ("--json", FlagArgType::String),
            ("--limit", FlagArgType::Number), ("-L", FlagArgType::Number),
            ("--merge", FlagArgType::None), ("--order", FlagArgType::String),
            ("--owner", FlagArgType::String), ("--parent", FlagArgType::String),
            ("--repo", FlagArgType::String), ("-R", FlagArgType::String),
            ("--sort", FlagArgType::String), ("--tree", FlagArgType::String),
            ("--visibility", FlagArgType::String),
        ]),
        ("gh search code", &[
            ("--extension", FlagArgType::String), ("--filename", FlagArgType::String),
            ("--json", FlagArgType::String), ("--language", FlagArgType::String),
            ("--limit", FlagArgType::Number), ("-L", FlagArgType::Number),
            ("--match", FlagArgType::String), ("--owner", FlagArgType::String),
            ("--repo", FlagArgType::String), ("-R", FlagArgType::String),
            ("--size", FlagArgType::String),
        ]),
    ];

    for (key, flags) in entries {
        let mut cfg = CommandConfig::new(flags);
        cfg.callback = Some(gh_is_dangerous as fn(&str, &[String]) -> bool);
        m.insert(key.to_string(), cfg);
    }
    m
}

pub(super) fn docker_entries() -> HashMap<String, CommandConfig> {
    let mut m = HashMap::new();
    m.insert(
        "docker logs".into(),
        CommandConfig::new(&flags![
            "--follow" => FlagArgType::None, "-f" => FlagArgType::None,
            "--tail" => FlagArgType::String, "-n" => FlagArgType::String,
            "--timestamps" => FlagArgType::None, "-t" => FlagArgType::None,
            "--since" => FlagArgType::String, "--until" => FlagArgType::String,
            "--details" => FlagArgType::None,
        ]),
    );
    m.insert(
        "docker inspect".into(),
        CommandConfig::new(&flags![
            "--format" => FlagArgType::String, "-f" => FlagArgType::String,
            "--type" => FlagArgType::String, "--size" => FlagArgType::None,
            "-s" => FlagArgType::None,
        ]),
    );
    m
}

pub(super) fn rg_entries() -> HashMap<String, CommandConfig> {
    let mut m = HashMap::new();
    m.insert(
        "rg".into(),
        CommandConfig::new(&flags![
            "-e" => FlagArgType::String, "--regexp" => FlagArgType::String,
            "-f" => FlagArgType::String, "-i" => FlagArgType::None,
            "--ignore-case" => FlagArgType::None, "-S" => FlagArgType::None,
            "--smart-case" => FlagArgType::None, "-F" => FlagArgType::None,
            "--fixed-strings" => FlagArgType::None, "-w" => FlagArgType::None,
            "--word-regexp" => FlagArgType::None, "-v" => FlagArgType::None,
            "--invert-match" => FlagArgType::None, "-c" => FlagArgType::None,
            "--count" => FlagArgType::None, "-l" => FlagArgType::None,
            "--files-with-matches" => FlagArgType::None, "--files-without-match" => FlagArgType::None,
            "-n" => FlagArgType::None, "--line-number" => FlagArgType::None,
            "-o" => FlagArgType::None, "--only-matching" => FlagArgType::None,
            "-A" => FlagArgType::Number, "--after-context" => FlagArgType::Number,
            "-B" => FlagArgType::Number, "--before-context" => FlagArgType::Number,
            "-C" => FlagArgType::Number, "--context" => FlagArgType::Number,
            "-H" => FlagArgType::None, "-h" => FlagArgType::None,
            "--heading" => FlagArgType::None, "--no-heading" => FlagArgType::None,
            "-q" => FlagArgType::None, "--quiet" => FlagArgType::None,
            "--column" => FlagArgType::None, "-g" => FlagArgType::String,
            "--glob" => FlagArgType::String, "-t" => FlagArgType::String,
            "--type" => FlagArgType::String, "-T" => FlagArgType::String,
            "--type-not" => FlagArgType::String, "--type-list" => FlagArgType::None,
            "--hidden" => FlagArgType::None, "--no-ignore" => FlagArgType::None,
            "-u" => FlagArgType::None, "-m" => FlagArgType::Number,
            "--max-count" => FlagArgType::Number, "-d" => FlagArgType::Number,
            "--max-depth" => FlagArgType::Number, "-a" => FlagArgType::None,
            "--text" => FlagArgType::None, "-z" => FlagArgType::None,
            "-L" => FlagArgType::None, "--follow" => FlagArgType::None,
            "--color" => FlagArgType::String, "--json" => FlagArgType::None,
            "--stats" => FlagArgType::None, "--help" => FlagArgType::None,
            "--version" => FlagArgType::None, "--debug" => FlagArgType::None,
            "--" => FlagArgType::None,
        ]),
    );
    m
}

pub(super) fn pyright_entries() -> HashMap<String, CommandConfig> {
    let mut m = HashMap::new();
    let mut cfg = CommandConfig::no_double_dash(&flags![
        "--outputjson" => FlagArgType::None, "--project" => FlagArgType::String,
        "-p" => FlagArgType::String, "--pythonversion" => FlagArgType::String,
        "--pythonplatform" => FlagArgType::String, "--typeshedpath" => FlagArgType::String,
        "--venvpath" => FlagArgType::String, "--level" => FlagArgType::String,
        "--stats" => FlagArgType::None, "--verbose" => FlagArgType::None,
        "--version" => FlagArgType::None, "--dependencies" => FlagArgType::None,
        "--warnings" => FlagArgType::None,
    ]);
    cfg.callback = Some(|_, args: &[String]| args.iter().any(|t| t == "--watch" || t == "-w"));
    m.insert("pyright".into(), cfg);
    m
}

fn fd_safe_flags() -> Vec<(&'static str, FlagArgType)> {
    vec![
        ("-h", FlagArgType::None), ("--help", FlagArgType::None),
        ("-V", FlagArgType::None), ("--version", FlagArgType::None),
        ("-H", FlagArgType::None), ("--hidden", FlagArgType::None),
        ("-I", FlagArgType::None), ("--no-ignore", FlagArgType::None),
        ("--no-ignore-vcs", FlagArgType::None), ("--no-ignore-parent", FlagArgType::None),
        ("-s", FlagArgType::None), ("--case-sensitive", FlagArgType::None),
        ("-i", FlagArgType::None), ("--ignore-case", FlagArgType::None),
        ("-g", FlagArgType::None), ("--glob", FlagArgType::None),
        ("--regex", FlagArgType::None), ("-F", FlagArgType::None),
        ("--fixed-strings", FlagArgType::None), ("-a", FlagArgType::None),
        ("--absolute-path", FlagArgType::None), ("-L", FlagArgType::None),
        ("--follow", FlagArgType::None), ("-p", FlagArgType::None),
        ("--full-path", FlagArgType::None), ("-0", FlagArgType::None),
        ("--print0", FlagArgType::None), ("-d", FlagArgType::Number),
        ("--max-depth", FlagArgType::Number), ("--min-depth", FlagArgType::Number),
        ("--exact-depth", FlagArgType::Number), ("-t", FlagArgType::String),
        ("--type", FlagArgType::String), ("-e", FlagArgType::String),
        ("--extension", FlagArgType::String), ("-S", FlagArgType::String),
        ("--size", FlagArgType::String), ("--changed-within", FlagArgType::String),
        ("--changed-before", FlagArgType::String), ("-o", FlagArgType::String),
        ("--owner", FlagArgType::String), ("-E", FlagArgType::String),
        ("--exclude", FlagArgType::String), ("--ignore-file", FlagArgType::String),
        ("-c", FlagArgType::String), ("--color", FlagArgType::String),
        ("-j", FlagArgType::Number), ("--threads", FlagArgType::Number),
        ("--max-buffer-time", FlagArgType::String), ("--max-results", FlagArgType::Number),
        ("-1", FlagArgType::None), ("-q", FlagArgType::None),
        ("--quiet", FlagArgType::None), ("--show-errors", FlagArgType::None),
        ("--strip-cwd-prefix", FlagArgType::None), ("--one-file-system", FlagArgType::None),
        ("--prune", FlagArgType::None), ("--search-path", FlagArgType::String),
        ("--base-directory", FlagArgType::String), ("--path-separator", FlagArgType::String),
        ("--batch-size", FlagArgType::Number), ("--no-require-git", FlagArgType::None),
        ("--hyperlink", FlagArgType::String), ("--and", FlagArgType::String),
        ("--format", FlagArgType::String),
    ]
}

pub(super) fn utility_entries() -> HashMap<String, CommandConfig> {
    let mut m = HashMap::new();
    m.insert(
        "xargs".into(),
        CommandConfig::new(&flags![
            "-I" => FlagArgType::Literal, "-n" => FlagArgType::Number,
            "-P" => FlagArgType::Number, "-L" => FlagArgType::Number,
            "-s" => FlagArgType::Number, "-E" => FlagArgType::Eof,
            "-0" => FlagArgType::None, "-t" => FlagArgType::None,
            "-r" => FlagArgType::None, "-x" => FlagArgType::None,
            "-d" => FlagArgType::Char,
        ]),
    );
    m.insert(
        "sed".into(),
        CommandConfig::with_callback(
            &flags![
                "--expression" => FlagArgType::String, "-e" => FlagArgType::String,
                "--quiet" => FlagArgType::None, "--silent" => FlagArgType::None,
                "-n" => FlagArgType::None, "--regexp-extended" => FlagArgType::None,
                "-r" => FlagArgType::None, "--posix" => FlagArgType::None,
                "-E" => FlagArgType::None, "--line-length" => FlagArgType::Number,
                "-l" => FlagArgType::Number, "--zero-terminated" => FlagArgType::None,
                "-z" => FlagArgType::None, "--separate" => FlagArgType::None,
                "-s" => FlagArgType::None, "--unbuffered" => FlagArgType::None,
                "-u" => FlagArgType::None, "--debug" => FlagArgType::None,
                "--help" => FlagArgType::None, "--version" => FlagArgType::None,
            ],
            sed_is_dangerous,
        ),
    );
    m.insert(
        "sort".into(),
        CommandConfig::new(&flags![
            "--ignore-leading-blanks" => FlagArgType::None, "-b" => FlagArgType::None,
            "--dictionary-order" => FlagArgType::None, "-d" => FlagArgType::None,
            "--ignore-case" => FlagArgType::None, "-f" => FlagArgType::None,
            "--general-numeric-sort" => FlagArgType::None, "-g" => FlagArgType::None,
            "--human-numeric-sort" => FlagArgType::None, "-h" => FlagArgType::None,
            "--ignore-nonprinting" => FlagArgType::None, "-i" => FlagArgType::None,
            "--month-sort" => FlagArgType::None, "-M" => FlagArgType::None,
            "--numeric-sort" => FlagArgType::None, "-n" => FlagArgType::None,
            "--random-sort" => FlagArgType::None, "-R" => FlagArgType::None,
            "--reverse" => FlagArgType::None, "-r" => FlagArgType::None,
            "--sort" => FlagArgType::String, "--stable" => FlagArgType::None,
            "-s" => FlagArgType::None, "--unique" => FlagArgType::None,
            "-u" => FlagArgType::None, "--version-sort" => FlagArgType::None,
            "-V" => FlagArgType::None, "--zero-terminated" => FlagArgType::None,
            "-z" => FlagArgType::None, "--key" => FlagArgType::String,
            "-k" => FlagArgType::String, "--field-separator" => FlagArgType::String,
            "-t" => FlagArgType::String, "--check" => FlagArgType::None,
            "-c" => FlagArgType::None, "--check-char-order" => FlagArgType::None,
            "-C" => FlagArgType::None, "--merge" => FlagArgType::None,
            "-m" => FlagArgType::None, "--buffer-size" => FlagArgType::String,
            "-S" => FlagArgType::String, "--parallel" => FlagArgType::Number,
            "--batch-size" => FlagArgType::Number, "--help" => FlagArgType::None,
            "--version" => FlagArgType::None,
        ]),
    );
    m.insert(
        "date".into(),
        CommandConfig::with_callback(
            &flags![
                "-d" => FlagArgType::String, "--date" => FlagArgType::String,
                "-r" => FlagArgType::String, "--reference" => FlagArgType::String,
                "-u" => FlagArgType::None, "--utc" => FlagArgType::None,
                "--universal" => FlagArgType::None, "-I" => FlagArgType::None,
                "--iso-8601" => FlagArgType::String, "-R" => FlagArgType::None,
                "--rfc-email" => FlagArgType::None, "--rfc-3339" => FlagArgType::String,
                "--debug" => FlagArgType::None, "--help" => FlagArgType::None,
                "--version" => FlagArgType::None,
            ],
            |_, args: &[String]| {
                let flags_with_args = [
                    "-d", "--date", "-r", "--reference", "--iso-8601", "--rfc-3339",
                ];
                let mut i = 0;
                while i < args.len() {
                    let token = args[i].clone();
                    if token.starts_with("--") && token.contains('=') {
                        i += 1;
                    } else if token.starts_with('-') {
                        if flags_with_args.contains(&token.as_str()) {
                            i += 2;
                        } else {
                            i += 1;
                        }
                    } else {
                        if !token.starts_with('+') {
                            return true;
                        }
                        i += 1;
                    }
                }
                false
            },
        ),
    );
    m.insert(
        "hostname".into(),
        CommandConfig::with_callback(
            &flags![
                "-f" => FlagArgType::None, "--fqdn" => FlagArgType::None,
                "--long" => FlagArgType::None, "-s" => FlagArgType::None,
                "--short" => FlagArgType::None, "-i" => FlagArgType::None,
                "--ip-address" => FlagArgType::None, "-I" => FlagArgType::None,
                "--all-ip-addresses" => FlagArgType::None, "-a" => FlagArgType::None,
                "--alias" => FlagArgType::None, "-d" => FlagArgType::None,
                "--domain" => FlagArgType::None, "-A" => FlagArgType::None,
                "--all-fqdns" => FlagArgType::None, "-v" => FlagArgType::None,
                "--verbose" => FlagArgType::None, "-h" => FlagArgType::None,
                "--help" => FlagArgType::None, "-V" => FlagArgType::None,
                "--version" => FlagArgType::None,
            ],
            |_, args: &[String]| {
                // Claude semantics: any positional argument sets the hostname.
                args.iter().any(|a| !a.starts_with('-'))
            },
        ),
    );
    m.insert(
        "file".into(),
        CommandConfig::new(&flags![
            "--brief" => FlagArgType::None, "-b" => FlagArgType::None,
            "--mime" => FlagArgType::None, "-i" => FlagArgType::None,
            "--mime-type" => FlagArgType::None, "--mime-encoding" => FlagArgType::None,
            "--apple" => FlagArgType::None, "--check-encoding" => FlagArgType::None,
            "-c" => FlagArgType::None, "--exclude" => FlagArgType::String,
            "--exclude-quiet" => FlagArgType::String, "--print0" => FlagArgType::None,
            "-0" => FlagArgType::None, "-f" => FlagArgType::String,
            "-F" => FlagArgType::String, "--separator" => FlagArgType::String,
            "--help" => FlagArgType::None, "--version" => FlagArgType::None,
            "-v" => FlagArgType::None, "--no-dereference" => FlagArgType::None,
            "-h" => FlagArgType::None, "--dereference" => FlagArgType::None,
            "-L" => FlagArgType::None, "--magic-file" => FlagArgType::String,
            "-m" => FlagArgType::String, "--keep-going" => FlagArgType::None,
            "-k" => FlagArgType::None, "--list" => FlagArgType::None,
            "-l" => FlagArgType::None, "--no-buffer" => FlagArgType::None,
            "-n" => FlagArgType::None, "--preserve-date" => FlagArgType::None,
            "-p" => FlagArgType::None, "--raw" => FlagArgType::None,
            "-r" => FlagArgType::None, "-s" => FlagArgType::None,
            "--special-files" => FlagArgType::None, "--uncompress" => FlagArgType::None,
            "-z" => FlagArgType::None,
        ]),
    );
    m.insert("fd".into(), CommandConfig::new(&fd_safe_flags()));
    m.insert("fdfind".into(), CommandConfig::new(&fd_safe_flags()));
    m
}
