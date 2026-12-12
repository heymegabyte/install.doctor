# Repair hiSHtory XDG path handling

Issue #152 requested installation and XDG configuration. The catalog already includes the Homebrew package. The shell profile emits an absolute path that upstream rejects, and the post-install hook only recognizes the legacy history directory. Correct the profile and recognize existing history without reading enrollment credentials or relocating a database.
