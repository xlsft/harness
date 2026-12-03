Reads up to 10 files in one call, in the order given. Use it for several known files instead of separate Read calls. The files go through the same permission check and have the same types and limits as Read.

- `file_paths` is required and every path must be absolute. `offset`, `limit` and PDF `pages` apply to every file in the batch; use separate Read calls when files need different windows.
- Each result starts with `--- <path> ---`. Text has Read's line-number prefixes; images and PDFs keep their native blocks. Those prefixes are not file content and must not be copied into Edit or Write.
- A missing, unreadable or unsupported file gets its own error and does not stop the others. The call is an error only when every file fails. Before anything is read, every path must pass its Read permission check.
- Read small files whole. Use Glob to find paths and Grep to search contents; MultiRead is for paths you already know.
