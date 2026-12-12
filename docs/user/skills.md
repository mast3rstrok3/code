# Skills

T3 Code gives every agent a set of bundled skills, whatever its provider: Matt Pocock's engineering and productivity skills from [mattpocock/skills](https://github.com/mattpocock/skills), plus T3 Code's own `workflow`, `app-review`, and `hill-climb` skills. Each skill's name starts with `t3:`.

## Run a skill

Mention `$t3:<name>` in the composer, for example `$t3:tdd` or `$t3:diagnosing-bugs`; Claude also takes `/t3:<name>`. Agents also start a skill on their own when a task matches the skill's description. Skills that Settings → Skills marks **Runs only when you invoke it**, such as `to-spec`, `grill-with-docs`, `workflow`, and `hill-climb`, start only when you type them.

Many engineering skills publish specs and tickets to an issue tracker. Run `/t3:setup-matt-pocock-skills` once in a repository to choose one. Without a tracker, they write Markdown under `.scratch/` in the project.

## Take a feature from brief to pull request

`/t3:workflow <brief>` makes the thread a conductor that relays between subagents. A planner grills the plan with the grill-with-docs skill, while a second subagent answers its questions from the brief and the codebase. The run asks you nothing unless your brief names decisions you want to make yourself; to be grilled yourself, run `$t3:grill-with-docs` instead. The planner then writes the spec and the tickets, and a reviewer checks that the tickets cover the spec, nothing more or less. Implementers build the tickets test-first, each in its own worktree and on its own branch, stacked on the branches of the tickets it depends on, and a merger brings every branch together. To save time, implementers run only the tests their ticket reaches; the merger runs your repository's full check once, on the combined result. Finally an App Review runs the new end-to-end tests and a code review checks the diff, each for up to five rounds of fixes, and the code reviewer opens a pull request into `dev`.

## Raise a score round by round

`/t3:hill-climb <goal>` runs a loop against a rubric you approve first. Each round, three independent judges score the running app and cite repro steps for every deduction. Builders fix the problems most judges named, and a replayer re-checks every fix made in any round, so old fixes stay fixed. The loop keeps its state in a `loop/` folder, so a new session can resume it. It stops at your target score, after two rounds without progress, or when only problems you chose to keep remain.

## Read and extend skills

Settings → Skills shows each skill's full instructions, and Settings → Docs shows the supporting files the skills read. Under **Your default additions**, add your own instructions to a skill, such as project conventions or testing rules. Additions belong to the environment. Claude gets them in sessions started after you save; other agents get them the next time they load the skill.

## Providers

Claude loads the skills as a plugin. Every other provider loads them through T3 Code's `skill` tool. The composer lists the `t3:` skills next to the skills each provider finds in its own skill folders.

Matt Pocock's skills are MIT licensed; the license ships with the plugin.
