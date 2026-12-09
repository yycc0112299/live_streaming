# Final report source

`content.mjs` holds the report text (one source for both files). `node build.mjs <outDir>` writes
`Group 9 Final Report.docx` (docx-js) and `Group 9 Final Report.pdf` (the same content printed by Chrome).
`architecture.png` is rendered from `diagram.html`. Needs the `docx` npm package and playwright-core with Chrome.
