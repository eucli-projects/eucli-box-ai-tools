use regex::Regex;
use std::collections::HashMap;

use super::{CommandConfig, FlagArgType};

pub(super) fn git_config_entries() -> HashMap<String, CommandConfig> {
    let mut m = HashMap::new();

    m.insert(
        "git diff".into(),
        CommandConfig::new(&flags![
            "--stat" => FlagArgType::None, "--numstat" => FlagArgType::None,
            "--shortstat" => FlagArgType::None, "--name-only" => FlagArgType::None,
            "--name-status" => FlagArgType::None, "--color" => FlagArgType::None,
            "--no-color" => FlagArgType::None, "--dirstat" => FlagArgType::None,
            "--summary" => FlagArgType::None, "--patch-with-stat" => FlagArgType::None,
            "--word-diff" => FlagArgType::None, "--word-diff-regex" => FlagArgType::String,
            "--color-words" => FlagArgType::None, "--no-renames" => FlagArgType::None,
            "--no-ext-diff" => FlagArgType::None, "--check" => FlagArgType::None,
            "--ws-error-highlight" => FlagArgType::String, "--full-index" => FlagArgType::None,
            "--binary" => FlagArgType::None, "--abbrev" => FlagArgType::Number,
            "--break-rewrites" => FlagArgType::None, "--find-renames" => FlagArgType::None,
            "--find-copies" => FlagArgType::None, "--find-copies-harder" => FlagArgType::None,
            "--irreversible-delete" => FlagArgType::None, "--diff-algorithm" => FlagArgType::String,
            "--histogram" => FlagArgType::None, "--patience" => FlagArgType::None,
            "--minimal" => FlagArgType::None, "--ignore-space-at-eol" => FlagArgType::None,
            "--ignore-space-change" => FlagArgType::None, "--ignore-all-space" => FlagArgType::None,
            "--ignore-blank-lines" => FlagArgType::None, "--inter-hunk-context" => FlagArgType::Number,
            "--function-context" => FlagArgType::None, "--exit-code" => FlagArgType::None,
            "--quiet" => FlagArgType::None, "--cached" => FlagArgType::None,
            "--staged" => FlagArgType::None, "--pickaxe-regex" => FlagArgType::None,
            "--pickaxe-all" => FlagArgType::None, "--no-index" => FlagArgType::None,
            "--relative" => FlagArgType::String, "--diff-filter" => FlagArgType::String,
            "-p" => FlagArgType::None, "-u" => FlagArgType::None, "-s" => FlagArgType::None,
            "-M" => FlagArgType::None, "-C" => FlagArgType::None, "-B" => FlagArgType::None,
            "-D" => FlagArgType::None, "-l" => FlagArgType::None, "-S" => FlagArgType::String,
            "-G" => FlagArgType::String, "-O" => FlagArgType::String, "-R" => FlagArgType::None,
        ]),
    );

    m.insert(
        "git log".into(),
        CommandConfig::new(&flags![
            "--oneline" => FlagArgType::None, "--graph" => FlagArgType::None,
            "--decorate" => FlagArgType::None, "--no-decorate" => FlagArgType::None,
            "--date" => FlagArgType::String, "--relative-date" => FlagArgType::None,
            "--all" => FlagArgType::None, "--branches" => FlagArgType::None,
            "--tags" => FlagArgType::None, "--remotes" => FlagArgType::None,
            "--since" => FlagArgType::String, "--after" => FlagArgType::String,
            "--until" => FlagArgType::String, "--before" => FlagArgType::String,
            "--max-count" => FlagArgType::Number, "-n" => FlagArgType::Number,
            "--stat" => FlagArgType::None, "--numstat" => FlagArgType::None,
            "--shortstat" => FlagArgType::None, "--name-only" => FlagArgType::None,
            "--name-status" => FlagArgType::None, "--color" => FlagArgType::None,
            "--no-color" => FlagArgType::None, "--patch" => FlagArgType::None,
            "-p" => FlagArgType::None, "--no-patch" => FlagArgType::None,
            "--no-ext-diff" => FlagArgType::None, "-s" => FlagArgType::None,
            "--author" => FlagArgType::String, "--committer" => FlagArgType::String,
            "--grep" => FlagArgType::String, "--abbrev-commit" => FlagArgType::None,
            "--full-history" => FlagArgType::None, "--dense" => FlagArgType::None,
            "--sparse" => FlagArgType::None, "--simplify-merges" => FlagArgType::None,
            "--ancestry-path" => FlagArgType::None, "--source" => FlagArgType::None,
            "--first-parent" => FlagArgType::None, "--merges" => FlagArgType::None,
            "--no-merges" => FlagArgType::None, "--reverse" => FlagArgType::None,
            "--walk-reflogs" => FlagArgType::None, "--skip" => FlagArgType::Number,
            "--max-age" => FlagArgType::Number, "--min-age" => FlagArgType::Number,
            "--no-min-parents" => FlagArgType::None, "--no-max-parents" => FlagArgType::None,
            "--follow" => FlagArgType::None, "--no-walk" => FlagArgType::None,
            "--left-right" => FlagArgType::None, "--cherry-mark" => FlagArgType::None,
            "--cherry-pick" => FlagArgType::None, "--boundary" => FlagArgType::None,
            "--topo-order" => FlagArgType::None, "--date-order" => FlagArgType::None,
            "--author-date-order" => FlagArgType::None, "--pretty" => FlagArgType::String,
            "--format" => FlagArgType::String, "--diff-filter" => FlagArgType::String,
            "-S" => FlagArgType::String, "-G" => FlagArgType::String,
            "--pickaxe-regex" => FlagArgType::None, "--pickaxe-all" => FlagArgType::None,
        ]),
    );

    m.insert(
        "git show".into(),
        CommandConfig::new(&flags![
            "--oneline" => FlagArgType::None, "--graph" => FlagArgType::None,
            "--decorate" => FlagArgType::None, "--date" => FlagArgType::String,
            "--stat" => FlagArgType::None, "--numstat" => FlagArgType::None,
            "--shortstat" => FlagArgType::None, "--name-only" => FlagArgType::None,
            "--name-status" => FlagArgType::None, "--color" => FlagArgType::None,
            "--no-color" => FlagArgType::None, "--patch" => FlagArgType::None,
            "-p" => FlagArgType::None, "--no-patch" => FlagArgType::None,
            "--no-ext-diff" => FlagArgType::None, "-s" => FlagArgType::None,
            "--abbrev-commit" => FlagArgType::None, "--word-diff" => FlagArgType::None,
            "--word-diff-regex" => FlagArgType::String, "--color-words" => FlagArgType::None,
            "--pretty" => FlagArgType::String, "--format" => FlagArgType::String,
            "--first-parent" => FlagArgType::None, "--raw" => FlagArgType::None,
            "--diff-filter" => FlagArgType::String, "-m" => FlagArgType::None,
            "--quiet" => FlagArgType::None,
        ]),
    );

    m.insert(
        "git shortlog".into(),
        CommandConfig::new(&flags![
            "--all" => FlagArgType::None, "--since" => FlagArgType::String,
            "--until" => FlagArgType::String, "--before" => FlagArgType::String,
            "-s" => FlagArgType::None, "--summary" => FlagArgType::None,
            "-n" => FlagArgType::None, "--numbered" => FlagArgType::None,
            "-e" => FlagArgType::None, "--email" => FlagArgType::None,
            "-c" => FlagArgType::None, "--committer" => FlagArgType::None,
            "--group" => FlagArgType::String, "--format" => FlagArgType::String,
            "--no-merges" => FlagArgType::None, "--author" => FlagArgType::String,
        ]),
    );

    m.insert(
        "git reflog".into(),
        CommandConfig::with_callback(
            &flags![
                "--oneline" => FlagArgType::None, "--date" => FlagArgType::String,
                "--all" => FlagArgType::None, "--since" => FlagArgType::String,
                "--until" => FlagArgType::String, "--max-count" => FlagArgType::Number,
                "-n" => FlagArgType::Number, "--author" => FlagArgType::String,
                "--committer" => FlagArgType::String,
            ],
            |_, args: &[String]| {
                const DANGEROUS: &[&str] = &["expire", "delete", "exists"];
                for token in args {
                    if token.is_empty() || token.starts_with('-') {
                        continue;
                    }
                    if DANGEROUS.contains(&token.as_str()) {
                        return true;
                    }
                    return false;
                }
                false
            },
        ),
    );

    m.insert(
        "git stash list".into(),
        CommandConfig::new(&flags![
            "--oneline" => FlagArgType::None, "--date" => FlagArgType::String,
            "--all" => FlagArgType::None, "--since" => FlagArgType::String,
            "--until" => FlagArgType::String, "--max-count" => FlagArgType::Number,
            "-n" => FlagArgType::Number,
        ]),
    );

    m.insert(
        "git ls-remote".into(),
        CommandConfig::new(&flags![
            "--branches" => FlagArgType::None, "-b" => FlagArgType::None,
            "--tags" => FlagArgType::None, "-t" => FlagArgType::None,
            "--heads" => FlagArgType::None, "-h" => FlagArgType::None,
            "--refs" => FlagArgType::None, "--quiet" => FlagArgType::None,
            "-q" => FlagArgType::None, "--exit-code" => FlagArgType::None,
            "--get-url" => FlagArgType::None, "--symref" => FlagArgType::None,
            "--sort" => FlagArgType::String,
        ]),
    );

    m.insert(
        "git status".into(),
        CommandConfig::new(&flags![
            "--short" => FlagArgType::None, "-s" => FlagArgType::None,
            "--branch" => FlagArgType::None, "-b" => FlagArgType::None,
            "--porcelain" => FlagArgType::None, "--long" => FlagArgType::None,
            "--verbose" => FlagArgType::None, "-v" => FlagArgType::None,
            "--untracked-files" => FlagArgType::String, "-u" => FlagArgType::String,
            "--ignored" => FlagArgType::None, "--ignore-submodules" => FlagArgType::String,
            "--column" => FlagArgType::None, "--no-column" => FlagArgType::None,
            "--ahead-behind" => FlagArgType::None, "--no-ahead-behind" => FlagArgType::None,
            "--renames" => FlagArgType::None, "--no-renames" => FlagArgType::None,
            "--find-renames" => FlagArgType::String, "-M" => FlagArgType::String,
        ]),
    );

    m.insert(
        "git blame".into(),
        CommandConfig::new(&flags![
            "--color" => FlagArgType::None, "--no-color" => FlagArgType::None,
            "-L" => FlagArgType::String, "--porcelain" => FlagArgType::None,
            "-p" => FlagArgType::None, "--line-porcelain" => FlagArgType::None,
            "--incremental" => FlagArgType::None, "--root" => FlagArgType::None,
            "--show-stats" => FlagArgType::None, "--show-name" => FlagArgType::None,
            "--show-number" => FlagArgType::None, "-n" => FlagArgType::None,
            "--show-email" => FlagArgType::None, "-e" => FlagArgType::None,
            "-f" => FlagArgType::None, "--date" => FlagArgType::String,
            "-w" => FlagArgType::None, "--ignore-rev" => FlagArgType::String,
            "--ignore-revs-file" => FlagArgType::String, "-M" => FlagArgType::None,
            "-C" => FlagArgType::None, "--score-debug" => FlagArgType::None,
            "--abbrev" => FlagArgType::Number, "-s" => FlagArgType::None,
            "-l" => FlagArgType::None, "-t" => FlagArgType::None,
        ]),
    );

    m.insert(
        "git ls-files".into(),
        CommandConfig::new(&flags![
            "--cached" => FlagArgType::None, "-c" => FlagArgType::None,
            "--deleted" => FlagArgType::None, "-d" => FlagArgType::None,
            "--modified" => FlagArgType::None, "-m" => FlagArgType::None,
            "--others" => FlagArgType::None, "-o" => FlagArgType::None,
            "--ignored" => FlagArgType::None, "-i" => FlagArgType::None,
            "--stage" => FlagArgType::None, "-s" => FlagArgType::None,
            "--killed" => FlagArgType::None, "-k" => FlagArgType::None,
            "--unmerged" => FlagArgType::None, "-u" => FlagArgType::None,
            "--directory" => FlagArgType::None, "--no-empty-directory" => FlagArgType::None,
            "--eol" => FlagArgType::None, "--full-name" => FlagArgType::None,
            "--abbrev" => FlagArgType::Number, "--debug" => FlagArgType::None,
            "-z" => FlagArgType::None, "-t" => FlagArgType::None,
            "-v" => FlagArgType::None, "-f" => FlagArgType::None,
            "--exclude" => FlagArgType::String, "-x" => FlagArgType::String,
            "--exclude-from" => FlagArgType::String, "-X" => FlagArgType::String,
            "--exclude-per-directory" => FlagArgType::String, "--exclude-standard" => FlagArgType::None,
            "--error-unmatch" => FlagArgType::None, "--recurse-submodules" => FlagArgType::None,
        ]),
    );

    m.insert(
        "git config --get".into(),
        CommandConfig::new(&flags![
            "--local" => FlagArgType::None, "--global" => FlagArgType::None,
            "--system" => FlagArgType::None, "--worktree" => FlagArgType::None,
            "--default" => FlagArgType::String, "--type" => FlagArgType::String,
            "--bool" => FlagArgType::None, "--int" => FlagArgType::None,
            "--bool-or-int" => FlagArgType::None, "--path" => FlagArgType::None,
            "--expiry-date" => FlagArgType::None, "-z" => FlagArgType::None,
            "--null" => FlagArgType::None, "--name-only" => FlagArgType::None,
            "--show-origin" => FlagArgType::None, "--show-scope" => FlagArgType::None,
        ]),
    );

    m.insert(
        "git remote show".into(),
        CommandConfig::with_callback(
            &flags!["-n" => FlagArgType::None],
            |_, args: &[String]| {
                let positional: Vec<&String> = args.iter().filter(|a| a.as_str() != "-n").collect();
                if positional.len() != 1 {
                    return true;
                }
                !Regex::new(r"^[a-zA-Z0-9_-]+$").unwrap().is_match(positional[0])
            },
        ),
    );

    m.insert(
        "git remote".into(),
        CommandConfig::with_callback(
            &flags!["-v" => FlagArgType::None, "--verbose" => FlagArgType::None],
            |_, args: &[String]| {
                args.iter()
                    .any(|a| a.as_str() != "-v" && a.as_str() != "--verbose")
            },
        ),
    );

    m.insert(
        "git merge-base".into(),
        CommandConfig::new(&flags![
            "--is-ancestor" => FlagArgType::None, "--fork-point" => FlagArgType::None,
            "--octopus" => FlagArgType::None, "--independent" => FlagArgType::None,
            "--all" => FlagArgType::None,
        ]),
    );

    m.insert(
        "git rev-parse".into(),
        CommandConfig::new(&flags![
            "--verify" => FlagArgType::None, "--short" => FlagArgType::String,
            "--abbrev-ref" => FlagArgType::None, "--symbolic" => FlagArgType::None,
            "--symbolic-full-name" => FlagArgType::None, "--show-toplevel" => FlagArgType::None,
            "--show-cdup" => FlagArgType::None, "--show-prefix" => FlagArgType::None,
            "--git-dir" => FlagArgType::None, "--git-common-dir" => FlagArgType::None,
            "--absolute-git-dir" => FlagArgType::None, "--show-superproject-working-tree" => FlagArgType::None,
            "--is-inside-work-tree" => FlagArgType::None, "--is-inside-git-dir" => FlagArgType::None,
            "--is-bare-repository" => FlagArgType::None, "--is-shallow-repository" => FlagArgType::None,
            "--is-shallow-update" => FlagArgType::None, "--path-prefix" => FlagArgType::None,
        ]),
    );

    m.insert(
        "git rev-list".into(),
        CommandConfig::new(&flags![
            "--all" => FlagArgType::None, "--tags" => FlagArgType::None,
            "--remotes" => FlagArgType::None, "--since" => FlagArgType::String,
            "--until" => FlagArgType::String, "--max-count" => FlagArgType::Number,
            "-n" => FlagArgType::Number, "--author" => FlagArgType::String,
            "--count" => FlagArgType::None, "--reverse" => FlagArgType::None,
            "--first-parent" => FlagArgType::None, "--ancestry-path" => FlagArgType::None,
            "--merges" => FlagArgType::None, "--no-merges" => FlagArgType::None,
            "--min-parents" => FlagArgType::Number, "--max-parents" => FlagArgType::Number,
            "--no-min-parents" => FlagArgType::None, "--no-max-parents" => FlagArgType::None,
            "--skip" => FlagArgType::Number, "--max-age" => FlagArgType::Number,
            "--min-age" => FlagArgType::Number, "--walk-reflogs" => FlagArgType::None,
            "--oneline" => FlagArgType::None, "--abbrev-commit" => FlagArgType::None,
            "--pretty" => FlagArgType::String, "--format" => FlagArgType::String,
            "--abbrev" => FlagArgType::Number, "--full-history" => FlagArgType::None,
            "--dense" => FlagArgType::None, "--sparse" => FlagArgType::None,
            "--source" => FlagArgType::None, "--graph" => FlagArgType::None,
        ]),
    );

    m.insert(
        "git describe".into(),
        CommandConfig::new(&flags![
            "--tags" => FlagArgType::None, "--match" => FlagArgType::String,
            "--exclude" => FlagArgType::String, "--long" => FlagArgType::None,
            "--abbrev" => FlagArgType::Number, "--always" => FlagArgType::None,
            "--contains" => FlagArgType::None, "--first-match" => FlagArgType::None,
            "--exact-match" => FlagArgType::None, "--candidates" => FlagArgType::Number,
            "--dirty" => FlagArgType::None, "--broken" => FlagArgType::None,
        ]),
    );

    m.insert(
        "git cat-file".into(),
        CommandConfig::new(&flags![
            "-t" => FlagArgType::None, "-s" => FlagArgType::None,
            "-p" => FlagArgType::None, "-e" => FlagArgType::None,
            "--batch-check" => FlagArgType::None, "--allow-undetermined-type" => FlagArgType::None,
        ]),
    );

    m.insert(
        "git for-each-ref".into(),
        CommandConfig::new(&flags![
            "--format" => FlagArgType::String, "--sort" => FlagArgType::String,
            "--count" => FlagArgType::Number, "--contains" => FlagArgType::String,
            "--no-contains" => FlagArgType::String, "--merged" => FlagArgType::String,
            "--no-merged" => FlagArgType::String, "--points-at" => FlagArgType::String,
        ]),
    );

    m.insert(
        "git grep".into(),
        CommandConfig::new(&flags![
            "-e" => FlagArgType::String, "-E" => FlagArgType::None,
            "--extended-regexp" => FlagArgType::None, "-G" => FlagArgType::None,
            "--basic-regexp" => FlagArgType::None, "-F" => FlagArgType::None,
            "--fixed-strings" => FlagArgType::None, "-P" => FlagArgType::None,
            "--perl-regexp" => FlagArgType::None, "-i" => FlagArgType::None,
            "--ignore-case" => FlagArgType::None, "-v" => FlagArgType::None,
            "--invert-match" => FlagArgType::None, "-w" => FlagArgType::None,
            "--word-regexp" => FlagArgType::None, "-n" => FlagArgType::None,
            "--line-number" => FlagArgType::None, "-c" => FlagArgType::None,
            "--count" => FlagArgType::None, "-l" => FlagArgType::None,
            "--files-with-matches" => FlagArgType::None, "-L" => FlagArgType::None,
            "--files-without-match" => FlagArgType::None, "-h" => FlagArgType::None,
            "-H" => FlagArgType::None, "--heading" => FlagArgType::None,
            "--break" => FlagArgType::None, "--full-name" => FlagArgType::None,
            "--color" => FlagArgType::None, "--no-color" => FlagArgType::None,
            "-o" => FlagArgType::None, "--only-matching" => FlagArgType::None,
            "-A" => FlagArgType::Number, "--after-context" => FlagArgType::Number,
            "-B" => FlagArgType::Number, "--before-context" => FlagArgType::Number,
            "-C" => FlagArgType::Number, "--context" => FlagArgType::Number,
            "--and" => FlagArgType::None, "--or" => FlagArgType::None,
            "--not" => FlagArgType::None, "--max-depth" => FlagArgType::Number,
            "--untracked" => FlagArgType::None, "--no-index" => FlagArgType::None,
            "--recurse-submodules" => FlagArgType::None, "--cached" => FlagArgType::None,
            "--threads" => FlagArgType::Number, "-q" => FlagArgType::None,
            "--quiet" => FlagArgType::None,
        ]),
    );

    m.insert(
        "git stash show".into(),
        CommandConfig::new(&flags![
            "--stat" => FlagArgType::None, "--numstat" => FlagArgType::None,
            "--shortstat" => FlagArgType::None, "--name-only" => FlagArgType::None,
            "--name-status" => FlagArgType::None, "--color" => FlagArgType::None,
            "--no-color" => FlagArgType::None, "--patch" => FlagArgType::None,
            "-p" => FlagArgType::None, "--no-patch" => FlagArgType::None,
            "--no-ext-diff" => FlagArgType::None, "-s" => FlagArgType::None,
            "--word-diff" => FlagArgType::None, "--word-diff-regex" => FlagArgType::String,
            "--diff-filter" => FlagArgType::String, "--abbrev" => FlagArgType::Number,
        ]),
    );

    m.insert(
        "git worktree list".into(),
        CommandConfig::new(&flags![
            "--porcelain" => FlagArgType::None, "-v" => FlagArgType::None,
            "--verbose" => FlagArgType::None, "--expire" => FlagArgType::String,
        ]),
    );

    m.insert(
        "git tag".into(),
        CommandConfig::with_callback(
            &flags![
                "-l" => FlagArgType::None, "--list" => FlagArgType::None,
                "-n" => FlagArgType::Number, "--contains" => FlagArgType::String,
                "--no-contains" => FlagArgType::String, "--merged" => FlagArgType::String,
                "--no-merged" => FlagArgType::String, "--sort" => FlagArgType::String,
                "--format" => FlagArgType::String, "--points-at" => FlagArgType::String,
                "--column" => FlagArgType::None, "--no-column" => FlagArgType::None,
                "-i" => FlagArgType::None, "--ignore-case" => FlagArgType::None,
            ],
            |_, args: &[String]| {
                const FLAGS_WITH_ARGS: &[&str] = &[
                    "--contains", "--no-contains", "--merged", "--no-merged", "--points-at",
                    "--sort", "--format", "-n",
                ];
                let mut i = 0;
                let mut seen_list = false;
                let mut seen_dashdash = false;
                while i < args.len() {
                    let token = args[i].clone();
                    if token.is_empty() {
                        i += 1;
                        continue;
                    }
                    if token == "--" && !seen_dashdash {
                        seen_dashdash = true;
                        i += 1;
                        continue;
                    }
                    if !seen_dashdash && token.starts_with('-') {
                        if token == "--list"
                            || token == "-l"
                            || (token.starts_with('-')
                                && !token.starts_with("--")
                                && token.len() > 2
                                && !token.contains('=')
                                && token[1..].contains('l'))
                        {
                            seen_list = true;
                        }
                        if token.contains('=') {
                            i += 1;
                        } else if FLAGS_WITH_ARGS.contains(&token.as_str()) {
                            i += 2;
                        } else {
                            i += 1;
                        }
                    } else {
                        if !seen_list {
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
        "git branch".into(),
        CommandConfig::with_callback(
            &flags![
                "-l" => FlagArgType::None, "--list" => FlagArgType::None,
                "-a" => FlagArgType::None, "--all" => FlagArgType::None,
                "-r" => FlagArgType::None, "--remotes" => FlagArgType::None,
                "-v" => FlagArgType::None, "-vv" => FlagArgType::None,
                "--verbose" => FlagArgType::None, "--color" => FlagArgType::None,
                "--no-color" => FlagArgType::None, "--column" => FlagArgType::None,
                "--no-column" => FlagArgType::None, "--abbrev" => FlagArgType::Number,
                "--no-abbrev" => FlagArgType::None, "--contains" => FlagArgType::String,
                "--no-contains" => FlagArgType::String, "--merged" => FlagArgType::None,
                "--no-merged" => FlagArgType::None, "--points-at" => FlagArgType::String,
                "--sort" => FlagArgType::String, "--show-current" => FlagArgType::None,
                "-i" => FlagArgType::None, "--ignore-case" => FlagArgType::None,
            ],
            |_, args: &[String]| {
                const FLAGS_WITH_ARGS: &[&str] =
                    &["--contains", "--no-contains", "--points-at", "--sort"];
                const FLAGS_WITH_OPTIONAL: &[&str] = &["--merged", "--no-merged"];
                let mut i = 0;
                let mut last_flag = String::new();
                let mut seen_list = false;
                let mut seen_dashdash = false;
                while i < args.len() {
                    let token = args[i].clone();
                    if token.is_empty() {
                        i += 1;
                        continue;
                    }
                    if token == "--" && !seen_dashdash {
                        seen_dashdash = true;
                        last_flag.clear();
                        i += 1;
                        continue;
                    }
                    if !seen_dashdash && token.starts_with('-') {
                        if token == "--list"
                            || token == "-l"
                            || (token.starts_with('-')
                                && !token.starts_with("--")
                                && token.len() > 2
                                && !token.contains('=')
                                && token[1..].contains('l'))
                        {
                            seen_list = true;
                        }
                        if token.contains('=') {
                            last_flag = token.split('=').next().unwrap_or("").to_string();
                            i += 1;
                        } else if FLAGS_WITH_ARGS.contains(&token.as_str()) {
                            last_flag = token.clone();
                            i += 2;
                        } else {
                            last_flag = token.clone();
                            i += 1;
                        }
                    } else {
                        let has_optional = FLAGS_WITH_OPTIONAL.contains(&last_flag.as_str());
                        if !seen_list && !has_optional {
                            return true;
                        }
                        i += 1;
                    }
                }
                false
            },
        ),
    );

    // git ls-remote URL guard: reject URL/ssh-style/2+ slash repos.
    m.entry("git ls-remote".into()).and_modify(|cfg| {
        cfg.safe_flags.insert("--".into(), FlagArgType::None);
        cfg.callback = Some(|_, args: &[String]| {
            for token in args {
                if !token.is_empty()
                    && !token.starts_with('-')
                    && (token.contains("://")
                        || token.contains('@')
                        || token.contains('$')
                        || token.matches('/').count() >= 2)
                {
                    return true;
                }
            }
            false
        });
    });

    m
}
