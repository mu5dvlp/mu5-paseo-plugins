# Deck Variants

Shows what a variant Markdown deck changes compared with its base deck, as a side-by-side source diff or slide by slide.

## How it works

A variant is any Markdown file in the workspace whose front matter has a `variant-of: <base>@<git blob sha>` line. The base path is relative to the variant's folder. The base version that was last merged is read from `.variants/<file>.base` beside the variant, or from the Git object database. Any repository that follows these two rules works.

The panel lists bases and their variants as a tree, follows variants of variants, and compares a variant with its base: a split diff of the whole file (a single column when the panel is narrow), or a list of changed slides. When the base has moved on, a second mode shows what has not been merged yet. The panel updates when the files change.

## Setup

No settings or accounts. Git must be available on the daemon machine. Requires Paseo 0.22.4 or later. With the Marp Viewer plugin installed, a changed slide can be opened as a rendered page.

## Capabilities and limits

The plugin only reads: it never writes to the workspace, merges, or runs code from the repository. The one external command is `git cat-file blob`. If a folder has `scripts/variant.py`, the panel shows the sync command for you to copy. Nothing is sent outside the daemon. It searches six folder levels and skips `node_modules`, dot folders and linked folders. Only the UI text is Japanese.
