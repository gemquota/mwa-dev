# GitHub Pages shim

`docs/` is the built client of the mwa-dev Muse Space, published for
GitHub Pages (branch `main`, folder `/docs`) as a **read-only shim**:
there is no Space server behind it, so actions/data do not load here.
The live Space in Muse is the real app.

Source-only export: no app.db, user data, history, thumbnails/icons,
node_modules, build caches or audit output. There is deliberately no
`.github/workflows` file in this repository.
