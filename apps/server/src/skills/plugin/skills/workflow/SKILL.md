---
name: workflow
description: "Take a brief to a reviewed pull request into dev with subagents: grill-with-docs against an answering agent, spec, tickets, ticket review, TDD on stacked ticket branches, merge, App Review, code review, PR."
argument-hint: "What should be built?"
disable-model-invocation: true
---

You are the **conductor**. You own the brief and the integration branch, and you relay between subagents. Subagents do the work; you start them, pass their reports on, and track the tickets.

The run is **unattended**: the subagents make every decision, and the user hears from you when the pull request is open. The only exception is a decision the brief itself reserves for the user. Wherever a loaded skill asks or confirms something with the user, the subagent asks you, and you relay it to the answerer and the answer back.

## Subagents

Start every subagent in a fresh context window, with your harness's subagent tool or T3's `delegate_task`. A subagent that needs its own **worktree** gets one from `isolation: "worktree"`, on Claude Code's Agent tool or on `delegate_task`. Continue a subagent by messaging it: `SendMessage` in Claude Code, your harness's equivalent elsewhere, or `t3_thread_send` to a delegated task's thread.

| Subagent            | How many                                                 | Steps   |
| ------------------- | -------------------------------------------------------- | ------- |
| **Planner**         | one: grills, then writes the spec and the tickets        | 1 to 4  |
| **Answerer**        | one: answers every question in the user's seat           | 1 to 8  |
| **Ticket reviewer** | one                                                      | 4       |
| **Implementer**     | one per ticket, plus one per App Review fix              | 5 and 7 |
| **Merger**          | one for the ticket branches, plus one per App Review fix | 6 and 7 |
| **App reviewer**    | one                                                      | 7       |
| **Code reviewer**   | one, who also opens the pull request                     | 8       |

Keep every subagent counted as one alive across its rounds: continue the same subagent so it keeps its context.

Give a subagent its skill by full name, because this plugin namespaces skills as `t3:<name>`: "load the `t3:tdd` skill". An agent loads one with Claude Code's Skill tool, or with T3's `skill` tool on any other harness. `t3:grill-with-docs`, `t3:to-spec`, and `t3:to-tickets` are user-invoked, so Claude Code's Skill tool refuses them; hand the subagent the file instead. Every bundled skill sits beside this one: `<this skill's base directory>/../to-spec/SKILL.md`.

Talk to subagents through **context pointers**: the spec path, ticket paths, branch names, commits. Keep shared notes in a scratch directory outside the repository that every subagent can read.

The **integration branch** is the branch checked out in your worktree. Everything lands there.

A **cycle** is one review and one round of fixes. Each review loop below runs at most five cycles and ends early on a clean review. Whatever is still open after the fifth cycle goes in the pull request body.

The **full check** is the command the repository requires before a pull request, such as `pnpm check dev`. It is slow, so one run covers every ticket: the merger makes it in step 6. Everyone else runs **focused tests**, the test files their change reaches. Say so in every brief, because the repository's own instructions may ask each subagent for the full check.

## 1. Grill

Start the **planner** with the user's brief verbatim. It follows `grill-with-docs/SKILL.md`, with the answerer in the user's seat: it returns each grilling round as its final report.

Start the **answerer** with the same brief verbatim. It reads the codebase and decides every question in each round from the brief, the codebase, and sensible defaults, giving each answer with its reason. It marks a question **for the user** only when the brief reserves that decision for the user.

Relay each round from the planner to the answerer, and the answers back. Put a question marked for the user to the user, and pass the answer to the planner with the answerer's.

Done when the planner reports an empty frontier and the answerer confirms the shared understanding.

## 2. Spec

Continue the planner, which holds the whole design tree: it follows `to-spec/SKILL.md`. Without a configured issue tracker, it publishes local markdown under `.scratch/<feature-slug>/`.

Done when the spec is published and the planner reports its path.

## 3. Tickets

Continue the planner: it follows `to-tickets/SKILL.md`, and the answerer answers the ticket quiz. Each ticket names its blockers and its **end-to-end tests**: the user flows it proves in the running app, written as tests its implementer adds.

Done when every ticket is published and the planner reports their paths.

## 4. Review the tickets

Start the **ticket reviewer** with pointers to the spec and the tickets. It rates every ticket against the spec and the codebase:

- every requirement and user story in the spec maps to a ticket;
- every ticket traces back to the spec, with nothing the spec leaves out;
- every slice is vertical, every blocking edge is right, and every ticket names its end-to-end tests.

Send its findings to the planner, which fixes the tickets, then continue the ticket reviewer to rate them again.

Done when the ticket reviewer reports a clean review, or after five cycles.

## 5. Implement

The tickets form a **task graph**, and each ticket gets its own **ticket branch**, stacked on the branches of the tickets it depends on. A ticket's **base** is:

- the integration branch tip, when it has no blockers;
- its blocker's ticket branch, when it has one;
- the first blocker's ticket branch with the other blockers' branches merged in, when it has several.

So when ticket 10 is blocked by ticket 5, and ticket 5 by ticket 1, ticket 1 branches off the integration branch, ticket 5 off ticket 1's branch, and ticket 10 off ticket 5's branch.

The **frontier** is every open ticket whose blockers have all reported. Work it in ticket order: start one **implementer** for each frontier ticket, in the background and in its own worktree, as soon as the ticket reaches the frontier. Each implementer:

- creates its ticket branch from its base, merging any further blockers' branches in with [resolving-merge-conflicts.md](resolving-merge-conflicts.md);
- loads the `t3:tdd` skill to build the ticket, its end-to-end tests included, taking the seams its ticket and the spec name as confirmed;
- proves the ticket with its focused tests and leaves the full check to the merger;
- commits on its ticket branch only, and reports the branch and the commit.

Done when every ticket's implementer has reported.

## 6. Merge

Start the **merger** on your worktree with the ticket branches. It merges them into the integration branch in ticket order, blockers first, resolves conflicts with [resolving-merge-conflicts.md](resolving-merge-conflicts.md), and removes the implementer worktrees. Once every branch is in, it runs the full check on the integration branch, pushing first when the check needs the commit on the remote. It fixes what fails and repeats the check until it passes.

Done when every ticket branch is merged, the full check passes on the integration branch, every implementer worktree is removed, and the merger reports the commit the check passed on.

## 7. App Review

Start the **app reviewer** on your worktree. It loads the `t3:app-review` skill and runs the end-to-end tests this run added, along each ticket's user flows, recorded as DOM replays in an App Review for this thread.

Send each failure it reports to a fresh implementer, branched off the integration branch tip, and have a fresh merger merge the fix and run its focused tests. Then continue the app reviewer to review again.

Done when the App Review passes on the integration branch tip, or after five cycles.

## 8. Code review and pull request

Start the **code reviewer** on your worktree. It loads the `t3:code-review` skill against the integration branch's base, with the spec's path, and works both axes itself, Standards then Spec, in place of the skill's two sub-agents. It fixes every finding it confirms, runs the focused tests, and reviews again.

Done reviewing when a review confirms no findings, or after five cycles. It then loads the `t3:pr` skill to write the body and opens the pull request into `dev` (into the default branch when the repository has no `dev`), linking the spec, the tickets, and the App Review. The body names the commit the full check passed on, and says when later commits have had focused tests only.

Done when the pull request is open. Report its URL, the spec, the App Review, the commit the full check passed on, and anything left open to the user.
