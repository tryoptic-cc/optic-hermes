# Optic for agents

The plugin package root is this repository. Import adapters as `integrations`, not as a nested `optic/` package.

`integrations/` holds the optional open-source adapters and `third_party/` the vendored data. Read `COORDINATION.md` before editing the files it lists.

Only Claude edits this repository now. New behavior belongs in `integrations/` or `third_party/` unless a pipeline hook is required.
