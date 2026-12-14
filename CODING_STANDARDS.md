# Coding standards

Read during review, not implementation. Anything mechanical belongs in a check
(`npm test`, `.githooks/pre-commit`) rather than here — a rule a script can
enforce should be a script. What follows are the judgement calls no check can
make.

## Removing an identifier

When a diff removes a prop, service, field, or option, the same change updates
every comment and document line that names it. A comment describing a prop the
code no longer reads is worse than no comment: it sends the next reader down a
path that does not exist.

Grep the file for the identifier before calling the change done.

## Classification predicates cite the host

When code decides "is this a subagent / a fork / a child" from host data, the
predicate carries the host's own rule in a comment, with the file it came from.

Presence of a field is not a classification. `parentId` exists on rows that are
not subagents, and only the host's documented field (`origin`) settles it.
Guessing from shape is how the wrong predicate survives review.

## A document that restates code is a cache

A list of assertions, a copy of a script, a table of config values: each is a
copy of a lookup that already exists. Keep it only when the lookup is expensive,
and point at the source otherwise. Caches drift; pointers do not.
